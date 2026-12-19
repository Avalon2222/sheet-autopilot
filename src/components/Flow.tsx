"use client";

import { useEffect, useState } from "react";
import { nextRecapTime } from "../engine/engine.ts";
import { clock, dayLabel, rupiah } from "../engine/format.ts";
import { nextHour } from "../engine/time.ts";
import type { Lang, Run, State, Step } from "../engine/types.ts";
import { UI, fill } from "../lib/ui.ts";

const MAIN: Step["kind"][][] = [["read"], ["validate", "held"], ["stock"], ["invoice"], ["notify"]];
const SIDE: Step["kind"][] = ["alert", "reminder", "recap"];

export function stepText(state: State, step: Step, lang: Lang): string {
  const t = UI[lang].step;
  const p = { ...step.params };
  const cust = state.customers.find((c) => c.id === p.customer);
  if (cust) p.customer = cust.name;
  if (typeof p.total === "number") p.total = rupiah(p.total);
  if (typeof p.revenue === "number") p.revenue = rupiah(p.revenue);
  switch (step.kind) {
    case "validate":
      return fill(t.validate, { ...p, ok: p.ok ? t.validateOk : t.validateBad });
    case "notify":
      return fill(p.thanks ? t.notifyThanks : t.notify, p);
    case "held":
      return fill(p.reason === "invalid" ? t.heldInvalid : t.held, p);
    case "reminder":
      return fill(Number(p.overdueDays) > 0 ? t.reminderLate : t.reminder, p);
    default:
      return fill(t[step.kind], p);
  }
}

const ICON: Record<Step["kind"], string> = {
  read: "📄",
  validate: "🔎",
  stock: "📦",
  invoice: "🧾",
  notify: "💬",
  held: "⛔",
  alert: "⚠️",
  reminder: "🔔",
  recap: "📊",
  idle: "💤",
};

export function Flow({ state, lang, pending }: { state: State; lang: Lang; pending: boolean }) {
  const t = UI[lang];
  const last = state.runs.at(-1);
  const [shown, setShown] = useState<{ id: number; n: number }>({ id: last?.id ?? 0, n: 99 });

  // Reveal the steps of a fresh run one by one so the visitor can follow along.
  useEffect(() => {
    if (!last || last.id === shown.id) return;
    let n = 0;
    setShown({ id: last.id, n: 0 });
    const timer = window.setInterval(() => {
      n += 1;
      setShown({ id: last.id, n });
      if (n >= last.steps.length) window.clearInterval(timer);
    }, 320);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [last?.id]);

  const visible = last && shown.id === last.id ? last.steps.slice(0, shown.n) : (last?.steps ?? []);
  const kinds = new Set(visible.map((s) => s.kind));
  const animating = Boolean(last && shown.id === last.id && shown.n < last.steps.length);
  const hasHeld = kinds.has("held");

  const runs = state.runs.filter((r, i, all) => r.steps[0]?.kind !== "idle" || i === all.length - 1).slice(-12).reverse();

  return (
    <section className="panel flow" aria-label={t.flowTitle}>
      <header className="panel-head">
        <div>
          <h2>{t.flowTitle}</h2>
          <p>{t.flowSub}</p>
        </div>
        <span className={`status-pill ${pending ? "is-pending" : animating ? "is-running" : ""}`}>
          <span className="pulse" aria-hidden />
          {pending ? "trigger…" : animating ? "running" : "idle"}
        </span>
      </header>

      <div className="flow-body">
      <div className="flow-diagram">
      <ol className="pipeline">
        {t.nodes.map((label, i) => {
          const on = MAIN[i].some((k) => kinds.has(k));
          const bad = i === 1 && hasHeld;
          return (
            <li key={label} className={`node ${on ? "on" : ""} ${bad ? "bad" : ""} ${pending && i === 0 ? "wait" : ""}`}>
              <span className="node-dot">{i + 1}</span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
      <ul className="side-nodes">
        {t.sideNodes.map((label, i) => (
          <li key={label} className={kinds.has(SIDE[i]) ? "on" : ""}>
            {ICON[SIDE[i]]} {label}
          </li>
        ))}
      </ul>
      <h3 className="runs-title">{t.triggers}</h3>
      <ul className="triggers">
        <li>
          <span>⚡ {t.trigger["sheet-change"]}</span>
          <span className="mono muted">{t.instant}</span>
        </li>
        <li>
          <span>⏱️ {t.trigger.hourly}</span>
          <span className="mono muted">
            {t.next} {clock(nextHour(state.now), lang)}
          </span>
        </li>
        <li>
          <span>🌙 {t.trigger.daily}</span>
          <span className="mono muted">
            {t.next} {dayLabel(nextRecapTime(state.now), lang)} {clock(nextRecapTime(state.now), lang)}
          </span>
        </li>
      </ul>
      </div>

      <div className="flow-log">
      <h3 className="runs-title">{t.runs}</h3>
      <div className="runs" aria-live="polite">
        {runs.length === 0 && <p className="muted">{t.noRuns}</p>}
        {runs.map((run: Run, idx) => {
          const steps = idx === 0 ? visible : run.steps;
          return (
            <article key={run.id} className={`run ${idx === 0 ? "latest" : ""} ${run.steps[0]?.kind === "idle" ? "idle" : ""}`}>
              <header>
                <span className="mono">#{run.id}</span>
                <strong>{t.trigger[run.trigger]}</strong>
                <span className="mono muted">
                  {clock(run.at, lang)} · {(run.ms / 1000).toLocaleString(lang === "id" ? "id-ID" : "en-US", { maximumFractionDigits: 2 })}s
                </span>
              </header>
              <ul>
                {steps.map((s, i) => (
                  <li key={i} className={`step step-${s.kind}`}>
                    <span aria-hidden>{ICON[s.kind]}</span> {stepText(state, s, lang)}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      </div>
      </div>
    </section>
  );
}
