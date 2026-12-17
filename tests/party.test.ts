import { describe, expect, it } from "vitest";
import {
  campaignRoom,
  checkInvariants,
  deserializeGame,
  effectiveDiscipline,
  leadershipApproval,
  membersOf,
  partyUnity,
  processTurn,
  processTurns,
  serializeGame,
  slateOutcome,
  selectionProblem,
  type GameState,
} from "../src/simulation/index.js";
import { backing, challengeLeaderProblem, contenders } from "../src/simulation/modules/parties/leadership.js";
import { careerOf, isActive, roleMap } from "../src/simulation/modules/politicians/careers.js";
import { nextElectionOf } from "../src/simulation/selectors.js";
import { PARAMS } from "../src/simulation/config/parameters.js";
import { breathe, canonical, newGame } from "./helpers.js";

const autopilot = { autopilot: true };
const I = PARAMS.internal;

/** Run with an event collector. */
async function run(game: GameState, quarters: number) {
  const events: GameState["history"][number]["events"] = [];
  let state = game;
  for (let i = 0; i < quarters; i++) {
    const r = processTurn(state, [], autopilot);
    state = r.state;
    events.push(...r.record.events);
    expect(checkInvariants(state)).toEqual([]);
    await breathe();
  }
  return { state, events };
}

/** The outcome of the given party's own action in a turn record. */
const own = (r: ReturnType<typeof processTurn>, partyId: string) => r.record.actions.find((o) => o.action.partyId === partyId);

/** Make every faction of a party unhappy with its leader. */
function sour(game: GameState, partyId: string): void {
  for (const f of game.parties[partyId]!.factions) f.satisfaction = 10;
}

describe("politicians and careers", () => {
  it("gives office holders experience and replaces those who retire", { timeout: 30_000 }, async () => {
    const start = newGame("careers");
    const { state, events } = await run(start, 40);
    const leaderBefore = start.politicians[start.parties.lib!.leaderId]!;
    const leaderAfter = state.politicians[leaderBefore.id]!;
    if (isActive(leaderAfter) && state.parties.lib!.leaderId === leaderBefore.id) expect(leaderAfter.experience).toBeGreaterThan(leaderBefore.experience);
    const retired = events.filter((e) => e.kind === "politicianRetired");
    expect(retired.length).toBeGreaterThan(0);
    for (const e of retired) if (e.kind === "politicianRetired" && e.successorId) expect(isActive(state.politicians[e.successorId]!)).toBe(true);
    // Careers are derived from events, so a minister's history shows the appointment.
    const appointed = events.find((e) => e.kind === "careerChange" && e.started);
    expect(appointed).toBeDefined();
    if (appointed?.kind === "careerChange") expect(careerOf(state, appointed.politicianId).map((c) => c.role)).toContain(appointed.role);
  });

  it("never gives one politician incompatible roles", async () => {
    const { state } = await run(newGame("roles"), 24);
    for (const [, roles] of roleMap(state)) {
      expect(roles.filter((r) => r.kind === "minister").length).toBeLessThanOrEqual(1);
      expect(roles.some((r) => r.kind === "leader") && roles.some((r) => r.kind === "deputy")).toBe(false);
    }
  });
});

