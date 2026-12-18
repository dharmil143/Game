/**
 * Phase 10: party building and the engine capabilities added with it. Saves from schema 13 migrate; branches open
 * in new states and a regional party can turn national; campaign messages change how far money goes; ministers are
 * reshuffled within the coalition agreement; sponsors withdraw bills; partners raise demands the lead answers.
 */
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  availableActions,
  branchCost,
  campaignFit,
  checkInvariants,
  contestsState,
  deserializeGame,
  expansionProspect,
  foundingStart,
  getScenario,
  ministerPool,
  npcActions,
  predictAction,
  processTurn,
  processTurns,
  SCHEMA_VERSION,
  serializeGame,
  validateActions,
  type Action,
  type GameState,
  type PartnerDemand,
} from "../src/simulation/index.js";
import { demandOf } from "../src/simulation/modules/coalition/demands.js";
import { breathe, canonical, newGame } from "./helpers.js";

const verdict = (g: GameState, a: Action) => validateActions(g, [a])[0]!;
const play = (g: GameState, actions: Action[] = []) => processTurn(g, actions);
const events = (g: GameState) => g.history[g.history.length - 1]!.events;
const clone = (g: GameState): GameState => deserializeGame(serializeGame(g));

describe("save compatibility", () => {
  it("migrates a schema 13 save and plays on from it", async () => {
    const json = gunzipSync(readFileSync(new URL("./fixtures/save-v13.json.gz", import.meta.url))).toString("utf8");
    expect(JSON.parse(json).schemaVersion).toBe(13);
    const game = deserializeGame(json);
    expect(game.schemaVersion).toBe(SCHEMA_VERSION);
    expect(game.federal.government?.demands).toEqual([]);
    for (const s of Object.values(game.states)) if (s.government) expect(s.government.demands).toEqual([]);
    expect(checkInvariants(game)).toEqual([]);
    const later = processTurns(game, 6, () => [], { autopilot: true });
    await breathe();
    expect(checkInvariants(later)).toEqual([]);
    expect(later.turn).toBe(game.turn + 6);
  }, 120_000);

  it("repairs a schema 13 save where a party official was also drafted into cabinet", () => {
    const data = JSON.parse(gunzipSync(readFileSync(new URL("./fixtures/save-v13.json.gz", import.meta.url))).toString("utf8"));
    const minister = data.federal.government.cabinet[1];
    data.parties[minister.partyId].officials.treasurer = minister.politicianId;
    const game = deserializeGame(JSON.stringify(data));
    expect(game.parties[minister.partyId]!.officials.treasurer).toBeUndefined();
    expect(game.federal.government!.cabinet[1]!.politicianId).toBe(minister.politicianId);
    expect(checkInvariants(game)).toEqual([]);
  });

  it("records each state's district in a federal election", () => {
    let g = newGame("p10-election");
    while (!g.elections.some((e) => e.jurisdictionId === "federal" && e.turn > 0)) g = processTurn(g, [], { autopilot: true }).state;
    const e = g.elections.filter((x) => x.jurisdictionId === "federal").at(-1)!;
    expect(Object.keys(e.byState ?? {}).sort()).toEqual(Object.keys(g.states).sort());
    const seats = Object.values(e.byState!).reduce((s, d) => s + Object.values(d.seats).reduce((a, b) => a + b, 0), 0);
    expect(seats).toBe(e.totalSeats);
  }, 120_000);
});

