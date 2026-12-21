/**
 * Small national parties: a path to grow that does not depend on money (protest against unpopular governments,
 * ownership of issues in the news), and objectives scaled to what a party of their size can achieve.
 */
import { describe, expect, it } from "vitest";
import { challengerShift, establishedIn, isMinorParty, objectivesOf, openingFederalSeats, PARAMS, processTurn, ratingFor, deserializeGame, serializeGame, type GameState } from "../src/simulation/index.js";

const clone = (g: GameState): GameState => deserializeGame(serializeGame(g));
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

describe("an outsider's route to its objectives", () => {
  // A minor party no one will govern with can still score: by deciding a close vote, and by passing an act on its
  // first priority with its own votes from outside the government.
  const played = (() => {
    let g = newGame("outsider");
    for (let q = 0; q < 6; q++) g = processTurn(g, [], { autopilot: true }).state;
    return g;
  })();
  const act = played.policies.find((p) => p.jurisdictionId === "federal" && p.enactedTurn > 0 && played.bills[p.billId]?.kind !== "budget" && played.bills[p.billId]?.vote);

  it("counts a federal bill decided by fewer votes than the party cast with the winners as a swing vote", () => {
    expect(act).toBeDefined();
    const g = clone(played);
    const bill = g.bills[act!.billId]!;
    const swing = () => objectivesOf(g, g.parties.nrp!).find((o) => o.id === "swing-vote")!;
    bill.vote = { ...bill.vote!, yes: 101, no: 99, passed: true, byParty: [{ partyId: "nrp", whip: "yes", yes: 3, no: 0, abstain: 0 }] };
    expect(swing().achievedTurn).toBe(bill.vote.turn);
    bill.vote = { ...bill.vote, byParty: [{ partyId: "nrp", whip: "yes", yes: 2, no: 0, abstain: 0 }] };
    expect(swing().achievedTurn).toBeNull(); // the margin (2) was not smaller than its votes
    expect(objectivesOf(g, g.parties.sdp!).map((o) => o.id)).not.toContain("swing-vote"); // majors keep their own list
  });

  it("counts an act passed with the party's votes as a policy win, in government or not", () => {
    const g = clone(played);
    const bill = g.bills[act!.billId]!;
    g.parties.nrp!.manifesto.priorities = [act!.area, ...g.parties.nrp!.manifesto.priorities.filter((a) => a !== act!.area)];
    const win = () => objectivesOf(g, g.parties.nrp!).find((o) => o.id === "policy-win")!.achievedTurn;
    const inGovernment = g.governmentHistory.some((x) => x.jurisdictionId === "federal" && (x.partyIds.includes("nrp") || x.supportPartyIds.includes("nrp")));
    expect(inGovernment).toBe(false);
    bill.vote = { ...bill.vote!, byParty: bill.vote!.byParty.map((v) => (v.partyId === "nrp" ? { ...v, whip: "no" as const } : v)) };
    expect(win()).toBeNull();
    bill.vote = { ...bill.vote, byParty: bill.vote.byParty.map((v) => (v.partyId === "nrp" ? { ...v, whip: "yes" as const } : v)) };
    expect(win()).toBe(act!.enactedTurn);
  });

  it("rates 22 a contender, and the 20 a party can reach by drift alone (largest party plus a little legacy) a footnote", () => {
    expect(ratingFor(22)).toBe("Contender");
    expect(ratingFor(20)).toBe("Footnote");
  });
});

describe("winning office, not keeping it", () => {
  // Take power and state power count only governments taken over from another party: re-forming a government a
  // party already led at the start is keeping office. One rule for every party.
  const game = () => newGame("winning", { kind: "existing", partyId: "sdp" });
  const record = (g: GameState, j: string, lead: string, formedTurn: number, endedTurn: number | null) => {
    const base = g.governmentHistory.find((x) => x.jurisdictionId === j)!;
    return { ...base, governmentId: `test-${j}-${lead}-${formedTurn}`, leadPartyId: lead, partyIds: [lead], formedTurn, endedTurn };
  };
  const power = (g: GameState, p: string) => objectivesOf(g, g.parties[p]!).find((o) => o.id === "power")!.achievedTurn;

  it("does not count re-forming the government a party led at the start as taking power", () => {
    const g = game();
    const lead = g.federal.government!.leadPartyId;
    const opening = g.governmentHistory.find((x) => x.jurisdictionId === "federal" && x.leadPartyId === lead)!;
    opening.endedTurn = 12;
    g.governmentHistory.push(record(g, "federal", lead, 13, null));
    g.turn = 20;
    expect(power(g, lead)).toBeNull();
  });

  it("counts taking the government back from another party", () => {
    const g = game();
    const lead = g.federal.government!.leadPartyId;
    const rival = Object.keys(g.parties).sort().find((p) => p !== lead && objectivesOf(g, g.parties[p]!).some((o) => o.id === "power"))!;
    g.governmentHistory.find((x) => x.jurisdictionId === "federal" && x.leadPartyId === lead)!.endedTurn = 12;
    g.governmentHistory.push(record(g, "federal", rival, 13, 30), record(g, "federal", lead, 31, null));
    g.turn = 40;
    expect(power(g, rival)).toBe(13);
    expect(power(g, lead)).toBe(31);
  });

  it("counts only states won from another party towards state power, for as long as the party keeps them", () => {
    const g = game();
    const p = "lib";
    const states = Object.keys(g.states).sort().slice(0, 3);
    for (const s of states) {
      g.governmentHistory.find((x) => x.jurisdictionId === s && x.formedTurn <= 0)!.endedTurn = 4;
      g.governmentHistory.push(record(g, s, "cu", 5, 9), record(g, s, p, 10, 20), record(g, s, p, 21, null));
    }
    g.turn = 30;
    const states3 = () => objectivesOf(g, g.parties[p]!).find((o) => o.id === "states")!;
    expect(states3().achievedTurn).toBe(10);
    expect(states3().progress).toBe("best 3/3");
  });
});
