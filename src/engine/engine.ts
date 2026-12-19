import { DAY, addDays, dayKey, nextHour, wibHour, wibTime } from "./time.ts";
import type { Customer, Invoice, Message, NotifyChannel, Order, OrderLine, Product, Recap, Run, State, Step, Trigger } from "./types.ts";

/**
 * Minutes a person would spend doing each job by hand. Used for the
 * "time saved" counter; rough figures from talking to small shop owners.
 */
export const MANUAL_MINUTES = {
  invoice: 12,
  held: 5,
  lowStock: 10,
  reminder: 4,
  thanks: 2,
  recap: 35,
} as const;

/** Reminders only go out during working hours. */
const REMINDER_HOURS = { from: 8, to: 20 };
/** Hour (WIB) of the daily recap. */
export const RECAP_HOUR = 21;

export function product(state: State, sku: string): Product | undefined {
  return state.products.find((p) => p.sku === sku);
}

export function customer(state: State, id: string): Customer | undefined {
  return state.customers.find((c) => c.id === id);
}

export function orderTotal(state: State, lines: OrderLine[]): number {
  return lines.reduce((sum, line) => sum + (product(state, line.sku)?.price ?? 0) * line.qty, 0);
}

function notify(state: State, channel: NotifyChannel, to: string, msg: Message): void {
  state.seq.notif += 1;
  state.notifications.push({ id: state.seq.notif, at: state.now, channel, to, msg });
}

function save(state: State, minutes: number): void {
  const day = dayKey(state.now);
  state.saved[day] = (state.saved[day] ?? 0) + minutes;
}

export function invoiceNumber(state: State, at: number): string {
  state.seq.invoice += 1;
  const ym = dayKey(at).slice(2, 7).replace("-", "");
  return `INV-${ym}-${String(state.seq.invoice).padStart(4, "0")}`;
}

/** Average units sold per day over the last `days` days, from issued invoices. */
export function dailyAverage(state: State, sku: string, days = 7): number {
  const since = state.now - days * DAY;
  let qty = 0;
  for (const inv of state.invoices) {
    if (inv.issuedAt < since || inv.issuedAt > state.now) continue;
    for (const line of inv.lines) if (line.sku === sku) qty += line.qty;
  }
  return qty / days;
}

/** How much to reorder so stock covers the supplier lead time plus one week. */
export function suggestReorder(state: State, p: Product): number {
  const avg = dailyAverage(state, p.sku);
  const target = Math.ceil(avg * (p.leadDays + 7)) + p.reorderPoint;
  return Math.max(target - p.stock, p.reorderPoint);
}

function shortagesFor(state: State, order: Order) {
  const need = new Map<string, number>();
  for (const line of order.lines) need.set(line.sku, (need.get(line.sku) ?? 0) + line.qty);
  const out = [];
  for (const [sku, qty] of need) {
    const have = product(state, sku)?.stock ?? 0;
    if (qty > have) out.push({ sku, need: qty, have });
  }
  return out;
}

function issueInvoice(state: State, order: Order): Invoice {
  const c = customer(state, order.customerId);
  const lines = order.lines.map((line) => {
    const p = product(state, line.sku)!;
    p.stock -= line.qty;
    return { sku: p.sku, name: `${p.name} ${p.unit}`, qty: line.qty, price: p.price, amount: p.price * line.qty };
  });
  const invoice: Invoice = {
    no: invoiceNumber(state, state.now),
    orderNo: order.no,
    customerId: order.customerId,
    issuedAt: state.now,
    dueAt: state.now + (c?.termsDays ?? 7) * DAY,
    lines,
    total: lines.reduce((sum, l) => sum + l.amount, 0),
    reminders: [],
  };
  state.invoices.push(invoice);
  order.status = "done";
  order.invoiceNo = invoice.no;
  delete order.shortages;
  return invoice;
}