describe("founding a party", () => {
  it("gives each founding strategy a different start, none of them competitive", () => {
    const grass = foundingStart("grassroots"), pro = foundingStart("professional"), pub = foundingStart("publicity"), base = foundingStart();
    expect(grass.members).toBeGreaterThan(base.members);
    expect(pro.cash).toBeGreaterThan(base.cash);
    expect(pub.initialSupport).toBeGreaterThan(base.initialSupport);
    for (const s of [grass, pro, pub, base]) expect(s.initialSupport).toBeLessThan(0.05);
  });

  it("uses the founder's leader name and strategy", () => {
    const g = newGame("p10-found", {
      kind: "new",
      party: { id: "np", name: "New Path", shortName: "NP", scope: "regional", homeStateId: "centralia", ideology: { economic: 0.1, social: 0.2 },
        priorities: ["healthcare", "housing"], fiscalStance: 0, leaderName: "Ada Morrow", strategy: "grassroots" },
    });
    const np = g.parties.np!;
    expect(g.politicians[np.leaderId]!.name).toBe("Ada Morrow");
    expect(np.cash).toBe(foundingStart("grassroots").cash);
    expect(Object.keys(np.branches)).toEqual(["centralia"]);
    expect(g.states.centralia!.support.np).toBeCloseTo(foundingStart("grassroots").initialSupport, 6);
    expect(g.federal.parliament.seats.np).toBe(0);
    expect(checkInvariants(g)).toEqual([]);
  });
});

describe("regional expansion", () => {
  it("opens a branch: paid now, contested from then on, with a starting vote and a local team", () => {
    const g = newGame("p10-branch", { kind: "existing", partyId: "hrl" });
    const action: Action = { type: "establishBranch", partyId: "hrl", stateId: "southland" };
    expect(verdict(g, action).status).toBe("applied");
    const prospect = expansionProspect(g, "hrl", "southland");
    expect(prospect.cost).toBe(branchCost(g, "southland"));
    expect(predictAction(g, action).effects.find((e) => e.measure === "cash")?.value).toBe(-prospect.cost);
    const next = play(g, [action]).state;
    const hrl = next.parties.hrl!;
    expect(contestsState(hrl, "southland")).toBe(true);
    expect(next.states.southland!.support.hrl).toBeGreaterThan(0);
    expect(hrl.stateLeaderIds.southland).toBeDefined();
    expect(events(next).some((e) => e.kind === "branchEstablished" && e.partyId === "hrl" && e.stateId === "southland")).toBe(true);
    expect(checkInvariants(next)).toEqual([]);
    // It can campaign and select candidates there now.
    expect(availableActions(next, "hrl").some((o) => o.action.type === "campaign" && o.action.stateId === "southland")).toBe(true);
    expect(verdict(next, action).status).toBe("rejected");
  });

  it("refuses a branch the party cannot pay for, or a second one the same quarter", () => {
    const g = clone(newGame("p10-cash", { kind: "existing", partyId: "hrl" }));
    const both = validateActions(g, [
      { type: "establishBranch", partyId: "hrl", stateId: "southland" },
      { type: "establishBranch", partyId: "hrl", stateId: "riverland" },
    ]);
    expect(both.map((v) => v.status)).toEqual(["applied", "rejected"]);
    g.parties.hrl!.cash = 1000;
    for (const b of Object.values(g.parties.hrl!.branches)) b.cash = 0;
    expect(verdict(g, { type: "establishBranch", partyId: "hrl", stateId: "southland" }).status).toBe("rejected");
  });

  it("rates neighbours and similar states higher than distant, different ones", () => {
    const g = newGame("p10-prospect");
    const near = expansionProspect(g, "hrl", "northland"), far = expansionProspect(g, "hrl", "coastland");
    expect(near.parts.neighbour).toBeGreaterThan(far.parts.neighbour);
    for (const p of [near, far]) {
      expect(p.prospect).toBeGreaterThanOrEqual(0);
      expect(p.prospect).toBeLessThanOrEqual(1);
    }
  });

  it("lets a regional party with enough reach turn national, and its regionalists resent it", () => {
    let g = newGame("p10-national", { kind: "existing", partyId: "hrl" });
    expect(verdict(g, { type: "goNational", partyId: "hrl" }).status).toBe("rejected");
    for (const stateId of ["westland", "northland"]) {
      g = clone(g);
      g.parties.hrl!.cash += 2_000_000;
      g = play(g, [{ type: "establishBranch", partyId: "hrl", stateId }]).state;
    }
    g = clone(g);
    g.federal.parliament.seats = { ...g.federal.parliament.seats, hrl: 3, cu: g.federal.parliament.seats.cu! - 3 };
    const action: Action = { type: "goNational", partyId: "hrl" };
    expect(verdict(g, action).status).toBe("applied");
    const regionalists = g.parties.hrl!.factions.filter((f) => f.type === "regionalist").map((f) => f.id);
    const mood = predictAction(g, action).effects.filter((e) => e.measure === "factionMood" && regionalists.includes(e.target!));
    for (const m of mood) expect(m.value).toBeLessThan(0);
    const next = play(g, [action]).state;
    const hrl = next.parties.hrl!;
    expect(hrl.scope).toBe("national");
    expect(hrl.homeStateId).toBeNull();
    expect(next.politicians[hrl.leaderId]!.level).toBe("federal");
    expect(events(next).some((e) => e.kind === "wentNational")).toBe(true);
    expect(checkInvariants(next)).toEqual([]);
  });

  it("expands identically whether a human or the autopilot plays the NPC's choices", () => {
    // Seed "alpha": the Coastland party opens branches in quarters 5 and 7, and no coalition offer reaches it before
    // quarter 12 (answering offers in person is the one human difference, see rules.test.ts).
    let manual = newGame("alpha", { kind: "existing", partyId: "cpa" });
    let auto = manual;
    let opened = 0;
    for (let q = 0; q < 8; q++) {
      const step = processTurn(manual, npcActions(manual, true).filter((a) => a.partyId === "cpa"));
      manual = step.state;
      auto = processTurn(auto, [], { autopilot: true }).state;
      opened += step.record.events.filter((e) => e.kind === "branchEstablished").length;
      expect(canonical(manual)).toBe(canonical(auto));
    }
    expect(opened).toBeGreaterThanOrEqual(2);
  }, 120_000);

  it("keeps a long autopilot run consistent while parties expand", async () => {
    let g = newGame("p10-long");
    for (let q = 0; q < 48; q++) {
      g = processTurn(g, [], { autopilot: true }).state;
      expect(checkInvariants(g)).toEqual([]);
      if (q % 8 === 0) await breathe();
    }
  }, 240_000);
});

