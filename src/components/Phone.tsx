"use client";

import { useEffect, useRef } from "react";
import { clock, dayLabel } from "../engine/format.ts";
import { messageText } from "../engine/messages.ts";
import type { Lang, Notification, State } from "../engine/types.ts";
import { UI } from "../lib/ui.ts";
import { RichText } from "./RichText.tsx";

export type PhoneTab = "owner" | "customers" | "email";

const CHANNEL: Record<PhoneTab, Notification["channel"]> = { owner: "wa-owner", customers: "wa-customer", email: "email" };

interface Props {
  state: State;
  lang: Lang;
  tab: PhoneTab;
  onTab: (t: PhoneTab) => void;
  seen: Record<PhoneTab, number>;
  onViewInvoice: (no: string) => void;
}

export function Phone({ state, lang, tab, onTab, seen, onViewInvoice }: Props) {
  const t = UI[lang];
  const listRef = useRef<HTMLDivElement>(null);
  const items = state.notifications.filter((n) => n.channel === CHANNEL[tab]).slice(-40);
  const lastId = items.at(-1)?.id ?? 0;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
  }, [tab, lastId]);

  const unread = (k: PhoneTab) => state.notifications.filter((n) => n.channel === CHANNEL[k] && n.id > seen[k]).length;
  const head = {
    owner: [t.ownerChat, t.ownerSub],
    customers: [t.custChat, t.custSub],
    email: [t.emailChat, t.emailSub],
  }[tab];
  const name = (id: string) => state.customers.find((c) => c.id === id)?.name ?? id;

  let lastDay = "";
  return (
    <section className="panel phone-wrap" aria-label="WhatsApp & email">
      <div className="phone-tabs" role="tablist">
        {(["owner", "customers", "email"] as PhoneTab[]).map((k) => {
          const n = tab === k ? 0 : unread(k);
          return (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => onTab(k)}>
              {k === "owner" ? t.phoneOwner : k === "customers" ? t.phoneCustomers : t.phoneEmail}
              {n > 0 && <span className="badge">{n > 9 ? "9+" : n}</span>}
            </button>
          );
        })}
      </div>
      <div className={`phone ${tab === "email" ? "phone-email" : ""}`}>
        <div className="phone-notch" aria-hidden />
        <header className="chat-head">
          <span className="avatar" aria-hidden>
            {tab === "email" ? "✉" : "KL"}
          </span>
          <div>
            <strong>{head[0]}</strong>
            <small>{head[1]}</small>
          </div>
        </header>
        <div className="chat" ref={listRef} aria-live="polite">
          {items.length === 0 && <p className="chat-empty">{t.emptyChat}</p>}
          {items.map((n) => {
            const day = dayLabel(n.at, lang);
            const sep = day !== lastDay;
            lastDay = day;
            const text = messageText(state, n, lang);
            return (
              <div key={n.id}>
                {sep && <div className="day-sep">{day}</div>}
                {tab === "email" ? (
                  <article className={`mail ${n.id > seen.email ? "fresh" : ""}`}>
                    <header>
                      <span>
                        {t.to}: <strong>{name(n.to)}</strong>
                      </span>
                      <time className="mono">{clock(n.at, lang)}</time>
                    </header>
                    <p>
                      <RichText text={text.split("\n")[0]} />
                    </p>
                    {n.msg.kind === "invoice-email" && (
                      <button className="attach" onClick={() => onViewInvoice((n.msg as { invoiceNo: string }).invoiceNo)}>
                        📎 {(n.msg as { invoiceNo: string }).invoiceNo}.pdf
                      </button>
                    )}
                  </article>
                ) : (
                  <div className={`bubble ${tab === "customers" ? "out" : "in"} ${n.id > seen[tab] ? "fresh" : ""} kind-${n.msg.kind}`}>
                    {tab === "customers" && <span className="bubble-to">→ {name(n.to)}</span>}
                    <RichText text={text} />
                    <time>
                      {clock(n.at, lang)}
                      {tab === "customers" && <span className="ticks"> ✓✓</span>}
                    </time>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
