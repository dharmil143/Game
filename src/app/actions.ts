"use server";
/**
 * Server actions: the browser's only way into the engine. Inputs are untrusted (ids, seeds and actions from a
 * form or the queue) and are checked here or by the engine; outputs are plain view data and presentation text.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  ActionSchema,
  actionCost,
  actionJurisdiction,
  actionLimit,
  predictAction,
  validateActions,
  type Action,
  type ActionOutcome,
  type JurisdictionId,
} from "../simulation/index.js";
import { describeAction, describePrediction, place, type PredictionText } from "../presentation/index.js";
import { advanceGame, createGame, deleteGame, loadGame } from "../server/games.js";

export async function newGameAction(form: FormData): Promise<void> {
  const id = await createGame(String(form.get("seed") ?? ""), String(form.get("party") ?? ""));
  redirect(`/game/${id}`);
}

export async function deleteGameAction(form: FormData): Promise<void> {
  await deleteGame(String(form.get("id") ?? ""));
  revalidatePath("/");
}

export interface QueueItemCheck {
  text: string;
  ok: boolean;
  reason: string | null;
}

export interface QueueCheck {
  items: QueueItemCheck[];
  /** Action slots the queue uses in each legislature it touches, against the limit. */
  slots: Array<{ place: string; used: number; limit: number }>;
  error: string | null;
}

/** The engine's verdict on the whole queue, as submitted together (slots, money and clashes included). */
export async function checkQueueAction(id: string, queue: unknown[]): Promise<QueueCheck> {
  const game = await loadGame(id);
  if (!game) return { items: [], slots: [], error: "This game no longer exists." };
  const parsed = queue.map((a) => ActionSchema.safeParse(a));
  const actions = parsed.flatMap((p) => (p.success ? [p.data as Action] : []));
  // The validator answers in its canonical order, with its own parsed copies: match outcomes back to the queue by
  // content (both sides have been through the schema, so equal actions serialise alike).
  const byContent = new Map<string, ActionOutcome[]>();
  for (const o of validateActions(game, actions)) {
    const key = JSON.stringify(o.action);
    byContent.set(key, [...(byContent.get(key) ?? []), o]);
  }
  const items = parsed.map((p): QueueItemCheck => {
    if (!p.success) return { text: "An action the engine does not recognise", ok: false, reason: "not a valid action" };
    const o = byContent.get(JSON.stringify(p.data))?.shift();
    const text = describeAction(game, p.data as Action);
    if (!o) return { text, ok: false, reason: "no verdict from the engine" };
    return { text, ok: o.status === "applied", reason: o.status === "applied" ? null : o.reason ?? "rejected" };
  });
  const used = new Map<JurisdictionId, number>();
  for (const a of actions) {
    const cost = actionCost(a);
    if (cost > 0) used.set(actionJurisdiction(game, a), (used.get(actionJurisdiction(game, a)) ?? 0) + cost);
  }
  const slots = [...used].map(([j, n]) => ({ place: place(game, j), used: n, limit: actionLimit(j) }));
  return { items, slots, error: null };
}

export interface PredictionResult {
  text: string;
  prediction: PredictionText | null;
  error: string | null;
}

/** What the engine expects one action to do, in words. */
export async function predictActionAction(id: string, action: unknown): Promise<PredictionResult> {
  const game = await loadGame(id);
  if (!game) return { text: "", prediction: null, error: "This game no longer exists." };
  const parsed = ActionSchema.safeParse(action);
  if (!parsed.success) return { text: "", prediction: null, error: "Not a valid action." };
  const a = parsed.data as Action;
  return { text: describeAction(game, a), prediction: describePrediction(game, predictAction(game, a)), error: null };
}

/** Play the quarter. On success the page reloads at the new turn; otherwise the reason comes back. */
export async function endQuarterAction(id: string, turn: number, queue: unknown[]): Promise<{ error: string | null }> {
  try {
    await advanceGame(id, turn, queue);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(`/game/${id}`);
  return { error: null };
}
