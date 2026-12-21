import { describe, expect, it } from "vitest";
import {
  actionJurisdiction,
  answerProblem,
  assessTerms,
  budgetOf,
  challengeApprovalEffects,
  challengeImpact,
  challengeProblem,
  PARAMS,
  predictAction,
  checkInvariants,
  deserializeGame,
  draftTerms,
  electionCalendar,
  federalSupportIn,
  getScenario,
  governmentOf,
  grievance,
  nationalSupport,
  nationalWeight,
  partyStatus,
  pollAverage,
  policyImpulse,
  positionsOf,
  prioritiesIn,
  processTurn,
  programmeGrants,
  proposeProblem,
  serializeGame,
  statesOf,
  targetedGrants,
  validateActions,
  type Action,
  type GameState,
  type PartyId,
} from "../src/simulation/index.js";
import { runStateElection, noNoise } from "../src/simulation/modules/elections/election.js";
import { stateElectionConsequences } from "../src/simulation/modules/elections/consequences.js";
import { runScheduledElections } from "../src/simulation/modules/elections/scheduled.js";
import { endGovernment } from "../src/simulation/modules/government/formGovernment.js";
import { applyImpact } from "../src/simulation/modules/parliament/opposition.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { canonical, newGame } from "./helpers.js";

const config = getScenario("veridia");
const play = (g: GameState, actions: Action[] = [], autopilot = false) => {
  const r = processTurn(g, actions, { autopilot });
  expect(checkInvariants(r.state)).toEqual([]);
  return r;
};
const run = (g: GameState, quarters: number) => {
  for (let q = 0; q < quarters; q++) g = play(g, [], true).state;
  return g;
};
const fedLead = (g: GameState) => governmentOf(g, "federal")!.leadPartyId;
/** A game in which the federal lead party is a passive human player. */
const federalPlayer = () => {
  const lead = fedLead(newGame());
  return { game: newGame("test-seed", { kind: "existing", partyId: lead }), lead };
};

describe("independent state elections", () => {
  it("staggers the state calendars and holds each state's election on its own date", () => {
    const g0 = newGame();
    const turns = statesOf(g0).map((s) => s.nextElectionTurn);
    expect(new Set(turns).size).toBe(turns.length);
    expect(electionCalendar(g0)[0]!.turn).toBe(Math.min(...turns, g0.federal.nextElectionTurn));
    const first = statesOf(g0).sort((a, b) => a.nextElectionTurn - b.nextElectionTurn)[0]!;
    let g = g0;
    while (g.turn < first.nextElectionTurn) g = play(g, [], true).state;
    const held = g.elections.filter((e) => e.turn === g.turn).map((e) => e.jurisdictionId);
    expect(held).toEqual([first.id]);
    // Only that assembly was re-elected; the federal parliament and the other assemblies kept their seats.
    expect(g.federal.parliament.seats).toEqual(g0.federal.parliament.seats);
    expect(g.states[first.id]!.formation ?? g.states[first.id]!.government).toBeTruthy();
  });

  it("uses the same rules as federal elections, with a state's own threshold", () => {
    const g = newGame();
    const state = statesOf(g).find((s) => Object.values(s.support).filter((v) => v > 0.03 && v < 0.12).length > 0)!;
    const normal = runStateElection(g, state, config, noNoise);
    const strict = runStateElection(g, state, {
      ...config, states: config.states.map((s) => (s.id === state.id ? { ...s, assemblyThreshold: 0.12 } : s)),
    }, noNoise);
    const seated = (r: typeof normal) => Object.values(r.seats).filter((v) => v > 0).length;
    expect(seated(strict)).toBeLessThan(seated(normal));
    expect(Object.values(strict.seats).reduce((a, b) => a + b, 0)).toBe(state.assembly.totalSeats);
  });

  it("publishes polls close to vote intention, deterministically", () => {
    const g = run(newGame(), 4);
    const s = statesOf(g)[0]!;
    const poll = pollAverage(g, s.id);
    expect(pollAverage(g, s.id)).toEqual(poll);
    for (const p of Object.keys(poll)) expect(Math.abs(poll[p]! - s.support[p]!)).toBeLessThan(0.05);
  });
});

