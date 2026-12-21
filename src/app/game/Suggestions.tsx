"use client";
/**
 * Suggested moves: what your party's own rules would do this quarter (the engine's suggestedMoves, the moves
 * autopilot would make), each one a catalogue move. They join the shared queue like any other move and are checked
 * with it; the player may adjust or ignore every one.
 */
import Link from "next/link";
import type { OptionView } from "../../browser/views";
import { groupMoves } from "../../presentation/moveGroups";
import { AddMove, useQueue } from "./QueueContext";

const slots = (n: number) => (n === 0 ? "free" : n === 1 ? "1 slot" : `${n} slots`);
const keyOf = (s: OptionView) => `${s.key}:${JSON.stringify(s.action)}`;

export function SuggestedMoves({ gameId, suggestions, limit }: { gameId: string; suggestions: OptionView[]; limit?: number }) {
  const { add, indexOf } = useQueue();
  // Moves of one kind in several places (a shadow cabinet in each legislature) read as one decision.
  const groups = groupMoves(suggestions);
  const shown = limit === undefined ? groups : groups.slice(0, limit);
  const unqueued = suggestions.filter((s) => indexOf(s.action) < 0);
  const href = (category: string) => `/game/?id=${gameId}&view=actions&category=${category}`;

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
          {shown.map((group) => {
            if (group.moves.length === 1) {
              const s = group.moves[0]!;
              return (
                <li key={keyOf(s)} className="option-head">
                  <span>
                    <strong>{s.label}</strong> <span className="muted small">({s.place}, {slots(s.cost)})</span>
                    <div className="small muted">{s.explanation}</div>
                  </span>
                  <span className="queued">
                    <AddMove action={s.action} label="Add" />
                    <Link className="small" href={href(s.category)}>Adjust</Link>
                  </span>
                </li>
              );
            }
            const waiting = group.moves.filter((s) => indexOf(s.action) < 0);
            const cost = group.moves.reduce((n, s) => n + s.cost, 0);
            return (
              <li key={keyOf(group.moves[0]!)} className="move-group">
                <div className="option-head">
                  <span>
                    <strong>{group.title}</strong> <span className="muted small">({group.moves.length} moves: {group.places}; {slots(cost)} in all)</span>
                    <div className="small muted">{group.moves[0]!.explanation}</div>
                  </span>
                  <span className="queued">
                    <button type="button" className="small" disabled={waiting.length === 0} onClick={() => waiting.forEach((s) => add(s.action))}>
                      {waiting.length === 0 ? "All queued" : waiting.length === group.moves.length ? "Add all" : `Add ${waiting.length} more`}
                    </button>
                  </span>
                </div>
                <details>
                  <summary className="small">Each move</summary>
                  <ul className="plain">
                    {group.moves.map((s) => (
                      <li key={keyOf(s)} className="option-head">
                        <span>{s.label} <span className="muted small">({s.place}, {slots(s.cost)})</span></span>
                        <span className="queued">
                          <AddMove action={s.action} label="Add" />
                          <Link className="small" href={href(s.category)}>Adjust</Link>
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
      {limit !== undefined && groups.length > limit && (
        <p className="small"><Link href={`/game/?id=${gameId}&view=actions`}>All {suggestions.length} suggestions</Link></p>
      )}
    </section>
  );
}