function processOrders(state: State, steps: Step[]): void {
  const pending = state.orders.filter((o) => o.status === "new" || o.status === "held").sort((a, b) => a.at - b.at);
  const fresh = pending.filter((o) => o.status === "new").length;
  if (fresh > 0) steps.push({ kind: "read", params: { rows: fresh } });

  for (const order of pending) {
    const wasHeld = order.status === "held";
    const known = customer(state, order.customerId) && order.lines.every((l) => product(state, l.sku) && l.qty > 0);
    if (!known) {
      if (!wasHeld) {
        order.status = "held";
        order.shortages = [];
        steps.push({ kind: "held", params: { order: order.no, reason: "invalid" } });
      }
      continue;
    }
    const shortages = shortagesFor(state, order);
    if (shortages.length > 0) {
      if (!wasHeld) {
        order.status = "held";
        order.shortages = shortages;
        steps.push({ kind: "validate", params: { order: order.no, ok: 0 } });
        steps.push({ kind: "held", params: { order: order.no, sku: shortages[0].sku, need: shortages[0].need, have: shortages[0].have } });
        notify(state, "wa-owner", "owner", { kind: "order-held", orderNo: order.no, customerId: order.customerId, shortages });
        save(state, MANUAL_MINUTES.held);
      }
      continue;
    }
    steps.push({ kind: "validate", params: { order: order.no, ok: 1 } });
    const invoice = issueInvoice(state, order);
    const units = order.lines.reduce((sum, l) => sum + l.qty, 0);
    steps.push({ kind: "stock", params: { order: order.no, units } });
    steps.push({ kind: "invoice", params: { invoice: invoice.no, total: invoice.total } });
    notify(state, "wa-customer", order.customerId, {
      kind: "order-confirm",
      orderNo: order.no,
      invoiceNo: invoice.no,
      total: invoice.total,
      dueAt: invoice.dueAt,
    });
    notify(state, "email", order.customerId, { kind: "invoice-email", invoiceNo: invoice.no });
    if (wasHeld) {
      notify(state, "wa-owner", "owner", { kind: "order-released", orderNo: order.no, customerId: order.customerId, invoiceNo: invoice.no });
    }
    steps.push({ kind: "notify", params: { customer: order.customerId, channels: 2 } });
    save(state, MANUAL_MINUTES.invoice);
  }
}

function checkStock(state: State, steps: Step[]): void {
  const today = dayKey(state.now);
  for (const p of state.products) {
    if (p.stock > p.reorderPoint) continue;
    if (state.lowStockAlerted[p.sku] === today) continue;
    const avg = dailyAverage(state, p.sku);
    const suggest = suggestReorder(state, p);
    const daysLeft = avg > 0 ? Math.floor(p.stock / avg) : null;
    state.lowStockAlerted[p.sku] = today;
    notify(state, "wa-owner", "owner", { kind: "low-stock", sku: p.sku, stock: p.stock, reorderPoint: p.reorderPoint, suggest, daysLeft });
    steps.push({ kind: "alert", params: { sku: p.sku, stock: p.stock, suggest } });
    save(state, MANUAL_MINUTES.lowStock);
  }
}

function paymentFollowUp(state: State, steps: Step[]): void {
  for (const inv of state.invoices) {
    if (!inv.paidAt || inv.thanked) continue;
    inv.thanked = true;
    notify(state, "wa-customer", inv.customerId, { kind: "payment-thanks", invoiceNo: inv.no, total: inv.total });
    steps.push({ kind: "notify", params: { customer: inv.customerId, channels: 1, thanks: inv.no } });
    save(state, MANUAL_MINUTES.thanks);
  }

  const hour = wibHour(state.now);
  if (hour < REMINDER_HOURS.from || hour >= REMINDER_HOURS.to) return;
  for (const inv of state.invoices) {
    if (inv.paidAt) continue;
    const last = inv.reminders.at(-1);
    const untilDue = inv.dueAt - state.now;
    const dueSoon = untilDue > 0 && untilDue <= DAY && last === undefined;
    // First chase one day after the due date, then every three days.
    const overdue = untilDue <= -DAY && (last === undefined || last < inv.dueAt || state.now - last >= 3 * DAY);
    if (!dueSoon && !overdue) continue;
    const overdueDays = overdue ? Math.floor(-untilDue / DAY) : 0;
    inv.reminders.push(state.now);
    notify(state, "wa-customer", inv.customerId, { kind: "payment-reminder", invoiceNo: inv.no, total: inv.total, dueAt: inv.dueAt, overdueDays });
    steps.push({ kind: "reminder", params: { invoice: inv.no, customer: inv.customerId, overdueDays } });
    save(state, MANUAL_MINUTES.reminder);
  }
}

