"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { addOrder, advanceTo, buildRecap, markPaid, nextRecapTime, restock, runAutomation, type NewOrder } from "../engine/engine.ts";
import { clock, longDate, minutesLabel, rupiahShort } from "../engine/format.ts";
import { seedState } from "../engine/seed.ts";
import { MINUTE, dayKey } from "../engine/time.ts";
import type { Lang, State } from "../engine/types.ts";
import { UI } from "../lib/ui.ts";
import { Flow } from "./Flow.tsx";
import { InvoiceView } from "./InvoiceView.tsx";
import { OrderForm } from "./OrderForm.tsx";
import { Phone, type PhoneTab } from "./Phone.tsx";
import { Sheet, type SheetTab } from "./Sheet.tsx";

const STORE = "sheet-autopilot:v1";
const LANG_STORE = "sheet-autopilot:lang";
/** Delay between a sheet edit and the trigger firing, like Apps Script's onChange. */
const TRIGGER_DELAY = 1400;
const SPEEDS = [0, 1, 10] as const;
const SCENARIO_GAP = 6200;

const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function freshState(): State {
  return seedState(dayKey(Date.now()));
}

function loadState(): State {
  try {
    const raw = window.localStorage.getItem(STORE);
    if (raw) {
      const s = JSON.parse(raw) as State;
      // Saved demos older than two days start over so the dates stay believable.
      if (s.version === 1 && Date.now() - s.now < 2 * 24 * 60 * MINUTE) return s;
    }
  } catch {
    /* storage blocked or corrupt: start fresh */
  }
  return freshState();
}

