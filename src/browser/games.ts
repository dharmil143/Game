/**
 * The web front end's access to the engine: create, load and advance games and keep them in a SaveStore. It all
 * runs in the visitor's browser, so the game can be served as static files (GitHub Pages) and costs nothing to
 * host; each browser keeps its own games. Every decision is the engine's: `availableActions` proposes,
 * `validateActions` and `processTurn` decide, `predictAction` predicts.
 *
 * Framework-free (no React or Next.js), so tests drive it in Node with a MemoryStore (`useStore`).
 *
 * The game in play is kept parsed (a late save is a few MB of JSON, checked in full on loading) and is used only
 * while the store still holds the same turn, so a quarter played in another tab is seen. Games handed out are
 * shared and must never be changed: the engine reads its input and returns a new state. Outside production each
 * one is deep-frozen, so a stray write throws in development and tests.
 */
import {
  ActionSchema,
  NewPartySchema,
  deserializeGame,
  initializeWorld,
  partiesOf,
  processTurn,
  serializeGame,
  type GameState,
} from "../simulation/index.js";
import { date } from "../presentation/index.js";
import { IdbStore, MemoryStore, isSaveId, type SaveMeta, type SaveStore } from "./store.js";

export { isSaveId };

let store: SaveStore | null = null;
const theStore = (): SaveStore => (store ??= typeof indexedDB === "undefined" ? new MemoryStore() : new IdbStore());

/** Use another store (tests). Forgets the game in play. */
export function useStore(next: SaveStore): void {
  store = next;
  current = null;
}

/** The game in play, parsed. */
let current: { id: string; game: GameState } | null = null;

/** Called with every game saved (a new quarter), so an open page can show it. */
const listeners = new Set<(id: string, game: GameState) => void>();
export function onGameSaved(listener: (id: string, game: GameState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One quarter at a time per game: a second request waits for the first. */
const locks = new Map<string, Promise<unknown>>();
async function serialised<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(work);
  locks.set(key, run);
  try {
    return await run;
  } finally {
    if (locks.get(key) === run) locks.delete(key);
  }
}

/** Freeze a game in place (development and tests only); objects already frozen, such as shared history records, are skipped. */
function deepFreeze(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const v of Object.values(value)) deepFreeze(v);
}

function remember(id: string, game: GameState): GameState {
  if (process.env.NODE_ENV !== "production") deepFreeze(game);
  current = { id, game };
  return game;
}

function metaOf(id: string, game: GameState): SaveMeta {
  const party = game.parties[game.playerPartyId]!;
  return { id, partyId: party.id, partyName: party.name, turn: game.turn, date: date(game, game.turn), seed: game.seed, savedAt: new Date().toISOString() };
}

/** Save the game if the stored one is still at `expectedTurn` (null: a new game); throws StaleSaveError otherwise. */
async function persist(id: string, game: GameState, expectedTurn: number | null): Promise<void> {
  await theStore().save(metaOf(id, game), serializeGame(game), expectedTurn);
  remember(id, game);
  for (const listener of listeners) listener(id, game);
}

/** Ask the browser not to clear the saves when it runs short of space (it may say no; nothing depends on it). */
function keepSaves(): void {
  if (typeof navigator !== "undefined") void navigator.storage?.persist?.().catch(() => false);
}

/** This browser's games, newest first. */
export const listGames = (): Promise<SaveMeta[]> => theStore().list();

export interface PlayableParty {
  id: string;
  name: string;
  shortName: string;
  scope: string;
  federalSeats: number;
}

let playable: readonly PlayableParty[] | null = null;

/** The parties a new game can be played as (the opening is the same for every seed, so it is built once). */
export function playableParties(): readonly PlayableParty[] {
  if (!playable) {
    const preview = initializeWorld({ seed: "veridia", player: { kind: "existing", partyId: "sdp" } });
    playable = partiesOf(preview).map((p) => ({ id: p.id, name: p.name, shortName: p.shortName, scope: p.scope, federalSeats: preview.federal.parliament.seats[p.id] ?? 0 }));
  }
  return playable;
}

async function create(game: GameState): Promise<string> {
  const id = crypto.randomUUID();
  await persist(id, game, null);
  keepSaves();
  return id;
}

export async function createGame(seed: string, partyId: string): Promise<string> {
  if (!playableParties().some((p) => p.id === partyId)) throw new Error(`Unknown party: ${partyId}`);
  return create(initializeWorld({ seed: seed.trim() || "veridia", player: { kind: "existing", partyId } }));
}

/** A new game as a party the player founds. The details come from a form: they must parse with the engine's NewPartySchema. */
export async function createFoundedGame(seed: string, raw: unknown): Promise<string> {
  const parsed = NewPartySchema.safeParse(raw);
  if (!parsed.success) throw new Error("The new party's details are not valid.");
  return create(initializeWorld({ seed: seed.trim() || "veridia", player: { kind: "new", party: parsed.data } }));
}

/** The game, or null if there is no such save. A damaged save throws the engine's SaveError. */
export async function loadGame(id: string): Promise<GameState | null> {
  if (!isSaveId(id)) return null;
  if (current?.id === id) {
    const head = await theStore().head(id);
    if (head?.turn === current.game.turn) return current.game;
    current = null;
  }
  const json = await theStore().load(id);
  if (json === null) return null;
  return remember(id, deserializeGame(json));
}

export async function deleteGame(id: string): Promise<void> {
  if (!isSaveId(id)) return;
  if (current?.id === id) current = null;
  await theStore().remove(id);
}

/**
 * Play the quarter with the player's queued actions. The queue was kept in localStorage, so it is checked like any
 * outside input: it must parse with the engine's ActionSchema (or the whole queue is refused), then `processTurn`
 * checks ownership and validates each one, and records any it rejects. Refused if the game has moved on since the
 * page was drawn (checked here, and again by the store's compare-and-set), so a double click or a second tab
 * cannot play two quarters.
 */
export async function advanceGame(id: string, expectedTurn: number, actions: readonly unknown[]): Promise<GameState> {
  const parsed = ActionSchema.array().safeParse(actions);
  if (!parsed.success) throw new Error("The queue holds an action the engine does not recognise.");
  return serialised(id, async () => {
    const game = await loadGame(id);
    if (!game) throw new Error("No such game.");
    if (game.turn !== expectedTurn) throw new Error(`This game is already at turn ${game.turn}.`);
    const next = processTurn(game, parsed.data).state;
    await persist(id, next, expectedTurn);
    return next;
  });
}
