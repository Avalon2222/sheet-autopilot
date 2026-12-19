/**
 * Ops Autopilot untuk Google Sheets.
 *
 * Logika yang sama dengan demo web, tetapi berjalan di Google Sheets milik bisnis:
 * - order baru di tab "Order" langsung dibuatkan invoice PDF, stok dipotong,
 *   dan pelanggan menerima konfirmasi lewat WhatsApp + email;
 * - order yang melebihi stok ditahan dan owner diberi tahu;
 * - stok yang menyentuh batas memicu peringatan dengan saran jumlah restock;
 * - invoice yang hampir jatuh tempo atau telat diingatkan otomatis;
 * - pukul 21:00 WIB owner menerima rekap harian.
 *
 * Cara pasang ada di apps-script/README.md. Jalankan setup() satu kali.
 */

const TABS = {
  customers: { name: "Pelanggan", head: ["ID", "Nama", "Jenis", "Kota", "WhatsApp", "Email", "Termin (hari)"] },
  stock: { name: "Stok", head: ["SKU", "Produk", "Ukuran", "Harga", "Stok", "Batas", "Lead time (hari)"] },
  orders: { name: "Order", head: ["Waktu", "No. order", "ID pelanggan", "SKU", "Qty", "Sumber", "Status", "Invoice"] },
  invoices: {
    name: "Invoice",
    head: ["No. invoice", "No. order", "ID pelanggan", "Tanggal", "Total", "Jatuh tempo", "Lunas pada", "Pengingat terakhir", "PDF"],
  },
  log: { name: "Log", head: ["Waktu", "Trigger", "Langkah"] },
};

const DAY_MS = 24 * 60 * 60 * 1000;
const RECAP_HOUR = 21;
const REMINDER_HOURS = { from: 8, to: 20 };
const TZ = "Asia/Jakarta";

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

/** Membuat tab yang belum ada dan memasang tiga trigger. Jalankan sekali dari editor. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  Object.values(TABS).forEach((tab) => {
    const sheet = ss.getSheetByName(tab.name) || ss.insertSheet(tab.name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(tab.head);
      sheet.getRange(1, 1, 1, tab.head.length).setFontWeight("bold");
      sheet.setFrozenRows(1);
    }
  });

  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("onSheetChange").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("hourlyRun").timeBased().everyHours(1).create();
  ScriptApp.newTrigger("dailyRun").timeBased().atHour(RECAP_HOUR).everyDays(1).inTimezone(TZ).create();
}

/* ------------------------------------------------------------------ */
/* Trigger entry points                                                */
/* ------------------------------------------------------------------ */

function onSheetChange() {
  run_("sheet-change");
}

function hourlyRun() {
  run_("hourly");
}

function dailyRun() {
  run_("daily");
}

