/**
 * The web front end's game layer (src/browser), run in Node with an in-memory store: saves round-trip with
 * compare-and-set on the turn, a quarter is played once per page, the queue check and predictions follow
 * processTurn's rules, and the catalogue view carries every option the engine offers. The site is static, so
 * nothing in the front end may need a server.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
import { MemoryStore, StaleSaveError, isSaveId, type SaveMeta } from "../src/browser/store.js";
import * as games from "../src/browser/games.js";
import { NOT_YOURS, checkQueue, predictFor } from "../src/browser/queue.js";
import { catalogueView } from "../src/browser/views.js";
import { newGame } from "./helpers.js";

const store = new MemoryStore();
games.useStore(store);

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
    const id = await games.createGame("web", "sdp");
    expect((await games.listGames()).find((m) => m.id === id)).toMatchObject({ partyId: "sdp", turn: 0, seed: "web" });

    const game = (await games.loadGame(id))!;
    const { queue } = fullFederalQueue(game);
    expect(queue.length).toBe(4);
    const next = await games.advanceGame(id, 0, queue);
    expect(next.turn).toBe(1);
    const own = next.history[1]!.actions.filter((o) => o.action.partyId === "sdp" && !("standing" in o.action && o.action.standing));
    expect(own.length).toBe(4);
    expect(own.every((o) => o.status === "applied")).toBe(true);
    expect(checkInvariants(next)).toEqual([]);
    expect((await games.listGames()).find((m) => m.id === id)!.turn).toBe(1);

    // A second submission for the turn the page showed is refused rather than playing another quarter.
    await expect(games.advanceGame(id, 0, [])).rejects.toThrow(/already at turn 1/);
    expect((await games.loadGame(id))!.turn).toBe(1);

    await games.deleteGame(id);
    expect(await games.loadGame(id)).toBeNull();
    expect(await store.load(id)).toBeNull();
  }, 60_000);

  it("plays one quarter for two simultaneous submissions", async () => {
    const id = await games.createGame("web", "sdp");
    const results = await Promise.allSettled([games.advanceGame(id, 0, []), games.advanceGame(id, 0, [])]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await games.loadGame(id))!.turn).toBe(1);
  }, 60_000);

  it("sees a quarter played in another tab, and refuses to overwrite it", async () => {
    const id = await games.createGame("web", "lib");
    const cached = (await games.loadGame(id))!;
    // Another tab plays the quarter and saves it to the same store.
    const other = store;
    const advanced = (await import("../src/simulation/index.js")).processTurn(cached, []).state;
    const meta: SaveMeta = { ...(await other.head(id))!, turn: 1, savedAt: new Date().toISOString() };
    await other.save(meta, serializeGame(advanced), 0);
    // The game in play is stale: loading sees turn 1, and a submission for turn 0 is refused.
    expect((await games.loadGame(id))!.turn).toBe(1);
    await expect(games.advanceGame(id, 0, [])).rejects.toThrow(/already at turn 1/);
    // The store itself refuses a write that expects an older turn, or a new game over an existing one.
    await expect(other.save(meta, serializeGame(advanced), 0)).rejects.toBeInstanceOf(StaleSaveError);
    await expect(other.save(meta, serializeGame(advanced), null)).rejects.toBeInstanceOf(StaleSaveError);
  }, 60_000);

  it("refuses a queue holding something that is not an action, ids that are not save ids, and unknown parties", async () => {
    const id = await games.createGame("web", "sdp");
    await expect(games.advanceGame(id, 0, [null])).rejects.toThrow(/does not recognise/);
    await expect(games.advanceGame(id, 0, [{ type: "noSuchAction", partyId: "sdp" }])).rejects.toThrow(/does not recognise/);
    expect((await games.loadGame(id))!.turn).toBe(0);
    expect(await games.loadGame("../../etc/passwd")).toBeNull();
    await expect(games.createGame("web", "nobody")).rejects.toThrow(/Unknown party/);
  });

  it("records another party's action as rejected rather than acting for it", async () => {
    const id = await games.createGame("web", "sdp");
    const game = (await games.loadGame(id))!;
    const theirs = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!.action;
    const next = await games.advanceGame(id, 0, [theirs]);
    expect(next.history[1]!.actions.some((o) => o.status === "rejected" && o.reason === NOT_YOURS)).toBe(true);
  }, 60_000);

  it("keeps cached games read-only outside production", async () => {
    const id = await games.createGame("web", "sdp");
    const game = (await games.loadGame(id))!;
    expect(Object.isFrozen(game) && Object.isFrozen(game.parties.sdp)).toBe(true);
    expect(() => {
      (game.parties.sdp as { cash: number }).cash = 0;
    }).toThrow();
  });

  it("reports a damaged save with the engine's SaveError, and refuses ids that are not save ids", async () => {
    const id = "00000000-0000-4000-8000-000000000001";
    await store.save({ id, partyId: "sdp", partyName: "Damaged", turn: 3, date: "Q4 2027", seed: "x", savedAt: new Date().toISOString() }, "{not json", null);
    expect((await games.listGames()).map((m) => m.id)).toContain(id);
    await expect(games.loadGame(id)).rejects.toBeInstanceOf(SaveError);
    await games.deleteGame(id);
    expect((await games.listGames()).map((m) => m.id)).not.toContain(id);
    for (const odd of ["-".repeat(36), "00000000-0000-4000-8000-0000000000A1", "../00000000-0000-4000-8000-0000000000", "", null, undefined]) expect(isSaveId(odd), String(odd)).toBe(false);
  });
});

describe("a static site", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

  it("needs no server: no server actions, request APIs or Node modules in the front end", () => {
    const front = [...files("src/app"), ...files("src/browser")];
    expect(front.length).toBeGreaterThan(20);
    for (const f of front) {
      const source = readFileSync(f, "utf8");
      expect(source, f).not.toMatch(/["']use server["']|next\/headers|next\/cache|from "node:|from "fs"|export const dynamic/);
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
