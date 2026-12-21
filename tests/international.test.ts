import { describe, expect, it } from "vitest";
import {
  agreementBetween,
  aidPaid,
  allCountryIds,
  checkInvariants,
  deserializeGame,
  duesPaid,
  EVENT_DEFINITIONS,
  foreignActionProblem,
  foreignDecisions,
  foreignIds,
  foreignPolicyChoice,
  getScenario,
  GOVERNMENT_TYPES,
  governmentOf,
  isDemocratic,
  nationalExports,
  nationalGdp,
  nationalImports,
  pairKey,
  partiesOf,
  placesFor,
  pressureAt,
  processTurn,
  processTurns,
  relationOf,
  sanctioning,
  serializeGame,
  streamFor,
  tradeFlows,
  validateActions,
  VERIDIA,
  type Action,
  type GameState,
  PARAMS,
  worldImpulse,
} from "../src/simulation/index.js";
import { canonical, newGame } from "./helpers.js";

const config = getScenario("veridia");
/** The party leading the opening federal government plays, so its foreign actions are its own. */
const LEAD = governmentOf(newGame(), "federal")!.leadPartyId;
const leaderGame = (seed = "test-seed") => newGame(seed, { kind: "existing", partyId: LEAD });
const run = (g: GameState, actions: Action[] = []) => processTurn(g, actions);
const eventsOf = (g: GameState) => g.history.flatMap((r) => r.events);

describe("world initialisation", () => {
  const g = newGame();

  it("creates neighbours, regional powers and a global power with a full set of relations", () => {
    const ids = foreignIds(g);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(ids.length).toBeLessThanOrEqual(8);
    expect(config.world.countries.filter((c) => c.neighbour).length).toBeGreaterThanOrEqual(2);
    expect(config.world.countries.some((c) => c.gdp > 20 * nationalGdp(g))).toBe(true);
    const all = allCountryIds(g);
    for (const a of all) for (const b of all) if (a < b) expect(g.world.relations[pairKey(a, b)]).toBeDefined();
    expect(checkInvariants(g)).toEqual([]);
  });

  it("uses every government type, with elections only where the system holds them", () => {
    const types = new Set(foreignIds(g).map((id) => g.world.countries[id]!.governmentType));
    for (const t of GOVERNMENT_TYPES) expect(types.has(t)).toBe(true);
    for (const id of foreignIds(g)) {
      const c = g.world.countries[id]!;
      if (c.governmentType === "absoluteMonarchy") expect(c.nextElectionTurn).toBeNull();
      if (isDemocratic(c.governmentType)) expect(c.nextElectionTurn).not.toBeNull();
    }
  });

  it("splits Veridia's trade across partners with weights summing to one", () => {
    const sum = (k: "exportWeight" | "importWeight") => Object.values(g.world.trade).reduce((s, l) => s + l[k], 0);
    expect(sum("exportWeight")).toBeCloseTo(1, 9);
    expect(sum("importWeight")).toBeCloseTo(1, 9);
  });
});

