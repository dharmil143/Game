/**
 * The front end's way into the engine, all in the browser: thin async wrappers over src/browser, named as the
 * components use them. They load the game in play by id (kept parsed by games.ts) and return plain view data and
 * presentation text; no component reads the engine's state through here.
 */
import { advanceGame, createFoundedGame, createGame, deleteGame, loadGame } from "../browser/games";
import { checkQueue, predictFor, type PredictionResult, type QueueCheck } from "../browser/queue";
import { negotiate, type NegotiationResult } from "../browser/negotiation";
import { foundingPreview, type FoundingPreview } from "../presentation/founding";

export type { PredictionResult, QueueCheck, QueueItemCheck } from "../browser/queue";
export type { NegotiationResult } from "../browser/negotiation";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Start a game as an established party; returns its id. */
export const newGameAction = (seed: string, partyId: string): Promise<string> => createGame(seed, partyId);

/** Found a new party and start a game as it; returns its id. */
export const foundPartyAction = (seed: string, party: unknown): Promise<string> => createFoundedGame(seed, party);

/** What a party founded with these details would start with (the engine founds it in a preview world). */
export async function previewFoundingAction(input: unknown): Promise<FoundingPreview> {
  return foundingPreview(input);
}

export const deleteGameAction = (id: string): Promise<void> => deleteGame(id);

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

/** Play the quarter. On success every open view of the game moves to the new turn (onGameSaved); otherwise the reason comes back. */
export async function endQuarterAction(id: string, turn: number, queue: unknown[]): Promise<{ error: string | null }> {
  try {
    await advanceGame(id, turn, Array.isArray(queue) ? queue : []);
    return { error: null };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Coalition talks: draft, read and adjust terms. Nothing is proposed until the player queues the proposal. */
export async function negotiateAction(id: string, request: unknown): Promise<NegotiationResult> {
  const game = await loadGame(id);
  if (!game) return { terms: null, view: null, options: null, error: "This game no longer exists." };
  return negotiate(game, request);
}
