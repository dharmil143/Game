/**
 * The web front end's server layer (src/server): saves round-trip through the store with compare-and-set on the
 * turn, a quarter is played once per page, the queue check and predictions follow processTurn's rules, and the
 * catalogue view carries every option the engine offers. Every game belongs to one session, and no other reaches it.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ActionSchema,
  SaveError,
  availableActions,
  checkInvariants,
  serializeGame,
  validateActions,
  validateQueue,
  type Action,
  type ActionOption,
  type GameState,
} from "../src/simulation/index.js";
import { CATEGORY_ORDER, readableReason } from "../src/presentation/index.js";
import { FileStore, StaleSaveError, type SaveMeta } from "../src/server/store.js";
import { isSessionId } from "../src/server/sessionId.js";
import { NOT_YOURS, checkQueue, predictFor } from "../src/server/queue.js";
import { catalogueView } from "../src/server/views.js";
import { newGame } from "./helpers.js";

const dir = mkdtempSync(join(tmpdir(), "veridia-web-"));
/** Two visitors' sessions. */
const ME = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000b2";
let games: typeof import("../src/server/games.js");

beforeAll(async () => {
  process.env.VERIDIA_SAVE_DIR = dir;
  games = await import("../src/server/games.js");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const clean = (text: string) => text.length > 0 && !/undefined|NaN|Infinity/.test(text);
const federalSlot = (o: ActionOption) => !o.problem && o.cost === 1 && o.jurisdictionId === "federal";

/** Federal one-slot moves that the engine accepts together, built up one at a time, until the slots run out. */
function fullFederalQueue(game: GameState): { queue: Action[]; spare: Action[] } {
  const queue: Action[] = [];
  const spare: Action[] = [];
  const used = new Set<string>();
  for (const o of availableActions(game, game.playerPartyId).filter(federalSlot)) {
    if (used.has(o.group)) continue;
    used.add(o.group);
    if (queue.length < 4 && checkQueue(game, [...queue, o.action]).items.every((i) => i.ok)) queue.push(o.action);
    else if (queue.length === 4 && spare.length < 2) spare.push(o.action);
  }
  return { queue, spare };
}

describe("saves and quarters", () => {
  it("creates, lists, plays a full queue and deletes a game, with the invariants intact", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    expect((await games.listGames(ME)).find((m) => m.id === id)).toMatchObject({ partyId: "sdp", turn: 0, seed: "web" });

    const game = (await games.loadGame(ME, id))!;
    const { queue } = fullFederalQueue(game);
    expect(queue.length).toBe(4);
    const next = await games.advanceGame(ME, id, 0, queue);
    expect(next.turn).toBe(1);
    const own = next.history[1]!.actions.filter((o) => o.action.partyId === "sdp" && !("standing" in o.action && o.action.standing));
    expect(own.length).toBe(4);
    expect(own.every((o) => o.status === "applied")).toBe(true);
    expect(checkInvariants(next)).toEqual([]);
    expect((await games.listGames(ME)).find((m) => m.id === id)!.turn).toBe(1);

    // A second submission for the turn the page showed is refused rather than playing another quarter.
    await expect(games.advanceGame(ME, id, 0, [])).rejects.toThrow(/already at turn 1/);
    expect((await games.loadGame(ME, id))!.turn).toBe(1);

    await games.deleteGame(ME, id);
    expect(await games.loadGame(ME, id)).toBeNull();
    expect(readdirSync(join(dir, ME)).filter((f) => f.startsWith(id))).toEqual([]);
  }, 60_000);

  it("plays one quarter for two simultaneous submissions", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    const results = await Promise.allSettled([games.advanceGame(ME, id, 0, []), games.advanceGame(ME, id, 0, [])]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await games.loadGame(ME, id))!.turn).toBe(1);
  }, 60_000);

  it("sees a quarter played by another process, and refuses to overwrite it", async () => {
    const id = await games.createGame(ME, "web", "lib");
    const cached = (await games.loadGame(ME, id))!;
    // Another server process plays the quarter and saves it through its own store.
    const other = new FileStore(dir);
    const advanced = (await import("../src/simulation/index.js")).processTurn(cached, []).state;
    const meta: SaveMeta = { ...(await other.head(ME, id))!, turn: 1, savedAt: new Date().toISOString() };
    await other.save(ME, meta, serializeGame(advanced), 0);
    // This process's cache is stale: loading sees turn 1, and a submission for turn 0 is refused.
    expect((await games.loadGame(ME, id))!.turn).toBe(1);
    await expect(games.advanceGame(ME, id, 0, [])).rejects.toThrow(/already at turn 1/);
    // The store itself refuses a write that expects an older turn, or a new game over an existing one.
    await expect(other.save(ME, meta, serializeGame(advanced), 0)).rejects.toBeInstanceOf(StaleSaveError);
    await expect(other.save(ME, meta, serializeGame(advanced), null)).rejects.toBeInstanceOf(StaleSaveError);
  }, 60_000);

  it("refuses a queue holding something that is not an action, ids that are not save ids, and unknown parties", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    await expect(games.advanceGame(ME, id, 0, [null])).rejects.toThrow(/does not recognise/);
    await expect(games.advanceGame(ME, id, 0, [{ type: "noSuchAction", partyId: "sdp" }])).rejects.toThrow(/does not recognise/);
    expect((await games.loadGame(ME, id))!.turn).toBe(0);
    expect(await games.loadGame(ME, "../../etc/passwd")).toBeNull();
    await expect(games.createGame(ME, "web", "nobody")).rejects.toThrow(/Unknown party/);
  });

  it("records another party's action as rejected rather than acting for it", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    const game = (await games.loadGame(ME, id))!;
    const theirs = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!.action;
    const next = await games.advanceGame(ME, id, 0, [theirs]);
    expect(next.history[1]!.actions.some((o) => o.status === "rejected" && o.reason === NOT_YOURS)).toBe(true);
  }, 60_000);

  it("keeps cached games read-only outside production", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    const game = (await games.loadGame(ME, id))!;
    expect(Object.isFrozen(game) && Object.isFrozen(game.parties.sdp)).toBe(true);
    expect(() => {
      (game.parties.sdp as { cash: number }).cash = 0;
    }).toThrow();
  });

  it("reports a damaged save with the engine's SaveError, lists unreadable saves as damaged and ignores other files", async () => {
    const store = new FileStore(dir);
    const id = "00000000-0000-4000-8000-000000000001";
    await store.save(ME, { id, partyId: "sdp", partyName: "Damaged", turn: 3, date: "Q4 2027", seed: "x", savedAt: new Date().toISOString() }, "{not json", null);
    await expect(games.loadGame(ME, id)).rejects.toBeInstanceOf(SaveError);
    writeFileSync(join(dir, ME, "00000000-0000-4000-8000-000000000002.json"), "garbage with no header");
    writeFileSync(join(dir, ME, "notes.json"), "{}\n{}");
    const listed = await games.listGames(ME);
    expect(listed.map((m) => m.id)).toContain(id);
    expect(listed.find((m) => m.id === "00000000-0000-4000-8000-000000000002")).toMatchObject({ damaged: true });
    expect(listed.map((m) => m.id)).not.toContain("notes");
  });
});

