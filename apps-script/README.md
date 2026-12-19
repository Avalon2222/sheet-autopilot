# Template Apps Script

Versi "produksi" dari Ops Autopilot. Logikanya sama dengan demo web, tetapi berjalan langsung di Google Sheets milik bisnis, tanpa server dan tanpa biaya hosting.

## Isi folder

| File | Fungsi |
| --- | --- |
| `Code.gs` | Seluruh otomasi: order → invoice PDF, potong stok, order ditahan, peringatan stok, tagihan, rekap 21:00 |
| `appsscript.json` | Zona waktu `Asia/Jakarta` dan izin yang dibutuhkan |
| `sample-data/*.csv` | Contoh isi tab Pelanggan, Stok, dan Order untuk uji coba |

## Cara pasang (±10 menit)

1. Buat Google Sheets baru, lalu buka **Extensions → Apps Script**.
2. Hapus isi `Code.gs` bawaan, tempel isi [`Code.gs`](Code.gs), lalu simpan.
3. Di **Project Settings → Script properties**, isi:

   | Key | Contoh | Wajib |
   | --- | --- | --- |
   | `BUSINESS_NAME` | `Kopi Lereng Roastery` | ya |
   | `BANK_INFO` | `BCA 123-456-7890 a.n. Kopi Lereng` | ya |
   | `OWNER_PHONE` | `081255500100` | disarankan |
   | `OWNER_EMAIL` | email owner | opsional (default: akun yang memasang) |
   | `WA_TOKEN` | token dari gateway WhatsApp | opsional |
   | `PDF_FOLDER_ID` | ID folder Google Drive untuk arsip invoice | opsional |

4. Pilih fungsi `setup` lalu klik **Run**. Google akan meminta izin sekali. Fungsi ini membuat tab Pelanggan, Stok, Order, Invoice, dan Log, lalu memasang tiga trigger:
   - **onChange**: setiap kali sheet berubah,
   - **tiap jam**: cek stok dan tagihan,
   - **harian 21:00 WIB**: rekap ke owner.
5. Impor `sample-data/*.csv` ke tab yang sesuai (File → Import → Replace current sheet) untuk mencoba.

Tanpa `WA_TOKEN`, pesan WhatsApp hanya dicatat di **Executions** (mode dry-run), sedangkan email tetap terkirim. Jadi template ini aman dicoba sebelum gateway WhatsApp aktif.

## Alur kerja tim

- Admin mengisi satu baris per produk di tab **Order**. Beberapa baris dengan nomor order yang sama dihitung sebagai satu order. Kolom Status dan Invoice dibiarkan kosong.
- Otomasi mengisi **Status** (`Diproses` atau `Ditahan`) dan **Invoice**, menambah baris di tab Invoice, dan mengurangi **Stok**.
- Saat pelanggan membayar, admin cukup mengisi kolom **Lunas pada** di tab Invoice. Ucapan terima kasih terkirim pada run berikutnya.
- Barang dari supplier datang: tambah angka di kolom **Stok**. Order yang ditahan akan diproses otomatis.
- Semua run tercatat di tab **Log**.

## Catatan

- WhatsApp dikirim lewat gateway [Fonnte](https://fonnte.com). Untuk WhatsApp Business Platform resmi atau gateway lain, cukup ganti isi fungsi `sendWhatsApp_`.
- Kuota harian Apps Script (email, UrlFetch, waktu eksekusi) cukup untuk puluhan sampai ratusan order per hari. Untuk volume lebih besar, logika yang sama bisa dipindah ke server terjadwal.
