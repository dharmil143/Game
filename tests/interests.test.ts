/**
 * Phase 4: organised interests fund, endorse and pressure parties, and their
 * verdicts follow policy: votes, sponsored acts, trade deals and courting.
 */
import { describe, expect, it } from "vitest";
import {
  billMerit,
  checkInvariants,
  courtEffects,
  courtOutcome,
  courtProblem,
  createBill,
  createRepealBill,
  endorsementShift,
  endorsementsIn,
  getScenario,
  interestAffinity,
  interestDefinition,
  interestDonationsFor,
  interestGifts,
  interestGrievance,
  INTERESTS,
  PARAMS,
  processTurn,
  standingOf,
  standingTarget,
  statesOf,
  validateActions,
  type EnactedPolicy,
  type GameState,
} from "../src/simulation/index.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { standingEvents, updateInterests } from "../src/simulation/modules/interests/interests.js";
import { readMetric } from "../src/simulation/modules/events/triggers.js";
import { enactPolicy } from "../src/simulation/modules/parliament/legislation.js";
import { EVENT_DEFINITIONS } from "../src/simulation/config/events.js";
import { installFederal, newGame } from "./helpers.js";

const game0 = newGame("interests-0", { kind: "existing", partyId: "sdp" });
const config = getScenario(game0.scenarioId);
const fresh = (seed = "interests") => newGame(seed, { kind: "existing", partyId: "sdp" });

function setStanding(game: GameState, interestId: string, partyId: string, value: number): void {
  game.interests[interestId]!.standing[partyId] = value;
}

/** A federal act sponsored by a party, enacted now. */
function withAct(game: GameState, partyId: string, templateId: string): EnactedPolicy {
  const bill = createBill(game, "federal", partyId, templateId, game.turn - 1);
  bill.status = "enacted";
  game.bills[bill.id] = bill;
  const policy = enactPolicy(game, config, bill, game.turn);
  game.policies.push(policy);
  return policy;
}

describe("standing", () => {
  it("opens at each party's ideological affinity, with every party covered", () => {
    const g = fresh();
    expect(checkInvariants(g)).toEqual([]);
    for (const def of INTERESTS) {
      for (const p of Object.keys(g.parties)) expect(standingOf(g, def.id, p)).toBeCloseTo(interestAffinity(def, g.parties[p]!.ideology), 9);
    }
    // Unions prefer the left, business the right.
    expect(standingOf(g, "unions", "wp")).toBeGreaterThan(standingOf(g, "unions", "cu"));
    expect(standingOf(g, "business", "cu")).toBeGreaterThan(standingOf(g, "business", "wp"));
  });

  it("keeps a grudge while an act it fights stands, and forgives once it is repealed", () => {
    const g = fresh();
    const unions = interestDefinition("unions");
    const before = standingTarget(g, unions, g.parties.cu!);
    const act = withAct(g, "cu", "labour-flexibility");
    const during = standingTarget(g, unions, g.parties.cu!);
    expect(during).toBeLessThan(before - 20);
    act.endTurn = g.turn;
    expect(standingTarget(g, unions, g.parties.cu!)).toBeCloseTo(before, 9);
  });

  it("moves with how a party's MPs vote, and the sponsor carries the bill", () => {
    const g = fresh();
    const ctx = createTurnContext(g, config);
    const bill = createBill(ctx.next, "federal", "wp", "fair-wages", g.turn);
    ctx.next.bills[bill.id] = bill;
    ctx.events.push({
      kind: "billVote", turn: ctx.turn, billId: bill.id,
      result: { turn: ctx.turn, yes: 100, no: 60, abstain: 0, passed: true, byParty: [
        { partyId: "wp", whip: "yes", yes: 18, no: 0, abstain: 0 },
        { partyId: "cu", whip: "no", yes: 0, no: 38, abstain: 0 },
      ] },
    });
    const d = standingEvents(ctx);
    expect(d.unions?.wp).toBeGreaterThan(d.unions?.cu ?? 0);
    expect(d.unions?.cu).toBeLessThan(0);
    expect(d.business?.cu).toBeGreaterThan(0);
    // The sponsor gets more than a full yes vote alone would bring.
    expect(d.unions!.wp!).toBeGreaterThan(PARAMS.interests.vote);
  });

  it("judges a repeal inversely", () => {
    const g = fresh();
    withAct(g, "cu", "labour-flexibility");
    const act = g.policies[g.policies.length - 1]!;
    const ctx = createTurnContext(g, config);
    const repeal = createRepealBill(ctx.next, "federal", "wp", act.billId, ctx.turn);
    ctx.next.bills[repeal.id] = repeal;
    ctx.events.push({
      kind: "billVote", turn: ctx.turn, billId: repeal.id,
      result: { turn: ctx.turn, yes: 18, no: 0, abstain: 0, passed: false, byParty: [{ partyId: "wp", whip: "yes", yes: 18, no: 0, abstain: 0 }] },
    });
    expect(standingEvents(ctx).unions?.wp).toBeGreaterThan(0);
  });

  it("echoes in the factions tied to an interest", () => {
    const g = fresh();
    const ctx = createTurnContext(g, config);
    const bill = createBill(ctx.next, "federal", "cu", "labour-flexibility", g.turn);
    ctx.next.bills[bill.id] = bill;
    ctx.events.push({
      kind: "billVote", turn: ctx.turn, billId: bill.id,
      result: { turn: ctx.turn, yes: 65, no: 0, abstain: 0, passed: true, byParty: [{ partyId: "sdp", whip: "yes", yes: 65, no: 0, abstain: 0 }] },
    });
    const before = g.parties.sdp!.factions.find((f) => f.type === "socialist")!.satisfaction;
    const moderateBefore = g.parties.sdp!.factions.find((f) => f.type === "moderate")!.satisfaction;
    updateInterests(ctx);
    expect(ctx.next.parties.sdp!.factions.find((f) => f.type === "socialist")!.satisfaction).toBeLessThan(before - 1);
    expect(ctx.next.parties.sdp!.factions.find((f) => f.type === "moderate")!.satisfaction).toBe(moderateBefore);
  });

  it("turns against a government that signs trade deals hurting protected sectors", () => {
    const g = fresh();
    installFederal(g, "sdp");
    const ctx = createTurnContext(g, config);
    const partner = config.world.countries[0]!.id;
    ctx.next.world.agreements.push({
      id: "intl-test", kind: "trade", parties: ["veridia", partner].sort(), organizationId: null, proposer: "veridia", proposedTurn: g.turn,
      status: "active", startTurn: ctx.turn, endTurn: null, endedTurn: null,
      terms: { tariffCut: 1, durationQuarters: 20, renewable: true, disputeId: null }, detail: "",
    });
    ctx.events.push({ kind: "agreementUpdate", turn: ctx.turn, agreementId: "intl-test", status: "signed", detail: "" });
    const d = standingEvents(ctx);
    expect(d.farmers?.sdp).toBeLessThan(0);
    expect(d.business?.sdp).toBeGreaterThan(0);
  });
});

