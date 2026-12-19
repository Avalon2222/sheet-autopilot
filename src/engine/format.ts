import type { Lang } from "./types.ts";

const TZ = "Asia/Jakarta";

export function rupiah(n: number): string {
  return `Rp ${Math.round(n).toLocaleString("id-ID")}`;
}

/** "Rp 4,2 jt" / "Rp 4.2M" for tight spaces. */
export function rupiahShort(n: number, lang: Lang): string {
  if (Math.abs(n) >= 1_000_000) {
    const v = (n / 1_000_000).toLocaleString(lang === "id" ? "id-ID" : "en-US", { maximumFractionDigits: 1 });
    return lang === "id" ? `Rp ${v} jt` : `Rp ${v}M`;
  }
  if (Math.abs(n) >= 1_000) return `Rp ${Math.round(n / 1000)}${lang === "id" ? " rb" : "k"}`;
  return rupiah(n);
}

const loc = (lang: Lang) => (lang === "id" ? "id-ID" : "en-GB");

export function clock(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(loc(lang), { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(ms).replace(".", ":");
}

export function shortDate(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(loc(lang), { timeZone: TZ, day: "numeric", month: "short" }).format(ms);
}

export function longDate(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(loc(lang), { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(ms);
}

export function dayLabel(ms: number, lang: Lang): string {
  return new Intl.DateTimeFormat(loc(lang), { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(ms);
}

export function dayKeyLabel(day: string, lang: Lang): string {
  return longDate(Date.parse(`${day}T05:00:00Z`), lang);
}

export function plural(n: number, one: string, many: string, lang: Lang): string {
  return `${n.toLocaleString(loc(lang))} ${lang === "en" && n !== 1 ? many : one}`;
}

export function minutesLabel(min: number, lang: Lang): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (lang === "id") return h > 0 ? `${h} jam ${m} mnt` : `${m} mnt`;
  return h > 0 ? `${h}h ${m}m` : `${m} min`;
}
