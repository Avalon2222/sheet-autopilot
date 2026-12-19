"use client";

import { useEffect, useRef } from "react";
import { BUSINESS } from "../engine/messages.ts";
import { longDate, rupiah } from "../engine/format.ts";
import type { Lang, State } from "../engine/types.ts";
import { UI } from "../lib/ui.ts";

export function InvoiceView({ state, invoiceNo, lang, onClose }: { state: State; invoiceNo: string; lang: Lang; onClose: () => void }) {
  const t = UI[lang];
  const inv = state.invoices.find((i) => i.no === invoiceNo);
  const c = state.customers.find((x) => x.id === inv?.customerId);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.classList.add("printing-invoice");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("printing-invoice");
    };
  }, [onClose]);

  if (!inv) return null;
  const paid = Boolean(inv.paidAt);

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`${t.invoiceTitle} ${inv.no}`} onClick={onClose}>
      <div className="modal-card invoice-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-actions no-print">
          <button className="btn btn-primary" onClick={() => window.print()}>
            {t.print}
          </button>
          <button ref={closeRef} className="btn btn-ghost" onClick={onClose}>
            {t.close}
          </button>
        </div>
        <article className="invoice" id="invoice-print">
          <header className="inv-head">
            <div className="inv-brand">
              <span className="inv-mark" aria-hidden>
                KL
              </span>
              <div>
                <strong>{BUSINESS.name}</strong>
                <span>{BUSINESS.address}</span>
                <span>
                  {BUSINESS.phone} · {BUSINESS.email}
                </span>
              </div>
            </div>
            <div className="inv-title">
              <h2>{t.invoiceTitle}</h2>
              <span className="mono">{inv.no}</span>
              <span className={`stamp ${paid ? "stamp-paid" : "stamp-unpaid"}`}>{paid ? t.paid : t.unpaid}</span>
            </div>
          </header>
          <section className="inv-meta">
            <div>
              <small>{t.invoiceTo}</small>
              <strong>{c?.name}</strong>
              <span>{c?.city}</span>
              <span>{c?.email}</span>
            </div>
            <dl>
              <div>
                <dt>{t.invoiceDate}</dt>
                <dd>{longDate(inv.issuedAt, lang)}</dd>
              </div>
              <div>
                <dt>{t.invoiceDue}</dt>
                <dd>{longDate(inv.dueAt, lang)}</dd>
              </div>
              <div>
                <dt>{t.invoiceOrder}</dt>
                <dd className="mono">{inv.orderNo}</dd>
              </div>
            </dl>
          </section>
          <table className="inv-table">
            <thead>
              <tr>
                <th>{t.invoiceItem}</th>
                <th className="num">Qty</th>
                <th className="num">{t.invoicePrice}</th>
                <th className="num">{t.invoiceAmount}</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.sku}>
                  <td>
                    {l.name}
                    <small className="mono"> {l.sku}</small>
                  </td>
                  <td className="num">{l.qty}</td>
                  <td className="num">{rupiah(l.price)}</td>
                  <td className="num">{rupiah(l.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3}>{t.invoiceTotal}</td>
                <td className="num">{rupiah(inv.total)}</td>
              </tr>
            </tfoot>
          </table>
          <footer className="inv-foot">
            <div>
              <small>{t.invoicePay}</small>
              <span>{BUSINESS.bank}</span>
            </div>
            <p>{t.invoiceThanks}</p>
            <p className="inv-auto">{t.invoiceAuto}</p>
          </footer>
        </article>
      </div>
    </div>
  );
}
