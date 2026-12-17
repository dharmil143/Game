/**
 * Loading saves: every check fails with a typed SaveError naming what is wrong, never a crash inside the engine.
 */
import { describe, expect, it } from "vitest";
import { deserializeGame, processTurns, SaveError, serializeGame, type GameState, type SaveErrorCode } from "../src/simulation/index.js";
import { breathe, canonical, newGame } from "./helpers.js";

function failure(json: string): SaveError {
  try {
    deserializeGame(json);
  } catch (e) {
    if (e instanceof SaveError) return e;
    throw new Error(`expected a SaveError, got ${String(e)}`);
  }
  throw new Error("expected the load to fail");
}

const damaged = (game: GameState, damage: (data: Record<string, any>) => void): string => {
  const data = JSON.parse(serializeGame(game));
  damage(data);
  return JSON.stringify(data);
};

describe("loading saves", () => {
  it("loads long games and games with a party founded in play", async () => {
    const long = processTurns(newGame("save-long", { kind: "existing", partyId: "sdp" }), 40, () => [], { autopilot: true });
    await breathe();
    expect(canonical(deserializeGame(serializeGame(long)))).toBe(canonical(long));
    const founded = processTurns(newGame("save-founded", {
      kind: "new",
      party: { id: "civic", name: "Civic Renewal", shortName: "CIV", scope: "national", homeStateId: null, ideology: { economic: 0.05, social: -0.1 }, priorities: ["education"], fiscalStance: 0 },
    }), 8, () => [], { autopilot: true });
    expect(canonical(deserializeGame(serializeGame(founded)))).toBe(canonical(founded));
  }, 120_000);

  it("names the check that failed", () => {
    const game = newGame("save-errors");
    const cases: Array<[SaveErrorCode, string, RegExp | null]> = [
      ["notJson", "{ not json", null],
      ["structure", "[1, 2, 3]", null],
      ["version", damaged(game, (d) => { d.schemaVersion = 1; }), /found 1/],
      ["scenario", damaged(game, (d) => { d.scenarioId = "atlantis"; }), null],
      ["structure", damaged(game, (d) => { delete d.parties; }), /^parties:/],
      ["structure", damaged(game, (d) => { d.states.centralia.support = "lots"; }), /states\.centralia\.support/],
      ["structure", damaged(game, (d) => { d.parties.sdp.cash = null; }), /parties\.sdp\.cash/],
      ["structure", damaged(game, (d) => { d.history = []; }), /^history/],
      ["structure", damaged(game, (d) => { d.playerPartyId = "nobody"; }), /playerPartyId/],
      ["inconsistent", damaged(game, (d) => { d.federal.parliament.seats.sdp += 7; }), null],
    ];
    for (const [code, json, problem] of cases) {
      const e = failure(json);
      expect(e.code, json.slice(0, 40)).toBe(code);
      expect(e.problems.length).toBeGreaterThan(0);
      if (problem) expect(e.problems.some((p) => problem.test(p)), `${code}: ${e.problems.join(" | ")}`).toBe(true);
    }
  });
});