describe("money", () => {
  it("goes to the parties an interest likes, more to closer friends, never more than its funds", () => {
    const g = fresh();
    for (const p of Object.keys(g.parties)) setStanding(g, "business", p, 0);
    setStanding(g, "business", "cu", 80);
    setStanding(g, "business", "lib", 50);
    const gifts = interestGifts(g);
    expect(gifts.cu?.business).toBeGreaterThan(gifts.lib?.business ?? 0);
    expect(gifts.sdp?.business ?? 0).toBe(0);
    const total = Object.values(gifts).reduce((a, x) => a + (x.business ?? 0), 0);
    expect(total).toBeLessThanOrEqual(interestDefinition("business").funds * 1.5 + 1e-6);
  });

  it("lets a small party an interest loves raise far more than its vote share would", () => {
    const g = fresh();
    setStanding(g, "farmers", "hrl", 95);
    for (const p of Object.keys(g.parties)) if (p !== "hrl") setStanding(g, "farmers", p, 10);
    expect(interestDonationsFor(g, "hrl")).toBeGreaterThan(0.8 * interestDefinition("farmers").funds);
  });

  it("is paid into party cash through the ledger", () => {
    const g = processTurn(fresh(), [], { autopilot: true }).state;
    const ledgers = g.history[g.history.length - 1]!.partyFinances;
    expect(Object.values(ledgers).some((l) => l.interestDonations > 0)).toBe(true);
    expect(checkInvariants(g)).toEqual([]);
  });
});

describe("endorsements", () => {
  it("back the interest's favourite in the quarters before an election, and help it among the interest's base", () => {
    const g = fresh();
    for (const p of Object.keys(g.parties)) setStanding(g, "unions", p, 0);
    setStanding(g, "unions", "wp", 80);
    g.federal.nextElectionTurn = g.turn + 1;
    expect(endorsementsIn(g, "federal").unions).toBe("wp");
    const state = statesOf(g)[0]!;
    expect(endorsementShift(g, state.id).wp).toBeGreaterThan(0);
    g.federal.nextElectionTurn = g.turn + 6;
    expect(endorsementsIn(g, "federal").unions).toBeUndefined();
  });

  it("need a standing of at least the threshold", () => {
    const g = fresh();
    for (const p of Object.keys(g.parties)) setStanding(g, "seniors", p, 20);
    g.federal.nextElectionTurn = g.turn + 1;
    expect(endorsementsIn(g, "federal").seniors).toBeUndefined();
  });
});

