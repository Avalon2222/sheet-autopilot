import { runAutomation } from "./engine.ts";
import { DAY, HOUR, MINUTE, addDays, dayKey, wibTime } from "./time.ts";
import type { Customer, Invoice, Order, Product, State } from "./types.ts";

/** Kopi Lereng Roastery is fictional. Prices are typical for Indonesian specialty roasters in 2026. */
export const PRODUCTS: Product[] = [
  { sku: "GAYO-250", name: "Arabika Gayo", unit: "250 g", price: 115000, stock: 34, reorderPoint: 15, leadDays: 5 },
  { sku: "KINT-250", name: "Arabika Kintamani", unit: "250 g", price: 105000, stock: 21, reorderPoint: 12, leadDays: 4 },
  { sku: "TORA-250", name: "Arabika Toraja Sapan", unit: "250 g", price: 125000, stock: 26, reorderPoint: 10, leadDays: 6 },
  { sku: "BAJA-250", name: "Arabika Flores Bajawa", unit: "250 g", price: 110000, stock: 17, reorderPoint: 8, leadDays: 6 },
  { sku: "HOUSE-1K", name: "House Blend Espresso", unit: "1 kg", price: 265000, stock: 19, reorderPoint: 8, leadDays: 3 },
  { sku: "ROBU-1K", name: "Robusta Temanggung", unit: "1 kg", price: 175000, stock: 9, reorderPoint: 6, leadDays: 3 },
  { sku: "COLD-1L", name: "Cold Brew Concentrate", unit: "1 L", price: 85000, stock: 30, reorderPoint: 10, leadDays: 2 },
  { sku: "DRIP-10", name: "Drip Bag Sampler", unit: "isi 10", price: 75000, stock: 44, reorderPoint: 15, leadDays: 4 },
];

export const CUSTOMERS: Customer[] = [
  { id: "C01", name: "Kafe Senandika", kind: "cafe", city: "Bandung", phone: "0812-5550-0101", email: "order@senandika.example", termsDays: 7 },
  { id: "C02", name: "Rumah Seduh Dago", kind: "cafe", city: "Bandung", phone: "0812-5550-0102", email: "halo@rumahseduh.example", termsDays: 14 },
  { id: "C03", name: "Ruang Tengah Coffee", kind: "cafe", city: "Jakarta", phone: "0812-5550-0103", email: "finance@ruangtengah.example", termsDays: 14 },
  { id: "C04", name: "Kedai Lantai Dua", kind: "cafe", city: "Cimahi", phone: "0812-5550-0104", email: "kedai2@lantaidua.example", termsDays: 7 },
  { id: "C05", name: "Toko Oleh-oleh Mekar", kind: "reseller", city: "Lembang", phone: "0812-5550-0105", email: "mekar@oleholeh.example", termsDays: 7 },
  { id: "C06", name: "PT Arunika Kreatif", kind: "office", city: "Jakarta", phone: "0812-5550-0106", email: "ga@arunika.example", termsDays: 14 },
];

/** Small deterministic PRNG so every visitor starts with the same believable history. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HISTORY_DAYS = 21;

/** What each kind of customer usually buys. */
const BASKETS: Record<Customer["kind"], [string, number, number][]> = {
  cafe: [
    ["HOUSE-1K", 2, 5],
    ["GAYO-250", 2, 6],
    ["KINT-250", 2, 6],
    ["TORA-250", 1, 4],
    ["ROBU-1K", 1, 2],
    ["COLD-1L", 2, 6],
  ],
  reseller: [
    ["DRIP-10", 5, 12],
    ["GAYO-250", 3, 8],
    ["BAJA-250", 2, 6],
    ["KINT-250", 2, 6],
  ],
  office: [
    ["DRIP-10", 4, 10],
    ["HOUSE-1K", 1, 3],
    ["COLD-1L", 3, 8],
  ],
};

export function randomLines(rand: () => number, kind: Customer["kind"]) {
  const pool = [...BASKETS[kind]];
  const count = 1 + Math.floor(rand() * Math.min(3, pool.length));
  const lines = [];
  for (let i = 0; i < count; i++) {
    const [sku, min, max] = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    lines.push({ sku, qty: min + Math.floor(rand() * (max - min + 1)) });
  }
  return lines;
}

