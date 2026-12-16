import { describe, expect, it } from "vitest";
import { deserializeGame, processTurn, processTurns, serializeGame, type Action } from "../src/simulation/index.js";
import { canonical, newGame, reversed } from "./helpers.js";

const QUARTERS = 14;
const autopilot = { autopilot: true };

describe("determinism", () => {
  it("produces identical results from the same seed and actions", () => {
    const a = processTurns(newGame("same"), QUARTERS, () => [], autopilot);
    const b = processTurns(newGame("same"), QUARTERS, () => [], autopilot);
    expect(canonical(a)).toBe(canonical(b));
  });

  it("produces different results from different seeds", () => {
    const a = processTurns(newGame("seed-a"), 4, () => [], autopilot);
    const b = processTurns(newGame("seed-b"), 4, () => [], autopilot);
    expect(a.economy.realGrowth).not.toBe(b.economy.realGrowth);
  });

  it("does not mutate the input state", () => {
    const start = newGame();
    const before = canonical(start);
    processTurn(start, [], autopilot);
    expect(canonical(start)).toBe(before);
  });

  it("does not depend on the order parties and states are stored in", () => {
    const original = newGame("order");
    const shuffled = structuredClone(original);
    shuffled.parties = reversed(shuffled.parties);
    shuffled.states = reversed(shuffled.states);
    shuffled.politicians = reversed(shuffled.politicians);
    for (const s of Object.values(shuffled.states)) s.support = reversed(s.support);

    const a = processTurns(original, QUARTERS, () => [], autopilot);
    const b = processTurns(shuffled, QUARTERS, () => [], autopilot);
    expect(canonical(b)).toBe(canonical(a));
  });

  it("does not depend on the order actions are submitted in", () => {
    const start = newGame("submission", { kind: "existing", partyId: "sdp" });
    const actions: Action[] = [
      { type: "campaign", partyId: "sdp", stateId: "highlands", amount: 1_000_000 },
      { type: "setPriority", partyId: "sdp", jurisdictionId: "federal", area: "education" },
      { type: "adjustBudget", partyId: "sdp", jurisdictionId: "federal", spendingChange: 0.5, taxChange: 0.2 },
    ];
    const a = processTurn(start, actions).state;
    const b = processTurn(start, [...actions].reverse()).state;
    // Record order follows submission, so compare everything except the action log.
    const strip = (g: typeof a) => ({ ...g, history: g.history.map((h) => ({ ...h, actions: [] })) });
    expect(canonical(strip(b))).toBe(canonical(strip(a)));
  });

  it("continues identically after a save and load", () => {
    const mid = processTurns(newGame("save"), 5, () => [], autopilot);
    const reloaded = deserializeGame(serializeGame(mid));
    const a = processTurns(mid, 5, () => [], autopilot);
    const b = processTurns(reloaded, 5, () => [], autopilot);
    expect(canonical(b)).toBe(canonical(a));
  });
});
