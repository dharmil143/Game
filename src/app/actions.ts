"use server";
/**
 * Server actions: the browser's only way into the engine. Inputs are untrusted (ids, seeds and actions from a
 * form or the queue) and are checked here, in src/server, or by the engine; outputs are plain view data and
 * presentation text.
 *
 * SESSIONS. There are no accounts. Every action reads the visitor's session from its cookie (requireSession) and
 * hands it to the game service, which only ever finds that session's games: a game id from another browser is
 * "no such game". The owner never comes from the action's arguments.
 */
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ServerFullError, TooManyGamesError, advanceGame, createFoundedGame, createGame, deleteGame, loadGame } from "../server/games.js";
import { requireSession } from "../server/session.js";
import { foundingPreview, type FoundingPreview } from "../presentation/index.js";
import { checkQueue, predictFor, type PredictionResult, type QueueCheck } from "../server/queue.js";
import { negotiate, type NegotiationResult } from "../server/negotiation.js";

export type { PredictionResult, QueueCheck, QueueItemCheck } from "../server/queue.js";
export type { NegotiationResult } from "../server/negotiation.js";

/** Start a game, or go back to the list (which says why) when the session keeps the most games it may. */
async function start(create: () => Promise<string>): Promise<never> {
  let id: string;
  try {
    id = await create();
  } catch (e) {
    if (e instanceof TooManyGamesError) redirect("/?full=1");
    if (e instanceof ServerFullError) redirect("/?full=server");
    throw e;
  }
  redirect(`/game/${id}`);
}

export async function newGameAction(form: FormData): Promise<void> {
  const owner = await requireSession();
  await start(() => createGame(owner, String(form.get("seed") ?? ""), String(form.get("party") ?? "")));
}

/** Found a new party and start a game as it. The details arrive as JSON from the founding form. */
export async function foundPartyAction(form: FormData): Promise<void> {
  let input: unknown = null;
  try {
    input = JSON.parse(String(form.get("party") ?? "null"));
  } catch {
    throw new Error("The new party's details could not be read.");
  }
  const owner = await requireSession();
  await start(() => createFoundedGame(owner, String(form.get("seed") ?? ""), input));
}

/** What a party founded with these details would start with (the engine founds it in a preview world). */
export async function previewFoundingAction(input: unknown): Promise<FoundingPreview> {
  return foundingPreview(input);
}

export async function deleteGameAction(form: FormData): Promise<void> {
  await deleteGame(await requireSession(), String(form.get("id") ?? ""));
  revalidatePath("/");
}

/** The engine's verdict on the whole queue, as it will be submitted (slots, money and clashes included). */
export async function checkQueueAction(id: string, queue: unknown[]): Promise<QueueCheck> {
  const game = await loadGame(await requireSession(), id);
  if (!game) return { items: [], slots: [], blocked: null, error: "This game no longer exists." };
  return checkQueue(game, Array.isArray(queue) ? queue : []);
}

/** What the engine expects one move to do, in words. */
export async function predictActionAction(id: string, action: unknown): Promise<PredictionResult> {
  const game = await loadGame(await requireSession(), id);
  if (!game) return { text: "", prediction: null, error: "This game no longer exists." };
  return predictFor(game, action);
}

/** Play the quarter. On success the page reloads at the new turn; otherwise the reason comes back. */
export async function endQuarterAction(id: string, turn: number, queue: unknown[]): Promise<{ error: string | null }> {
  try {
    await advanceGame(await requireSession(), id, turn, Array.isArray(queue) ? queue : []);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  revalidatePath(`/game/${id}`);
  return { error: null };
}

/** Coalition talks: draft, read and adjust terms. Nothing is proposed until the player queues the proposal. */
export async function negotiateAction(id: string, request: unknown): Promise<NegotiationResult> {
  const game = await loadGame(await requireSession(), id);
  if (!game) return { terms: null, view: null, options: null, error: "This game no longer exists." };
  return negotiate(game, request);
}
