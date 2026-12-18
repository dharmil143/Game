/**
 * Shared building blocks for the game screens: panels, ledgers, financial tables, bars, badges, timelines and
 * empty states. Display only: every number arrives from src/presentation (which reads the engine); nothing here
 * computes a simulation quantity.
 */
import type { ReactNode } from "react";
import type { Change } from "../../../presentation/index";
import { money, pct } from "../../../presentation/index";

export function Panel({ title, lede, aside, yours, children, id }: { title: ReactNode; lede?: ReactNode; aside?: ReactNode; yours?: boolean; children: ReactNode; id?: string }) {
  return (
    <section className={`panel${yours ? " yours" : ""}`} id={id}>
      <div className="panel-head">
        <h2>{title}</h2>
        {aside && <div className="aside">{aside}</div>}
      </div>
      {lede && <p className="lede">{lede}</p>}
      {children}
    </section>
  );
}

export function ScreenHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="screen-head">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export type Tone = "good" | "bad" | "warn" | "neutral" | "brass";
export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Label/value rows, each with an optional gloss under the label and a change under the value. */
export function Ledger({ rows }: { rows: Array<{ label: ReactNode; value: ReactNode; note?: ReactNode; delta?: ReactNode }> }) {
  return (
    <dl className="ledger">
      {rows.map((r, i) => (
        <div key={i}>
          <dt>{r.label}{r.note && <p className="note">{r.note}</p>}</dt>
          <dd>{r.value}{r.delta}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Format a value in one of the presentation layer's series units. */
export function unitValue(unit: Change["unit"], v: number, digits = 1): string {
  return unit === "%" ? pct(v, digits) : unit === "$" ? money(v) : unit === "people" ? `${(v / 1e6).toFixed(2)}M` : v.toFixed(digits);
}

const VERDICT_WORDS = { better: "better", worse: "worse", flat: "unchanged" } as const;

/** "+0.4 pts since Q4 2029 (better)": a quarter-over-quarter change, with the verdict in words as well as colour. */
export function Delta({ c, digits: wanted = 1 }: { c: Change | undefined; digits?: number }) {
  if (!c || c.change === null) return <span className="delta neutral">opening quarter</span>;
  const d = c.change;
  // Small moves get more decimals, so a real change never reads as "+0.0".
  const digits = Math.abs(d) > 0 && Math.abs(d) < 0.05 * 10 ** (1 - wanted) ? wanted + 1 : wanted;
  const size = c.unit === "%" ? `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)} pts` : c.unit === "$" ? `${d >= 0 ? "+" : "−"}${money(Math.abs(d))}` : c.unit === "people" ? `${d >= 0 ? "+" : "−"}${Math.round(Math.abs(d)).toLocaleString("en-US")}` : `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(digits)}`;
  const word = c.verdict ? VERDICT_WORDS[c.verdict] : null;
  return <span className={`delta ${c.verdict ?? "neutral"}`}>{c.verdict === "flat" ? "unchanged on the quarter" : `${size} on the quarter${word ? ` (${word})` : ""}`}</span>;
}

/** A financial table: rows of label + cells, with optional sub-rows and a total line. */
export function FinTable({ head, rows, caption }: { head: string[]; rows: Array<{ label: ReactNode; cells: ReactNode[]; kind?: "total" | "sub" | "player"; note?: ReactNode }>; caption?: string }) {
  // A column is right-aligned (figures) unless it holds words: names, roles, places.
  const numeric = head.slice(1).map((_, j) => rows.every((r) => {
    const c = r.cells[j];
    return typeof c !== "string" || c === "" || /^[−+\-$\d.]|^—$/.test(c) || /\d(%| quarters?| pts)$/.test(c);
  }));
  const cls = (j: number) => (numeric[j] ? "num" : undefined);
  return (
    <div className="table-wrap">
      <table>
        {caption && <caption className="note" style={{ textAlign: "left", captionSide: "bottom", paddingTop: "0.4rem" }}>{caption}</caption>}
        <thead><tr>{head.map((h, i) => <th key={i} className={i > 0 ? cls(i - 1) : undefined}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={r.kind}>
              <td>{r.label}{r.note && <p className="note">{r.note}</p>}</td>
              {r.cells.map((c, j) => <td key={j} className={cls(j)}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Horizontal bars against a shared maximum. */
export function BarList({ rows, max }: { rows: Array<{ label: ReactNode; value: number; text: ReactNode; tone?: "yours" | "bad" }>; max?: number }) {
  const top = max ?? Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  return (
    <div className="bars">
      {rows.map((r, i) => (
        <div className="bar-row" key={i}>
          <span>{r.label}</span>
          <span className="track"><span className={`fill${r.tone ? ` ${r.tone}` : ""}`} style={{ width: `${Math.min(100, (Math.abs(r.value) / top) * 100)}%`, display: "block" }} /></span>
          <span className="val">{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Signed bars either side of zero: green up, red down (the text carries the sign too). */
export function Diverging({ rows }: { rows: Array<{ label: ReactNode; value: number; text: ReactNode }> }) {
  const top = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  return (
    <div className="bars diverge">
      {rows.map((r, i) => (
        <div className="bar-row" key={i}>
          <span>{r.label}</span>
          <span className="track"><span className={`fill ${r.value >= 0 ? "up" : "down"}`} style={{ width: `${(Math.abs(r.value) / top) * 50}%` }} /></span>
          <span className="val">{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/** A 0–100 reading as a short bar and its number. */
export function Meter({ value, max = 100, text }: { value: number; max?: number; text?: ReactNode }) {
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      <span className="meter" aria-hidden><span style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} /></span>
      {text ?? Math.round(value)}
    </span>
  );
}

/** Dated entries, grouped under each date, in the order given. */
export function Timeline({ items, empty }: { items: Array<{ date: string; text: ReactNode }>; empty?: ReactNode }) {
  if (items.length === 0) return <>{empty ?? <p className="muted small">Nothing recorded yet.</p>}</>;
  const groups: Array<{ date: string; texts: ReactNode[] }> = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === it.date) last.texts.push(it.text);
    else groups.push({ date: it.date, texts: [it.text] });
  }
  return (
    <ol className="timeline">
      {groups.map((g, i) => (
        <li key={i}>
          <span className="when">{g.date}</span>
          <ul>{g.texts.map((t, j) => <li key={j}>{t}</li>)}</ul>
        </li>
      ))}
    </ol>
  );
}

export const share = (v: number, d = 1) => pct(v * 100, d);

// --- Parliament ------------------------------------------------------------------------------------

/** A party's colour swatch and short name. */
export function PartyChip({ slot, name, you }: { slot: number; name: string; you?: boolean }) {
  return (
    <span className="chip">
      <span className="sw" style={{ background: `var(--s${slot})` }} aria-hidden />
      {name}{you && <span className="muted"> (you)</span>}
    </span>
  );
}

/**
 * The chamber as a strip of seats, one block per seat in party colour, government side first, with the majority
 * line in brass. Party names and seat counts sit under it, so colour is never the only key.
 */
export function SeatStrip({ blocks, total, majority, label }: { blocks: Array<{ partyId: string; shortName: string; seats: number; slot: number; side: string; isPlayer: boolean }>; total: number; majority: number; label: string }) {
  const cells: Array<{ slot: number; key: string; side: string }> = [];
  for (const b of blocks) for (let i = 0; i < b.seats; i++) cells.push({ slot: b.slot, key: `${b.partyId}-${i}`, side: b.side });
  const government = blocks.filter((b) => b.side !== "opposition").reduce((s, b) => s + b.seats, 0);
  return (
    <figure className="seatstrip" style={{ margin: 0 }}>
      <div className="strip" role="img" aria-label={`${label}: ${blocks.map((b) => `${b.shortName} ${b.seats}`).join(", ")}. ${majority} seats are a majority.`} style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))` }}>
        {cells.map((c) => <span key={c.key} className={c.side === "opposition" ? "opp" : undefined} style={{ background: `var(--s${c.slot})` }} />)}
        <span className="majority-line" style={{ left: `${(majority / total) * 100}%` }} aria-hidden />
        {government > 0 && <span className="gov-bracket" style={{ width: `${(government / total) * 100}%` }} aria-hidden />}
      </div>
      <figcaption className="strip-legend">
        {blocks.map((b) => (
          <span key={b.partyId} className={b.isPlayer ? "you" : undefined}>
            <span className="sw" style={{ background: `var(--s${b.slot})` }} aria-hidden />{b.shortName} <strong>{b.seats}</strong>
          </span>
        ))}
        <span className="muted">Majority {majority} of {total}</span>
      </figcaption>
    </figure>
  );
}

/** A division: for, abstaining and against as one bar, with each party's whip listed under its side. */
export function DivisionBar({ d, label, expected }: { d: { yes: number; no: number; abstain: number; passed: boolean; parties: Array<{ partyId: string; party: string; slot: number; whip: string; yes: number; no: number; abstain: number; rebels: number; isPlayer: boolean }> }; label?: string; expected?: boolean }) {
  const total = Math.max(1, d.yes + d.no + d.abstain);
  const side = (w: string) => d.parties.filter((p) => p.whip === w);
  const names = (w: string) => side(w).map((p) => (
    <span key={p.partyId} className={p.isPlayer ? "you" : undefined}>
      <span className="sw" style={{ background: `var(--s${p.slot})` }} aria-hidden />{p.party}{p.rebels > 0 ? ` (${p.rebels} rebel${p.rebels > 1 ? "s" : ""})` : ""}
    </span>
  ));
  return (
    <div className="division">
      <div className="division-head">
        {label && <span className="small">{label}</span>}
        <span className={`badge ${d.passed ? "good" : "bad"}`}>{expected ? (d.passed ? "Expected to pass" : "Expected to fail") : d.passed ? "Carried" : "Defeated"}</span>
        <span className="small muted">{d.yes} for, {d.no} against{d.abstain ? `, ${d.abstain} abstaining` : ""}</span>
      </div>
      <div className="division-bar" aria-hidden>
        <span className="yes" style={{ width: `${(d.yes / total) * 100}%` }} />
        <span className="abs" style={{ width: `${(d.abstain / total) * 100}%` }} />
        <span className="no" style={{ width: `${(d.no / total) * 100}%` }} />
      </div>
      <div className="division-sides small">
        <div><strong>For</strong> {names("yes").length ? names("yes") : <span className="muted">none</span>}</div>
        {side("abstain").length > 0 && <div><strong>Abstaining</strong> {names("abstain")}</div>}
        <div><strong>Against</strong> {names("no").length ? names("no") : <span className="muted">none</span>}</div>
      </div>
    </div>
  );
}

/** The legislative stages as the engine runs them, with the bill's own dates. */
export function StageTrack({ stages }: { stages: Array<{ label: string; state: string; date: string | null; note: string | null }> }) {
  return (
    <ol className="stages">
      {stages.map((s, i) => (
        <li key={i} className={`stage ${s.state}`}>
          <span className="dot" aria-hidden>{s.state === "done" ? "✓" : s.state === "failed" ? "✕" : ""}</span>
          <span className="stage-label">{s.label}</span>
          {s.date && <span className="stage-date">{s.date}</span>}
          {s.note && <span className="stage-note">{s.note}</span>}
          <span className="sr-only">{s.state === "done" ? "complete" : s.state === "failed" ? "failed" : s.state === "current" ? "under way" : "to come"}</span>
        </li>
      ))}
    </ol>
  );
}