describe("pressure", () => {
  it("reads an interest's grievance against the federal government as a crisis trigger", () => {
    const g = fresh();
    installFederal(g, "cu");
    setStanding(g, "unions", "cu", -70);
    expect(interestGrievance(g, "unions")).toBe(70);
    const def = EVENT_DEFINITIONS.find((d) => d.id === "industrial-action")!;
    const reading = readMetric(g, config, [], def.trigger!, { key: "national", jurisdictionId: "federal", stateIds: [], subjectPartyId: null, politicianId: null, governmentId: null });
    expect(reading.value).toBe(70);
    setStanding(g, "unions", "cu", 30);
    expect(interestGrievance(g, "unions")).toBe(0);
  });

  it("every interest has its crisis, triggered by its own grievance", () => {
    for (const def of INTERESTS) {
      const event = EVENT_DEFINITIONS.find((d) => d.id === def.event);
      expect(event?.trigger?.metric).toBe("interestGrievance");
      expect(event?.trigger?.interest).toBe(def.id);
    }
  });

  it("makes parties weigh what their friends want when they vote on bills", () => {
    const g = fresh();
    const bill = createBill(g, "federal", "cu", "business-competitiveness", g.turn);
    setStanding(g, "business", "lib", 0);
    const cold = billMerit(g, config, bill)(g.parties.lib!, g.parties.lib!.ideology);
    setStanding(g, "business", "lib", 90);
    const warm = billMerit(g, config, bill)(g.parties.lib!, g.parties.lib!.ideology);
    expect(warm).toBeGreaterThan(cold + 0.1);
  });
});

describe("courting", () => {
  it("raises standing with the interest, costs standing with its rivals and unsettles distant factions", () => {
    const g = fresh();
    const e = courtEffects(g, "sdp", "business");
    expect(e.standing.business).toBeGreaterThan(0);
    expect(e.standing.unions).toBeLessThan(0);
    const socialist = g.parties.sdp!.factions.find((f) => f.type === "socialist")!;
    expect(e.satisfaction[socialist.id]).toBeLessThan(0);
    // For the social democrats, business money does not make up for what the unions and climate groups stop giving.
    expect(courtOutcome(g, "sdp", "business").donations).toBeLessThan(0);
  });

  it("is applied through the turn, logged, and allowed once a year per interest", () => {
    const g = fresh();
    const before = standingOf(g, "farmers", "sdp");
    const next = processTurn(g, [{ type: "courtInterest", partyId: "sdp", interestId: "farmers" }]).state;
    const record = next.history[next.history.length - 1]!;
    expect(record.actions.some((o) => o.status === "applied" && o.action.type === "courtInterest")).toBe(true);
    expect(record.events.some((e) => e.kind === "interest" && e.move === "courted" && e.partyId === "sdp")).toBe(true);
    expect(standingOf(next, "farmers", "sdp")).toBeGreaterThan(before);
    expect(courtProblem(next, "sdp", "farmers")).toMatch(/last year/);
    const [again] = validateActions(next, [{ type: "courtInterest", partyId: "sdp", interestId: "farmers" }]);
    expect(again?.status).toBe("rejected");
    expect(checkInvariants(next)).toEqual([]);
  });

  it("rejects an unknown interest", () => {
    const [o] = validateActions(fresh(), [{ type: "courtInterest", partyId: "sdp", interestId: "guild" }]);
    expect(o?.status).toBe("rejected");
  });
});

describe("over a decade", () => {
  it("keeps standings in range, funds parties and lets NPCs court interests", () => {
    let g = fresh("interests-decade");
    let courted = 0;
    let gifts = 0;
    for (let q = 0; q < 40; q++) {
      const r = processTurn(g, [], { autopilot: true });
      g = r.state;
      courted += r.record.events.filter((e) => e.kind === "interest" && e.move === "courted").length;
      gifts += Object.values(r.record.partyFinances).reduce((a, l) => a + l.interestDonations, 0);
    }
    expect(checkInvariants(g)).toEqual([]);
    expect(courted).toBeGreaterThan(5);
    expect(gifts).toBeGreaterThan(0);
  });
});
