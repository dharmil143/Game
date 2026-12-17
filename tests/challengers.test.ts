/**
 * Small national parties: a path to grow that does not depend on money (protest against unpopular governments,
 * ownership of issues in the news), and objectives scaled to what a party of their size can achieve.
 */
import { describe, expect, it } from "vitest";
import { challengerShift, establishedIn, isMinorParty, objectivesOf, openingFederalSeats, PARAMS } from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

const fresh = () => newGame("challengers", { kind: "existing", partyId: "sdp" });

describe("challengers", () => {
  it("gain from an unpopular government, more the further they stand from it, and not when it is popular", () => {
    const game = fresh();
    const gov = game.federal.government!;
    const outsider = ["nrp", "green", "wp"].find((p) => !gov.partyIds.includes(p) && !gov.supportPartyIds.includes(p) && !establishedIn(game, p, "federal"))!;
    expect(outsider).toBeDefined();
    for (const s of Object.values(game.states)) s.approval = 70;
    game.federal.approval = 70;
    expect(challengerShift(game, "centralia")[outsider] ?? 0).toBe(0);
    game.federal.approval = 30;
    const shift = challengerShift(game, "centralia")[outsider] ?? 0;
    expect(shift).toBeGreaterThan(0);
    expect(shift).toBeLessThanOrEqual(PARAMS.opinion.protestEffect * 2);
    for (const p of gov.partyIds) expect(challengerShift(game, "centralia")[p] ?? 0).toBe(0);
  });

  it("gain while a crisis in an area they own dominates the news, unless they govern", () => {
    const game = fresh();
    for (const s of Object.values(game.states)) s.approval = 70;
    game.federal.approval = 70;
    const gov = game.federal.government!;
    const before = challengerShift(game, "centralia");
    game.crises.push({
      id: "test-refugees", definitionId: "refugee-influx", category: "international", title: "Refugee arrivals", jurisdictionId: "federal",
      stateIds: Object.keys(game.states), subjectPartyId: null, politicianId: null, governmentId: null, startTurn: 0, status: "active",
      severity: 0.6, attention: 80, peakSeverity: 0.6, resolvedTurn: null, responses: [], trace: [],
    } as unknown as (typeof game.crises)[number]);
    const after = challengerShift(game, "centralia");
    const owner = gov.partyIds.includes("nrp") ? null : "nrp"; // NRP's factions own immigration
    if (owner) expect((after[owner] ?? 0) - (before[owner] ?? 0)).toBeCloseTo(PARAMS.opinion.ownershipEffect * 0.6 * 0.8, 6);
    for (const p of gov.partyIds) expect((after[p] ?? 0) - (before[p] ?? 0)).toBe(0);
  });
});

describe("objectives by party size", () => {
  it("sets minor national parties a breakthrough, majors power, regionals their home state", () => {
    const game = fresh();
    expect(isMinorParty(game, game.parties.nrp!)).toBe(true);
    expect(isMinorParty(game, game.parties.sdp!)).toBe(false);
    expect(isMinorParty(game, game.parties.cpa!)).toBe(false); // regional
    const minor = objectivesOf(game, game.parties.nrp!).map((o) => o.id);
    expect(minor).toContain("breakthrough");
    expect(minor).not.toContain("power");
    expect(objectivesOf(game, game.parties.sdp!).map((o) => o.id)).toContain("power");
    const target = Math.max(PARAMS.goals.minorSeats, Math.ceil(openingFederalSeats(game, "nrp") * (1 + PARAMS.goals.breakthroughGain)));
    expect(objectivesOf(game, game.parties.nrp!).find((o) => o.id === "breakthrough")?.description).toContain(String(target));
    for (const p of ["nrp", "sdp", "cpa"]) {
      const points = objectivesOf(game, game.parties[p]!).reduce((s, o) => s + o.points, 0);
      expect(points + PARAMS.goals.legacy).toBeLessThanOrEqual(100);
    }
  });
});
