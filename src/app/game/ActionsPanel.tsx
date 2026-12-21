"use client";
/**
 * Choosing the quarter's moves. The options, their ranges and their verdicts all come from the engine's
 * catalogue (src/browser/views.ts); this component only lets the player pick, adjust within the given ranges and
 * queue them. The queue is checked as a whole by the engine's validator after every change, and the quarter is
 * played by the engine in the browser (src/browser/games.ts).
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Action } from "../../simulation/model/types";
import type { CategoryView, OptionView } from "../../browser/views";
import { endQuarterAction, predictActionAction, type PredictionResult } from "../client";
import { useQueue } from "./QueueContext";
import { SuggestedMoves } from "./Suggestions";

type Value = string | number | boolean | null;

/** A copy of the action with one (possibly nested, "a.b") field set. */
export function withField(action: Action, field: string, value: Value): Action {
  const copy = structuredClone(action) as unknown as Record<string, unknown>;
  const path = field.split(".");
  let target = copy;
  for (const key of path.slice(0, -1)) target = target[key] as Record<string, unknown>;
  target[path[path.length - 1]!] = value;
  return copy as unknown as Action;
}

export function fieldOf(action: Action, field: string): Value {
  let v: unknown = action;
  for (const key of field.split(".")) v = (v as Record<string, unknown> | undefined)?.[key];
  return v as Value;
}

/** Where each composed part can be edited in full. */
const EDITORS: Record<string, string> = {
  terms: "Rework them at the coalition table.",
  package: "Adjust the totals and focus here, or use the package editor on the Budgets screen.",
  appointments: "Pick each spokesperson on the Opposition screen.",
  orders: "This screen submits them as drafted.",
};

export const unitText = (unit: string, v: number) => (unit === "$" ? `$${Math.round(v).toLocaleString("en-US")}` : unit === "share" ? `${Math.round(v * 100)}%` : `${v} ${unit}`);

export function ActionsPanel({ gameId, categories, suggestions, initialCategory = null }: { gameId: string; categories: CategoryView[]; suggestions: OptionView[]; initialCategory?: string | null }) {
  const [category, setCategory] = useState(categories.find((c) => c.category === initialCategory)?.category ?? categories[0]?.category ?? null);
  const { add } = useQueue();
  const current = categories.find((c) => c.category === category);

  return (
    <>
    <header className="screen-head">
      <h1>Choose this quarter&apos;s moves</h1>
      <p>Every move here comes from the engine&apos;s list of what your party may do now. Moves you add on other screens (whips, amendments, coalition proposals, opposition business) land in the same queue. Check what the engine expects, then end the quarter: all parties&apos; moves are decided together.</p>
    </header>
    <SuggestedMoves gameId={gameId} suggestions={suggestions} />
    <div className="actions-layout">
      <nav className="cat-list" aria-label="Kinds of move">
        {categories.map((c) => {
          const open = c.options.filter((o) => !o.problem).length;
          return (
            <button key={c.category} type="button" aria-pressed={c.category === category} onClick={() => setCategory(c.category)}>
              <span>{c.label}</span>
              <span className="small">{open}</span>
            </button>
          );
        })}
      </nav>

      <section className="card">
        {current ? <CategoryOptions key={current.category} gameId={gameId} view={current} onQueue={add} /> : <p className="muted">Nothing you can do this quarter.</p>}
      </section>

      <QueuePanel />
    </div>
    </>
  );
}

