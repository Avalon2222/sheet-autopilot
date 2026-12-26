import type { Metadata, Viewport } from "next";
import "./globals.css";

const title = "Ops Autopilot · Kopi Lereng (concept project)";
const description =
  "Order masuk ke Google Sheets, sisanya jalan sendiri: invoice, potong stok, konfirmasi WhatsApp, peringatan stok, tagihan, dan rekap harian. Demo otomasi bisnis yang bisa dicoba langsung.";

export const metadata: Metadata = {
  // Demo untuk bisnis fiktif, jadi tidak perlu muncul di mesin pencari.
  robots: { index: false, follow: false },
  metadataBase: new URL("https://opsautopilot.adfastones.com"),
  title,
  description,
  openGraph: { title, description, type: "website", locale: "id_ID" },
  twitter: { card: "summary_large_image", title, description },
};

export const viewport: Viewport = {
  themeColor: "#1f1712",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
