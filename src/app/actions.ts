"use server";
/**
 * Server actions: the browser's only way into the engine. Inputs are untrusted (ids, seeds and actions from a
 * form or the queue) and are checked here, in src/server, or by the engine; outputs are plain view data and
 * presentation text.
 *
 * LOCAL PLAY ONLY. There are no accounts: any visitor can list, play, predict for and delete any game by its id.
 * That is fine on your own machine (`npm run dev` / `npm start` on localhost). Before the app is hosted for
 * others, games need an owner (a Supabase user id on the save) and every action here must check it.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { advanceGame, createGame, deleteGame, loadGame } from "../server/games.js";
import { checkQueue, predictFor, type PredictionResult, type QueueCheck } from "../server/queue.js";
import { negotiate, type NegotiationResult } from "../server/negotiation.js";

export type { PredictionResult, QueueCheck, QueueItemCheck } from "../server/queue.js";
export type { NegotiationResult } from "../server/negotiation.js";

export async function newGameAction(form: FormData): Promise<void> {
  const id = await createGame(String(form.get("seed") ?? ""), String(form.get("party") ?? ""));
  redirect(`/game/${id}`);
}

export async function deleteGameAction(form: FormData): Promise<void> {
  await deleteGame(String(form.get("id") ?? ""));
  revalidatePath("/");
}

/** The engine's verdict on the whole queue, as it will be submitted (slots, money and clashes included). */
export async function checkQueueAction(id: string, queue: unknown[]): Promise<QueueCheck> {
  const game = await loadGame(id);
  if (!game) return { items: [], slots: [], blocked: null, error: "This game no longer exists." };
  return checkQueue(game, Array.isArray(queue) ? queue : []);
}

/** What the engine expects one move to do, in words. */
export async function predictActionAction(id: string, action: unknown): Promise<PredictionResult> {
  const game = await loadGame(id);
  if (!game) return { text: "", prediction: null, error: "This game no longer exists." };
  return predictFor(game, action);
}

/** Play the quarter. On success the page reloads at the new turn; otherwise the reason comes back. */
export async function endQuarterAction(id: string, turn: number, queue: unknown[]): Promise<{ error: string | null }> {
  try {
    await advanceGame(id, turn, Array.isArray(queue) ? queue : []);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(`/game/${id}`);
  return { error: null };
}

/** Coalition talks: draft, read and adjust terms. Nothing is proposed until the player queues the proposal. */
export async function negotiateAction(id: string, request: unknown): Promise<NegotiationResult> {
  const game = await loadGame(id);
  if (!game) return { terms: null, view: null, options: null, error: "This game no longer exists." };
  return negotiate(game, request);
}