/** The queue, the engine's verdict on it, and the button that plays the quarter. */
export function QueuePanel() {
  const router = useRouter();
  const { gameId, turn, queue, check, checking, remove, clear } = useQueue();
  const [error, setError] = useState<string | null>(null);
  const [ending, startEnding] = useTransition();
  const problems = check?.items.filter((i) => !i.ok).length ?? 0;

  function endQuarter() {
    if (ending) return;
    setError(null);
    startEnding(async () => {
      const result = await endQuarterAction(gameId, turn, queue);
      if (result.error) {
        setError(result.error);
        return;
      }
      clear();
      router.push(`/game/?id=${gameId}&view=quarter`);
    });
  }

  return (
    <aside className="card sticky queue-panel" aria-label="This quarter's moves">
      <h2>This quarter&apos;s moves</h2>
      {queue.length === 0 ? (
        <p className="muted small">Nothing queued yet. Even with no moves, your standing orders (routine campaigning and question time) run.</p>
      ) : (
        <ul className="plain small">
          {queue.map((a, i) => {
            const item = check?.items[i];
            return (
              <li key={i} className="option-head">
                <span>
                  {item ? <span className={`badge ${item.ok ? "good" : "bad"}`}>{item.ok ? "Allowed" : "Will be rejected"}</span> : <span className="badge">Checking</span>}{" "}
                  {item?.text ?? "Checking this move…"}
                  {item?.reason && <div className="error">Why: {item.reason}</div>}
                </span>
                <button type="button" className="secondary small" onClick={() => remove(i)} aria-label="Remove from the queue">Remove</button>
              </li>
            );
          })}
        </ul>
      )}
      {check && check.slots.length > 0 && (
        <p className="small muted">Action slots used: {check.slots.map((s) => `${s.place} ${s.used} of ${s.limit}`).join(", ")}. Each legislature allows a fixed number of moves a quarter.</p>
      )}
      {check?.error && <p className="error small">{check.error}</p>}
      {check?.blocked && <p className="error small">{check.blocked}</p>}
      <div className="form-row" style={{ marginTop: "0.75rem" }}>
        <button type="button" className="brass" onClick={endQuarter} disabled={ending || checking || check?.blocked != null}>
          {ending ? "Playing the quarter…" : "End the quarter"}
        </button>
        {queue.length > 0 && <button type="button" className="secondary" onClick={clear} disabled={ending}>Clear</button>}
      </div>
      {problems > 0 && <p className="small muted">If you end the quarter now, the engine will reject {problems === 1 ? "the move" : `the ${problems} moves`} marked “Will be rejected”; the rest go ahead.</p>}
      {error && <p className="error small">{error}</p>}
    </aside>
  );
}

function CategoryOptions({ gameId, view, onQueue }: { gameId: string; view: CategoryView; onQueue: (a: Action) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, OptionView[]>();
    for (const o of view.options) map.set(o.group, [...(map.get(o.group) ?? []), o]);
    return [...map.values()];
  }, [view]);
  const openGroups = groups.map((g) => g.filter((o) => !o.problem)).filter((g) => g.length > 0);
  const closed = groups.filter((g) => g.every((o) => o.problem));

  return (
    <>
      <h2>{view.label}</h2>
      {openGroups.length === 0 && <div className="empty">No move of this kind is open to your party this quarter. The list below says why.</div>}
      {openGroups.map((g) => <GroupRow key={g[0]!.group} gameId={gameId} options={g} onQueue={onQueue} />)}
      {closed.length > 0 && (
        <details style={{ marginTop: "1rem" }}>
          <summary>{closed.length} {closed.length === 1 ? "move is" : "moves are"} not open now, and why</summary>
          <ul className="plain small">
            {closed.map((g) => <li key={g[0]!.group}>{g[0]!.label} <span className="muted">({g[0]!.place})</span><div className="note">{g[0]!.explanation}</div><div className="error">Not now: {g[0]!.problem}</div></li>)}
          </ul>
        </details>
      )}
    </>
  );
}