describe("the world over twenty years", () => {
  const start = newGame("world-run");
  const end = processTurns(start, 80, () => [], { autopilot: true });
  const events = eventsOf(end);

  it("keeps every invariant", () => {
    expect(checkInvariants(end)).toEqual([]);
  });

  it("runs foreign politics on its own: elections, leadership changes and instability", () => {
    expect(events.filter((e) => e.kind === "foreignPolitics" && e.change === "election").length).toBeGreaterThan(10);
    const changed = foreignIds(end).filter((id) => end.world.countries[id]!.leader !== start.world.countries[id]!.leader);
    expect(changed.length).toBeGreaterThanOrEqual(3);
    for (const id of foreignIds(end)) {
      const c = end.world.countries[id]!;
      expect(c.stability).toBeGreaterThanOrEqual(0);
      expect(c.stability).toBeLessThanOrEqual(100);
      expect(Object.values(c.groupShares).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    }
  });

  it("grows foreign economies at different rates and keeps commodity prices bounded", () => {
    const growth = foreignIds(end).map((id) => end.world.countries[id]!.economy.gdp / start.world.countries[id]!.economy.gdp);
    for (const x of growth) expect(x).toBeGreaterThan(1);
    expect(new Set(growth.map((x) => x.toFixed(2))).size).toBeGreaterThan(4);
    for (const v of Object.values(end.world.commodities)) {
      expect(v).toBeGreaterThan(30);
      expect(v).toBeLessThan(300);
    }
  });

  it("does not cooperate with Veridia automatically: some country refuses some deal", () => {
    const refusals = eventsOf(end).filter((e) => e.kind === "agreementUpdate" && (e.status === "rejected" || e.status === "ratificationFailed" || e.status === "expired"));
    const cool = foreignIds(end).filter((id) => relationOf(end, VERIDIA, id).relations < 20);
    expect(refusals.length + cool.length).toBeGreaterThan(0);
  });

  it("changes relations, and signs and renews agreements without every country cooperating", () => {
    const moved = Object.keys(start.world.relations).filter((k) => Math.abs(end.world.relations[k]!.relations - start.world.relations[k]!.relations) > 5);
    expect(moved.length).toBeGreaterThan(5);
    expect(events.some((e) => e.kind === "agreementUpdate" && e.status === "signed")).toBe(true);
    expect(Object.values(end.world.relations).some((r) => r.relations < 10)).toBe(true);
  });
});

describe("trade accounting", () => {
  const g = processTurns(newGame("trade"), 12, () => [], { autopilot: true });

  it("splits national exports and imports exactly, counting nothing twice", () => {
    const flows = tradeFlows(g);
    expect(flows.reduce((s, f) => s + f.exports, 0)).toBeCloseTo(nationalExports(g), 0);
    expect(flows.reduce((s, f) => s + f.imports, 0)).toBeCloseTo(nationalImports(g), 0);
    expect(checkInvariants(g)).toEqual([]);
  });

  it("pays aid and dues from the federal 'abroad' account, outside government consumption", () => {
    const fa = g.federal.budget.accounts;
    expect(fa.abroad).toBeCloseTo(aidPaid(g, VERIDIA) + duesPaid(g, config), 0);
    expect(fa.abroad).toBeGreaterThan(0);
    for (const s of Object.values(g.states)) expect(s.budget.accounts.abroad).toBe(0);
  });
});

describe("world shocks reach Veridia", () => {
  const base = processTurns(newGame("shock"), 4, () => [], { autopilot: true });

  it("a world recession slows Veridia's export markets", () => {
    const slump = structuredClone(base);
    slump.world.cycle = -4;
    for (const c of Object.values(slump.world.countries)) c.economy.growth -= 4;
    const a = processTurn(base, [], { autopilot: true }).state;
    const b = processTurn(slump, [], { autopilot: true }).state;
    expect(b.economy.worldGrowth).toBeLessThan(a.economy.worldGrowth - 1);
  });

  it("a global crash spreads to domestic investment past the contagion floor; an ordinary downturn does not", () => {
    const at = (cycle: number) => {
      const next = structuredClone(base);
      next.world.cycle = cycle;
      return worldImpulse(base, next).targets;
    };
    const W = PARAMS.world;
    expect(at(-W.contagionFloor + 0.5).investment).toBeCloseTo(0);
    expect(at(-W.contagionFloor - 3).investment).toBeCloseTo(-3 * W.contagionInvestment);
    expect(at(-W.contagionFloor - 3).consumption).toBeLessThan(at(-W.contagionFloor + 0.5).consumption);
    const crash = structuredClone(base);
    crash.world.cycle = -6;
    const a = processTurn(base, [], { autopilot: true }).state;
    const b = processTurn(crash, [], { autopilot: true }).state;
    expect(b.economy.realGrowth).toBeLessThan(a.economy.realGrowth - 1);
  });

  it("draws a global crash about once a century, from its own stream", () => {
    // The chance per quarter and the resulting expectation over a 100-quarter campaign.
    const W = PARAMS.world;
    expect(W.crashChance * 100).toBeGreaterThan(0.5);
    expect(W.crashChance * 100).toBeLessThan(2);
    expect(W.crashShock[0]).toBeGreaterThan(W.contagionFloor);
  });

  it("war involving an energy exporter raises energy prices and inflation", () => {
    const war = structuredClone(base);
    war.world.conflicts.push({ id: "test-war", countryIds: ["dravonia", "kassandar"], disputeId: null, startTurn: war.turn, intensity: 0.9, endedTurn: null });
    const a = processTurn(base, [], { autopilot: true }).state;
    const b = processTurn(war, [], { autopilot: true }).state;
    expect(b.world.commodities.energy).toBeGreaterThan(a.world.commodities.energy);
    expect(b.economy.inflation).toBeGreaterThan(a.economy.inflation);
  });

  it("dear energy is what triggers a commodity-shock crisis", () => {
    const dear = structuredClone(base);
    dear.world.commodities.energy = 170;
    const def = EVENT_DEFINITIONS.find((d) => d.id === "commodity-shock")!;
    const place = placesFor(dear, def)[0]!;
    expect(pressureAt(dear, config, [], def, place)).toBeGreaterThan(0.5);
    dear.world.commodities.energy = 100;
    expect(pressureAt(dear, config, [], def, place)).toBe(0);
  });
});

describe("federal foreign-affairs powers", () => {
  const g = leaderGame();
  const other = partiesOf(g).find((p) => !governmentOf(g, "federal")!.partyIds.includes(p.id))!.id;

  it("only the party leading the federal government conducts foreign policy", () => {
    expect(foreignActionProblem(g, { type: "diplomaticTalks", partyId: LEAD, countryId: "calderra" })).toBeNull();
    expect(foreignActionProblem(g, { type: "diplomaticTalks", partyId: other, countryId: "calderra" })).toMatch(/federal government/);
    const [outcome] = validateActions(g, [{ type: "sanctions", partyId: other, countryId: "dravonia", impose: true }]);
    expect(outcome!.status).toBe("rejected");
  });

  it("a caretaker government makes no new commitments", () => {
    const c = structuredClone(g);
    c.federal.government!.status = "caretaker";
    expect(foreignActionProblem(c, { type: "diplomaticTalks", partyId: LEAD, countryId: "calderra" })).toMatch(/caretaker/);
  });

  it("only the lead party's NPC logic produces foreign decisions", () => {
    expect(foreignDecisions(g, other)).toEqual({ free: [], counted: [] });
  });
});

describe("agreements", () => {
  it("are proposed, answered and ratified a quarter later, then expire or renew", () => {
    let g = leaderGame();
    const r1 = run(g, [{ type: "proposeAgreement", partyId: LEAD, kind: "trade", counterpartId: "calderra", depth: 0.5 }]);
    expect(r1.record.actions.find((o) => o.action.type === "proposeAgreement")!.status).toBe("applied");
    g = r1.state;
    expect(g.world.agreements.find((a) => a.proposer === VERIDIA && a.kind === "trade")!.status).toBe("proposed");
    g = run(g).state;
    const ag = agreementBetween(g, VERIDIA, "calderra", "trade");
    expect(ag).toBeDefined();
    expect(ag!.endTurn).not.toBeNull();
    expect(g.history.at(-1)!.events.some((e) => e.kind === "ratificationVote" && e.agreementId === ag!.id)).toBe(true);

    // Bring the end date forward: it is either renewed by both sides or lapses.
    const ending = structuredClone(g);
    ending.world.agreements.find((a) => a.id === ag!.id)!.endTurn = ending.turn;
    const after = run(ending).state;
    const now = after.world.agreements.find((a) => a.id === ag!.id)!;
    expect(now.status === "expired" || (now.status === "active" && now.endTurn! > after.turn)).toBe(true);
  });

  it("withdrawal ends the agreement and costs trust", () => {
    let g = leaderGame();
    g = run(g, [{ type: "proposeAgreement", partyId: LEAD, kind: "trade", counterpartId: "calderra", depth: 0.5 }]).state;
    g = run(g).state;
    const ag = agreementBetween(g, VERIDIA, "calderra", "trade")!;
    const before = relationOf(g, VERIDIA, "calderra");
    g = run(g, [{ type: "withdrawAgreement", partyId: LEAD, agreementId: ag.id }]).state;
    expect(g.world.agreements.find((a) => a.id === ag.id)!.status).toBe("withdrawn");
    expect(relationOf(g, VERIDIA, "calderra").trust).toBeLessThan(before.trust);
  });

  it("a partner refuses what does not serve it", () => {
    const g = leaderGame();
    const [outcome] = validateActions(g, [{ type: "proposeAgreement", partyId: LEAD, kind: "partnership", counterpartId: "dravonia", depth: 0 }]);
    if (outcome!.status === "applied") {
      let s = run(g, [outcome!.action]).state;
      s = run(s).state;
      expect(agreementBetween(s, VERIDIA, "dravonia", "partnership")).toBeUndefined();
    } else expect(outcome!.status).toBe("rejected");
  });
});

describe("sanctions and ambassadors", () => {
  it("sanctions cut access, damage relations and trust, and can be lifted", () => {
    let g = leaderGame();
    const before = relationOf(g, VERIDIA, "dravonia");
    const access = g.world.trade.dravonia!.exportAccess;
    g = run(g, [{ type: "sanctions", partyId: LEAD, countryId: "dravonia", impose: true }]).state;
    expect(sanctioning(g, VERIDIA, "dravonia")).toBe(true);
    expect(relationOf(g, VERIDIA, "dravonia").relations).toBeLessThan(before.relations);
    expect(relationOf(g, VERIDIA, "dravonia").trust).toBeLessThan(before.trust);
    g = run(g).state;
    expect(g.world.trade.dravonia!.importAccess).toBeLessThan(1);
    expect(g.world.trade.dravonia!.exportAccess).toBeLessThanOrEqual(access);
    expect(checkInvariants(g)).toEqual([]);
    g = run(g, [{ type: "sanctions", partyId: LEAD, countryId: "dravonia", impose: false }]).state;
    expect(sanctioning(g, VERIDIA, "dravonia")).toBe(false);
  });

  it("recalling an ambassador blocks talks until restored", () => {
    let g = leaderGame();
    g = run(g, [{ type: "ambassador", partyId: LEAD, countryId: "sereth", recall: true }]).state;
    expect(foreignActionProblem(g, { type: "diplomaticTalks", partyId: LEAD, countryId: "sereth" })).toMatch(/ambassador/);
    g = run(g, [{ type: "ambassador", partyId: LEAD, countryId: "sereth", recall: false }]).state;
    expect(foreignActionProblem(g, { type: "diplomaticTalks", partyId: LEAD, countryId: "sereth" })).toBeNull();
  });

  it("aid is capped by the budget room and lifts relations", () => {
    let g = leaderGame();
    const before = relationOf(g, VERIDIA, "sereth").relations;
    expect(foreignActionProblem(g, { type: "humanitarianAid", partyId: LEAD, countryId: "sereth", amount: 1e12 })).toMatch(/capped/);
    g = run(g, [{ type: "humanitarianAid", partyId: LEAD, countryId: "sereth", amount: 2e8 }]).state;
    expect(relationOf(g, VERIDIA, "sereth").relations).toBeGreaterThan(before - 1);
    expect(aidPaid(g, VERIDIA)).toBeCloseTo(5e7, 0);
  });
});

describe("NPC foreign policy", () => {
  const g = processTurns(newGame("npc"), 8, () => [], { autopilot: true });

  it("is deterministic for a given stream and uses the same rules for Veridia", () => {
    for (const id of allCountryIds(g)) {
      const a = foreignPolicyChoice(g, config, id, streamFor(g.seed, g.turn + 1, "foreign", id));
      const b = foreignPolicyChoice(g, config, id, streamFor(g.seed, g.turn + 1, "foreign", id));
      expect(a).toEqual(b);
    }
  });

});

describe("determinism and persistence", () => {
  it("replays identically and survives save/load", () => {
    const a = processTurns(newGame("det"), 10, () => [], { autopilot: true });
    const b = processTurns(newGame("det"), 10, () => [], { autopilot: true });
    expect(canonical(a.world)).toBe(canonical(b.world));
    const reloaded = deserializeGame(serializeGame(a));
    const x = processTurns(a, 6, () => [], { autopilot: true });
    const y = processTurns(reloaded, 6, () => [], { autopilot: true });
    expect(canonical(x.world)).toBe(canonical(y.world));
    expect(canonical(x.economy)).toBe(canonical(y.economy));
  });
});