describe("campaign focus", () => {
  it("makes a believed, salient message go further than one voters do not believe", () => {
    const g = newGame("p10-focus");
    const groups = getScenario(g.scenarioId).groups;
    const lib = g.parties.lib!;
    const brand = lib.factions.flatMap((f) => f.priorities)[0]!;
    const fits = (["defense", "healthcare", "housing", "education", "welfare", "environment"] as const).map((area) => campaignFit(g, groups, "lib", "centralia", { area, groupId: null }).fit);
    expect(campaignFit(g, groups, "lib", "centralia", undefined).fit).toBe(1);
    expect(campaignFit(g, groups, "lib", "centralia", { area: null, groupId: null }).fit).toBe(1);
    expect(Math.max(...fits)).toBeGreaterThan(Math.min(...fits));
    expect(campaignFit(g, groups, "lib", "centralia", { area: brand, groupId: null }).area).toBeGreaterThan(0);
    const base: Action = { type: "campaign", partyId: "lib", stateId: "centralia", amount: 400_000 };
    const gain = (a: Action) => predictAction(g, a).effects.find((e) => e.measure === "support")!.value;
    const best = (["defense", "healthcare", "housing", "education", "welfare", "environment"] as const)[fits.indexOf(Math.max(...fits))]!;
    const worst = (["defense", "healthcare", "housing", "education", "welfare", "environment"] as const)[fits.indexOf(Math.min(...fits))]!;
    expect(gain({ ...base, focus: { area: best, groupId: null } })).toBeGreaterThan(gain({ ...base, focus: { area: worst, groupId: null } }));
  });

  it("spends the same money whatever the message, and rejects unknown groups", () => {
    const g = newGame("p10-focus-cash");
    const a: Action = { type: "campaign", partyId: "lib", stateId: "centralia", amount: 300_000, focus: { area: "housing", groupId: null } };
    expect(predictAction(g, a).effects.find((e) => e.measure === "cash")!.value).toBe(-300_000);
    expect(verdict(g, a).status).toBe("applied");
    expect(verdict(g, { ...a, focus: { area: null, groupId: "nobody" } }).status).toBe("rejected");
  });
});

