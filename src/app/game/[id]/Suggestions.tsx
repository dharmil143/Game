"use client";
/**
 * Suggested moves: what your party's own rules would do this quarter (the engine's suggestedMoves, the moves
 * autopilot would make), each one a catalogue move. They join the shared queue like any other move and are checked
 * with it; the player may adjust or ignore every one.
 */
import Link from "next/link";
import type { OptionView } from "../../../server/views";
import { AddMove, useQueue } from "./QueueContext";

const slots = (n: number) => (n === 0 ? "free" : n === 1 ? "1 slot" : `${n} slots`);

export function SuggestedMoves({ gameId, suggestions, limit }: { gameId: string; suggestions: OptionView[]; limit?: number }) {
  const { add, indexOf } = useQueue();
  const shown = limit === undefined ? suggestions : suggestions.slice(0, limit);
  const unqueued = suggestions.filter((s) => indexOf(s.action) < 0);
  const href = (category: string) => `/game/${gameId}?view=actions&category=${category}`;

  return (
    <section className="panel yours" aria-label="Suggested moves">
      <div className="panel-head">
        <h2>Suggested moves</h2>
        {suggestions.length > 0 && (
          <div className="aside">
            <button type="button" className="small" disabled={unqueued.length === 0} onClick={() => unqueued.forEach((s) => add(s.action))}>
              {unqueued.length === 0 ? "All suggestions queued" : `Queue all ${unqueued.length}`}
            </button>
          </div>
        )}
      </div>
      <p className="lede">
        What your advisers would do this quarter: the moves the game would make for your party on autopilot. Take any,
        adjust them, or ignore them. Coalition proposals are drafted from your reading of the other parties, so they
        can still be refused.
      </p>
      {suggestions.length === 0 ? (
        <p className="muted small">No suggestions this quarter. Your standing orders still run.</p>
      ) : (
        <ul className="plain">
          {shown.map((s) => (
            <li key={`${s.key}:${JSON.stringify(s.action)}`} className="option-head">
              <span>
                <strong>{s.label}</strong> <span className="muted small">({s.place}, {slots(s.cost)})</span>
                <div className="small muted">{s.explanation}</div>
              </span>
              <span className="queued">
                <AddMove action={s.action} label="Add" />
                <Link className="small" href={href(s.category)}>Adjust</Link>
              </span>
            </li>
          ))}
        </ul>
      )}
      {limit !== undefined && suggestions.length > limit && (
        <p className="small"><Link href={`/game/${gameId}?view=actions`}>All {suggestions.length} suggestions</Link></p>
      )}
    </section>
  );
}
