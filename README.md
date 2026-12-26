# Ops Autopilot ☕⚙️

**Orders land in Google Sheets. The rest runs itself.**

Demo otomasi bisnis untuk UMKM: setiap order yang dicatat di Google Sheets langsung dibuatkan invoice, stoknya dipotong, pelanggan dapat konfirmasi WhatsApp dan email, owner diberi tahu saat stok menipis, tagihan diingatkan sendiri, dan rekap harian datang pukul 21:00.

**▶ Coba langsung: [opsautopilot.adfastones.com](https://opsautopilot.adfastones.com)**

> **Concept project.** Kopi Lereng Roastery adalah bisnis fiktif dan semua datanya dummy. Otomasinya sendiri sungguhan: engine yang sama berjalan di browser pada demo, dan versi Apps Script-nya siap dipasang di Google Sheets milik klien. Dibuat oleh [ADFA STONES](https://adfastones.com).

![Ops Autopilot: sheet order, mesin otomasi, dan WhatsApp owner berdampingan](docs/screenshot.png)

## 🇬🇧 In English

A working automation demo for small businesses. A fictional coffee roastery logs wholesale orders in Google Sheets; the automation turns each new row into a numbered invoice, updates stock, confirms with the customer on WhatsApp and email, holds orders it cannot fulfil, warns the owner about low stock with a suggested reorder amount, chases payments politely and sends a recap every night at 21:00 WIB. Press **Play the scenario** for a 45-second tour, or add your own orders. The [`apps-script/`](apps-script) folder holds the same logic as a Google Apps Script template that runs inside a real sheet with no server.

## Masalah yang diselesaikan

Roastery kecil yang memasok kafe biasanya mencatat order di Google Sheets, lalu mengerjakan sisanya dengan tangan: mengetik invoice di Word, mengecek stok tiap sore, menagih lewat chat satu per satu, dan merekap angka tiap malam. Pekerjaan ini makan 1–2 jam per hari dan mudah terlewat.

## Apa yang terjadi otomatis

| Kejadian | Otomasi |
| --- | --- |
| Baris order baru di tab **Order** | Validasi pelanggan dan stok → potong stok → invoice bernomor (`INV-YYMM-0001`) → WhatsApp + email PDF ke pelanggan |
| Order melebihi stok | Order **ditahan**, invoice tidak dibuat, owner dapat WhatsApp. Begitu stok ditambah, order diproses sendiri |
| Stok menyentuh batas | Peringatan ke owner, sekali per hari, dengan saran jumlah restock (rata-rata 7 hari × lead time supplier + 1 minggu) |
| Invoice H-1 jatuh tempo / telat | Pengingat sopan ke pelanggan, hanya pada jam kerja 08:00–20:00, telat diingatkan tiap 3 hari |
| Invoice ditandai lunas | Ucapan terima kasih ke pelanggan |
| Pukul 21:00 WIB | Rekap: omzet vs rata-rata 7 hari, terlaris, uang masuk, piutang, telat bayar, stok menipis, dan waktu kerja manual yang dihemat |

## Cara kerja demo

- `src/engine/` berisi engine otomasi dalam TypeScript murni (tanpa React), sehingga mudah dites dan sama persis dengan logika Apps Script.
- Jam simulasi berjalan 1 menit per detik (bisa dijeda atau dipercepat 10×). Trigger **tiap jam** dan **harian 21:00** berjalan sendiri saat jam simulasi melewatinya, sama seperti time-driven trigger di Apps Script.
- Riwayat tiga minggu dibuat deterministik dari seed, jadi setiap pengunjung mulai dari kondisi yang sama. Perubahan disimpan di `localStorage` dan bisa di-reset.
- Invoice bisa dibuka dan dicetak atau disimpan sebagai PDF langsung dari browser.
- Tanpa backend, tanpa tracker, dengan Content Security Policy ketat.

```
src/
  engine/       engine otomasi, seed data, format, teks pesan (ID/EN)
  components/   Sheet, Flow (mesin otomasi), Phone (WhatsApp & email), InvoiceView, OrderForm
  lib/ui.ts     teks antarmuka dua bahasa
apps-script/    template Google Apps Script siap pasang
tests/          tes engine (node:test)
```

## Menjalankan secara lokal

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # tes engine
npm run typecheck
npm run build
```

Butuh Node.js 22 atau lebih baru.

## Dipasang di bisnis sungguhan

Lihat [`apps-script/README.md`](apps-script/README.md). Ringkasnya: tempel `Code.gs` ke Apps Script milik Google Sheets klien, isi beberapa Script Properties (nama bisnis, rekening, nomor WhatsApp owner, token gateway WhatsApp), lalu jalankan `setup()` sekali. Tim tetap bekerja di sheet yang sama seperti biasa.

## Lisensi

Hak cipta dilindungi, bukan open source. Lihat [LICENSE](LICENSE).