describe("sessions", () => {
  it("keeps each session's games to itself: another session cannot list, load, play or delete them", async () => {
    const id = await games.createGame(ME, "web", "sdp");
    expect((await games.listGames(OTHER)).map((m) => m.id)).not.toContain(id);
    expect(await games.loadGame(OTHER, id)).toBeNull();
    await expect(games.advanceGame(OTHER, id, 0, [])).rejects.toThrow(/No such game/);
    await games.deleteGame(OTHER, id);
    expect((await games.loadGame(ME, id))!.turn).toBe(0);
    // A session id that is not one of ours reaches nothing, and cannot name a path.
    expect(await games.listGames("../..")).toEqual([]);
    expect(await games.loadGame("../..", id)).toBeNull();
    await expect(games.createGame("not-a-session", "web", "sdp")).rejects.toThrow();
  });

  it("reads the session in every server action that touches a game", () => {
    const source = readFileSync(join(process.cwd(), "src/app/actions.ts"), "utf8");
    const actions = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{([\s\S]*?)\n\}/g)];
    expect(actions.length).toBeGreaterThan(5);
    for (const [, name, body] of actions) {
      // The founding preview builds a throwaway world and touches no save.
      if (name === "previewFoundingAction") continue;
      expect(body, name).toMatch(/requireSession\(\)/);
    }
  });

  it("ignores saves from before sessions, loose in the top folder", async () => {
    const loose = "00000000-0000-4000-8000-000000000003";
    writeFileSync(join(dir, `${loose}.json`), `${JSON.stringify({ id: loose, partyId: "sdp", partyName: "Old", turn: 1, date: "Q1 2027", seed: "x", savedAt: new Date().toISOString() })}\n{}`);
    expect((await games.listGames(ME)).map((m) => m.id)).not.toContain(loose);
    expect(await games.loadGame(ME, loose)).toBeNull();
  });

  it("caps the games one session keeps, and frees a place when one is deleted", async () => {
    const owner = "00000000-0000-4000-8000-0000000000c0";
    process.env.VERIDIA_MAX_GAMES = "2";
    try {
      const first = await games.createGame(owner, "web", "sdp");
      await games.createGame(owner, "web", "lib");
      await expect(games.createGame(owner, "web", "cu")).rejects.toBeInstanceOf(games.TooManyGamesError);
      expect(await games.createGame("00000000-0000-4000-8000-0000000000d0", "web", "cu")).toBeTruthy(); // other sessions are unaffected
      await games.deleteGame(owner, first);
      expect(await games.createGame(owner, "web", "cu")).toBeTruthy();
    } finally {
      delete process.env.VERIDIA_MAX_GAMES;
    }
  });

  it("holds the cap when one session starts several games at once", async () => {
    const owner = "00000000-0000-4000-8000-0000000000c1";
    process.env.VERIDIA_MAX_GAMES = "2";
    try {
      const results = await Promise.allSettled(["sdp", "lib", "cu", "sdp", "lib"].map((p) => games.createGame(owner, "race", p)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
      for (const r of results.filter((r) => r.status === "rejected")) expect(r.reason).toBeInstanceOf(games.TooManyGamesError);
      expect(await games.listGames(owner)).toHaveLength(2);
    } finally {
      delete process.env.VERIDIA_MAX_GAMES;
    }
  });

  it("lists a damaged save, counts it toward the cap and lets the session delete it", async () => {
    const owner = "00000000-0000-4000-8000-0000000000c2";
    const broken = "00000000-0000-4000-8000-0000000000e1";
    mkdirSync(join(dir, owner), { recursive: true });
    writeFileSync(join(dir, owner, `${broken}.json`), "not a save");
    process.env.VERIDIA_MAX_GAMES = "1";
    try {
      expect(await games.listGames(owner)).toEqual([expect.objectContaining({ id: broken, damaged: true })]);
      await expect(games.createGame(owner, "web", "sdp")).rejects.toBeInstanceOf(games.TooManyGamesError);
      await games.deleteGame(owner, broken);
      expect(existsSync(join(dir, owner, `${broken}.json`))).toBe(false);
      expect(await games.createGame(owner, "web", "sdp")).toBeTruthy();
    } finally {
      delete process.env.VERIDIA_MAX_GAMES;
    }
  });

  it("accepts only real UUIDs as session ids", () => {
    expect(isSessionId(ME)).toBe(true);
    expect(isSessionId(crypto.randomUUID())).toBe(true);
    for (const odd of ["-".repeat(36), "0".repeat(36), "00000000-0000-4000-8000-0000000000A1", "00000000-0000-4000-8000-0000000000a1x", "../../00000000-0000-4000-8000-00000000", "", undefined, null]) {
      expect(isSessionId(odd), String(odd)).toBe(false);
    }
  });

  it("refuses new games once the server keeps its most, and sweeps sessions left unsaved too long", async () => {
    const stale = "00000000-0000-4000-8000-0000000000f1";
    const staleSave = await games.createGame(stale, "web", "sdp");
    const old = new Date(Date.now() - (games.sessionDays() + 1) * 24 * 60 * 60 * 1000);
    utimesSync(join(dir, stale, `${staleSave}.json`), old, old);
    expect(await games.sweep(true)).toBe(1);
    expect(existsSync(join(dir, stale))).toBe(false);
    expect(await games.listGames(ME)).not.toHaveLength(0); // recent sessions stay

    const kept = (await Promise.all([ME, OTHER].map((o) => games.listGames(o)))).flat().length;
    process.env.VERIDIA_MAX_TOTAL_GAMES = String(kept); // at most this many, and more than this are kept already
    try {
      await expect(games.createGame("00000000-0000-4000-8000-0000000000f2", "web", "sdp")).rejects.toBeInstanceOf(games.ServerFullError);
    } finally {
      delete process.env.VERIDIA_MAX_TOTAL_GAMES;
    }
  });
});