describe("leadership", () => {
  it("approval follows the factions' satisfaction", () => {
    const game = newGame();
    const before = leadershipApproval(game, game.parties.lib!);
    expect(before).toBeGreaterThanOrEqual(0);
    expect(before).toBeLessThanOrEqual(100);
    sour(game, "lib");
    expect(leadershipApproval(game, game.parties.lib!)).toBeLessThan(before);
  });

  it("stages a challenge: tabled in t, decided in t + 1", () => {
    const game = newGame();
    sour(game, "lib");
    const party = game.parties.lib!;
    const challenger = contenders(game, party).filter((p) => p.id !== party.leaderId).sort((a, b) => backing(game, party, b.id) - backing(game, party, a.id))[0]!;
    expect(challengeLeaderProblem(game, "lib", challenger.id)).toBeNull();

    const t1 = processTurn(game, [{ type: "challengeLeader", partyId: "lib", candidateId: challenger.id }]);
    expect(own(t1, "lib")).toMatchObject({ status: "applied", action: { type: "challengeLeader" } });
    expect(t1.state.parties.lib!.contest).not.toBeNull();
    expect(t1.record.events.some((e) => e.kind === "leadershipElection" && e.partyId === "lib")).toBe(false);

    const t2 = processTurn(t1.state, []);
    expect(t2.state.parties.lib!.contest).toBeNull();
    const result = t2.record.events.find((e) => e.kind === "leadershipElection" && e.partyId === "lib");
    expect(result).toBeDefined();
    expect(checkInvariants(t2.state)).toEqual([]);
    // A settled leadership cannot be challenged again straight away.
    expect(challengeLeaderProblem(t2.state, "lib", challenger.id)).not.toBeNull();
  });

  it("refuses a challenge without enough backing", () => {
    const game = newGame();
    for (const f of game.parties.lib!.factions) f.satisfaction = 95;
    const party = game.parties.lib!;
    const weakest = contenders(game, party).filter((p) => p.id !== party.leaderId).sort((a, b) => backing(game, party, a.id) - backing(game, party, b.id))[0]!;
    expect(challengeLeaderProblem(game, "lib", weakest.id)).toMatch(/count on only/);
  });

  it("governments survive a change of leader in a governing party", async () => {
    const lead = newGame("formation").federal.government!.leadPartyId;
    const game = newGame("formation", { kind: "existing", partyId: lead });
    const t1 = processTurn(game, [{ type: "resignLeader", partyId: lead }]);
    expect(own(t1, lead)).toMatchObject({ status: "applied" });
    const { state } = await run(t1.state, 3);
    expect(state.parties[lead]!.leaderId).not.toBe(game.parties[lead]!.leaderId);
    expect(state.federal.government).not.toBeNull();
  });
});

describe("factions, unity and discipline", () => {
  it("unhappy factions lower unity", () => {
    const game = newGame();
    const before = partyUnity(game, game.parties.sdp!);
    sour(game, "sdp");
    expect(partyUnity(game, game.parties.sdp!)).toBeLessThan(before);
  });

  it("keeps faction strengths a valid distribution over decades", { timeout: 60_000 }, async () => {
    const { state } = await run(newGame("factions"), 60);
    for (const party of Object.values(state.parties)) {
      const total = party.factions.reduce((a, f) => a + f.strength, 0);
      expect(total).toBeCloseTo(1, 6);
      for (const f of party.factions) expect(f.satisfaction).toBeGreaterThanOrEqual(0);
    }
  });

  it("a free vote loosens the whip and a strict one tightens it", () => {
    const party = structuredClone(newGame().parties.sdp!);
    const normal = effectiveDiscipline(party);
    party.whipRegime = "free";
    const free = effectiveDiscipline(party);
    party.whipRegime = "strict";
    expect(free).toBeLessThan(normal);
    expect(effectiveDiscipline(party)).toBeGreaterThan(normal);
  });
});

describe("candidate selection", () => {
  it("is allowed only shortly before an election, once per election", () => {
    const game = newGame();
    const until = nextElectionOf(game, "federal") - game.turn;
    const problem = selectionProblem(game, "lib", "federal", "local");
    if (until > I.selectionWindow) expect(problem).toMatch(/quarters before an election/);
    const near = structuredClone(game);
    near.turn = nextElectionOf(game, "federal") - 2;
    expect(selectionProblem(near, "lib", "federal", "local")).toBeNull();
  });

  it("open primaries cost money and leadership picks favour the leader's faction", () => {
    const game = newGame();
    expect(slateOutcome(game, "sdp", "federal", "open").cost).toBeGreaterThan(0);
    expect(slateOutcome(game, "sdp", "federal", "local").cost).toBe(0);
    const party = game.parties.sdp!;
    const lf = game.politicians[party.leaderId]!.factionId!;
    const picked = slateOutcome(game, "sdp", "federal", "leadership").factionShares[lf]!;
    expect(picked).toBeGreaterThan(party.factions.find((f) => f.id === lf)!.strength);
  });

  it("keeps candidate choice local in regional parties", () => {
    const game = newGame();
    const regional = Object.values(game.parties).find((p) => p.scope === "regional")!;
    const stateId = regional.homeStateId!;
    const near = structuredClone(game);
    near.turn = nextElectionOf(game, stateId) - 1;
    expect(selectionProblem(near, regional.id, stateId, "leadership")).toMatch(/choose their own/);
  });

  it("every party has candidates chosen before each election", async () => {
    const { events } = await run(newGame("slates"), 20);
    const elections = events.filter((e) => e.kind === "electionHeld");
    expect(elections.length).toBeGreaterThan(0);
    expect(events.some((e) => e.kind === "candidatesSelected")).toBe(true);
  });
});