/**
 * Three weeks of history ending just before 08:50 WIB on `today`, then one
 * automation run so the morning starts the way a real one would.
 */
export function seedState(today: string, seed = 2612): State {
  const rand = mulberry32(seed);
  const products = structuredClone(PRODUCTS);
  const customers = structuredClone(CUSTOMERS);
  const orders: Order[] = [];
  const invoices: Invoice[] = [];
  let orderSeq = 380;
  let invoiceSeq = 270;
  const recapDone: string[] = [];

  for (let d = HISTORY_DAYS; d >= 1; d--) {
    const day = addDays(today, -d);
    const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
    const count = weekday === 0 ? 1 : 2 + Math.floor(rand() * 3);
    const times = Array.from({ length: count }, () => wibTime(day, 8 + Math.floor(rand() * 11), Math.floor(rand() * 60))).sort((a, b) => a - b);
    for (let n = 0; n < count; n++) {
      const c = customers[Math.floor(rand() * customers.length)];
      const at = times[n];
      const lines = randomLines(rand, c.kind);
      orderSeq += 1;
      invoiceSeq += 1;
      const no = `ORD-${String(orderSeq).padStart(4, "0")}`;
      const issuedAt = at + (3 + Math.floor(rand() * 20)) * MINUTE;
      const invNo = `INV-${dayKey(issuedAt).slice(2, 7).replace("-", "")}-${String(invoiceSeq).padStart(4, "0")}`;
      const invLines = lines.map((l) => {
        const p = products.find((x) => x.sku === l.sku)!;
        return { sku: p.sku, name: `${p.name} ${p.unit}`, qty: l.qty, price: p.price, amount: p.price * l.qty };
      });
      const dueAt = issuedAt + c.termsDays * DAY;
      const ageAfterDue = wibTime(today, 9) - dueAt;
      // Most customers pay a few days before the due date; a couple run late.
      const paysLate = rand() < 0.18;
      const payAt = paysLate ? dueAt + (2 + Math.floor(rand() * 6)) * DAY : issuedAt + Math.floor(rand() * c.termsDays) * DAY + 2 * HOUR;
      const paid = payAt < wibTime(today, 8) && !(ageAfterDue < 0 && rand() < 0.35);
      const reminders: number[] = [];
      if (!paid && ageAfterDue > -20 * HOUR) {
        for (let t = dueAt - 20 * HOUR, k = 0; t < wibTime(today, 8); k += 1, t = dueAt + (1 + 3 * (k - 1)) * DAY + 2 * HOUR) reminders.push(t);
      }
      orders.push({ no, at, customerId: c.id, lines, channel: rand() < 0.6 ? "whatsapp" : rand() < 0.5 ? "form" : "marketplace", status: "done", invoiceNo: invNo });
      invoices.push({
        no: invNo,
        orderNo: no,
        customerId: c.id,
        issuedAt,
        dueAt,
        lines: invLines,
        total: invLines.reduce((s, l) => s + l.amount, 0),
        paidAt: paid ? Math.min(payAt, wibTime(today, 7)) : undefined,
        thanked: paid,
        reminders,
      });
    }
    recapDone.push(day);
  }

  const lastInvoice = invoices.at(-1)!;
  // One invoice falls due tomorrow so the first reminder goes out this morning.
  const dueTomorrow = invoices.find((i) => !i.paidAt && i.dueAt > wibTime(today, 9)) ?? lastInvoice;
  dueTomorrow.paidAt = undefined;
  dueTomorrow.thanked = false;
  dueTomorrow.dueAt = wibTime(addDays(today, 1), 8, 30);
  dueTomorrow.reminders = [];

  let state: State = {
    version: 1,
    now: wibTime(addDays(today, -1), 21),
    products,
    customers,
    orders,
    invoices,
    notifications: [],
    runs: [],
    recapDone: recapDone.filter((d) => d !== addDays(today, -1)),
    lowStockAlerted: {},
    saved: {},
    seq: { order: orderSeq, invoice: invoiceSeq, notif: 0, run: 0 },
  };
  // Last night's recap, so the owner's chat is not empty on arrival.
  state.saved[addDays(today, -1)] = 64;
  state = runAutomation(state, "daily");
  state.runs = [];
  state.now = wibTime(today, 8, 50);
  return state;
}
