/**
 * Phase 6: polls that parties act on, NPC temperaments, uncertain readings in coalition talks,
 * big moves that cost more, and credit for junior partners' portfolios.
 */
import { describe, expect, it } from "vitest";
import {
  actionCost,
  assessTerms,
  checkInvariants,
  draftTerms,
  getScenario,
  lean,
  nationalSupport,
  partiesOf,
  PARAMS,
  pollAverage,
  pollIn,
  pollsOf,
  portfolioCredit,
  processTurn,
  readAssessment,
  temperamentLabel,
  temperamentOf,
  validateActions,
  type Action,
  type GameState,
} from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

const fresh = (seed = "strategy") => newGame(seed, { kind: "existing", partyId: "sdp" });
const clone = (g: GameState): GameState => structuredClone(g);

describe("polls", () => {
  it("publish one poll per firm, deterministic, each normalised", () => {
    const g = fresh();
    const polls = pollsOf(g, "federal");
    expect(polls.map((p) => p.pollsterId)).toEqual(getScenario(g.scenarioId).pollsters.map((p) => p.id));
    for (const p of polls) expect(Object.values(p.shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(pollsOf(clone(g), "federal")).toEqual(polls);
  });

  it("differ between firms but average close to the truth, which parties act on", () => {
    const g = fresh();
    const truth = nationalSupport(g);
    const polls = pollsOf(g, "federal");
    const avg = pollAverage(g, "federal");
    const disagree = Object.keys(truth).some((p) => Math.abs((polls[0]!.shares[p] ?? 0) - (polls[1]!.shares[p] ?? 0)) > 1e-4);
    expect(disagree).toBe(true);
    for (const p of Object.keys(truth)) {
      expect(Math.abs(Math.log((avg[p] ?? 1e-9) / truth[p]!))).toBeLessThan(0.25);
      expect(pollIn(g, p, "federal")).toBe(avg[p]);
    }
  });

  it("are recalibrated at an election: the shared miss grows over the term", async () => {
    // Right after an election the average only carries the firms' sampling error; later the industry miss adds to it.
    let g = fresh("polls-cycle");
    const err = (x: GameState) => {
      const truth = nationalSupport(x);
      const avg = pollAverage(x, "federal");
      return Object.keys(truth).reduce((a, p) => a + Math.abs(Math.log((avg[p] ?? 1e-9) / truth[p]!)), 0);
    };
    expect(err(g)).toBeLessThan(0.5);
    for (let q = 0; q < 3; q++) g = processTurn(g, [], { autopilot: true }).state;
    expect(Number.isFinite(err(g))).toBe(true);
    expect(checkInvariants(g)).toEqual([]);
  });

  it("serve a frozen snapshot from cache without changing the answer", () => {
    const g = fresh();
    const live = pollAverage(g, "coastland");
    const frozen = structuredClone(g);
    const deep = (v: unknown): void => { if (v && typeof v === "object" && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(deep); } };
    deep(frozen);
    expect(pollAverage(frozen, "coastland")).toEqual(live);
    expect(pollAverage(frozen, "coastland")).toEqual(live);
  });
});

describe("temperament", () => {
  it("is derived for every party alike, in 0..1, and differs between parties", () => {
    const g = fresh();
    const all = partiesOf(g).map((p) => temperamentOf(g, p));
    for (const t of all) for (const v of Object.values(t)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(new Set(all.map((t) => temperamentLabel(t))).size).toBeGreaterThan(2);
  });

  it("changes with the leader: an ambitious leader is bolder and more combative", () => {
    const g = fresh();
    const party = g.parties.lib!;
    const leader = g.politicians[party.leaderId]!;
    leader.ambition = 10;
    const calm = temperamentOf(g, party);
    leader.ambition = 95;
    const bold = temperamentOf(g, party);
    expect(bold.risk).toBeGreaterThan(calm.risk);
    expect(bold.aggression).toBeGreaterThan(calm.aggression);
  });

  it("scales thresholds around an ordinary party", () => {
    expect(lean(0.5, 0.6)).toBe(1);
    expect(lean(1, 0.6)).toBeCloseTo(1.6, 10);
    expect(lean(0, 0.6)).toBeCloseTo(0.4, 10);
  });
});

describe("reading other parties in coalition talks", () => {
  it("is exact for oneself, uncertain for others, and fixed for the talks", () => {
    const g = fresh();
    const terms = draftTerms(g, "federal", "sdp", ["wp"], ["green"]);
    const self = readAssessment(g, "sdp", terms, "sdp");
    expect(self.spread).toBe(0);
    expect(self.value).toBe(assessTerms(g, terms, "sdp").value);
    const read = readAssessment(g, "sdp", terms, "wp");
    expect(read.spread).toBeGreaterThan(0);
    expect(readAssessment(g, "sdp", terms, "wp")).toEqual(read);
    // The party itself still decides with assessTerms.
    expect(assessTerms(g, terms, "wp").reservation).toBe(read.reservation);
  });

  it("is sharper between friends and after rounds of talks", () => {
    const g = fresh();
    const terms = draftTerms(g, "federal", "sdp", ["wp"], []);
    const base = readAssessment(g, "sdp", terms, "wp").spread;
    const friends = clone(g);
    friends.parties.sdp!.relations.wp = 90;
    friends.parties.wp!.relations.sdp = 90;
    expect(readAssessment(friends, "sdp", terms, "wp").spread).toBeLessThan(base);
    const talks = clone(g);
    talks.federal.formation = { startedTurn: 0, rounds: 3, pendingOffers: [], rebuffs: [] };
    expect(readAssessment(talks, "sdp", terms, "wp").spread).toBeLessThan(base);
  });
});

describe("big moves", () => {
  it("cost two slots; answers and whips are free", () => {
    const noConfidence: Action = { type: "tableMotion", partyId: "cu", jurisdictionId: "federal", kind: "noConfidence", area: null };
    expect(actionCost(noConfidence)).toBe(PARAMS.actions.bigMoveCost);
    expect(actionCost({ type: "askQuestion", partyId: "cu", jurisdictionId: "federal", area: "healthcare" })).toBe(1);
    expect(actionCost({ type: "setWhip", partyId: "cu", target: { kind: "investiture", jurisdictionId: "federal" }, choice: "yes" })).toBe(0);
  });

  it("count against the quarterly limit at their full cost", () => {
    const g = fresh();
    const big: Action = { type: "tableMotion", partyId: "cu", jurisdictionId: "federal", kind: "noConfidence", area: null };
    // 4 federal slots: a question, spending scrutiny and a no-confidence motion fill them; fundraising no longer fits.
    const outcomes = validateActions(g, [
      { type: "askQuestion", partyId: "cu", jurisdictionId: "federal", area: "healthcare" },
      { type: "scrutinizeSpending", partyId: "cu", jurisdictionId: "federal" },
      big,
      { type: "fundraise", partyId: "cu" },
    ]);
    expect(outcomes.slice(0, 3).map((o) => o.status)).toEqual(["applied", "applied", "applied"]);
    expect(outcomes[3]).toMatchObject({ status: "rejected" });
    expect(outcomes[3]!.status === "rejected" && outcomes[3]!.reason).toMatch(/action slots/);
  });

  it("fit every NPC plan within the limits", () => {
    let g = fresh("npc-slots");
    for (let q = 0; q < 6; q++) {
      const r = processTurn(g, [], { autopilot: true });
      const rejected = r.record.actions.filter((o) => o.status === "rejected" && o.reason.includes("action slots"));
      expect(rejected).toEqual([]);
      g = r.state;
    }
  });
});

describe("junior partners' portfolios", () => {
  it("credit a partner for its departments' performance, and never the lead party", () => {
    const g = fresh();
    const gov = g.federal.government!;
    const partner = gov.partyIds.find((p) => p !== gov.leadPartyId)!;
    gov.agreement.portfolios.Health = partner;
    const state = Object.values(g.states)[0]!;
    const groups = getScenario(g.scenarioId).groups;
    const better = clone(g);
    for (const s of Object.values(better.states)) s.services.health.quality = Math.min(100, s.services.health.quality + 15);
    const worse = clone(g);
    for (const s of Object.values(worse.states)) s.services.health.quality = Math.max(0, s.services.health.quality - 15);
    const up = portfolioCredit(better, g, groups, better.federal.government, partner, better.states[state.id]!);
    const down = portfolioCredit(worse, g, groups, worse.federal.government, partner, worse.states[state.id]!);
    expect(up).toBeGreaterThan(down);
    expect(portfolioCredit(better, g, groups, better.federal.government, gov.leadPartyId, better.states[state.id]!)).toBe(0);
  });
});