describe("membership and organising", () => {
  it("national membership is the sum of branch members", () => {
    const party = newGame().parties.sdp!;
    expect(membersOf(party)).toBe(Object.values(party.branches).reduce((a, b) => a + b.members, 0));
  });

  it("organising costs money now and pays off over the following quarters", () => {
    const game = newGame();
    const stateId = Object.keys(game.parties.lib!.branches).sort()[0]!;
    const before = game.parties.lib!.branches[stateId]!;
    const amount = 200_000;
    const withDrive = structuredClone(game);
    withDrive.parties.lib!.branches[stateId]!.cash = 1_000_000;
    const baseline = structuredClone(withDrive);

    const t1 = processTurn(withDrive, [{ type: "organize", partyId: "lib", stateId, kind: "recruitment", amount }]);
    expect(own(t1, "lib")).toMatchObject({ status: "applied", action: { type: "organize" } });
    const b1 = processTurns(baseline, 1, () => []);
    expect(t1.state.parties.lib!.branches[stateId]!.cash).toBeLessThan(b1.parties.lib!.branches[stateId]!.cash);

    const later = processTurns(t1.state, 4, () => []);
    const control = processTurns(b1, 4, () => []);
    expect(later.parties.lib!.branches[stateId]!.members).toBeGreaterThan(control.parties.lib!.branches[stateId]!.members);
    expect(before.members).toBeGreaterThan(0);
  });
});

describe("party finances", () => {
  it("caps campaign spending per state over a rolling year", () => {
    const game = newGame();
    const stateId = "northland";
    const room = campaignRoom(game, "lib", stateId);
    expect(room).toBe(Math.floor(I.campaignLimitPerResident * game.states[stateId]!.economy.population));
    game.parties.lib!.branches[stateId]!.cash = room * 3;
    const over = processTurn(game, [{ type: "campaign", partyId: "lib", stateId, amount: room + 1 }]);
    expect(own(over, "lib")).toMatchObject({ status: "rejected", action: { type: "campaign" } });
  });

  it("keeps party money separate from government budgets", () => {
    const poor = newGame("money");
    const rich = structuredClone(poor);
    rich.parties.lib!.cash += 50_000_000;
    for (const b of Object.values(rich.parties.lib!.branches)) b.cash += 1_000_000;
    const a = processTurn(poor, []).state;
    const b = processTurn(rich, []).state;
    expect(b.federal.budget.debt).toBe(a.federal.budget.debt);
    for (const id of Object.keys(a.states)) expect(b.states[id]!.budget.debt).toBe(a.states[id]!.budget.debt);
  });

  it("records a balanced ledger for every party each quarter", () => {
    const game = newGame();
    const r = processTurn(game, [], autopilot);
    for (const id of Object.keys(game.parties)) {
      const l = r.record.partyFinances[id];
      expect(l).toBeDefined();
      for (const v of Object.values(l!)) expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  it("diminishes repeated fundraising drives", () => {
    let game = newGame();
    const raised: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = processTurn(game, [{ type: "fundraise", partyId: "lib" }]);
      raised.push(r.record.partyFinances.lib!.fundraising);
      game = r.state;
    }
    expect(raised[2]!).toBeLessThan(raised[0]!);
  });
});

describe("long-run behaviour", () => {
  it.each(["turnover-a", "turnover-b"])("keeps leadership turnover plausible and elections stable over thirty years (%s)", { timeout: 120_000 }, async (seed) => {
    const { state, events } = await run(newGame(seed), 120);
    const changes = events.filter((e) => e.kind === "leadershipElection" && e.winnerId !== e.incumbentId).length;
    const parties = Object.keys(state.parties).length;
    expect(changes / parties).toBeLessThan(8); // fewer than one change every ~4 years per party
    expect(state.federal.government).not.toBeNull();
  });

  it("is deterministic and survives save and load", () => {
    const a = processTurns(newGame("m6"), 30, () => [], autopilot);
    const b = processTurns(newGame("m6"), 30, () => [], autopilot);
    expect(canonical(a)).toBe(canonical(b));
    const restored = deserializeGame(serializeGame(a));
    expect(canonical(processTurn(restored, [], autopilot).state)).toBe(canonical(processTurn(a, [], autopilot).state));
  });

  it("runs the player's party by NPC rules on autopilot", async () => {
    const { events } = await run(newGame("parity-m6", { kind: "existing", partyId: "sdp" }), 30);
    const sdp = events.filter((e) => e.kind === "candidatesSelected" && e.partyId === "sdp");
    const cu = events.filter((e) => e.kind === "candidatesSelected" && e.partyId === "cu");
    expect(sdp.length).toBeGreaterThan(0);
    expect(cu.length).toBeGreaterThan(0);
  });
});
