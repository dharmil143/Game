"use client";
/**
 * The quarter's queue of moves, shared by every screen: Act, the bill tracker, the coalition table and the
 * opposition bench all add to the same queue. It lives in localStorage per game and turn (a reload keeps it) and
 * is checked as a whole by the engine's validator, on the server, after every change.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Action } from "../../../simulation/model/types";
import { checkQueueAction, type QueueCheck } from "../../actions";

interface QueueApi {
  gameId: string;
  turn: number;
  queue: Action[];
  check: QueueCheck | null;
  checking: boolean;
  /** Add a move. A move that replaces another (a new whip on the same vote, a new proposal for the same talks) takes its place. */
  add: (a: Action) => void;
  remove: (index: number) => void;
  removeMatching: (a: Action) => void;
  clear: () => void;
  indexOf: (a: Action) => number;
}

const Ctx = createContext<QueueApi | null>(null);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Two moves that cannot both stand: the later one replaces the earlier. */
function replaces(a: Action, b: Action): boolean {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case "setWhip": return same(a.target, (b as typeof a).target);
    case "proposeGovernment": case "renegotiate": return a.terms.jurisdictionId === (b as typeof a).terms.jurisdictionId;
    case "respondToOffer": return a.agreementId === (b as typeof a).agreementId;
    case "appointShadowCabinet": return a.jurisdictionId === (b as typeof a).jurisdictionId;
    case "appointMinister": return a.jurisdictionId === (b as typeof a).jurisdictionId && a.portfolio === (b as typeof a).portfolio;
    case "answerDemand": return a.demandId === (b as typeof a).demandId;
    case "answerMerger": return a.offerId === (b as typeof a).offerId;
    // One breakaway and one merger offer a quarter: a new choice replaces the old.
    case "leadBreakaway": case "proposeMerger": return true;
    case "setBudgetPackage": return a.jurisdictionId === (b as typeof a).jurisdictionId;
    // One branch a quarter, and one campaign per state (a new plan replaces the old).
    case "establishBranch": return true;
    case "campaign": return a.stateId === (b as typeof a).stateId && !a.standing && !(b as typeof a).standing;
    default: return same(a, b);
  }
}

export function QueueProvider({ gameId, turn, children }: { gameId: string; turn: number; children: ReactNode }) {
  const key = `veridia:${gameId}:${turn}`;
  const [queue, setQueue] = useState<Action[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [check, setCheck] = useState<QueueCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) setQueue(JSON.parse(saved) as Action[]);
    } catch {
      /* an unreadable queue is simply dropped */
    }
    setLoaded(true);
  }, [key]);

  useEffect(() => {
    if (!loaded) return;
    localStorage.setItem(key, JSON.stringify(queue));
    const mine = ++seq.current;
    if (queue.length === 0) {
      setCheck(null);
      setChecking(false);
      return;
    }
    setChecking(true);
    void checkQueueAction(gameId, queue).then((c) => {
      if (mine !== seq.current) return;
      setCheck(c);
      setChecking(false);
    });
  }, [queue, gameId, key, loaded]);

  const add = useCallback((a: Action) => setQueue((q) => [...q.filter((b) => !replaces(a, b)), a]), []);
  const remove = useCallback((i: number) => setQueue((q) => q.filter((_, j) => j !== i)), []);
  const removeMatching = useCallback((a: Action) => setQueue((q) => q.filter((b) => !same(a, b))), []);
  const clear = useCallback(() => {
    setQueue([]);
    localStorage.removeItem(key);
  }, [key]);
  const indexOf = useCallback((a: Action) => queue.findIndex((b) => same(a, b)), [queue]);

  const api = useMemo(() => ({ gameId, turn, queue, check, checking, add, remove, removeMatching, clear, indexOf }), [gameId, turn, queue, check, checking, add, remove, removeMatching, clear, indexOf]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useQueue(): QueueApi {
  const q = useContext(Ctx);
  if (!q) throw new Error("useQueue outside QueueProvider");
  return q;
}

/** "3 moves queued" in the dispatch bar, linking to Act. */
export function QueueBadge({ href }: { href: string }) {
  const { queue, check } = useQueue();
  const problems = check?.items.filter((i) => !i.ok).length ?? 0;
  if (queue.length === 0) return <Link className="button brass" href={href}>Choose this quarter&apos;s moves</Link>;
  return (
    <Link className="button brass" href={href}>
      Review {queue.length} queued {queue.length === 1 ? "move" : "moves"}{problems > 0 ? ` (${problems} will be rejected)` : ""}
    </Link>
  );
}

/**
 * Add one engine-built move to the queue (or take it out again). The move comes from the catalogue on the server;
 * the queue check says whether the engine will accept it alongside the rest.
 */
export function AddMove({ action, label, queuedLabel = "Queued", secondary = false, disabled = false }: { action: Action; label: string; queuedLabel?: string; secondary?: boolean; disabled?: boolean }) {
  const { add, removeMatching, indexOf, check } = useQueue();
  const i = indexOf(action);
  if (i >= 0) {
    const item = check?.items[i];
    return (
      <span className="queued">
        <span className={`badge ${item ? (item.ok ? "good" : "bad") : ""}`}>{item ? (item.ok ? queuedLabel : "Will be rejected") : "Checking"}</span>
        <button type="button" className="secondary small" onClick={() => removeMatching(action)}>Undo</button>
        {item?.reason && <span className="note error">{item.reason}</span>}
      </span>
    );
  }
  return <button type="button" className={`small${secondary ? " secondary" : ""}`} disabled={disabled} onClick={() => add(action)}>{label}</button>;
}
