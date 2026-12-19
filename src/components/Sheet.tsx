"use client";

import { useEffect, useRef, useState } from "react";
import { suggestReorder } from "../engine/engine.ts";
import { clock, rupiah, shortDate } from "../engine/format.ts";
import type { Lang, State } from "../engine/types.ts";
import { UI } from "../lib/ui.ts";

export type SheetTab = "orders" | "stock" | "invoices" | "customers";

const LETTERS = "ABCDEFGHIJ";
const MAX_ROWS = 40;

interface Props {
  state: State;
  lang: Lang;
  tab: SheetTab;
  onTab: (t: SheetTab) => void;
  onAddOrder: () => void;
  onRestock: (sku: string, qty: number) => void;
  onMarkPaid: (no: string) => void;
  onViewInvoice: (no: string) => void;
  /** Order numbers waiting for the trigger to fire. */
  pending: boolean;
}

export function Sheet({ state, lang, tab, onTab, onAddOrder, onRestock, onMarkPaid, onViewInvoice, pending }: Props) {
  const t = UI[lang];
  const bodyRef = useRef<HTMLDivElement>(null);
  const [restockFor, setRestockFor] = useState<string | null>(null);
  const [restockQty, setRestockQty] = useState(0);

  const orderRows = state.orders.flatMap((o) => o.lines.map((l, i) => ({ o, l, first: i === 0 })));
  const visibleOrders = orderRows.slice(-MAX_ROWS);
  const firstRow = orderRows.length - visibleOrders.length + 2;
  const invoices = state.invoices.slice(-MAX_ROWS);
  const lastKey = tab === "orders" ? orderRows.length + (state.orders.at(-1)?.status ?? "") : tab === "invoices" ? state.invoices.length : 0;

  useEffect(() => {
    const el = bodyRef.current;
    if (el && (tab === "orders" || tab === "invoices")) el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
  }, [tab, lastKey]);

  const name = (id: string) => state.customers.find((c) => c.id === id)?.name ?? id;
  const prod = (sku: string) => state.products.find((p) => p.sku === sku);

  const headers: Record<SheetTab, string[]> = {
    orders: [t.colTime, t.colOrder, t.colCustomer, t.colProduct, t.colQty, t.colChannel, t.colStatus, t.colInvoice],
    stock: [t.colSku, t.colProduct, t.colPrice, t.colStock, t.colReorder, t.colLead, ""],
    invoices: [t.colInvoice, t.colCustomer, t.colTime, t.colTotal, t.colDue, t.colPaid, ""],
    customers: ["ID", t.colCustomer, t.colType, t.colCity, t.colPhone, t.colTerms],
  };
  const botCols: Record<SheetTab, number[]> = { orders: [6, 7], stock: [3], invoices: [0, 3, 4, 5], customers: [] };

  return (
    <section className="panel sheet" aria-label="Google Sheets">
      <div className="sheet-top">
        <div className="sheet-file">
          <span className="sheet-icon" aria-hidden>
            <svg viewBox="0 0 24 24" width="22" height="22">
              <path fill="#188038" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path fill="#8fd1a5" d="M14 2v6h6z" />
              <path fill="#fff" d="M7 11h10v7H7zm1.5 1.5v1.5h3v-1.5zm4.5 0v1.5h3v-1.5zm-4.5 3v1.5h3V15.5zm4.5 0v1.5h3V15.5z" />
            </svg>
          </span>
          <div>
            <strong>{t.sheetFile}</strong>
            <small>
              <span className="legend-bot" aria-hidden /> {t.writtenByBot}
            </small>
          </div>
        </div>
        <button className="btn btn-primary btn-sm" onClick={onAddOrder}>
          + {t.addOrder}
        </button>
      </div>

      <div className="sheet-grid" ref={bodyRef} tabIndex={0} aria-label={t[`tab${tab[0].toUpperCase()}${tab.slice(1)}` as "tabOrders"]}>
        <table>
          <thead>
            <tr className="letters">
              <th className="rownum" />
              {headers[tab].map((_, i) => (
                <th key={i}>{LETTERS[i]}</th>
              ))}
            </tr>
            <tr className="heads">
              <th className="rownum">1</th>
              {headers[tab].map((h, i) => (
                <th key={i} className={botCols[tab].includes(i) ? "bot-head" : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tab === "orders" &&
              visibleOrders.map(({ o, l, first }, i) => {
                const p = prod(l.sku);
                return (
                  <tr key={`${o.no}-${l.sku}-${i}`} className={`${o.status === "new" ? "row-new" : ""} ${first ? "" : "row-cont"}`}>
                    <td className="rownum">{firstRow + i}</td>
                    <td className="mono">
                      {shortDate(o.at, lang)} {clock(o.at, lang)}
                    </td>
                    <td className="mono">{o.no}</td>
                    <td>{name(o.customerId)}</td>
                    <td>{p ? `${p.name} ${p.unit}` : l.sku}</td>
                    <td className="num">{l.qty}</td>
                    <td>{t.channel[o.channel]}</td>
                    <td className="bot">
                      {o.status === "new" ? (
                        <span className="chip chip-new">{pending ? "⏳ " : ""}{t.statusNew}</span>
                      ) : o.status === "held" ? (
                        <span className="chip chip-held">{t.statusHeld}</span>
                      ) : (
                        <span className="chip chip-done">{t.statusDone}</span>
                      )}
                    </td>
                    <td className="bot mono">
                      {o.invoiceNo ? (
                        <button className="link" onClick={() => onViewInvoice(o.invoiceNo!)}>
                          {o.invoiceNo}
                        </button>
                      ) : (
                        ""
                      )}
                    </td>
                  </tr>
                );
              })}

            {tab === "stock" &&
              state.products.map((p, i) => {
                const low = p.stock <= p.reorderPoint;
                return (
                  <tr key={p.sku}>
                    <td className="rownum">{i + 2}</td>
                    <td className="mono">{p.sku}</td>
                    <td>
                      {p.name} <small>{p.unit}</small>
                    </td>
                    <td className="num">{rupiah(p.price)}</td>
                    <td className={`bot num ${low ? "cell-low" : ""}`}>{p.stock}</td>
                    <td className="num">{p.reorderPoint}</td>
                    <td className="num">
                      {p.leadDays} {t.days}
                    </td>
                    <td className="actions">
                      {restockFor === p.sku ? (
                        <form
                          className="inline-form"
                          onSubmit={(e) => {
                            e.preventDefault();
                            onRestock(p.sku, restockQty);
                            setRestockFor(null);
                          }}
                        >
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={restockQty}
                            aria-label={t.restockTitle}
                            onChange={(e) => setRestockQty(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                            autoFocus
                          />
                          <button className="btn btn-primary btn-xs">{t.restockSave}</button>
                          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setRestockFor(null)} aria-label={t.formCancel}>
                            ✕
                          </button>
                        </form>
                      ) : (
                        <button
                          className="btn btn-ghost btn-xs"
                          onClick={() => {
                            setRestockFor(p.sku);
                            setRestockQty(suggestReorder(state, p));
                          }}
                        >
                          {t.restock}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

            {tab === "invoices" &&
              invoices.map((inv, i) => {
                const late = !inv.paidAt && inv.dueAt < state.now;
                return (
                  <tr key={inv.no}>
                    <td className="rownum">{state.invoices.length - invoices.length + i + 2}</td>
                    <td className="bot mono">
                      <button className="link" onClick={() => onViewInvoice(inv.no)}>
                        {inv.no}
                      </button>
                    </td>
                    <td>{name(inv.customerId)}</td>
                    <td className="mono">{shortDate(inv.issuedAt, lang)}</td>
                    <td className="bot num">{rupiah(inv.total)}</td>
                    <td className="bot mono">{shortDate(inv.dueAt, lang)}</td>
                    <td className="bot">
                      {inv.paidAt ? (
                        <span className="chip chip-done">{t.paid}</span>
                      ) : late ? (
                        <span className="chip chip-held">{t.late}</span>
                      ) : (
                        <span className="chip chip-wait">{t.unpaid}</span>
                      )}
                    </td>
                    <td className="actions">
                      {!inv.paidAt && (
                        <button className="btn btn-ghost btn-xs" onClick={() => onMarkPaid(inv.no)}>
                          {t.markPaid}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}

            {tab === "customers" &&
              state.customers.map((c, i) => (
                <tr key={c.id}>
                  <td className="rownum">{i + 2}</td>
                  <td className="mono">{c.id}</td>
                  <td>{c.name}</td>
                  <td>{t.kind[c.kind]}</td>
                  <td>{c.city}</td>
                  <td className="mono">{c.phone}</td>
                  <td className="num">
                    {c.termsDays} {t.days}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="sheet-tabs" role="tablist">
        {(["orders", "stock", "invoices", "customers"] as SheetTab[]).map((k) => {
          const label = { orders: t.tabOrders, stock: t.tabStock, invoices: t.tabInvoices, customers: t.tabCustomers }[k];
          const lowCount = k === "stock" ? state.products.filter((p) => p.stock <= p.reorderPoint).length : 0;
          return (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => onTab(k)}>
              {label}
              {lowCount > 0 && <span className="dot" aria-label={`${lowCount}`} />}
            </button>
          );
        })}
      </div>
    </section>
  );
}
