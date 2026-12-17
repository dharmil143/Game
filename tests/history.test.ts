import { describe, expect, it } from "vitest";
import { deserializeGame, processTurn, processTurns, serializeGame } from "../src/simulation/index.js";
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

  it("shares past records between quarters instead of copying them, and leaves the caller's game alone", () => {
    const mid = processTurns(newGame(), 3, () => [], { autopilot: true });
    const before = canonical(mid);
    const next = processTurn(mid, [], { autopilot: true }).state;
    expect(canonical(mid)).toBe(before);
    expect(next.history).not.toBe(mid.history);
    for (let i = 0; i < mid.history.length; i++) expect(next.history[i]).toBe(mid.history[i]);
    expect(next.parties).not.toBe(mid.parties);
    // processTurn changes nothing in its input, not even by freezing it: the caller may still patch its records.
    expect(mid.history.some((r) => Object.isFrozen(r))).toBe(false);
    expect(() => { mid.history.at(-1)!.events.push({ kind: "electionHeld", turn: 0, jurisdictionId: "federal", electionId: "patched" }); }).not.toThrow();
  });

  it("saves compact JSON by default, and both forms load the same game", () => {
    const game = processTurns(newGame(), 3, () => [], { autopilot: true });
    const compact = serializeGame(game);
    const pretty = serializeGame(game, { pretty: true });
    expect(compact.length).toBeLessThan(pretty.length * 0.7);
    expect(canonical(deserializeGame(compact))).toBe(canonical(deserializeGame(pretty)));
  });

  it("logs every action with its outcome", () => {
    const game = newGame();
    const { record } = processTurn(game, [{ type: "fundraise", partyId: "lib" }]);
    expect(record.actions).toContainEqual({ status: "applied", action: { type: "fundraise", partyId: "lib" } });
    expect(record.actions.some((o) => o.action.partyId !== "lib")).toBe(true); // NPC moves are logged too
  });
});