export function buildRecap(state: State, day: string): Recap {
  const from = wibTime(day, 0);
  const to = from + DAY;
  const revenueOn = (start: number) =>
    state.invoices.filter((i) => i.issuedAt >= start && i.issuedAt < start + DAY).reduce((s, i) => s + i.total, 0);
  const todays = state.invoices.filter((i) => i.issuedAt >= from && i.issuedAt < to);
  const qty = new Map<string, number>();
  for (const inv of todays) for (const l of inv.lines) qty.set(l.sku, (qty.get(l.sku) ?? 0) + l.qty);
  const top = [...qty.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([sku, q]) => {
      const p = product(state, sku);
      return { sku, name: p ? `${p.name} ${p.unit}` : sku, qty: q };
    });
  let avg = 0;
  for (let d = 1; d <= 7; d++) avg += revenueOn(from - d * DAY);
  const unpaid = state.invoices.filter((i) => !i.paidAt && i.issuedAt < to);
  const overdue = unpaid.filter((i) => i.dueAt < to);
  const paid = state.invoices.filter((i) => i.paidAt && i.paidAt >= from && i.paidAt < to);
  return {
    day,
    orders: state.orders.filter((o) => o.at >= from && o.at < to).length,
    held: state.orders.filter((o) => o.status === "held").length,
    items: [...qty.values()].reduce((s, q) => s + q, 0),
    revenue: revenueOn(from),
    prevRevenue: revenueOn(from - DAY),
    avg7: Math.round(avg / 7),
    top,
    paidCount: paid.length,
    paidAmount: paid.reduce((s, i) => s + i.total, 0),
    receivable: unpaid.reduce((s, i) => s + i.total, 0),
    overdueCount: overdue.length,
    overdueAmount: overdue.reduce((s, i) => s + i.total, 0),
    lowStock: state.products.filter((p) => p.stock <= p.reorderPoint).map((p) => ({ sku: p.sku, name: `${p.name} ${p.unit}`, stock: p.stock })),
    savedMinutes: (state.saved[day] ?? 0) + MANUAL_MINUTES.recap,
  };
}

function dailyRecap(state: State, steps: Step[], trigger: Trigger): void {
  const today = dayKey(state.now);
  if (state.recapDone.includes(today)) return;
  if (trigger !== "daily" && wibHour(state.now) < RECAP_HOUR) return;
  save(state, MANUAL_MINUTES.recap);
  const recap = buildRecap(state, today);
  state.recapDone.push(today);
  notify(state, "wa-owner", "owner", { kind: "daily-recap", recap });
  steps.push({ kind: "recap", params: { day: today, revenue: recap.revenue, orders: recap.orders } });
}

/**
 * One automation run, the same thing the Apps Script does on a real sheet:
 * process new rows, check stock, chase payments, and send the evening recap.
 * Returns a new state; the input is left untouched.
 */
export function runAutomation(input: State, trigger: Trigger): State {
  const state = structuredClone(input);
  const steps: Step[] = [];
  processOrders(state, steps);
  checkStock(state, steps);
  paymentFollowUp(state, steps);
  dailyRecap(state, steps, trigger);
  if (steps.length === 0) steps.push({ kind: "idle", params: {} });
  state.seq.run += 1;
  const run: Run = { id: state.seq.run, at: state.now, trigger, steps, ms: 180 + steps.length * 95 };
  state.runs.push(run);
  if (state.runs.length > 60) state.runs = state.runs.slice(-60);
  if (state.notifications.length > 300) state.notifications = state.notifications.slice(-300);
  return state;
}

/**
 * Moves the clock forward, firing the hourly trigger at every full hour and
 * the daily trigger at 21:00 along the way, like time-driven triggers would.
 */
export function advanceTo(input: State, target: number): State {
  let state = input;
  let next = nextHour(state.now);
  while (next <= target) {
    state = { ...state, now: next };
    state = runAutomation(state, wibHour(next) === RECAP_HOUR ? "daily" : "hourly");
    next = nextHour(next);
  }
  return { ...state, now: target };
}

/** Time of the next 21:00 WIB from now. */
export function nextRecapTime(now: number): number {
  const day = dayKey(now);
  const today = wibTime(day, RECAP_HOUR);
  return now < today ? today : wibTime(addDays(day, 1), RECAP_HOUR);
}

export interface NewOrder {
  customerId: string;
  lines: OrderLine[];
  channel: Order["channel"];
}

/** A new row typed into the Order sheet. The automation picks it up on its next run. */
export function addOrder(input: State, data: NewOrder): State {
  const state = structuredClone(input);
  state.seq.order += 1;
  state.orders.push({
    no: `ORD-${String(state.seq.order).padStart(4, "0")}`,
    at: state.now,
    customerId: data.customerId,
    lines: data.lines.filter((l) => l.qty > 0),
    channel: data.channel,
    status: "new",
  });
  return state;
}

export function restock(input: State, sku: string, qty: number): State {
  const state = structuredClone(input);
  const p = product(state, sku);
  if (p && qty > 0) {
    p.stock += qty;
    if (p.stock > p.reorderPoint) delete state.lowStockAlerted[sku];
  }
  return state;
}

export function markPaid(input: State, invoiceNo: string): State {
  const state = structuredClone(input);
  const inv = state.invoices.find((i) => i.no === invoiceNo);
  if (inv && !inv.paidAt) inv.paidAt = state.now;
  return state;
}

export function savedMinutesOn(state: State, day: string): number {
  return state.saved[day] ?? 0;
}

