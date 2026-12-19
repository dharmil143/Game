/**
 * Benches (politicians/careers.ts topUpBenches): a party that holds seats in a legislature keeps enough politicians
 * there to staff every portfolio it could hold. Before, party officials (drawn from the benches), breakaways and
 * one-for-one successors could leave a bench short for good, and a party with a majority but one minister too few
 * could never form a government: talks ended in snap election after snap election.
 */
import { describe, expect, it } from "vitest";
import {
  bestProposal, draftTerms, governmentOf, jurisdictionIds, legislatureOf, ministerPool, partiesOf, portfoliosFor, processTurn, validateTerms,
  type GameState,
} from "../src/simulation/index.js";
import { checkInvariants } from "../src/simulation/invariants.js";
import { endGovernment } from "../src/simulation/modules/government/formGovernment.js";
import { breathe, newGame } from "./helpers.js";

const clone = (g: GameState): GameState => structuredClone(g);

/** Every other party refuses to work with the SDP (relations below the veto), so it can only govern alone. */
function isolate(g: GameState): GameState {
  for (const p of Object.keys(g.parties)) {
    if (p === "sdp") continue;
    g.parties[p]!.relations = { ...g.parties[p]!.relations, sdp: -100 };
    g.parties.sdp!.relations = { ...g.parties.sdp!.relations, [p]: -100 };
  }
  return g;
}

/**
 * The stuck case: a majority for the SDP in Centralia, no partner willing to join it, all but `keep` of its Centralia
 * bench retired, and talks open.
 */
function shortBench(keep: number): GameState {
  const g = clone(newGame("benches", { kind: "existing", partyId: "lib" }));
  const leg = legislatureOf(g, "centralia");
  const majority = leg.majority + 4;
  const others = Object.keys(leg.seats).filter((p) => p !== "sdp" && (leg.seats[p] ?? 0) > 0);
  const rest = leg.totalSeats - majority;
  const seats: Record<string, number> = Object.fromEntries(Object.keys(leg.seats).map((p) => [p, 0]));
  seats.sdp = majority;
  others.forEach((p, i) => { seats[p] = Math.floor(rest / others.length) + (i < rest % others.length ? 1 : 0); });
  leg.seats = seats;
  endGovernment(g, "centralia", "election", g.turn);
  const bench = ministerPool(g, "sdp", "centralia");
  const retired = new Set(bench.slice(keep).map((p) => p.id));
  // A new record, as the engine requires when politicians change (pools are memoised per record).
  g.politicians = Object.fromEntries(Object.entries(g.politicians).map(([id, p]) => [id, retired.has(id) ? { ...p, retiredTurn: g.turn } : p]));
  return isolate(g);
}

describe("benches", () => {
  it("reproduce the bug: a majority party one minister short, with no partner, cannot form a government", () => {
    const g = shortBench(portfoliosFor("state").length - 1);
    expect(ministerPool(g, "sdp", "centralia").length).toBe(portfoliosFor("state").length - 1);
    expect(validateTerms(g, draftTerms(g, "centralia", "sdp", []), "draft")).toBe("every portfolio must be assigned exactly once");
    expect(bestProposal(g, "centralia", "sdp")).toBeNull();
  });

  it("are topped up at the end of the quarter, so the party then governs alone", () => {
    const before = shortBench(portfoliosFor("state").length - 1);
    // Talks fail this quarter: the SDP has nothing valid to propose and its majority votes down anyone else.
    const after = isolate(clone(processTurn(before, [], { autopilot: true }).state));
    expect(governmentOf(after, "centralia")?.status).not.toBe("active");
    expect(ministerPool(after, "sdp", "centralia").length).toBeGreaterThanOrEqual(portfoliosFor("state").length);
    expect(validateTerms(after, draftTerms(after, "centralia", "sdp", []), "draft")).toBeNull();
    expect(checkInvariants(after)).toEqual([]);
    // The quarter after, the SDP proposes a government of its own and its majority votes it in.
    expect(bestProposal(after, "centralia", "sdp")?.governingPartyIds).toEqual(["sdp"]);
    const formed = processTurn(after, [], { autopilot: true }).state;
    expect(governmentOf(formed, "centralia")?.partyIds).toEqual(["sdp"]);
    expect(governmentOf(formed, "centralia")?.status).toBe("active");
  });

  it("never exceed what a party needs: a small party is topped up only to its seats", () => {
    let g = newGame("benches-small");
    for (let q = 0; q < 4; q++) g = processTurn(g, [], { autopilot: true }).state;
    for (const party of partiesOf(g)) for (const j of jurisdictionIds(g)) {
      const seats = legislatureOf(g, j).seats[party.id] ?? 0;
      if (seats === 0) continue;
      const need = Math.min(seats, portfoliosFor(j === "federal" ? "federal" : "state").length);
      expect(ministerPool(g, party.id, j).length).toBeGreaterThanOrEqual(need);
    }
  });

  it("hold over decades: every party with seats can always staff its portfolios", async () => {
    let g = newGame("benches-long", { kind: "existing", partyId: "sdp" });
    for (let q = 0; q < 60; q++) {
      g = processTurn(g, [], { autopilot: true }).state;
      for (const party of partiesOf(g)) for (const j of jurisdictionIds(g)) {
        const seats = legislatureOf(g, j).seats[party.id] ?? 0;
        if (seats === 0) continue;
        const need = Math.min(seats, portfoliosFor(j === "federal" ? "federal" : "state").length);
        expect(ministerPool(g, party.id, j).length, `${party.id} in ${j} at turn ${g.turn}`).toBeGreaterThanOrEqual(need);
      }
      if (q % 10 === 0) await breathe();
    }
    expect(checkInvariants(g)).toEqual([]);
  }, 120_000);
});
