import { clock, dayKeyLabel, longDate, minutesLabel, rupiah, shortDate } from "./format.ts";
import type { Lang, Notification, State } from "./types.ts";

export const BUSINESS = {
  name: "Kopi Lereng Roastery",
  short: "Kopi Lereng",
  city: "Bandung",
  address: "Jl. Lereng Bukit No. 12, Lembang, Bandung Barat",
  phone: "0812-5550-0100",
  email: "halo@kopilereng.example",
  owner: "Raka",
  bank: "BCA 123-456-7890 a.n. Kopi Lereng",
};

function custName(state: State, id: string): string {
  return state.customers.find((c) => c.id === id)?.name ?? id;
}

function prodName(state: State, sku: string): string {
  const p = state.products.find((x) => x.sku === sku);
  return p ? `${p.name} ${p.unit}` : sku;
}

function pct(now: number, before: number): string {
  if (before <= 0) return "";
  const d = Math.round(((now - before) / before) * 100);
  return d === 0 ? "±0%" : `${d > 0 ? "▲" : "▼"} ${Math.abs(d)}%`;
}

/**
 * The text a notification would carry on WhatsApp or email, with WhatsApp's
 * *bold* markup. Kept in one place so the Apps Script template can mirror it.
 */
export function messageText(state: State, n: Notification, lang: Lang): string {
  const m = n.msg;
  const id = lang === "id";
  switch (m.kind) {
    case "order-confirm":
      return id
        ? `Halo ${custName(state, n.to)} 👋\n\nPesanan *${m.orderNo}* sudah kami terima dan sedang disangrai.\n\n🧾 Invoice: *${m.invoiceNo}*\n💰 Total: *${rupiah(m.total)}*\n📅 Jatuh tempo: ${longDate(m.dueAt, lang)}\n\nInvoice PDF sudah dikirim ke email. Terima kasih! ☕\n— ${BUSINESS.name}`
        : `Hi ${custName(state, n.to)} 👋\n\nWe've received order *${m.orderNo}* and it's going into the roaster.\n\n🧾 Invoice: *${m.invoiceNo}*\n💰 Total: *${rupiah(m.total)}*\n📅 Due: ${longDate(m.dueAt, lang)}\n\nThe PDF invoice is in your inbox. Thank you! ☕\n— ${BUSINESS.name}`;
    case "invoice-email": {
      const inv = state.invoices.find((i) => i.no === m.invoiceNo);
      return id
        ? `Subjek: Invoice ${m.invoiceNo} dari ${BUSINESS.name}\n\nYth. ${custName(state, n.to)},\n\nTerlampir invoice ${m.invoiceNo} senilai ${inv ? rupiah(inv.total) : "-"}, jatuh tempo ${inv ? longDate(inv.dueAt, lang) : "-"}.\nPembayaran: ${BUSINESS.bank}.\n\n📎 ${m.invoiceNo}.pdf`
        : `Subject: Invoice ${m.invoiceNo} from ${BUSINESS.name}\n\nDear ${custName(state, n.to)},\n\nAttached is invoice ${m.invoiceNo} for ${inv ? rupiah(inv.total) : "-"}, due ${inv ? longDate(inv.dueAt, lang) : "-"}.\nPayment: ${BUSINESS.bank}.\n\n📎 ${m.invoiceNo}.pdf`;
    }
    case "order-held": {
      const s = m.shortages[0];
      const detail = s
        ? id
          ? `Stok *${prodName(state, s.sku)}* tinggal ${s.have}, diminta ${s.need}.`
          : `*${prodName(state, s.sku)}* has ${s.have} left, the order needs ${s.need}.`
        : id
          ? "Data pelanggan atau produk tidak dikenali."
          : "Unknown customer or product.";
      return id
        ? `⚠️ *Order ditahan: ${m.orderNo}*\n${custName(state, m.customerId)}\n\n${detail}\n\nInvoice belum dibuat. Begitu stok ditambah di sheet, order ini diproses otomatis.`
        : `⚠️ *Order on hold: ${m.orderNo}*\n${custName(state, m.customerId)}\n\n${detail}\n\nNo invoice yet. As soon as stock is topped up in the sheet, this order goes through by itself.`;
    }
    case "order-released":
      return id
        ? `✅ *${m.orderNo}* (${custName(state, m.customerId)}) sudah diproses setelah stok ditambah. Invoice ${m.invoiceNo} terkirim.`
        : `✅ *${m.orderNo}* (${custName(state, m.customerId)}) went through after the restock. Invoice ${m.invoiceNo} sent.`;
    case "low-stock": {
      const days = m.daysLeft === null ? "" : id ? `\nPerkiraan habis dalam ±${m.daysLeft} hari.` : `\nAbout ${m.daysLeft} days left at the current pace.`;
      return id
        ? `📦 *Stok menipis: ${prodName(state, m.sku)}*\nSisa ${m.stock} (batas ${m.reorderPoint}).${days}\n\nSaran restock: *${m.suggest} pcs* (cukup untuk waktu kirim supplier + 1 minggu).`
        : `📦 *Low stock: ${prodName(state, m.sku)}*\n${m.stock} left (alert level ${m.reorderPoint}).${days}\n\nSuggested reorder: *${m.suggest} units* (covers supplier lead time + 1 week).`;
    }
    case "payment-reminder":
      if (m.overdueDays > 0) {
        return id
          ? `Halo ${custName(state, n.to)}, kami ingin mengingatkan invoice *${m.invoiceNo}* senilai *${rupiah(m.total)}* sudah lewat ${m.overdueDays} hari dari jatuh tempo (${shortDate(m.dueAt, lang)}).\n\nPembayaran ke ${BUSINESS.bank}. Abaikan pesan ini jika sudah transfer 🙏`
          : `Hi ${custName(state, n.to)}, a friendly note that invoice *${m.invoiceNo}* for *${rupiah(m.total)}* is ${m.overdueDays} days past its due date (${shortDate(m.dueAt, lang)}).\n\nPayment to ${BUSINESS.bank}. Please ignore this if you've already paid 🙏`;
      }
      return id
        ? `Halo ${custName(state, n.to)} 😊 Pengingat ramah: invoice *${m.invoiceNo}* senilai *${rupiah(m.total)}* jatuh tempo ${longDate(m.dueAt, lang)} pukul ${clock(m.dueAt, lang)}.\n\nPembayaran ke ${BUSINESS.bank}. Terima kasih!`
        : `Hi ${custName(state, n.to)} 😊 Friendly reminder: invoice *${m.invoiceNo}* for *${rupiah(m.total)}* is due ${longDate(m.dueAt, lang)} at ${clock(m.dueAt, lang)}.\n\nPayment to ${BUSINESS.bank}. Thank you!`;
    case "payment-thanks":
      return id
        ? `Pembayaran invoice *${m.invoiceNo}* (${rupiah(m.total)}) sudah kami terima. Terima kasih, ${custName(state, n.to)}! 🙌`
        : `Payment for invoice *${m.invoiceNo}* (${rupiah(m.total)}) received. Thank you, ${custName(state, n.to)}! 🙌`;
    case "daily-recap": {
      const r = m.recap;
      const top = r.top.length ? r.top.map((t, i) => `${i + 1}. ${t.name} × ${t.qty}`).join("\n") : id ? "Belum ada penjualan." : "No sales yet.";
      const low = r.lowStock.length ? r.lowStock.map((p) => `• ${p.name}: ${p.stock}`).join("\n") : id ? "Aman semua ✅" : "All good ✅";
      const change = pct(r.revenue, r.avg7);
      return id
        ? `📊 *Rekap ${dayKeyLabel(r.day, lang)}*\n\n💰 Omzet: *${rupiah(r.revenue)}*${change ? ` (${change} vs rata-rata 7 hari)` : ""}\n🧾 Order: ${r.orders} · Item: ${r.items}${r.held ? ` · Ditahan: ${r.held}` : ""}\n\n🏆 *Terlaris*\n${top}\n\n💵 Masuk hari ini: ${rupiah(r.paidAmount)} (${r.paidCount} invoice)\n📌 Piutang: ${rupiah(r.receivable)}${r.overdueCount ? `\n⏰ Lewat jatuh tempo: ${r.overdueCount} invoice (${rupiah(r.overdueAmount)})` : ""}\n\n📦 *Stok menipis*\n${low}\n\n⏱️ Kerja manual yang dihemat: ${minutesLabel(r.savedMinutes, lang)}`
        : `📊 *Recap for ${dayKeyLabel(r.day, lang)}*\n\n💰 Revenue: *${rupiah(r.revenue)}*${change ? ` (${change} vs 7-day average)` : ""}\n🧾 Orders: ${r.orders} · Items: ${r.items}${r.held ? ` · On hold: ${r.held}` : ""}\n\n🏆 *Best sellers*\n${top}\n\n💵 Paid today: ${rupiah(r.paidAmount)} (${r.paidCount} ${r.paidCount === 1 ? "invoice" : "invoices"})\n📌 Receivables: ${rupiah(r.receivable)}${r.overdueCount ? `\n⏰ Overdue: ${r.overdueCount} ${r.overdueCount === 1 ? "invoice" : "invoices"} (${rupiah(r.overdueAmount)})` : ""}\n\n📦 *Low stock*\n${low}\n\n⏱️ Manual work saved: ${minutesLabel(r.savedMinutes, lang)}`;
    }
  }
}
