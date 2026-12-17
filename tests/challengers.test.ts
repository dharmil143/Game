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
    expect(challengerShift(game, "centralia").lean[outsider] ?? 0).toBe(0);
    game.federal.approval = 30;
    const shift = challengerShift(game, "centralia").lean[outsider] ?? 0;
    expect(shift).toBeGreaterThan(0);
    expect(shift).toBeLessThanOrEqual(PARAMS.opinion.protestEffect);
    for (const p of gov.partyIds) expect(challengerShift(game, "centralia").lean[p] ?? 0).toBe(0);
  });

  it("protest against the federal government moves the federal vote, against the state government the state vote", () => {
    const game = fresh();
    for (const s of Object.values(game.states)) s.approval = 70;
    game.federal.approval = 25;
    const federalOnly = challengerShift(game, "centralia");
    expect(Object.values(federalOnly.support).every((v) => v === 0)).toBe(true);
    expect(Object.values(federalOnly.lean).some((v) => v > 0)).toBe(true);
    game.federal.approval = 70;
    game.states.centralia!.approval = 25;
    const stateOnly = challengerShift(game, "centralia");
    expect(Object.values(stateOnly.lean).every((v) => v === 0)).toBe(true);
    expect(Object.values(stateOnly.support).some((v) => v > 0)).toBe(true);
  });

  it("deny protest votes to a party that turned down a place in government, for the rest of that parliament", () => {
    const game = fresh();
    for (const s of Object.values(game.states)) s.approval = 70;
    game.federal.approval = 25;
    const gov = game.federal.government!;
    const outsider = ["nrp", "green", "wp"].find((p) => !gov.partyIds.includes(p) && !gov.supportPartyIds.includes(p) && !establishedIn(game, p, "federal"))!;
    expect(challengerShift(game, "centralia").lean[outsider] ?? 0).toBeGreaterThan(0);
    const offer = `agr-federal-${game.turn}-${gov.leadPartyId}`;
    // The formateur's own invalid proposal is not a refusal; a partner's answer is.
    const record = (partyId: string) => ({ ...game.history.at(-1)!, turn: game.turn, events: [{ kind: "offerDeclined" as const, turn: game.turn, jurisdictionId: "federal", agreementId: offer, partyId, reason: "declined the offer" }] });
    const own = { ...game, history: [...game.history.slice(0, -1), record(gov.leadPartyId)] };
    expect(establishedIn(own, gov.leadPartyId, "federal")).toBe(true); // it governs anyway
    const refused = { ...game, history: [...game.history.slice(0, -1), record(outsider)] };
    expect(establishedIn(refused, outsider, "federal")).toBe(true);
    expect(challengerShift(refused, "centralia").lean[outsider] ?? 0).toBe(0);
    // Long after, in a later parliament, the refusal is forgotten.
    const later = { ...refused, turn: game.turn + PARAMS.opinion.protestMemory + 1, elections: [...game.elections, { ...game.elections.at(-1)!, jurisdictionId: "federal", turn: game.turn + 1 }] };
    expect(establishedIn(later, outsider, "federal")).toBe(false);
  });

  it("count a refusal for the rest of its parliament, and forget it once an election has passed and protestMemory too", () => {
    const game = fresh();
    const gov = game.federal.government!;
    const outsider = ["nrp", "green", "wp"].find((p) => !gov.partyIds.includes(p) && !gov.supportPartyIds.includes(p) && !establishedIn(game, p, "federal"))!;
    const offer = `agr-federal-${game.turn}-${gov.leadPartyId}`;
    const refusal = { ...game.history.at(-1)!, turn: game.turn, events: [{ kind: "offerDeclined" as const, turn: game.turn, jurisdictionId: "federal", agreementId: offer, partyId: outsider, reason: "declined the offer" }] };
    const lastElection = Math.max(...game.elections.filter((e) => e.jurisdictionId === "federal").map((e) => e.turn));
    expect(lastElection).toBeLessThanOrEqual(game.turn);
    const at = (turn: number, elections = game.elections) => ({ ...game, turn, elections, history: [...game.history.slice(0, -1), refusal] });
    const beyondMemory = game.turn + PARAMS.opinion.protestMemory + 4;
    // Same parliament, long after protestMemory: still counts.
    expect(establishedIn(at(beyondMemory), outsider, "federal")).toBe(true);
    // An election after the refusal, but protestMemory not yet passed: still counts.
    const election = { ...game.elections.find((e) => e.jurisdictionId === "federal")!, turn: game.turn + 1 };
    expect(establishedIn(at(game.turn + 2, [...game.elections, election]), outsider, "federal")).toBe(true);
    // Both passed: forgotten.
    expect(establishedIn(at(beyondMemory, [...game.elections, election]), outsider, "federal")).toBe(false);
    // An election in another jurisdiction does not end the federal parliament.
    const stateElection = { ...game.elections.find((e) => e.jurisdictionId !== "federal")!, turn: game.turn + 1 };
    expect(establishedIn(at(beyondMemory, [...game.elections, stateElection]), outsider, "federal")).toBe(true);
    // With no election on record the game's first parliament runs from turn 0.
    expect(establishedIn({ ...at(beyondMemory), elections: [] }, outsider, "federal")).toBe(true);
  });

  it("gain while a crisis in an area they own dominates the news, unless they govern", () => {
    const game = fresh();
    for (const s of Object.values(game.states)) s.approval = 70;
    game.federal.approval = 70;
    const gov = game.federal.government!;
    const before = challengerShift(game, "centralia").lean;
    game.crises.push({
      id: "test-refugees", definitionId: "refugee-influx", category: "international", title: "Refugee arrivals", jurisdictionId: "federal",
      stateIds: Object.keys(game.states), subjectPartyId: null, politicianId: null, governmentId: null, startTurn: 0, status: "active",
      severity: 0.6, attention: 80, peakSeverity: 0.6, resolvedTurn: null, responses: [], trace: [],
    } as unknown as (typeof game.crises)[number]);
    const after = challengerShift(game, "centralia").lean; // a federal crisis: judged in the federal vote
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