describe("queue check and predictions", () => {
  const game = newGame("web-queue", { kind: "existing", partyId: "sdp" });

  it("answers per item, in queue order, as processTurn will: slots, duplicates, other parties, malformed items", () => {
    const { queue, spare } = fullFederalQueue(game);
    const foreign = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!.action;
    const submitted: unknown[] = [foreign, ...queue, spare[0]!, queue[0]!];
    const check = checkQueue(game, submitted);
    expect(check.items.map((i) => i.ok)).toEqual([false, true, true, true, true, false, false]);
    expect(check.items[0]!.reason).toBe(readableReason(game, NOT_YOURS));
    expect(check.items[5]!.reason).toMatch(/action|slot|limit/i);
    expect(check.items.every((i) => i.reason !== "no verdict from the engine" && clean(i.text))).toBe(true);
    // Only accepted moves use slots: four of four, though six federal moves were queued.
    expect(check.slots).toEqual([{ place: "Federal", used: 4, limit: 4 }]);
    expect(check.blocked).toBeNull();

    const blocked = checkQueue(game, [queue[0]!, { type: "noSuchAction" }]);
    expect(blocked.items.map((i) => i.ok)).toEqual([true, false]);
    expect(blocked.blocked).toMatch(/Remove it/);
  });

  it("gives validateQueue the same verdicts as validateActions, aligned with the submission", () => {
    const { queue, spare } = fullFederalQueue(game);
    const foreign = availableActions(game, "lib").filter((o) => !o.problem && o.cost > 0).slice(0, 2).map((o) => o.action);
    const submitted: unknown[] = [spare[0]!, foreign[0]!, ...queue.slice().reverse(), { type: "nonsense" }, foreign[1]!, queue[1]!];
    const aligned = validateQueue(game, submitted);
    expect(aligned.length).toBe(submitted.length);
    submitted.forEach((raw, i) => {
      const parsed = ActionSchema.safeParse(raw);
      if (parsed.success) expect(aligned[i]!.action).toEqual(parsed.data);
      else expect(aligned[i]!.status).toBe("rejected");
    });
    const key = (o: { status: string; action: unknown }) => `${o.status}:${JSON.stringify(o.action)}`;
    expect(aligned.map(key).sort()).toEqual(validateActions(game, submitted).map(key).sort());
  });

  it("predicts the player's own moves only", () => {
    const own = availableActions(game, "sdp").find((o) => !o.problem && o.cost > 0)!.action;
    const p = predictFor(game, own);
    expect(p.error).toBeNull();
    expect(p.prediction!.ok).toBe(true);
    expect(clean(p.text)).toBe(true);
    const theirs = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!.action;
    expect(predictFor(game, theirs)).toMatchObject({ prediction: null, error: expect.stringContaining(NOT_YOURS) });
    expect(predictFor(game, { type: "nonsense" })).toMatchObject({ prediction: null, error: "Not a valid action." });
  });

  it("lists every catalogue option once, by category in display order, with readable labels and ranges", () => {
    const view = catalogueView(game);
    const options = availableActions(game, "sdp");
    expect(view.flatMap((c) => c.options.map((o) => o.key)).sort()).toEqual(options.map((o) => o.key).sort());
    expect(view.map((c) => c.category)).toEqual(CATEGORY_ORDER.filter((c) => view.some((v) => v.category === c)));
    for (const c of view) {
      expect(c.options.every((o) => o.category === c.category)).toBe(true);
      for (const o of c.options) {
        expect(clean(o.label) && clean(o.place) && clean(o.explanation) && clean(o.timing), o.key).toBe(true);
        expect(o.scope).toBe(o.category === "party" || o.category === "campaign" ? "party" : o.action.partyId && o.place === "Federal" ? "federal" : "state");
        for (const a of o.amounts) expect(clean(a.label) && clean(a.minText) && clean(a.maxText) && a.min <= a.max, `${o.key} ${a.field}`).toBe(true);
        for (const ch of o.choices) expect(ch.options.length > 0 && ch.options.every((x) => clean(x.text)), `${o.key} ${ch.field}`).toBe(true);
      }
    }
    // Plain data: it survives the trip to the browser unchanged.
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it("names queued moves and predictions with the same imperative title the catalogue shows", () => {
    const options = catalogueView(game).flatMap((c) => c.options).filter((o) => !o.problem).slice(0, 3);
    const check = checkQueue(game, options.map((o) => o.action));
    expect(check.items.map((i) => i.text)).toEqual(options.map((o) => o.label));
    const p = predictFor(game, options[0]!.action);
    expect(p.text).toBe(options[0]!.label);
    expect(p.prediction?.certaintyNote.length).toBeGreaterThan(0);
  });
});