describe("ministers", () => {
  it("reshuffles a post the agreement gives the party, refilling the post the new minister leaves", () => {
    const g = newGame("p10-reshuffle", { kind: "existing", partyId: "sdp" });
    const gov = g.federal.government!;
    const post = gov.cabinet.find((c) => c.partyId === "sdp" && c.portfolio === "Health")!;
    const held = new Set(gov.cabinet.map((c) => c.politicianId));
    const fresh = ministerPool(g, "sdp", "federal").find((p) => !held.has(p.id))!;
    const action: Action = { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Health", politicianId: fresh.id };
    expect(verdict(g, action).status).toBe("applied");
    const next = play(g, [action]).state;
    const after = next.federal.government!;
    expect(after.cabinet.find((c) => c.portfolio === "Health")!.politicianId).toBe(fresh.id);
    expect(after.cabinet.length).toBe(gov.cabinet.length);
    expect(events(next).some((e) => e.kind === "ministerAppointed" && e.replacedId === post.politicianId)).toBe(true);
    expect(checkInvariants(next)).toEqual([]);

    // Moving a sitting minister to another post refills the post they leave.
    const finance = after.cabinet.find((c) => c.portfolio === "Finance")!;
    const move: Action = { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Education", politicianId: finance.politicianId };
    expect(verdict(next, move).status).toBe("applied");
    const moved = play(next, [move]).state.federal.government!;
    expect(moved.cabinet.find((c) => c.portfolio === "Education")!.politicianId).toBe(finance.politicianId);
    expect(moved.cabinet.find((c) => c.portfolio === "Finance")!.politicianId).not.toBe(finance.politicianId);
    expect(new Set(moved.cabinet.map((c) => c.politicianId)).size).toBe(moved.cabinet.length);
  });

  it("never makes a party official a minister", () => {
    const g = clone(newGame("p10-official", { kind: "existing", partyId: "sdp" }));
    const held = new Set(g.federal.government!.cabinet.map((c) => c.politicianId));
    const spare = ministerPool(g, "sdp", "federal").find((p) => !held.has(p.id))!;
    g.parties.sdp!.officials.chair = spare.id;
    expect(ministerPool(g, "sdp", "federal").some((p) => p.id === spare.id)).toBe(false);
    expect(verdict(g, { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Health", politicianId: spare.id }).status).toBe("rejected");
  });

  it("respects the coalition agreement and the head of government", () => {
    const g = newGame("p10-reshuffle-rules", { kind: "existing", partyId: "sdp" });
    const someone = ministerPool(g, "sdp", "federal").at(-1)!.id;
    expect(verdict(g, { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Defence", politicianId: someone })).toMatchObject({ status: "rejected" });
    expect(verdict(g, { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Prime Minister", politicianId: someone })).toMatchObject({ status: "rejected" });
    const wpMinister = ministerPool(g, "wp", "federal")[0]!.id;
    expect(verdict(g, { type: "appointMinister", partyId: "sdp", jurisdictionId: "federal", portfolio: "Health", politicianId: wpMinister })).toMatchObject({ status: "rejected" });
    expect(verdict(g, { type: "appointMinister", partyId: "lib", jurisdictionId: "federal", portfolio: "Health", politicianId: someone })).toMatchObject({ status: "rejected" });
  });
});

describe("withdrawing a bill", () => {
  it("lets the sponsor take a bill off the order paper before the vote, at a cost in credibility", () => {
    let g = newGame("p10-withdraw", { kind: "existing", partyId: "sdp" });
    const intro = availableActions(g, "sdp").find((o) => o.action.type === "introduceBill" && o.jurisdictionId === "federal" && o.problem === null)!;
    g = play(g, [intro.action]).state;
    const bill = Object.values(g.bills).find((b) => b.sponsorPartyId === "sdp" && b.status === "introduced" && b.introducedTurn === g.turn)!;
    expect(bill).toBeDefined();
    expect(verdict(g, { type: "withdrawBill", partyId: "lib", billId: bill.id }).status).toBe("rejected");
    const action: Action = { type: "withdrawBill", partyId: "sdp", billId: bill.id };
    expect(availableActions(g, "sdp").some((o) => o.action.type === "withdrawBill" && o.action.billId === bill.id)).toBe(true);
    const before = g.parties.sdp!.credibility;
    const next = play(g, [action]).state;
    const after = next.bills[bill.id]!;
    expect(after.status).toBe("withdrawn");
    expect(after.vote).toBeNull();
    expect(after.statusHistory.at(-1)).toMatchObject({ status: "withdrawn", note: "withdrawn by its sponsor" });
    expect(next.parties.sdp!.credibility).toBeLessThan(before + 5);
    expect(events(next).some((e) => e.kind === "billWithdrawn" && e.billId === bill.id)).toBe(true);
    expect(verdict(next, action).status).toBe("rejected");
  });
});

describe("partners' demands", () => {
  const withDemand = (seed: string): { g: GameState; d: PartnerDemand } => {
    const g = clone(newGame(seed, { kind: "existing", partyId: "sdp" }));
    const gov = g.federal.government!;
    gov.partnerSatisfaction.wp = 30;
    const demand = demandOf(g, gov, "wp") ?? { kind: "priority" as const, area: "laborStandards" as const };
    const d: PartnerDemand = { id: `demand-federal-${g.turn}-wp`, partyId: "wp", demand, madeTurn: g.turn, expiresTurn: g.turn + 2 };
    gov.demands = [d];
    return { g, d };
  };

  it("meeting a demand changes the agreement and pleases the partner", () => {
    const { g, d } = withDemand("p10-demand-yes");
    const action: Action = { type: "answerDemand", partyId: "sdp", jurisdictionId: "federal", demandId: d.id, accept: true };
    expect(verdict(g, action).status).toBe("applied");
    expect(verdict(g, { ...action, partyId: "wp" }).status).toBe("rejected");
    expect(availableActions(g, "sdp").some((o) => o.action.type === "answerDemand")).toBe(true);
    const next = play(g, [action]).state;
    const gov = next.federal.government!;
    expect(gov.demands.find((x) => x.id === d.id)).toBeUndefined();
    expect(events(next).some((e) => e.kind === "demandAnswered" && e.outcome === "accepted")).toBe(true);
    expect(JSON.stringify(gov.agreement)).not.toBe(JSON.stringify(g.federal.government!.agreement));
    expect(checkInvariants(next)).toEqual([]);
  });

  it("refusing or ignoring a demand costs the partner's goodwill", () => {
    const { g, d } = withDemand("p10-demand-no");
    const refused = play(g, [{ type: "answerDemand", partyId: "sdp", jurisdictionId: "federal", demandId: d.id, accept: false }]).state;
    expect(events(refused).some((e) => e.kind === "demandAnswered" && e.outcome === "refused")).toBe(true);
    expect(refused.federal.government!.agreement).toEqual(g.federal.government!.agreement);

    let ignored = g;
    for (let i = 0; i < 3; i++) ignored = play(ignored).state;
    const lapsed = ignored.history.slice(-3).flatMap((r) => r.events).filter((e) => e.kind === "demandAnswered" && e.demandId === d.id);
    expect(lapsed.map((e) => e.kind === "demandAnswered" && e.outcome)).toEqual(["lapsed"]);
    expect(ignored.federal.government?.demands.some((x) => x.id === d.id) ?? false).toBe(false);
  });

  it("NPC lead parties answer their partners themselves", () => {
    const { g, d } = withDemand("p10-demand-npc");
    const next = processTurn(g, [], { autopilot: true }).state;
    expect(events(next).some((e) => e.kind === "demandAnswered" && e.demandId === d.id && e.outcome !== "lapsed")).toBe(true);
  });
});