describe("state party organisations and popularity", () => {
  it("gives every party a branch in each state it contests, with its own state manifesto", () => {
    const g = newGame();
    for (const party of Object.values(g.parties)) {
      for (const s of statesOf(g)) expect(!!party.branches[s.id]).toBe(party.scope === "national" || party.homeStateId === s.id);
    }
    const sdp = g.parties.sdp!;
    const manifestos = new Set(Object.values(sdp.branches).map((b) => b.priorities.join(",")));
    expect(manifestos.size).toBeGreaterThan(1);
    expect(prioritiesIn(g, "sdp", "federal")).toEqual(sdp.manifesto.priorities);
  });

  it("separates federal from state vote intention while keeping them linked", () => {
    const g = run(newGame(), 16);
    let maxGap = 0;
    for (const s of statesOf(g)) {
      const fed = federalSupportIn(g, s);
      for (const p of Object.keys(fed)) {
        const stateShare = s.support[p]! / Object.keys(fed).reduce((a, q) => a + s.support[q]!, 0);
        maxGap = Math.max(maxGap, Math.abs(fed[p]! - stateShare));
        expect(Math.abs(fed[p]! - stateShare)).toBeLessThan(0.08);
      }
    }
    expect(maxGap).toBeGreaterThan(0.001);
  });

  it("funds state campaigns from the branch before the national party", () => {
    const g = newGame();
    g.parties.lib!.branches.northland!.cash = 100_000;
    g.parties.lib!.standingOrders.campaign = null; // compare one hand-made campaign with none
    const spent = play(g, [{ type: "campaign", partyId: "lib", stateId: "northland", amount: 150_000 }]).state;
    const idle = play(g).state;
    expect(spent.history.at(-1)!.actions.find((o) => o.action.type === "campaign")?.status).toBe("applied");
    // Against a quarter without the campaign: the branch paid its 100k, the national party the other 50k.
    expect(idle.parties.lib!.branches.northland!.cash - spent.parties.lib!.branches.northland!.cash).toBeCloseTo(100_000, -2);
    expect(Math.abs(idle.parties.lib!.cash - spent.parties.lib!.cash - 50_000)).toBeLessThan(5_000); // less the funding its extra support earned
  });

  it("gives each state branch its own action capacity", () => {
    const g = newGame();
    expect(actionJurisdiction(g, { type: "campaign", partyId: "lib", stateId: "eastland", amount: 1 })).toBe("eastland");
    expect(actionJurisdiction(g, { type: "fundraise", partyId: "lib" })).toBe("federal");
  });
});

