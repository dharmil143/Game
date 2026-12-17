/**
 * The web front end's server layer (src/server): saves round-trip through the store, a quarter is played once
 * per page (a stale turn is refused), and a queue the engine's schema does not accept is refused whole.
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { availableActions, serializeGame, type GameState } from "../src/simulation/index.js";

const dir = mkdtempSync(join(tmpdir(), "veridia-web-"));
let games: typeof import("../src/server/games.js");

beforeAll(async () => {
  process.env.VERIDIA_SAVE_DIR = dir;
  games = await import("../src/server/games.js");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("web server layer", () => {
  it("creates, lists, plays and deletes a game", async () => {
    const id = await games.createGame("web", "lib");
    const listed = (await games.listGames()).find((m) => m.id === id)!;
    expect(listed).toMatchObject({ partyId: "lib", turn: 0, seed: "web" });

    const game = (await games.loadGame(id))!;
    const option = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!;
    const next = await games.advanceGame(id, 0, [option.action]);
    expect(next.turn).toBe(1);
    expect(next.history[1]!.actions.some((o) => o.action.partyId === "lib" && o.action.type === option.action.type)).toBe(true);
    expect((await games.listGames()).find((m) => m.id === id)!.turn).toBe(1);

    // A second submission for the turn the page showed is refused rather than playing another quarter.
    await expect(games.advanceGame(id, 0, [])).rejects.toThrow(/already at turn 1/);
    await expect(games.advanceGame(id, 0, [])).rejects.toThrow();
    expect((await games.loadGame(id))!.turn).toBe(1);

    await games.deleteGame(id);
    expect(await games.loadGame(id)).toBeNull();
    expect(readdirSync(dir).filter((f) => f.startsWith(id))).toEqual([]);
  }, 60_000);

  it("plays one quarter for two simultaneous submissions", async () => {
    const id = await games.createGame("web", "sdp");
    const results = await Promise.allSettled([games.advanceGame(id, 0, []), games.advanceGame(id, 0, [])]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await games.loadGame(id))!.turn).toBe(1);
  }, 60_000);

  it("refuses a queue holding something that is not an action, and ids that are not save ids", async () => {
    const id = await games.createGame("web", "sdp");
    await expect(games.advanceGame(id, 0, [null])).rejects.toThrow(/does not recognise/);
    await expect(games.advanceGame(id, 0, [{ type: "noSuchAction", partyId: "sdp" }])).rejects.toThrow(/does not recognise/);
    expect((await games.loadGame(id))!.turn).toBe(0);
    expect(await games.loadGame("../../etc/passwd")).toBeNull();
    await expect(games.createGame("web", "nobody")).rejects.toThrow(/Unknown party/);
  });

  it("records another party's action as rejected rather than acting for it", async () => {
    const id = await games.createGame("web", "sdp");
    const game = (await games.loadGame(id)) as GameState;
    const theirs = availableActions(game, "lib").find((o) => !o.problem && o.cost > 0)!.action;
    const next = await games.advanceGame(id, 0, [theirs]);
    const outcome = next.history[1]!.actions.find((o) => o.status === "rejected" && o.reason === "you can only act for your own party");
    expect(outcome).toBeDefined();
    // The stored game is the engine's own save format.
    expect(() => JSON.parse(serializeGame(next))).not.toThrow();
  }, 60_000);
});
