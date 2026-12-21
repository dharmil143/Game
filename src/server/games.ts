/**
 * The web front end's access to the engine, server-side only: create, load and advance games and keep them in a
 * SaveStore. The game state stays on the server; pages and server actions read it through here and send the
 * browser plain view data (catalogue options, presentation text). Every decision is the engine's:
 * `availableActions` proposes, `validateActions` and `processTurn` decide, `predictAction` predicts.
 *
 * ONE SERVER PROCESS. The parsed-game cache and the per-game locks are per process (on globalThis). The store's
 * compare-and-set on the turn backs the "one quarter per page" rule, and a cached game is checked against the
 * stored turn before use, but FileStore's check-then-rename is only atomic within this process. Running several
 * instances (serverless, multiple workers) needs a store whose compare-and-set is atomic (store.ts).
 *
 * Cached games are shared between requests and must never be changed: the engine reads its input and returns a
 * new state. Outside production every cached game is deep-frozen, so a stray write throws in development and tests.
 *
 * OWNERS. Every function takes `owner`, the visitor's session id (session.ts; never from the browser's input), and
 * reaches only that session's games: another session's game id is "no such game".
 *
 * LIMITS. A session keeps at most `maxGames()` games (VERIDIA_MAX_GAMES, default 10), checked and created under
 * the session's lock so parallel starts cannot overshoot. A visitor can always drop the cookie for a fresh session,
 * so the server also keeps at most `maxTotalGames()` (VERIDIA_MAX_TOTAL_GAMES, default 5000), and `sweep` removes
 * sessions with no save in `sessionDays()` (VERIDIA_SESSION_DAYS, default 180). The sweep runs at most hourly,
 * when a game is created, and recounts the total; creations and deletions keep the count in between.
 */
import { randomUUID } from "node:crypto";
import { join } from "node:path";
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
import { FileStore, isSaveId, type SaveMeta, type SaveStore } from "./store.js";

export { isSaveId };

const store: SaveStore = new FileStore(process.env.VERIDIA_SAVE_DIR ?? join(process.cwd(), "saves", "web"));

/**
 * Parsed games, newest last. A late save is ~5 MB of JSON and checked in full on loading, so the games in play
 * are kept parsed. Held on globalThis so Next.js's module reloads in development don't drop it.
 */
const CACHE_SIZE = 4;
const cache: Map<string, GameState> = ((globalThis as { __veridiaGames?: Map<string, GameState> }).__veridiaGames ??= new Map());

/** One quarter at a time per game, one new game at a time per session: a second request waits for the first. */
const locks: Map<string, Promise<unknown>> = ((globalThis as { __veridiaLocks?: Map<string, Promise<unknown>> }).__veridiaLocks ??= new Map());

/** Run `work` after any earlier work under the same key has finished (whether it succeeded or not). */
async function serialised<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(work);
  locks.set(key, current);
  try {
    return await current;
  } finally {
    if (locks.get(key) === current) locks.delete(key);
  }
}

/** Housekeeping state: the server-wide game count (null until the first sweep) and when the last sweep ran. */
const house: { total: number | null; sweptAt: number } = ((globalThis as { __veridiaHouse?: { total: number | null; sweptAt: number } }).__veridiaHouse ??= { total: null, sweptAt: 0 });
const SWEEP_EVERY_MS = 60 * 60 * 1000;

/** Freeze a game in place (development and tests only); objects already frozen, such as shared history records, are skipped. */
function deepFreeze(value: unknown): void {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const v of Object.values(value)) deepFreeze(v);
}

/** Cache and lock key: a game is only ever found under its owner. */
const keyOf = (owner: string, id: string) => `${owner}/${id}`;

function remember(key: string, game: GameState): void {
  if (process.env.NODE_ENV !== "production") deepFreeze(game);
  cache.delete(key);
  cache.set(key, game);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
}

function metaOf(id: string, game: GameState): SaveMeta {
  const party = game.parties[game.playerPartyId]!;
  return { id, partyId: party.id, partyName: party.name, turn: game.turn, date: date(game, game.turn), seed: game.seed, savedAt: new Date().toISOString() };
}

/** Save the game if the stored one is still at `expectedTurn` (null: a new game); throws StaleSaveError otherwise. */
async function persist(owner: string, id: string, game: GameState, expectedTurn: number | null): Promise<void> {
  await store.save(owner, metaOf(id, game), serializeGame(game), expectedTurn);
  remember(keyOf(owner, id), game);
}

/** The session's games, newest first; none without a valid session. */
export const listGames = (owner: string): Promise<SaveMeta[]> => (isSaveId(owner) ? store.list(owner) : Promise.resolve([]));

/** Most games one session may keep at once. */
export function maxGames(): number {
  const n = Number(process.env.VERIDIA_MAX_GAMES);
  return Number.isInteger(n) && n > 0 ? n : 10;
}

export class TooManyGamesError extends Error {
  constructor(readonly max: number) {
    super(`You already have ${max} saved ${max === 1 ? "game" : "games"}, the most one browser can keep. Delete one to start another.`);
    this.name = "TooManyGamesError";
  }
}

