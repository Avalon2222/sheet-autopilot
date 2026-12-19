import assert from "node:assert/strict";
import { test } from "node:test";
import { addOrder, advanceTo, buildRecap, markPaid, nextRecapTime, restock, runAutomation } from "../src/engine/engine.ts";
import { seedState } from "../src/engine/seed.ts";
import { DAY, HOUR, dayKey, wibHour, wibTime } from "../src/engine/time.ts";

const TODAY = "2026-12-19";

test("seed starts at 08:50 WIB with history and last night's recap", () => {
  const s = seedState(TODAY);
  assert.equal(dayKey(s.now), TODAY);
  assert.equal(wibHour(s.now), 8);
  assert.ok(s.invoices.length > 30);
  assert.equal(s.notifications.length, 1);
  assert.equal(s.notifications[0].msg.kind, "daily-recap");
  assert.ok(s.invoices.some((i) => !i.paidAt && i.dueAt - s.now < 2 * DAY && i.dueAt > s.now));
});

test("seed is deterministic", () => {
  assert.deepEqual(seedState(TODAY), seedState(TODAY));
});

test("a valid order becomes an invoice, cuts stock and notifies the customer", () => {
  let s = seedState(TODAY);
  const before = s.products.find((p) => p.sku === "HOUSE-1K")!.stock;
  s = addOrder(s, { customerId: "C01", lines: [{ sku: "HOUSE-1K", qty: 3 }], channel: "whatsapp" });
  const order = s.orders.at(-1)!;
  assert.equal(order.status, "new");
  s = runAutomation(s, "sheet-change");
  const done = s.orders.find((o) => o.no === order.no)!;
  assert.equal(done.status, "done");
  const inv = s.invoices.find((i) => i.no === done.invoiceNo)!;
  assert.equal(inv.total, 3 * 265000);
  assert.equal(inv.dueAt - inv.issuedAt, 7 * DAY);
  assert.equal(s.products.find((p) => p.sku === "HOUSE-1K")!.stock, before - 3);
  const kinds = s.notifications.filter((n) => n.at === s.now).map((n) => `${n.channel}:${n.msg.kind}`);
  assert.ok(kinds.includes("wa-customer:order-confirm"));
  assert.ok(kinds.includes("email:invoice-email"));
});

test("invoice numbers continue the sequence", () => {
  let s = seedState(TODAY);
  const last = s.invoices.at(-1)!.no;
  s = runAutomation(addOrder(s, { customerId: "C02", lines: [{ sku: "COLD-1L", qty: 2 }], channel: "form" }), "sheet-change");
  const next = s.invoices.at(-1)!.no;
  assert.equal(Number(next.slice(-4)), Number(last.slice(-4)) + 1);
  assert.match(next, /^INV-2612-\d{4}$/);
});

test("an order larger than stock is held, then released after restock", () => {
  let s = seedState(TODAY);
  const stock = s.products.find((p) => p.sku === "GAYO-250")!.stock;
  s = addOrder(s, { customerId: "C03", lines: [{ sku: "GAYO-250", qty: stock + 5 }], channel: "whatsapp" });
  s = runAutomation(s, "sheet-change");
  const held = s.orders.at(-1)!;
  assert.equal(held.status, "held");
  assert.equal(s.products.find((p) => p.sku === "GAYO-250")!.stock, stock, "stock untouched");
  assert.ok(s.notifications.some((n) => n.msg.kind === "order-held"));
  // A second run does not nag the owner again.
  const count = s.notifications.length;
  s = runAutomation(s, "hourly");
  assert.equal(s.notifications.filter((n) => n.msg.kind === "order-held").length, 1);
  assert.ok(s.notifications.length >= count);

  s = restock(s, "GAYO-250", 40);
  s = runAutomation(s, "sheet-change");
  const released = s.orders.find((o) => o.no === held.no)!;
  assert.equal(released.status, "done");
  assert.ok(s.notifications.some((n) => n.msg.kind === "order-released"));
  assert.equal(s.products.find((p) => p.sku === "GAYO-250")!.stock, stock + 40 - (stock + 5));
});

test("low stock alerts once per day with a reorder suggestion", () => {
  let s = seedState(TODAY);
  const p = s.products.find((x) => x.sku === "KINT-250")!;
  s = addOrder(s, { customerId: "C01", lines: [{ sku: "KINT-250", qty: p.stock - p.reorderPoint + 1 }], channel: "form" });
  s = runAutomation(s, "sheet-change");
  const alerts = s.notifications.filter((n) => n.msg.kind === "low-stock");
  assert.equal(alerts.length, 1);
  const msg = alerts[0].msg;
  assert.ok(msg.kind === "low-stock" && msg.suggest > 0);
  s = runAutomation(s, "hourly");
  assert.equal(s.notifications.filter((n) => n.msg.kind === "low-stock").length, 1);
});

test("reminders go out during working hours only, once per window", () => {
  let s = seedState(TODAY);
  s = advanceTo(s, wibTime(TODAY, 9, 5));
  const reminders = s.notifications.filter((n) => n.msg.kind === "payment-reminder");
  assert.ok(reminders.length >= 1);
  s = advanceTo(s, wibTime(TODAY, 23));
  const today = s.notifications.filter((x) => x.msg.kind === "payment-reminder");
  for (const r of today) assert.ok(wibHour(r.at) >= 8 && wibHour(r.at) < 20);
  const perInvoice = new Map<string, number>();
  for (const r of today) if (r.msg.kind === "payment-reminder") perInvoice.set(r.msg.invoiceNo, (perInvoice.get(r.msg.invoiceNo) ?? 0) + 1);
  for (const [no, count] of perInvoice) assert.equal(count, 1, `${no} chased once today`);
});

test("payment marked in the sheet gets a thank-you and leaves receivables", () => {
  let s = seedState(TODAY);
  const unpaid = s.invoices.find((i) => !i.paidAt)!;
  const before = buildRecap(s, TODAY).receivable;
  s = runAutomation(markPaid(s, unpaid.no), "sheet-change");
  assert.ok(s.notifications.some((n) => n.msg.kind === "payment-thanks"));
  assert.equal(buildRecap(s, TODAY).receivable, before - unpaid.total);
});

test("advancing to 21:00 sends exactly one recap with today's numbers", () => {
  let s = seedState(TODAY);
  s = runAutomation(addOrder(s, { customerId: "C06", lines: [{ sku: "DRIP-10", qty: 4 }], channel: "form" }), "sheet-change");
  s = advanceTo(s, nextRecapTime(s.now));
  assert.equal(wibHour(s.now), 21);
  const recaps = s.notifications.filter((n) => n.msg.kind === "daily-recap");
  assert.equal(recaps.length, 2, "yesterday's from the seed + today's");
  const recap = recaps.at(-1)!.msg;
  assert.ok(recap.kind === "daily-recap");
  assert.equal(recap.recap.day, TODAY);
  assert.equal(recap.recap.revenue, 4 * 75000);
  assert.equal(recap.recap.orders, 1);
  s = advanceTo(s, s.now + 2 * HOUR);
  assert.equal(s.notifications.filter((n) => n.msg.kind === "daily-recap").length, 2);
});

test("runs never mutate their input", () => {
  const s = seedState(TODAY);
  const copy = structuredClone(s);
  runAutomation(addOrder(s, { customerId: "C01", lines: [{ sku: "GAYO-250", qty: 1 }], channel: "form" }), "manual");
  assert.deepEqual(s, copy);
});