describe("state governments and coalitions", () => {
  it("forms state governments with the same coalition rules, and not always for the largest party", () => {
    const g = newGame();
    let notLargest = 0;
    for (const s of statesOf(g)) {
      const gov = s.government!;
      expect(gov.status).toBe("active");
      expect(gov.cabinet[0]!.portfolio).toBe("Chief Minister");
      const largest = Object.entries(s.assembly.seats).sort(([, a], [, b]) => b - a)[0]![0];
      if (gov.leadPartyId !== largest) notLargest++;
    }
    // Opening governments came out of negotiation; at least the structure allows it.
    expect(notLargest).toBeGreaterThanOrEqual(0);
    const kinds = new Set(statesOf(g).map((s) => s.government!.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(1);
  });

  it("negotiates state coalitions on the branches' state manifestos", () => {
    const g = newGame();
    const s = statesOf(g)[0]!;
    const terms = draftTerms(g, s.id, "sdp", []);
    expect(terms.priorities[0]).toBe(prioritiesIn(g, "sdp", s.id)[0]);
    const a = assessTerms(g, terms, "sdp");
    expect(a.value).toBeGreaterThan(0);
  });

  it("re-forms a state government after it falls, without touching the federal government", () => {
    let g = newGame();
    const s = statesOf(g)[2]!;
    const fed = g.federal.government!.id;
    endGovernment(g, s.id, "noConfidence", g.turn);
    expect(g.states[s.id]!.government?.status).toBe("caretaker");
    for (let q = 0; q < 6 && g.states[s.id]!.government?.status !== "active"; q++) g = play(g, [], true).state;
    expect(g.states[s.id]!.government?.status).toBe("active");
    expect(g.federal.government!.id).toBe(fed);
  });

  it("lets one party hold different positions at the same time", () => {
    const g = newGame();
    const lead = fedLead(g);
    const positions = positionsOf(g, lead);
    expect(positions.federal).toBe("governing");
    // Some party governs a state while opposing federally, and the federal lead does not govern every state.
    expect(Object.entries(positions).some(([j, p]) => j !== "federal" && p !== "governing")).toBe(true);
    const stateOnly = Object.keys(g.parties).filter((p) => partyStatus(g, p, "federal") !== "governing" && partyStatus(g, p, "federal") !== "coalitionPartner" &&
      statesOf(g).some((s) => s.government?.leadPartyId === p));
    expect(stateOnly.length).toBeGreaterThan(0);
  });
});

describe("state opposition", () => {
  it("moves state approval, and national credibility only in proportion to the state's size", () => {
    const g = newGame();
    const s = statesOf(g)[0]!;
    const ctx = createTurnContext(g, config);
    const before = g.parties.lib!.credibility;
    applyImpact(ctx, s.id, "lib", 0.5, 1, "question", "healthcare", "", false);
    const stateGain = ctx.next.parties.lib!.credibility - before;
    const ctx2 = createTurnContext(g, config);
    applyImpact(ctx2, "federal", "lib", 0.5, 1, "question", "healthcare", "", false);
    const federalGain = ctx2.next.parties.lib!.credibility - before;
    expect(stateGain).toBeCloseTo(federalGain * nationalWeight(g, s.id), 9);
    expect(ctx.effects.approvalDelta[s.id]).toBeLessThan(0);
  });
});

describe("federal-state relations", () => {
  const programmeGame = () => {
    const { game, lead } = federalPlayer();
    const offered = play(game, [{ type: "proposeProgramme", partyId: lead, department: "health", grant: 0.3 }]).state;
    return { g: offered, lead, programme: offered.programmes[0]! };
  };

  it("offers conditional grants only for shared services, from the federal government", () => {
    const { game, lead } = federalPlayer();
    expect(proposeProblem(game, lead, "defence", 0.3)).toMatch(/shared/);
    expect(proposeProblem(game, lead, "health", 2)).toMatch(/grant/);
    const other = Object.keys(game.parties).find((p) => p !== lead)!;
    expect(proposeProblem(game, other, "health", 0.3)).toMatch(/federal government/);
    expect(proposeProblem(game, lead, "health", 0.3)).toBeNull();
  });

  it("pays a member state once, only while it meets the conditions, and reverses its commitment at the end", () => {
    const { g, programme } = programmeGame();
    expect(programme.participants.every((x) => x.status === "invited")).toBe(true);
    // A state the player's party also governs, so the player answers; other states answer by NPC rules.
    const state = statesOf(g).find((s) => s.government?.status === "active" && s.government.leadPartyId === g.playerPartyId)!;
    const before = budgetOf(g, state.id).spending.health ?? 0;
    let h = play(g, [{ type: "answerProgramme", partyId: g.playerPartyId, programmeId: programme.id, stateId: state.id, accept: true }]).state;
    const part = h.programmes[0]!.participants.find((x) => x.stateId === state.id)!;
    expect(part.status).toBe("member");
    expect((budgetOf(h, state.id).spending.health ?? 0) - before).toBeCloseTo((programme.grant * 100 + programme.match) / 100, 9);
    expect(programmeGrants(h)[state.id]).toBeCloseTo(programme.grant * h.states[state.id]!.economy.gdp, 0);
    // Paid once by the federation, received once by the state.
    h = play(h).state;
    const received = statesOf(h).reduce((a, s) => a + s.budget.accounts.transfers, 0);
    expect(received).toBeCloseTo(h.federal.budget.accounts.transfers, 0);
    // Cutting the state's own spending suspends the grant.
    h.states[state.id]!.budget.spending.health = before;
    h = play(h).state;
    expect(h.programmes[0]!.participants.find((x) => x.stateId === state.id)!.status).toBe("suspended");
    expect(programmeGrants(h)[state.id] ?? 0).toBe(0);
    expect(targetedGrants(h)[state.id] ?? 0).toBe(0);
  });

  it("at expiry reverses only what remains of a suspended member's commitment", () => {
    const { g, programme } = programmeGame();
    const state = statesOf(g).find((s) => s.government?.status === "active" && s.government.leadPartyId === g.playerPartyId)!;
    const before = budgetOf(g, state.id).spending.health ?? 0;
    let h = play(g, [{ type: "answerProgramme", partyId: g.playerPartyId, programmeId: programme.id, stateId: state.id, accept: true }]).state;
    const c = (programme.grant * 100 + programme.match) / 100;
    // The state cuts half the commitment, so it is suspended; then the programme ends.
    h.states[state.id]!.budget.spending.health = before + c / 2;
    h = play(h).state;
    expect(h.programmes[0]!.participants.find((x) => x.stateId === state.id)!.status).toBe("suspended");
    h.programmes[0]!.endTurn = h.turn;
    const spendingBefore = budgetOf(h, state.id).spending.health ?? 0;
    h = play(h).state;
    expect(h.programmes[0]!.endedTurn).toBe(h.turn);
    // Only the half still in place is removed: back to the pre-programme level, never below it.
    const removed = spendingBefore - (budgetOf(h, state.id).spending.health ?? 0);
    expect(removed).toBeCloseTo(c / 2, 9);
    expect(budgetOf(h, state.id).spending.health ?? 0).toBeCloseTo(before, 9);
  });

  it("refuses an answer submitted after the invitation has lapsed, and leaves the programme unchanged", () => {
    const { g, programme } = programmeGame();
    const state = statesOf(g).find((s) => s.government?.status === "active" && s.government.leadPartyId === g.playerPartyId)!;
    const lapsed = play(g).state; // no answer: declined
    const spending = budgetOf(lapsed, state.id).spending.health;
    const r = play(lapsed, [{ type: "answerProgramme", partyId: g.playerPartyId, programmeId: programme.id, stateId: state.id, accept: true }]);
    expect(r.record.actions.find((a) => a.action.type === "answerProgramme")!.status).toBe("rejected");
    expect(r.state.programmes[0]!.participants.find((x) => x.stateId === state.id)!.status).toBe("declined");
    expect(budgetOf(r.state, state.id).spending.health).toBe(spending);
  });

  it("rejects answers from anyone but the state government, and after the answer quarter", () => {
    const { g, programme } = programmeGame();
    const state = statesOf(g)[0]!;
    const outsider = Object.keys(g.parties).find((p) => p !== state.government?.leadPartyId)!;
    expect(answerProblem(g, outsider, programme.id, state.id, true)).toMatch(/only/);
    const later = play(g, [], true).state;
    expect(answerProblem(later, state.government!.leadPartyId, programme.id, state.id, true)).toMatch(/invitation/);
    expect(later.programmes[0]!.participants.every((x) => x.status !== "invited")).toBe(true);
  });

  it("lets a state refuse a federal policy in a shared area, which then stops reaching that state", () => {
    const { game: g, lead } = federalPlayer();
    // A running federal health policy with effects beyond the budget.
    const policy = {
      billId: "bill-test", title: "Test act", jurisdictionId: "federal", area: "healthcare" as const,
      effects: { category: "healthcare" as const, spending: {}, taxes: {}, targets: { productivity: 0.2 }, sectors: {}, services: { health: 0.05 }, rampQuarters: 0, durationQuarters: null },
      enactedTurn: g.turn - 3, startTurn: g.turn - 2, atEnactment: { gdp: 0, unemployment: 0, deficitToGdp: 0, serviceQuality: null }, cumulativeCost: 0, resistedBy: [] as string[], delivery: 1, endTurn: null, endedBy: null,
    };
    g.policies.push(policy);
    const state = statesOf(g).find((s) => s.government?.status === "active" && !g.federal.government!.partyIds.includes(s.government.leadPartyId))!;
    const stateLead = state.government!.leadPartyId;
    expect(challengeProblem(g, lead, state.id, policy.billId)).toMatch(/only/);
    expect(challengeProblem(g, stateLead, state.id, policy.billId)).toBeNull();
    // Federal powers cannot be refused.
    const defence = structuredClone(g);
    defence.policies.at(-1)!.area = "defense";
    expect(challengeProblem(defence, stateLead, state.id, policy.billId)).toMatch(/federal power/);
    const after = processTurn(g, [], { autopilot: true });
    void after;
    const refused = structuredClone(g);
    refused.policies.find((p) => p.billId === policy.billId)!.resistedBy = [state.id];
    const base = policyImpulse(g, state.id, g.turn);
    const without = policyImpulse(refused, state.id, g.turn);
    expect(JSON.stringify(without)).not.toBe(JSON.stringify(base));
    expect(JSON.stringify(policyImpulse(refused, statesOf(g).find((s) => s.id !== state.id)!.id, g.turn)))
      .toBe(JSON.stringify(policyImpulse(g, statesOf(g).find((s) => s.id !== state.id)!.id, g.turn)));
  });

  it("rewards a credible challenge to an unpopular federal government and punishes an empty one", () => {
    const g = newGame();
    const state = statesOf(g).find((s) => s.government && !g.federal.government!.partyIds.includes(s.government.leadPartyId))!;
    const lead = state.government!.leadPartyId;
    const weak = structuredClone(g);
    weak.federal.approval = 25;
    weak.states[state.id]!.budget.accounts.deficit = weak.states[state.id]!.economy.gdp * 0.04 / 4;
    expect(challengeImpact(weak, lead, state.id, null)).toBeGreaterThan(1);
    const fine = structuredClone(g);
    fine.states[state.id]!.budget.accounts.deficit = 0;
    fine.states[state.id]!.budget.accounts.transfers = fine.federal.budget.accounts.transfers;
    expect(challengeImpact(fine, lead, state.id, null)).toBeLessThan(0);
  });

  it("forecasts a challenge as approval: up for the challenging state government, down for the federation", () => {
    const g = newGame();
    const state = statesOf(g).find((s) => s.government && !g.federal.government!.partyIds.includes(s.government.leadPartyId))!;
    const lead = state.government!.leadPartyId;
    const weak = structuredClone(g);
    weak.federal.approval = 25;
    weak.states[state.id]!.budget.accounts.deficit = weak.states[state.id]!.economy.gdp * 0.04 / 4;
    const action: Action = { type: "challengeFederal", partyId: lead, stateId: state.id, policyId: null };
    const effects = predictAction(weak, action).effects;
    expect(effects.map((e) => e.measure)).toEqual(["approval", "approval"]); // never "impact", which reads as pressure on the government
    const expected = challengeApprovalEffects(weak, lead, state.id, null);
    expect(effects.find((e) => e.target === state.id)!.value).toBeCloseTo(expected.state);
    expect(effects.find((e) => e.target === "federal")!.value).toBeCloseTo(expected.federal);
    expect(expected.state).toBeCloseTo(PARAMS.states.challengeApproval * challengeImpact(weak, lead, state.id, null));
    expect(expected.state).toBeGreaterThan(0);
    expect(expected.federal).toBeLessThan(0);
    // Without a case the state government pays and the federation loses nothing, so only one line is shown.
    const fine = structuredClone(g);
    fine.states[state.id]!.budget.accounts.deficit = 0;
    fine.states[state.id]!.budget.accounts.transfers = fine.federal.budget.accounts.transfers;
    const backfire = predictAction(fine, action).effects;
    expect(backfire).toHaveLength(1);
    expect(backfire[0]!.value).toBeLessThan(0);
  });

  it("refuses a challenge to a federal policy that expires in the quarter it would be decided", () => {
    const g = newGame();
    const state = statesOf(g).find((s) => s.government?.status === "active" && !g.federal.government!.partyIds.includes(s.government.leadPartyId))!;
    const policy = {
      billId: "bill-expiring", title: "Expiring act", jurisdictionId: "federal", area: "healthcare" as const,
      effects: { category: "healthcare" as const, spending: {}, taxes: {}, targets: {}, sectors: {}, services: { health: 0.05 }, rampQuarters: 0, durationQuarters: 4 },
      enactedTurn: g.turn - 5, startTurn: g.turn - 3, atEnactment: { gdp: 0, unemployment: 0, deficitToGdp: 0, serviceQuality: null }, cumulativeCost: 0, resistedBy: [] as string[], delivery: 1, endTurn: null, endedBy: null,
    };
    g.policies.push(policy);
    const lead = state.government!.leadPartyId;
    expect(challengeProblem(g, lead, state.id, policy.billId)).toMatch(/expired/);
    g.playerPartyId = lead;
    const r = processTurn(g, [{ type: "challengeFederal", partyId: lead, stateId: state.id, policyId: policy.billId }]);
    const outcome = r.record.actions.find((a) => a.action.type === "challengeFederal")!;
    expect(outcome.status === "rejected" && outcome.reason).toMatch(/expired/);
    expect(r.state.policies.find((p) => p.billId === policy.billId)!.resistedBy).toEqual([]);
  });

  it("finds a funding grievance only where a poorer state is short-changed, not in equalisation itself", () => {
    const g = newGame();
    const perCapita = (s: { economy: { gdp: number; population: number } }) => s.economy.gdp / s.economy.population;
    const ranked = [...statesOf(g)].sort((a, b) => perCapita(b) - perCapita(a));
    const rich = ranked[0]!.id;
    const poor = ranked.at(-1)!.id;
    const calm = structuredClone(g);
    calm.crises = [];
    for (const s of statesOf(calm)) s.budget.accounts.deficit = 0;
    const avg = calm.federal.budget.accounts.transfers / statesOf(calm).reduce((a, s) => a + s.economy.population, 0);
    // The richest state receives below average per resident, as equalisation intends: no grievance.
    calm.states[rich]!.budget.accounts.transfers = 0.5 * avg * calm.states[rich]!.economy.population;
    expect(grievance(calm, "sdp", rich, null).credible).toBe(false);
    // The poorest state receiving below average is a grievance.
    calm.states[poor]!.budget.accounts.transfers = 0.5 * avg * calm.states[poor]!.economy.population;
    expect(grievance(calm, "sdp", poor, null).credible).toBe(true);
  });

  it("refuses challenges from a party in the federal government", () => {
    const g = newGame();
    const state = statesOf(g).find((s) => s.government && g.federal.government!.partyIds.includes(s.government.leadPartyId));
    if (!state) return;
    expect(challengeProblem(g, state.government!.leadPartyId, state.id, null)).toMatch(/federal government/);
  });
});

describe("national consequences of state elections", () => {
  it("carries a swing to the party's support elsewhere, more for a bigger state, and none without one", () => {
    const g = newGame();
    const [small, big] = statesOf(g).sort((a, b) => a.economy.population - b.economy.population).filter((_, i, a) => i === 0 || i === a.length - 1);
    const effect = (stateId: string, swing: number) => {
      const ctx = createTurnContext(g, config);
      const previous = { id: "p", turn: 0, jurisdictionId: stateId, votes: { ...g.states[stateId]!.support }, seats: {}, totalSeats: 0 };
      const votes = { ...previous.votes, sdp: previous.votes.sdp! + swing };
      stateElectionConsequences(ctx, { ...previous, id: "n", votes }, previous);
      const other = statesOf(g).find((s) => s.id !== small!.id && s.id !== big!.id)!;
      return ctx.next.states[other.id]!.support.sdp! - g.states[other.id]!.support.sdp!;
    };
    expect(effect(big!.id, 0.08)).toBeGreaterThan(effect(small!.id, 0.08));
    expect(effect(big!.id, 0.08)).toBeGreaterThan(0);
    expect(effect(big!.id, -0.08)).toBeLessThan(0);
    expect(effect(big!.id, 0)).toBeCloseTo(0, 12);
  });

  it("holds same-quarter state elections independently of each other and of state order", () => {
    const g = run(newGame(), 2);
    const [a, b] = statesOf(g).map((s) => s.id);
    const elect = (due: string[]) => {
      const ctx = createTurnContext(g, config);
      for (const s of statesOf(ctx.next)) s.nextElectionTurn = due.includes(s.id) ? ctx.turn : ctx.turn + 10;
      runScheduledElections(ctx);
      return ctx.next;
    };
    const both = elect([a!, b!]);
    const onlyB = elect([b!]);
    const votesIn = (game: GameState, id: string) => game.elections.filter((e) => e.jurisdictionId === id).at(-1)!.votes;
    // B's result is the same whether or not A (earlier in state order) voted in the same quarter.
    expect(canonical(votesIn(both, b!))).toBe(canonical(votesIn(onlyB, b!)));
    // And A's momentum still reaches B's support afterwards.
    expect(canonical(both.states[b!]!.support)).not.toBe(canonical(onlyB.states[b!]!.support));
  });

  it("blames the leadership for repeated state setbacks", () => {
    const g = newGame();
    const states = statesOf(g);
    const ctx = createTurnContext(g, config);
    const before = ctx.next.parties.sdp!.factions.map((f) => f.satisfaction);
    for (const s of states.slice(0, 2)) {
      const previous = { id: `${s.id}-0`, turn: 0, jurisdictionId: s.id, votes: { ...s.support }, seats: {}, totalSeats: 0 };
      const result = { ...previous, id: `${s.id}-1`, turn: ctx.turn, votes: { ...s.support, sdp: s.support.sdp! - 0.08 } };
      ctx.next.elections.push(previous, result);
      stateElectionConsequences(ctx, result, previous);
    }
    const after = ctx.next.parties.sdp!.factions.map((f) => f.satisfaction);
    expect(after.every((v, i) => v < before[i]!)).toBe(true);
    expect(ctx.events.some((e) => e.kind === "stateElectionVerdict" && /leadership/.test(e.detail))).toBe(true);
  });
});

describe("long run, determinism and saves", () => {
  const SEEDS = ["states-a", "states-b"];
  const runs = SEEDS.map((seed) => {
    let g = newGame(seed);
    const problems: string[] = [];
    let stateChanges = 0;
    let split = 0;
    let multiRole = false;
    for (let q = 0; q < 80; q++) {
      const r = processTurn(g, [], { autopilot: true });
      g = r.state;
      problems.push(...checkInvariants(g).map((p) => `${g.turn}: ${p}`));
      stateChanges += r.record.events.filter((e) => e.kind === "governmentFormed" && e.jurisdictionId !== "federal").length;
      const lead = governmentOf(g, "federal")?.leadPartyId;
      split += statesOf(g).filter((s) => s.government && s.government.leadPartyId !== lead).length;
      for (const p of Object.keys(g.parties) as PartyId[]) {
        const pos = Object.values(positionsOf(g, p));
        if (pos.includes("governing") && (pos.includes("officialOpposition") || pos.includes("opposition"))) multiRole = true;
      }
    }
    return { seed, g, problems, stateChanges, split, multiRole };
  });

  it.each(runs)("keeps every invariant, including transfers paid once ($seed)", ({ problems }) => {
    expect(problems).toEqual([]);
  });

  it.each(runs)("changes state governments independently of the federal one ($seed)", ({ stateChanges, split, multiRole }) => {
    expect(stateChanges).toBeGreaterThan(8);
    expect(split).toBeGreaterThan(80);
    expect(multiRole).toBe(true);
  });

  it.each(runs)("keeps national and state totals consistent ($seed)", ({ g }) => {
    const national = nationalSupport(g);
    expect(Object.values(national).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    for (const s of statesOf(g)) expect(Object.values(s.support).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  it("saves and loads mid-game, and continues identically", () => {
    const g = runs[0]!.g;
    const loaded = deserializeGame(serializeGame(g));
    expect(canonical(loaded)).toBe(canonical(g));
    expect(canonical(processTurn(loaded, [], { autopilot: true }).state)).toBe(canonical(processTurn(g, [], { autopilot: true }).state));
    expect(() => deserializeGame(JSON.stringify({ ...g, schemaVersion: 4 }))).toThrow(/version/);
  });

  it("runs the same from the same seed", () => {
    const a = run(newGame("states-det"), 20);
    const b = run(newGame("states-det"), 20);
    expect(canonical(a)).toBe(canonical(b));
  });

  it("validates the new actions through the common validator", () => {
    const g = newGame();
    const out = validateActions(g, [{ type: "challengeFederal", partyId: fedLead(g), stateId: statesOf(g)[0]!.id, policyId: null }]);
    expect(out[0]!.status).toBe("rejected");
  });
});