function run_(trigger) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return; // run lain masih berjalan
  const steps = [];
  try {
    const db = load_();
    processOrders_(db, steps);
    checkStock_(db, steps);
    followUpPayments_(db, steps);
    if (trigger === "daily") dailyRecap_(db, steps);
  } catch (err) {
    steps.push("ERROR: " + err.message);
    notifyOwner_("⚠️ Ops Autopilot gagal berjalan: " + err.message);
  } finally {
    if (steps.length) sheet_(TABS.log).appendRow([new Date(), trigger, steps.join("\n")]);
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ */
/* Data access                                                         */
/* ------------------------------------------------------------------ */

function sheet_(tab) {
  return SpreadsheetApp.getActive().getSheetByName(tab.name);
}

function rows_(tab) {
  const sheet = sheet_(tab);
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet
    .getRange(2, 1, last - 1, tab.head.length)
    .getValues()
    .map((values, i) => ({ row: i + 2, values }));
}

function load_() {
  const customers = {};
  rows_(TABS.customers).forEach(({ values: v }) => {
    if (v[0]) customers[v[0]] = { id: v[0], name: v[1], phone: String(v[4]), email: v[5], terms: Number(v[6]) || 7 };
  });
  const products = {};
  rows_(TABS.stock).forEach(({ row, values: v }) => {
    if (v[0]) products[v[0]] = { row, sku: v[0], name: v[1] + " " + v[2], price: Number(v[3]), stock: Number(v[4]), reorder: Number(v[5]), lead: Number(v[6]) || 3 };
  });
  return { customers, products, config: config_() };
}

function config_() {
  const p = PropertiesService.getScriptProperties();
  return {
    business: p.getProperty("BUSINESS_NAME") || "Toko Saya",
    bank: p.getProperty("BANK_INFO") || "",
    ownerPhone: p.getProperty("OWNER_PHONE") || "",
    ownerEmail: p.getProperty("OWNER_EMAIL") || Session.getEffectiveUser().getEmail(),
    waToken: p.getProperty("WA_TOKEN") || "",
    pdfFolder: p.getProperty("PDF_FOLDER_ID") || "",
  };
}

function rupiah_(n) {
  return "Rp " + Math.round(n).toLocaleString("id-ID");
}

function fmt_(date, pattern) {
  return Utilities.formatDate(date, TZ, pattern || "d MMM yyyy");
}

/* ------------------------------------------------------------------ */
/* 1. Order baru -> invoice                                            */
/* ------------------------------------------------------------------ */

function processOrders_(db, steps) {
  const orderSheet = sheet_(TABS.orders);
  const groups = {};
  rows_(TABS.orders).forEach((r) => {
    const status = String(r.values[6]).trim();
    if (!r.values[1] || (status && status !== "Baru" && status !== "Ditahan")) return;
    (groups[r.values[1]] = groups[r.values[1]] || []).push(r);
  });

  Object.keys(groups).forEach((orderNo) => {
    const lines = groups[orderNo];
    const wasHeld = String(lines[0].values[6]) === "Ditahan";
    const customer = db.customers[lines[0].values[2]];
    const need = {};
    lines.forEach((l) => (need[l.values[3]] = (need[l.values[3]] || 0) + Number(l.values[4])));
    const shortage = Object.keys(need).find((sku) => !db.products[sku] || db.products[sku].stock < need[sku]);

    if (!customer || shortage) {
      if (!wasHeld) {
        lines.forEach((l) => orderSheet.getRange(l.row, 7).setValue("Ditahan"));
        const p = db.products[shortage];
        const detail = !customer ? "ID pelanggan tidak dikenal." : p ? `Stok *${p.name}* tinggal ${p.stock}, diminta ${need[shortage]}.` : `SKU ${shortage} tidak ada di tab Stok.`;
        notifyOwner_(`⚠️ *Order ditahan: ${orderNo}*\n${customer ? customer.name : "?"}\n\n${detail}\n\nBegitu data diperbaiki atau stok ditambah, order ini diproses otomatis.`);
        steps.push(`${orderNo} ditahan`);
      }
      return;
    }

    const now = new Date();
    const items = lines.map((l) => {
      const p = db.products[l.values[3]];
      const qty = Number(l.values[4]);
      p.stock -= qty;
      sheet_(TABS.stock).getRange(p.row, 5).setValue(p.stock);
      return { sku: p.sku, name: p.name, qty, price: p.price, amount: p.price * qty };
    });
    const total = items.reduce((s, i) => s + i.amount, 0);
    const due = new Date(now.getTime() + customer.terms * DAY_MS);
    const invoiceNo = nextInvoiceNo_(now);
    const pdf = invoicePdf_(db, { no: invoiceNo, orderNo, customer, items, total, date: now, due });

    sheet_(TABS.invoices).appendRow([invoiceNo, orderNo, customer.id, now, total, due, "", "", pdf.getUrl()]);
    lines.forEach((l) => orderSheet.getRange(l.row, 7, 1, 2).setValues([["Diproses", invoiceNo]]));

    if (customer.email) {
      MailApp.sendEmail({
        to: customer.email,
        subject: `Invoice ${invoiceNo} dari ${db.config.business}`,
        body: `Yth. ${customer.name},\n\nTerlampir invoice ${invoiceNo} senilai ${rupiah_(total)}, jatuh tempo ${fmt_(due)}.\n${db.config.bank ? "Pembayaran: " + db.config.bank + "\n" : ""}\nTerima kasih.\n${db.config.business}`,
        attachments: [pdf.getBlob()],
      });
    }
    sendWhatsApp_(
      customer.phone,
      `Halo ${customer.name} 👋\n\nPesanan *${orderNo}* sudah kami terima.\n\n🧾 Invoice: *${invoiceNo}*\n💰 Total: *${rupiah_(total)}*\n📅 Jatuh tempo: ${fmt_(due)}\n\nInvoice PDF sudah dikirim ke email. Terima kasih!\n— ${db.config.business}`,
    );
    if (wasHeld) notifyOwner_(`✅ *${orderNo}* (${customer.name}) sudah diproses setelah stok ditambah. Invoice ${invoiceNo} terkirim.`);
    steps.push(`${orderNo} -> ${invoiceNo} (${rupiah_(total)})`);
  });
}

function nextInvoiceNo_(date) {
  const props = PropertiesService.getScriptProperties();
  const n = Number(props.getProperty("INVOICE_SEQ") || 0) + 1;
  props.setProperty("INVOICE_SEQ", String(n));
  return "INV-" + fmt_(date, "yyMM") + "-" + ("000" + n).slice(-4);
}

/** Invoice dibuat dari HTML lalu dikonversi ke PDF oleh Google, tanpa layanan pihak ketiga. */
function invoicePdf_(db, inv) {
  const rows = inv.items
    .map((i) => `<tr><td>${i.name}</td><td align="right">${i.qty}</td><td align="right">${rupiah_(i.price)}</td><td align="right">${rupiah_(i.amount)}</td></tr>`)
    .join("");
  const html = `<html><body style="font-family:Arial;font-size:12px;color:#222">
    <h2 style="margin:0">${db.config.business}</h2>
    <h1 style="letter-spacing:4px;color:#6b4226">INVOICE</h1>
    <p><b>${inv.no}</b> · Order ${inv.orderNo}<br>Tanggal ${fmt_(inv.date)} · Jatuh tempo ${fmt_(inv.due)}</p>
    <p>Ditagihkan kepada:<br><b>${inv.customer.name}</b></p>
    <table width="100%" cellpadding="6" style="border-collapse:collapse">
      <tr style="background:#f7f2eb"><th align="left">Produk</th><th align="right">Qty</th><th align="right">Harga</th><th align="right">Jumlah</th></tr>
      ${rows}
      <tr><td colspan="3" align="right"><b>Total</b></td><td align="right"><b>${rupiah_(inv.total)}</b></td></tr>
    </table>
    <p>${db.config.bank ? "Pembayaran: " + db.config.bank : ""}</p>
  </body></html>`;
  const blob = Utilities.newBlob(html, "text/html", inv.no + ".html").getAs("application/pdf").setName(inv.no + ".pdf");
  const folder = db.config.pdfFolder ? DriveApp.getFolderById(db.config.pdfFolder) : DriveApp.getRootFolder();
  return folder.createFile(blob);
}

/* ------------------------------------------------------------------ */
/* 2. Stok menipis                                                     */
/* ------------------------------------------------------------------ */

function checkStock_(db, steps) {
  const props = PropertiesService.getScriptProperties();
  const today = fmt_(new Date(), "yyyy-MM-dd");
  const sold = soldLast7Days_();
  Object.values(db.products).forEach((p) => {
    if (p.stock > p.reorder || props.getProperty("LOW_" + p.sku) === today) return;
    const avg = (sold[p.sku] || 0) / 7;
    const suggest = Math.max(Math.ceil(avg * (p.lead + 7)) + p.reorder - p.stock, p.reorder);
    const days = avg > 0 ? `\nPerkiraan habis dalam ±${Math.floor(p.stock / avg)} hari.` : "";
    notifyOwner_(`📦 *Stok menipis: ${p.name}*\nSisa ${p.stock} (batas ${p.reorder}).${days}\n\nSaran restock: *${suggest} pcs*.`);
    props.setProperty("LOW_" + p.sku, today);
    steps.push(`stok ${p.sku} menipis (${p.stock})`);
  });
}

function soldLast7Days_() {
  const since = Date.now() - 7 * DAY_MS;
  const sold = {};
  rows_(TABS.orders).forEach(({ values: v }) => {
    if (v[6] === "Diproses" && new Date(v[0]).getTime() >= since) sold[v[3]] = (sold[v[3]] || 0) + Number(v[4]);
  });
  return sold;
}

/* ------------------------------------------------------------------ */
/* 3. Tagihan                                                          */
/* ------------------------------------------------------------------ */

function followUpPayments_(db, steps) {
  const props = PropertiesService.getScriptProperties();
  const now = new Date();
  const hour = Number(fmt_(now, "H"));
  const sheet = sheet_(TABS.invoices);

  rows_(TABS.invoices).forEach(({ row, values: v }) => {
    const [no, , customerId, , total, due, paidAt, lastReminder] = v;
    const customer = db.customers[customerId];
    if (!no || !customer) return;

    if (paidAt) {
      if (props.getProperty("THANKED_" + no)) return;
      sendWhatsApp_(customer.phone, `Pembayaran invoice *${no}* (${rupiah_(total)}) sudah kami terima. Terima kasih, ${customer.name}! 🙌`);
      props.setProperty("THANKED_" + no, "1");
      steps.push(`terima kasih ${no}`);
      return;
    }
    if (hour < REMINDER_HOURS.from || hour >= REMINDER_HOURS.to) return;

    const untilDue = new Date(due).getTime() - now.getTime();
    const last = lastReminder ? new Date(lastReminder).getTime() : null;
    const dueSoon = untilDue > 0 && untilDue <= DAY_MS && last === null;
    const overdue = untilDue <= -DAY_MS && (last === null || last < new Date(due).getTime() || now.getTime() - last >= 3 * DAY_MS);
    if (!dueSoon && !overdue) return;

    const late = Math.floor(-untilDue / DAY_MS);
    const text = overdue
      ? `Halo ${customer.name}, kami ingin mengingatkan invoice *${no}* senilai *${rupiah_(total)}* sudah lewat ${late} hari dari jatuh tempo.\n\n${db.config.bank ? "Pembayaran ke " + db.config.bank + ". " : ""}Abaikan pesan ini jika sudah transfer 🙏`
      : `Halo ${customer.name} 😊 Pengingat ramah: invoice *${no}* senilai *${rupiah_(total)}* jatuh tempo ${fmt_(new Date(due), "d MMM yyyy HH:mm")}.\n\n${db.config.bank ? "Pembayaran ke " + db.config.bank + ". " : ""}Terima kasih!`;
    sendWhatsApp_(customer.phone, text);
    sheet.getRange(row, 8).setValue(now);
    steps.push(`pengingat ${no}`);
  });
}

/* ------------------------------------------------------------------ */
/* 4. Rekap 21:00                                                      */
/* ------------------------------------------------------------------ */

function dailyRecap_(db, steps) {
  const today = fmt_(new Date(), "yyyy-MM-dd");
  const isToday = (d) => d && fmt_(new Date(d), "yyyy-MM-dd") === today;
  const invoices = rows_(TABS.invoices).map((r) => r.values);
  const issued = invoices.filter((v) => isToday(v[3]));
  const revenue = issued.reduce((s, v) => s + Number(v[4]), 0);
  const paid = invoices.filter((v) => isToday(v[6]));
  const unpaid = invoices.filter((v) => !v[6]);
  const overdue = unpaid.filter((v) => new Date(v[5]).getTime() < Date.now());

  const qty = {};
  rows_(TABS.orders).forEach(({ values: v }) => {
    if (isToday(v[0]) && v[6] === "Diproses") qty[v[3]] = (qty[v[3]] || 0) + Number(v[4]);
  });
  const top = Object.keys(qty)
    .sort((a, b) => qty[b] - qty[a])
    .slice(0, 3)
    .map((sku, i) => `${i + 1}. ${db.products[sku] ? db.products[sku].name : sku} × ${qty[sku]}`);
  const low = Object.values(db.products)
    .filter((p) => p.stock <= p.reorder)
    .map((p) => `• ${p.name}: ${p.stock}`);

  const text = [
    `📊 *Rekap ${fmt_(new Date(), "EEEE, d MMMM yyyy")}*`,
    "",
    `💰 Omzet: *${rupiah_(revenue)}*`,
    `🧾 Invoice: ${issued.length}`,
    "",
    "🏆 *Terlaris*",
    top.length ? top.join("\n") : "Belum ada penjualan.",
    "",
    `💵 Masuk hari ini: ${rupiah_(paid.reduce((s, v) => s + Number(v[4]), 0))} (${paid.length} invoice)`,
    `📌 Piutang: ${rupiah_(unpaid.reduce((s, v) => s + Number(v[4]), 0))}`,
    overdue.length ? `⏰ Lewat jatuh tempo: ${overdue.length} invoice` : "",
    "",
    "📦 *Stok menipis*",
    low.length ? low.join("\n") : "Aman semua ✅",
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");

  notifyOwner_(text);
  if (db.config.ownerEmail) MailApp.sendEmail(db.config.ownerEmail, `Rekap harian ${today}`, text.replace(/\*/g, ""));
  steps.push(`rekap ${today}: ${rupiah_(revenue)}`);
}

/* ------------------------------------------------------------------ */
/* Pengiriman pesan                                                    */
/* ------------------------------------------------------------------ */

function notifyOwner_(text) {
  const cfg = config_();
  if (cfg.ownerPhone) sendWhatsApp_(cfg.ownerPhone, text);
  else if (cfg.ownerEmail) MailApp.sendEmail(cfg.ownerEmail, "Ops Autopilot", text.replace(/\*/g, ""));
}

/**
 * Mengirim WhatsApp lewat gateway Fonnte (https://fonnte.com). Tanpa WA_TOKEN,
 * pesan hanya dicatat di log eksekusi sehingga aman untuk uji coba.
 * Gateway lain cukup mengganti isi fungsi ini.
 */
function sendWhatsApp_(phone, text) {
  const token = config_().waToken;
  const target = String(phone).replace(/[^0-9]/g, "").replace(/^0/, "62");
  if (!token || !target) {
    console.log("[WA dry-run] " + target + "\n" + text);
    return;
  }
  UrlFetchApp.fetch("https://api.fonnte.com/send", {
    method: "post",
    headers: { Authorization: token },
    payload: { target, message: text },
    muteHttpExceptions: true,
  });
}
