"use client";
/**
 * Moves placed where the player reads about them: whip on a bill from the bill tracker, answer an offer from the
 * coalition screen, ask a question from the opposition bench. Every move is an option the engine's catalogue built
 * on the server; choosing one only queues it, and the queue is checked by the validator (see QueueContext).
 */
import type { Action } from "../../../simulation/model/types";
import type { OptionView } from "../../../server/views";
import { AddMove, useQueue } from "./QueueContext";

const WHIP_WORDS = { yes: "For", no: "Against", abstain: "Abstain" } as const;

/** Whip your members on one vote: For, Against or Abstain. A new choice replaces the old one in the queue. */
export function WhipChoice({ option, label = "Your whip" }: { option: OptionView; label?: string }) {
  const { queue, check, add, remove } = useQueue();
  const base = option.action as Extract<Action, { type: "setWhip" }>;
  const at = queue.findIndex((a) => a.type === "setWhip" && JSON.stringify(a.target) === JSON.stringify(base.target));
  const chosen = at >= 0 ? (queue[at] as typeof base).choice : null;
  const item = at >= 0 ? check?.items[at] : undefined;
  if (option.problem) return <span className="note">{option.problem}</span>;
  return (
    <span className="whip" role="group" aria-label={label}>
      <span className="label">{label}</span>
      {(["yes", "no", "abstain"] as const).map((c) => (
        <button key={c} type="button" className={`small${chosen === c ? "" : " secondary"}`} aria-pressed={chosen === c}
          onClick={() => (chosen === c ? remove(at) : add({ ...base, choice: c }))}>
          {WHIP_WORDS[c]}
        </button>
      ))}
      {chosen && <span className={`badge ${item ? (item.ok ? "good" : "bad") : ""}`}>{item ? (item.ok ? "Queued" : "Will be rejected") : "Checking"}</span>}
      {item?.reason && <span className="note error">{item.reason}</span>}
    </span>
  );
}

/** One catalogue move with its explanation; disabled with the engine's reason when it is not allowed now. */
export function OptionMove({ option, label, compact = false }: { option: OptionView; label?: string; compact?: boolean }) {
  return (
    <div className={compact ? "moves" : "option-move"}>
      {!compact && (
        <div>
          <strong>{option.label}</strong>
          <p className="small">{option.explanation} <span className="muted">{option.timing}</span></p>
        </div>
      )}
      <div className="moves">
        <AddMove action={option.action} label={label ?? (compact ? option.label : "Queue this move")} disabled={!!option.problem} secondary={compact} />
        {option.problem && <span className="note">{option.problem}</span>}
      </div>
    </div>
  );
}

/** A yes/no answer (an offer to join a government): two variants of the same catalogue option. */
export function AnswerMove({ option, yes, no }: { option: OptionView; yes: string; no: string }) {
  const a = option.action as Extract<Action, { type: "respondToOffer" }>;
  if (option.problem) return <span className="note">{option.problem}</span>;
  return (
    <span className="moves">
      <AddMove action={{ ...a, accept: true }} label={yes} queuedLabel="Accept queued" />
      <AddMove action={{ ...a, accept: false }} label={no} queuedLabel="Decline queued" secondary />
    </span>
  );
}