/** Most games the whole server keeps. */
export function maxTotalGames(): number {
  const n = Number(process.env.VERIDIA_MAX_TOTAL_GAMES);
  return Number.isInteger(n) && n > 0 ? n : 5000;
}

/** Days without a save after which a session and its games are removed. */
export function sessionDays(): number {
  const n = Number(process.env.VERIDIA_SESSION_DAYS);
  return Number.isFinite(n) && n > 0 ? n : 180;
}

export class ServerFullError extends Error {
  constructor() {
    super("The server is keeping as many games as it can right now. Try again later, or delete one of yours.");
    this.name = "ServerFullError";
  }
}

/**
 * Remove sessions with no save in `sessionDays()` and recount every game kept. Runs when called with `force`, or at
 * most once an hour otherwise. Returns how many sessions it removed.
 */
export async function sweep(force = false, now = Date.now()): Promise<number> {
  if (!force && house.total !== null && now - house.sweptAt < SWEEP_EVERY_MS) return 0;
  house.sweptAt = now;
  const cutoff = now - sessionDays() * 24 * 60 * 60 * 1000;
  let removed = 0;
  let total = 0;
  for (const s of await store.sessions()) {
    if (s.lastSaved < cutoff) {
      await store.removeSession(s.owner);
      for (const key of cache.keys()) if (key.startsWith(`${s.owner}/`)) cache.delete(key);
      removed++;
    } else total += s.games;
  }
  house.total = total;
  return removed;
}

/** Saves from before sessions, which no one can see (the home page mentions them). */
export const orphanedSaves = (): Promise<number> => store.orphans();

/** Refuse a new game when the session, or the server, already keeps the most it may. Called under the session's lock. */
async function roomFor(owner: string): Promise<void> {
  if (!isSaveId(owner)) throw new Error("No session.");
  const max = maxGames();
  if ((await store.list(owner)).length >= max) throw new TooManyGamesError(max);
  await sweep();
  if ((house.total ?? 0) >= maxTotalGames()) throw new ServerFullError();
}

/** Create a game under the session's lock: the room check and the first save cannot interleave with another start. */
function create(owner: string, game: () => GameState): Promise<string> {
  return serialised(`${owner}/+new`, async () => {
    await roomFor(owner);
    const id = randomUUID();
    await persist(owner, id, game(), null);
    if (house.total !== null) house.total++;
    return id;
  });
}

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

export async function createGame(owner: string, seed: string, partyId: string): Promise<string> {
  if (!playableParties().some((p) => p.id === partyId)) throw new Error(`Unknown party: ${partyId}`);
  return create(owner, () => initializeWorld({ seed: seed.trim() || "veridia", player: { kind: "existing", partyId } }));
}

/** A new game as a party the player founds. The input is untrusted: it must parse with the engine's NewPartySchema. */
export async function createFoundedGame(owner: string, seed: string, raw: unknown): Promise<string> {
  const parsed = NewPartySchema.safeParse(raw);
  if (!parsed.success) throw new Error("The new party's details are not valid.");
  return create(owner, () => initializeWorld({ seed: seed.trim() || "veridia", player: { kind: "new", party: parsed.data } }));
}

/**
 * The game, or null if there is no such save. A damaged save throws the engine's SaveError. A cached game is used
 * only while the store still holds the same turn (a cheap metadata read), so another process's quarter is seen.
 */
export async function loadGame(owner: string, id: string): Promise<GameState | null> {
  if (!isSaveId(owner) || !isSaveId(id)) return null;
  const key = keyOf(owner, id);
  const cached = cache.get(key);
  if (cached) {
    const head = await store.head(owner, id);
    if (head?.turn === cached.turn) {
      remember(key, cached);
      return cached;
    }
    cache.delete(key);
  }
  const json = await store.load(owner, id);
  if (json === null) return null;
  const game = deserializeGame(json);
  remember(key, game);
  return game;
}

export async function deleteGame(owner: string, id: string): Promise<void> {
  if (!isSaveId(owner) || !isSaveId(id)) return;
  cache.delete(keyOf(owner, id));
  const existed = (await store.list(owner)).some((m) => m.id === id);
  await store.remove(owner, id);
  if (existed && house.total !== null) house.total = Math.max(0, house.total - 1);
}

/**
 * Play the quarter with the player's queued actions. They come from the browser, so they are untrusted:
 * they must parse with the engine's ActionSchema (or the whole queue is refused), then `processTurn` checks
 * ownership and validates each one, and records any it rejects. Refused if the game has moved on since the page
 * was drawn (checked here, and again by the store's compare-and-set), so a double click cannot play two quarters.
 */
export async function advanceGame(owner: string, id: string, expectedTurn: number, actions: readonly unknown[]): Promise<GameState> {
  const parsed = ActionSchema.array().safeParse(actions);
  if (!parsed.success) throw new Error("The queue holds an action the engine does not recognise.");
  const run = async (): Promise<GameState> => {
    const game = await loadGame(owner, id);
    if (!game) throw new Error("No such game.");
    if (game.turn !== expectedTurn) throw new Error(`This game is already at turn ${game.turn}.`);
    const next = processTurn(game, parsed.data).state;
    await persist(owner, id, next, expectedTurn);
    return next;
  };
  return serialised(keyOf(owner, id), run);
}
