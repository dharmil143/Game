/**
 * The engine's answers about a queue of moves and about one move, for the Act view. Both apply the same rules,
 * in the same order, as `advanceGame` and `processTurn` will when the quarter is played:
 *  1. an item that does not parse with ActionSchema blocks the whole queue (advanceGame refuses it);
 *  2. an action in another party's name is rejected (processTurn's checkPlayerOwnership);
 *  3. the player's own actions are validated together with `validateQueue` (validateActions' verdicts, one per
 *     item in queue order).
 * Plain data in and out; the server actions in src/app/actions.ts are thin wrappers.
 */
import {
  ActionSchema,
  actionCost,
  actionJurisdiction,
  actionLimit,
  predictAction,
  validateQueue,
  type Action,
  type GameState,
  type JurisdictionId,
} from "../simulation/index.js";
import { describeMove, describePrediction, place, readableReason, type PredictionText } from "../presentation/index.js";

/** processTurn's reason for an action in another party's name. */
export const NOT_YOURS = "you can only act for your own party";

export interface QueueItemCheck {
  text: string;
  ok: boolean;
  reason: string | null;
}

export interface QueueCheck {
  items: QueueItemCheck[];
  /** Action slots the accepted moves use in each legislature, against the limit. */
  slots: Array<{ place: string; used: number; limit: number }>;
  /** Set when the queue cannot be submitted at all (an item the engine does not recognise). */
  blocked: string | null;
  error: string | null;
}

export function checkQueue(game: GameState, queue: readonly unknown[]): QueueCheck {
  const parsed = queue.map((raw) => ActionSchema.safeParse(raw));
  const own = parsed.flatMap((p, index) => (p.success && p.data.partyId === game.playerPartyId ? [index] : []));
  const verdicts = validateQueue(game, own.map((i) => queue[i]));
  const verdictOf = new Map(own.map((queueIndex, k) => [queueIndex, verdicts[k]!]));

  const used = new Map<JurisdictionId, number>();
  const items = parsed.map((p, index): QueueItemCheck => {
    if (!p.success) return { text: "An action the engine does not recognise", ok: false, reason: "not a valid action: remove it to end the quarter" };
    const action = p.data as Action;
    const text = describeMove(game, action).title;
    if (action.partyId !== game.playerPartyId) return { text, ok: false, reason: readableReason(game, NOT_YOURS) };
    const verdict = verdictOf.get(index)!;
    if (verdict.status !== "applied") return { text, ok: false, reason: readableReason(game, verdict.reason ?? "rejected") };
    const cost = actionCost(action);
    if (cost > 0) used.set(actionJurisdiction(game, action), (used.get(actionJurisdiction(game, action)) ?? 0) + cost);
    return { text, ok: true, reason: null };
  });
  return {
    items,
    slots: [...used].map(([j, n]) => ({ place: place(game, j), used: n, limit: actionLimit(j) })),
    blocked: parsed.some((p) => !p.success) ? "The queue holds an action the engine does not recognise. Remove it to end the quarter." : null,
    error: null,
  };
}

export interface PredictionResult {
  text: string;
  prediction: PredictionText | null;
  error: string | null;
}

/** What the engine expects one of the player's moves to do, in words. */
export function predictFor(game: GameState, raw: unknown): PredictionResult {
  const parsed = ActionSchema.safeParse(raw);
  if (!parsed.success) return { text: "", prediction: null, error: "Not a valid action." };
  const action = parsed.data as Action;
  if (action.partyId !== game.playerPartyId) return { text: "", prediction: null, error: `Not your move: ${NOT_YOURS}.` };
  return { text: describeMove(game, action).title, prediction: describePrediction(game, predictAction(game, action), action.partyId), error: null };
}
