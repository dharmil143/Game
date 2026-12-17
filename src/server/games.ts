/**
 * The web front end's access to the engine, server-side only: create, load and advance games and keep them in a
 * SaveStore. The game state stays on the server; pages and server actions read it through here and send the
 * browser plain view data (catalogue options, presentation text). Every decision is the engine's:
 * `availableActions` proposes, `validateActions` and `processTurn` decide, `predictAction` predicts.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  ActionSchema,
  deserializeGame,
  initializeWorld,
  partiesOf,
  processTurn,
  serializeGame,
  type GameState,
} from "../simulation/index.js";
import { date } from "../presentation/index.js";
import { FileStore, isSaveId, type SaveMeta, type SaveStore } from "./store.js";

const store: SaveStore = new FileStore(process.env.VERIDIA_SAVE_DIR ?? join(process.cwd(), "saves", "web"));

/**
 * Parsed games, newest last. A late save is ~5 MB of JSON and checked in full on loading, so the games in play
 * are kept parsed. Held on globalThis so Next.js's module reloads in development don't drop it.
 */
const CACHE_SIZE = 4;
const cache: Map<string, GameState> = ((globalThis as { __veridiaGames?: Map<string, GameState> }).__veridiaGames ??= new Map());

/** One quarter at a time per game: a second request waits for the first. */
const locks: Map<string, Promise<unknown>> = ((globalThis as { __veridiaLocks?: Map<string, Promise<unknown>> }).__veridiaLocks ??= new Map());

function remember(id: string, game: GameState): void {
  cache.delete(id);
  cache.set(id, game);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
}

function metaOf(id: string, game: GameState): SaveMeta {
  const party = game.parties[game.playerPartyId]!;
  return { id, partyId: party.id, partyName: party.name, turn: game.turn, date: date(game, game.turn), seed: game.seed, savedAt: new Date().toISOString() };
}

async function persist(id: string, game: GameState): Promise<void> {
  await store.save(metaOf(id, game), serializeGame(game));
  remember(id, game);
}

export const listGames = (): Promise<SaveMeta[]> => store.list();

/** The parties a new game can be played as (the opening is the same for every seed). */
export function playableParties(): Array<{ id: string; name: string; shortName: string; scope: string; federalSeats: number }> {
  const preview = initializeWorld({ seed: "veridia", player: { kind: "existing", partyId: "sdp" } });
  return partiesOf(preview).map((p) => ({ id: p.id, name: p.name, shortName: p.shortName, scope: p.scope, federalSeats: preview.federal.parliament.seats[p.id] ?? 0 }));
}

export async function createGame(seed: string, partyId: string): Promise<string> {
  if (!playableParties().some((p) => p.id === partyId)) throw new Error(`Unknown party: ${partyId}`);
  const id = randomUUID();
  await persist(id, initializeWorld({ seed: seed.trim() || "veridia", player: { kind: "existing", partyId } }));
  return id;
}

/** The game, or null if there is no such save. A damaged save throws the engine's SaveError. */
export async function loadGame(id: string): Promise<GameState | null> {
  if (!isSaveId(id)) return null;
  const cached = cache.get(id);
  if (cached) {
    remember(id, cached);
    return cached;
  }
  const json = await store.load(id);
  if (json === null) return null;
  const game = deserializeGame(json);
  remember(id, game);
  return game;
}

export async function deleteGame(id: string): Promise<void> {
  if (!isSaveId(id)) return;
  cache.delete(id);
  await store.remove(id);
}

/**
 * Play the quarter with the player's queued actions. They come from the browser, so they are untrusted:
 * they must parse with the engine's ActionSchema (or the whole queue is refused), then `processTurn` checks
 * ownership and validates each one, and records any it rejects. Refused if the game has moved on since the page was drawn, so a double click cannot play two quarters.
 */
export async function advanceGame(id: string, expectedTurn: number, actions: readonly unknown[]): Promise<GameState> {
  const parsed = ActionSchema.array().safeParse(actions);
  if (!parsed.success) throw new Error("The queue holds an action the engine does not recognise.");
  const run = async (): Promise<GameState> => {
    const game = await loadGame(id);
    if (!game) throw new Error("No such game.");
    if (game.turn !== expectedTurn) throw new Error(`This game is already at turn ${game.turn}.`);
    const next = processTurn(game, parsed.data).state;
    await persist(id, next);
    return next;
  };
  const previous = locks.get(id) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(run);
  locks.set(id, current);
  try {
    return await current;
  } finally {
    if (locks.get(id) === current) locks.delete(id);
  }
}
