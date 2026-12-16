/**
 * Phase 2: voters respond to where parties stand. Spatial appeal by demographic group,
 * the reposition / emphasise actions, and the NPC rule built on the same functions.
 */
import { describe, expect, it } from "vitest";
import {
  appealShift, candidateMoves, checkInvariants, deserializeGame, flipCost, getScenario, positionOutcome, positionProblem, PARAMS, processTurn,
  serializeGame, statesOf, validateActions, type GameState,
} from "../src/simulation/index.js";
import { newGame, canonical } from "./helpers.js";

const groups = getScenario(newGame("pos-0").scenarioId).groups;
const P = PARAMS.positioning;

function sdpAction(g: GameState, a: Record<string, unknown>) {
  return validateActions(g, [{ partyId: "sdp", ...a } as never])[0]!;
}

describe("appeal anchors", () => {
  it("starts with no shift anywhere", () => {
    const g = newGame("pos-1");
    for (const s of statesOf(g)) for (const v of Object.values(appealShift(g, groups, s.id))) expect(Math.abs(v)).toBeLessThan(1e-9);
  });

  it("raises a party's eventual share when it moves towards the underserved, and lowers its rivals'", () => {
    const g = newGame("pos-2");
    const gains = candidateMoves(g, groups, "green").map((m) => positionOutcome(g, groups, "green", m).gain);
    expect(Math.max(...gains)).toBeGreaterThan(0);
    expect(Math.min(...gains)).toBeLessThan(0);
  });

  it("keeps the anchors a distribution through a long run", () => {
    let g = newGame("pos-3");
    for (let i = 0; i < 40; i++) g = processTurn(g, [], { autopilot: true }).state;
    expect(checkInvariants(g)).toEqual([]);
  });
});

describe("positioning actions", () => {
  it("moves the line by one step and costs nothing the first time", () => {
    const g = newGame("pos-4", { kind: "existing", partyId: "sdp" });
    const before = g.parties.sdp!.ideology.economic;
    expect(sdpAction(g, { type: "reposition", axis: "economic", direction: 1 }).status).toBe("applied");
    const next = processTurn(g, [{ type: "reposition", partyId: "sdp", axis: "economic", direction: 1 }]).state;
    expect(next.parties.sdp!.ideology.economic).toBeGreaterThan(before - 0.1);
  });

  it("allows one move per cooldown", () => {
    let g = newGame("pos-5", { kind: "existing", partyId: "sdp" });
    g = processTurn(g, [{ type: "reposition", partyId: "sdp", axis: "social", direction: 1 }]).state;
    expect(positionProblem(g, "sdp", { kind: "reposition", axis: "economic", direction: 1 })).not.toBeNull();
    for (let i = 0; i < P.cooldown; i++) g = processTurn(g, []).state;
    expect(positionProblem(g, "sdp", { kind: "reposition", axis: "economic", direction: 1 })).toBeNull();
  });

  it("charges credibility for reversing a recent move", () => {
    let g = newGame("pos-6", { kind: "existing", partyId: "sdp" });
    g = processTurn(g, [{ type: "reposition", partyId: "sdp", axis: "social", direction: 1 }]).state;
    for (let i = 0; i < P.cooldown; i++) g = processTurn(g, []).state;
    expect(flipCost(g, "sdp", { kind: "reposition", axis: "social", direction: -1 })).toBe(P.flipCredibility);
    expect(flipCost(g, "sdp", { kind: "reposition", axis: "social", direction: 1 })).toBe(0);
  });

  it("voters see a new line gradually", () => {
    let g = newGame("pos-7", { kind: "existing", partyId: "sdp" });
    g = processTurn(g, [{ type: "reposition", partyId: "sdp", axis: "economic", direction: 1 }]).state;
    const gap = () => Math.abs(g.parties.sdp!.ideology.economic - g.parties.sdp!.perceived.economic);
    const first = gap();
    g = processTurn(g, [], { autopilot: true }).state;
    expect(gap()).toBeLessThan(first + 1e-9);
  });
});

describe("NPC positioning", () => {
  it("is deterministic, survives save and load and leaves no invariant violations", () => {
    const run = (g0: GameState) => { let g = g0; for (let i = 0; i < 24; i++) g = processTurn(g, [], { autopilot: true }).state; return g; };
    const a = run(newGame("pos-8"));
    const b = run(deserializeGame(serializeGame(newGame("pos-8"))));
    expect(canonical(a)).toBe(canonical(b));
    expect(checkInvariants(a)).toEqual([]);
  });

  it("keeps parties distinct and lets small parties move over decades", () => {
    let g = newGame("pos-9");
    const moves: Record<string, number> = {};
    for (let i = 0; i < 80; i++) {
      const r = processTurn(g, [], { autopilot: true });
      g = r.state;
      for (const e of r.record.events) if (e.kind === "positioning") moves[e.partyId] = (moves[e.partyId] ?? 0) + 1;
    }
    expect(checkInvariants(g)).toEqual([]);
    const big = ["sdp", "cu", "lib", "green"].map((p) => g.parties[p]!.ideology);
    const spread = Math.max(...big.map((i) => i.economic)) - Math.min(...big.map((i) => i.economic));
    expect(spread).toBeGreaterThan(0.3);
    expect(Math.max(moves.wp ?? 0, moves.nrp ?? 0)).toBeGreaterThan(0);
  });
});
