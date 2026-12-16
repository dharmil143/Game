import { describe, expect, it } from "vitest";
import { processTurn, processTurns } from "../src/simulation/index.js";
import { canonical, newGame } from "./helpers.js";

describe("history", () => {
  it("records one entry per quarter, starting with the opening position", () => {
    const end = processTurns(newGame(), 6, () => [], { autopilot: true });
    expect(end.history.map((h) => h.turn)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(end.history[0]?.date).toBe("Q1 2027");
    expect(end.history[6]?.date).toBe("Q3 2028");
  });

  it("never rewrites earlier entries", () => {
    const mid = processTurns(newGame(), 4, () => [], { autopilot: true });
    const earlier = canonical(mid.history);
    const later = processTurns(mid, 4, () => [], { autopilot: true });
    expect(canonical(later.history.slice(0, 5))).toBe(earlier);
  });

  it("logs every action with its outcome", () => {
    const game = newGame();
    const { record } = processTurn(game, [{ type: "fundraise", partyId: "lib" }]);
    expect(record.actions).toContainEqual({ status: "applied", action: { type: "fundraise", partyId: "lib" } });
    expect(record.actions.some((o) => o.action.partyId !== "lib")).toBe(true); // NPC moves are logged too
  });
});