export function Demo() {
  const [state, setState] = useState<State | null>(null);
  const [lang, setLang] = useState<Lang>("id");
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [sheetTab, setSheetTab] = useState<SheetTab>("orders");
  const [phoneTab, setPhoneTab] = useState<PhoneTab>("owner");
  const [seen, setSeen] = useState<Record<PhoneTab, number>>({ owner: 0, customers: 0, email: 0 });
  const [formOpen, setFormOpen] = useState(false);
  const [invoice, setInvoice] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [scenario, setScenario] = useState<{ step: number; total: number } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const stateRef = useRef<State | null>(null);
  const triggerRef = useRef<number | undefined>(undefined);
  const scenarioRef = useRef(0);

  stateRef.current = state;
  const t = UI[lang];

  // Load after mount: the demo's "today" is the visitor's today.
  useEffect(() => {
    const s = loadState();
    setState(s);
    const last = s.notifications.at(-1)?.id ?? 0;
    setSeen({ owner: last, customers: last, email: last });
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("lang");
    const saved = window.localStorage.getItem(LANG_STORE);
    const l = fromUrl === "en" || fromUrl === "id" ? fromUrl : saved === "en" ? "en" : "id";
    setLang(l);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Save, at most every couple of seconds.
  useEffect(() => {
    if (!state) return;
    const id = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORE, JSON.stringify(state));
      } catch {
        /* storage full or blocked */
      }
    }, 1500);
    return () => window.clearTimeout(id);
  }, [state]);

  // The clock. One real second = `speed` simulated minutes.
  useEffect(() => {
    if (!speed) return;
    const id = window.setInterval(() => {
      setState((s) => (s ? advanceTo(s, s.now + speed * MINUTE) : s));
    }, 1000);
    return () => window.clearInterval(id);
  }, [speed]);

  // Mark the open chat as read a moment after new messages land.
  const latestInTab = state?.notifications.filter((n) => n.channel === { owner: "wa-owner", customers: "wa-customer", email: "email" }[phoneTab]).at(-1)?.id ?? 0;
  useEffect(() => {
    const id = window.setTimeout(() => setSeen((s) => (s[phoneTab] >= latestInTab ? s : { ...s, [phoneTab]: latestInTab })), 2500);
    return () => window.clearTimeout(id);
  }, [phoneTab, latestInTab]);

  const fireTrigger = useCallback(() => {
    window.clearTimeout(triggerRef.current);
    setPending(true);
    triggerRef.current = window.setTimeout(() => {
      setPending(false);
      setState((s) => (s ? runAutomation(s, "sheet-change") : s));
    }, TRIGGER_DELAY);
  }, []);

  const saveOrder = useCallback(
    (o: NewOrder) => {
      setState((s) => (s ? addOrder(s, o) : s));
      setSheetTab("orders");
      setFormOpen(false);
      fireTrigger();
    },
    [fireTrigger],
  );

  const doRestock = useCallback(
    (sku: string, qty: number) => {
      setState((s) => (s ? restock(s, sku, qty) : s));
      fireTrigger();
    },
    [fireTrigger],
  );

  const doMarkPaid = useCallback(
    (no: string) => {
      setState((s) => (s ? markPaid(s, no) : s));
      fireTrigger();
    },
    [fireTrigger],
  );

  const skipToRecap = useCallback(() => {
    setState((s) => (s ? advanceTo(s, nextRecapTime(s.now)) : s));
    setPhoneTab("owner");
  }, []);

  const reset = useCallback(() => {
    scenarioRef.current += 1;
    setScenario(null);
    window.clearTimeout(triggerRef.current);
    setPending(false);
    const s = freshState();
    setState(s);
    const last = s.notifications.at(-1)?.id ?? 0;
    setSeen({ owner: last, customers: last, email: last });
    setSheetTab("orders");
    setPhoneTab("owner");
    setToast(t.resetConfirm);
    window.setTimeout(() => setToast(null), 2500);
  }, [t.resetConfirm]);

  const changeLang = (l: Lang) => {
    setLang(l);
    try {
      window.localStorage.setItem(LANG_STORE, l);
    } catch {
      /* ignore */
    }
  };

  const playScenario = useCallback(async () => {
    const run = ++scenarioRef.current;
    const alive = () => scenarioRef.current === run;
    const total = UI.id.scenario.length;
    const cur = () => stateRef.current!;
    const qtyOf = (sku: string) => cur().products.find((p) => p.sku === sku)!;
    const steps: (() => void)[] = [
      () => {
        setPhoneTab("customers");
        saveOrder({ customerId: "C01", channel: "whatsapp", lines: [{ sku: "HOUSE-1K", qty: 2 }, { sku: "COLD-1L", qty: 4 }] });
      },
      () => setPhoneTab("email"),
      () => {
        setPhoneTab("owner");
        const p = qtyOf("KINT-250");
        saveOrder({ customerId: "C02", channel: "form", lines: [{ sku: "KINT-250", qty: Math.max(3, p.stock - p.reorderPoint + 1) }] });
      },
      () => {
        const p = qtyOf("GAYO-250");
        saveOrder({ customerId: "C03", channel: "whatsapp", lines: [{ sku: "GAYO-250", qty: p.stock + 6 }] });
      },
      () => {
        setSheetTab("stock");
        doRestock("GAYO-250", 48);
      },
      () => {
        setSheetTab("invoices");
        setPhoneTab("customers");
        const unpaid = cur().invoices.find((i) => !i.paidAt);
        if (unpaid) doMarkPaid(unpaid.no);
      },
      () => {
        setPhoneTab("owner");
        skipToRecap();
      },
    ];
    for (let i = 0; i < steps.length; i++) {
      if (!alive()) return;
      setScenario({ step: i, total });
      steps[i]();
      await sleep(SCENARIO_GAP);
    }
    if (alive()) setScenario(null);
  }, [saveOrder, doRestock, doMarkPaid, skipToRecap]);

  const stopScenario = () => {
    scenarioRef.current += 1;
    setScenario(null);
  };

  if (!state) {
    return (
      <div className="loading" aria-busy="true">
        <span className="spinner" />
      </div>
    );
  }

  const today = dayKey(state.now);
  const recap = buildRecap(state, today);
  const saved = state.saved[today] ?? 0;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#" aria-label="Kopi Lereng">
          <span className="brand-mark" aria-hidden>
            KL
          </span>
          <div>
            <strong>Kopi Lereng</strong>
            <small>{t.title}</small>
          </div>
          <span className="concept-badge">{t.concept}</span>
        </a>
        <div className="top-right">
          <div className="sim-clock" title={t.simTime}>
            <span className={`live-dot ${speed ? "" : "off"}`} aria-hidden />
            <span className="mono clock-time">{clock(state.now, lang)}</span>
            <small>{longDate(state.now, lang)}</small>
          </div>
          <div className="speed" role="group" aria-label={t.speed}>
            {SPEEDS.map((s) => (
              <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)} aria-pressed={speed === s} title={s ? `1 s = ${s} min` : t.paused}>
                {s === 0 ? "❚❚" : s === 1 ? "▶" : "▶▶"}
              </button>
            ))}
          </div>
          <div className="lang" role="group" aria-label="Language">
            <button className={lang === "en" ? "on" : ""} onClick={() => changeLang("en")} aria-pressed={lang === "en"}>
              ENG
            </button>
            <span aria-hidden>|</span>
            <button className={lang === "id" ? "on" : ""} onClick={() => changeLang("id")} aria-pressed={lang === "id"}>
              ID
            </button>
          </div>
        </div>
      </header>

      <main>
        <section className="intro">
          <div>
            <p className="eyebrow">
              {t.concept} · <span>{t.conceptNote}</span>
            </p>
            <h1>
              {t.h1a} <em>{t.h1b}</em>
            </h1>
            <p className="lead">{t.lead}</p>
          </div>
          <div className="cta">
            {scenario ? (
              <button className="btn btn-primary btn-lg" onClick={stopScenario}>
                ■ {t.stop}
              </button>
            ) : (
              <button className="btn btn-primary btn-lg" onClick={playScenario}>
                ▶ {t.play}
              </button>
            )}
            <button className="btn btn-outline" onClick={() => setFormOpen(true)}>
              + {t.addOrder}
            </button>
            <button className="btn btn-outline" onClick={skipToRecap}>
              ⏩ {t.toRecap}
            </button>
            <button className="btn btn-ghost" onClick={reset}>
              ↺ {t.reset}
            </button>
          </div>
        </section>

        {scenario && (
          <div className="scenario" role="status">
            <span className="scenario-count">
              {scenario.step + 1}/{scenario.total}
            </span>
            <p>{t.scenario[scenario.step]}</p>
            <span className="scenario-bar" style={{ ["--p" as string]: `${((scenario.step + 1) / scenario.total) * 100}%` }} />
          </div>
        )}

        <section className="kpis" aria-label="KPI">
          <div className="kpi">
            <small>{t.kpiOrders}</small>
            <strong>{recap.orders}</strong>
            <span>
              {recap.items} {t.itemsUnit}
            </span>
          </div>
          <div className="kpi">
            <small>{t.kpiRevenue}</small>
            <strong>{rupiahShort(recap.revenue, lang)}</strong>
            <span>
              {t.avg7} {rupiahShort(recap.avg7, lang)}
            </span>
          </div>
          <div className="kpi">
            <small>{t.kpiReceivable}</small>
            <strong>{rupiahShort(recap.receivable, lang)}</strong>
            <span className={recap.overdueCount ? "warn" : ""}>
              {recap.overdueCount} {t.overdue}
            </span>
          </div>
          <div className={`kpi ${recap.lowStock.length ? "kpi-warn" : ""}`}>
            <small>{t.kpiLow}</small>
            <strong>{recap.lowStock.length}</strong>
            <span>{recap.lowStock.map((p) => p.sku).join(", ") || "—"}</span>
          </div>
          <div className="kpi kpi-good">
            <small>{t.kpiSaved}</small>
            <strong>{minutesLabel(saved, lang)}</strong>
            <span>{t.kpiSavedSub}</span>
          </div>
        </section>

        <div className="board">
          <Sheet
            state={state}
            lang={lang}
            tab={sheetTab}
            onTab={setSheetTab}
            onAddOrder={() => setFormOpen(true)}
            onRestock={doRestock}
            onMarkPaid={doMarkPaid}
            onViewInvoice={setInvoice}
            pending={pending}
          />
          <Flow state={state} lang={lang} pending={pending} />
          <Phone state={state} lang={lang} tab={phoneTab} onTab={setPhoneTab} seen={seen} onViewInvoice={setInvoice} />
        </div>

        <section className="how">
          <div className="how-head">
            <h2>{t.howTitle}</h2>
            <p>{t.howLead}</p>
          </div>
          <ol className="how-steps">
            {t.how.map(([title, text], i) => (
              <li key={title}>
                <span className="how-n">{String(i + 1).padStart(2, "0")}</span>
                <strong>{title}</strong>
                <p>{text}</p>
              </li>
            ))}
          </ol>
          <div className="compare">
            <h3>{t.beforeAfter}</h3>
            <div className="compare-grid">
              <ul className="before">
                {t.before.map((x) => (
                  <li key={x}>✕ {x}</li>
                ))}
              </ul>
              <ul className="after">
                {t.after.map((x) => (
                  <li key={x}>✓ {x}</li>
                ))}
              </ul>
            </div>
          </div>
          <div className="stack-row">
            <span>{t.stack}:</span>
            {["Google Sheets", "Apps Script", "Time-driven triggers", "Gmail + PDF", "WhatsApp gateway"].map((s) => (
              <span key={s} className="tag">
                {s}
              </span>
            ))}
            <a className="btn btn-outline btn-sm" href="https://github.com/Avalon2222/sheet-autopilot/tree/main/apps-script" target="_blank" rel="noreferrer">
              {t.template} ↗
            </a>
          </div>
        </section>
      </main>

      <footer className="foot">
        <p>{t.footerNote}</p>
        <p>
          {t.builtBy}{" "}
          <a href={lang === "id" ? "https://adfastones.com/id" : "https://adfastones.com"} target="_blank" rel="noreferrer">
            ADFA STONES
          </a>{" "}
          ·{" "}
          <a href="https://github.com/Avalon2222/sheet-autopilot" target="_blank" rel="noreferrer">
            {t.code}
          </a>
        </p>
      </footer>

      {formOpen && <OrderForm state={state} lang={lang} onSave={saveOrder} onClose={() => setFormOpen(false)} />}
      {invoice && <InvoiceView state={state} invoiceNo={invoice} lang={lang} onClose={() => setInvoice(null)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