function GroupRow({ gameId, options, onQueue }: { gameId: string; options: OptionView[]; onQueue: (a: Action) => void }) {
  const [selected, setSelected] = useState(options[0]!.key);
  const option = options.find((o) => o.key === selected) ?? options[0]!;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Action>(option.action);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [predicting, startPredicting] = useTransition();
  const adjustable = option.amounts.length > 0 || option.choices.length > 0;

  function choose(key: string) {
    const next = options.find((o) => o.key === key)!;
    setSelected(key);
    setDraft(next.action);
    setPrediction(null);
  }

  function change(field: string, value: Value) {
    setDraft((d) => withField(d, field, value));
    setPrediction(null);
  }

  function predict() {
    startPredicting(async () => setPrediction(await predictActionAction(gameId, draft)));
  }

  return (
    <div className="option">
      <div className="option-head">
        <div>
          <span className="title">{option.label}</span>
          {options.length > 1 && (
            <label className="variant">
              {options.length} versions of this move
              <select value={selected} onChange={(e) => choose(e.target.value)}>
                {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
            </label>
          )}
          <p className="why">{option.explanation}</p>
          <div className="meta">
            <span className={`badge ${option.scope === "federal" ? "brass" : option.scope === "party" ? "neutral" : "good"}`}>{option.scope === "federal" ? "Federal" : option.scope === "party" ? "Party" : "State"}</span>
            <span>{option.place}</span>
            <span>{option.cost === 0 ? "Uses no action slot" : `Uses ${option.cost} action slot${option.cost > 1 ? "s" : ""}`}</span>
            <span>{option.timing}</span>
          </div>
          {option.editable && EDITORS[option.editable] && <p className="note">The engine drafts the {option.editable}. {EDITORS[option.editable]}</p>}
        </div>
        <div className="form-row" style={{ flexWrap: "nowrap" }}>
          <button type="button" className="secondary small" onClick={() => { setEditing((e) => !e); if (!prediction) predict(); }}>
            {editing ? "Hide" : adjustable ? "Adjust and predict" : "Predict"}
          </button>
          <button type="button" className="small" onClick={() => onQueue(draft)}>Add to queue</button>
        </div>
      </div>

      {editing && (
        <div className="editor">
          {option.amounts.map((r) => {
            const v = Number(fieldOf(draft, r.field) ?? 0);
            return (
              <label key={r.field}>
                <span>{r.label}: <strong>{unitText(r.unit, v)}</strong> <span className="muted">({r.minText} to {r.maxText}{r.zero === "excluded" ? ", not 0" : ""})</span></span>
                <input type="range" min={r.min} max={r.max} step={r.step} value={v} onChange={(e) => change(r.field, Number(e.target.value))} />
              </label>
            );
          })}
          {option.choices.map((c) => {
            const v = fieldOf(draft, c.field);
            const index = Math.max(0, c.options.findIndex((o) => o.value === v));
            return (
              <label key={c.field}>
                {c.label}
                <select value={index} onChange={(e) => change(c.field, c.options[Number(e.target.value)]!.value)}>
                  {c.options.map((o, i) => <option key={i} value={i}>{o.text}</option>)}
                </select>
              </label>
            );
          })}
          {adjustable && <div><button type="button" className="secondary small" onClick={predict} disabled={predicting}>Update prediction</button></div>}
          <Prediction result={prediction} busy={predicting} />
        </div>
      )}
    </div>
  );
}

export function Prediction({ result, busy }: { result: PredictionResult | null; busy: boolean }) {
  if (busy) return <p className="muted small">Asking the engine…</p>;
  if (!result) return null;
  if (result.error || !result.prediction) return <p className="error small">{result.error}</p>;
  const p = result.prediction;
  return (
    <div className="prediction" aria-live="polite">
      <div><strong>{result.text}</strong></div>
      <div className="verdict">
        <span className={`badge ${!p.ok ? "bad" : p.certainty === "exact" ? "good" : p.certainty === "estimate" ? "warn" : "neutral"}`}>{p.headline}</span>
      </div>
      <p className="note">{p.certaintyNote}</p>
      {p.effects.length > 0 && <ul>{p.effects.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      {p.votes.length > 0 && <><div className="muted" style={{ marginTop: "0.4rem" }}>How the vote is expected to go</div><ul>{p.votes.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
      {p.verdicts.length > 0 && <><div className="muted" style={{ marginTop: "0.4rem" }}>Who is expected to agree</div><ul>{p.verdicts.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
    </div>
  );
}
