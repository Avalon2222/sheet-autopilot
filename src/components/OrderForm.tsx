"use client";

import { useEffect, useRef, useState } from "react";
import type { NewOrder } from "../engine/engine.ts";
import { rupiah } from "../engine/format.ts";
import { randomLines } from "../engine/seed.ts";
import type { Channel, Lang, State } from "../engine/types.ts";
import { UI } from "../lib/ui.ts";

export function OrderForm({ state, lang, onSave, onClose }: { state: State; lang: Lang; onSave: (o: NewOrder) => void; onClose: () => void }) {
  const t = UI[lang];
  const [customerId, setCustomerId] = useState(state.customers[0].id);
  const [channel, setChannel] = useState<Channel>("whatsapp");
  const [lines, setLines] = useState([{ sku: state.products[0].sku, qty: 2 }]);
  const firstRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const total = lines.reduce((s, l) => s + (state.products.find((p) => p.sku === l.sku)?.price ?? 0) * l.qty, 0);

  const randomFill = () => {
    const c = state.customers[Math.floor(Math.random() * state.customers.length)];
    setCustomerId(c.id);
    setChannel((["whatsapp", "form", "marketplace"] as Channel[])[Math.floor(Math.random() * 3)]);
    setLines(randomLines(Math.random, c.kind));
  };

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={t.formTitle} onClick={onClose}>
      <form
        className="modal-card order-form"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ customerId, channel, lines: lines.filter((l) => l.qty > 0) });
        }}
      >
        <header>
          <h2>{t.formTitle}</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={randomFill}>
            🎲 {t.formRandom}
          </button>
        </header>
        <div className="form-row">
          <label>
            {t.formCustomer}
            <select ref={firstRef} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              {state.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.city}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t.formChannel}
            <select value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
              {(["whatsapp", "form", "marketplace"] as Channel[]).map((c) => (
                <option key={c} value={c}>
                  {t.channel[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset>
          <legend>{t.formLines}</legend>
          {lines.map((line, i) => {
            const p = state.products.find((x) => x.sku === line.sku);
            return (
              <div className="line" key={i}>
                <select
                  aria-label={t.colProduct}
                  value={line.sku}
                  onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, sku: e.target.value } : l)))}
                >
                  {state.products.map((x) => (
                    <option key={x.sku} value={x.sku}>
                      {x.name} {x.unit} · {rupiah(x.price)}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={200}
                  aria-label={t.colQty}
                  value={line.qty}
                  onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, qty: Math.max(1, Math.min(200, Number(e.target.value) || 1)) } : l)))}
                />
                <small className={p && line.qty > p.stock ? "warn" : "muted"}>
                  {p?.stock ?? 0} {t.formStockHint}
                </small>
                {lines.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-xs" aria-label="✕" onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                    ✕
                  </button>
                )}
              </div>
            );
          })}
          {lines.length < 4 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setLines([...lines, { sku: state.products.find((p) => !lines.some((l) => l.sku === p.sku))?.sku ?? state.products[0].sku, qty: 1 }])}
            >
              {t.formAddLine}
            </button>
          )}
        </fieldset>
        <footer>
          <strong>{rupiah(total)}</strong>
          <div>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t.formCancel}
            </button>
            <button className="btn btn-primary">{t.formSave}</button>
          </div>
        </footer>
      </form>
    </div>
  );
}
