/**
 * Phase 5: the long game. Bond markets and debt crises, a changing electorate,
 * and the objectives and legacy a campaign is scored on.
 */
import { describe, expect, it } from "vitest";
import {
  BILL_TEMPLATES,
  campaignOver,
  checkInvariants,
  confidenceTarget,
  createBill,
  creditRating,
  CREDIT_RATINGS,
  federalMarketRate,
  getScenario,
  inequalityIndex,
  legacyOf,
  migrationPolicy,
  nationalGdp,
  netMigration,
  nextRating,
  panicPremium,
  PARAMS,
  partiesOf,
  processTurn,
  ratingFor,
  rolloverRate,
  statesOf,
  type EnactedPolicy,
  type GameState,
} from "../src/simulation/index.js";
import { enactPolicy } from "../src/simulation/modules/parliament/legislation.js";
import { EVENT_DEFINITIONS } from "../src/simulation/config/events.js";
import { breathe, newGame } from "./helpers.js";

const fresh = (seed = "long-term") => newGame(seed, { kind: "existing", partyId: "sdp" });
const config = getScenario(fresh().scenarioId);

function withAct(game: GameState, partyId: string, templateId: string): EnactedPolicy {
  const bill = createBill(game, "federal", partyId, templateId, game.turn - 1);
  bill.status = "enacted";
  game.bills[bill.id] = bill;
  const policy = enactPolicy(game, config, bill, game.turn);
  game.policies.push(policy);
  return policy;
}

async function run(game: GameState, quarters: number): Promise<GameState> {
  let g = game;
  for (let q = 0; q < quarters; q++) {
    g = processTurn(g, [], { autopilot: true }).state;
    await breathe();
  }
  return g;
}

describe("bond markets", () => {
  it("open calm, with a rating matching confidence", () => {
    const g = fresh();
    expect(g.economy.marketConfidence).toBe(PARAMS.markets.opening);
    expect(g.economy.creditRating).toBe(creditRating(PARAMS.markets.opening));
    expect(checkInvariants(g)).toEqual([]);
  });

  it("charge a panic premium only below the calm line, and it grows as confidence falls", () => {
    expect(panicPremium(PARAMS.markets.calm)).toBe(0);
    expect(panicPremium(80)).toBe(0);
    expect(panicPremium(30)).toBeGreaterThan(0);
    expect(panicPremium(10)).toBeGreaterThan(panicPremium(30));
    expect(federalMarketRate(3, 0.5, 80)).toBe(3);
    expect(federalMarketRate(3, 0.9, 80)).toBeGreaterThan(3);
    expect(federalMarketRate(3, 0.5, 20)).toBeGreaterThan(federalMarketRate(3, 0.5, 50));
    expect(rolloverRate(20)).toBeGreaterThan(rolloverRate(80));
  });

  it("rate the country with hysteresis: a small move across a floor does not flip the rating", () => {
    const floor = PARAMS.markets.ratingFloors[1]!; // AA / A boundary
    expect(nextRating("AA", floor - 1)).toBe("AA");
    expect(nextRating("AA", floor - PARAMS.markets.ratingMargin - 1)).toBe("A");
    expect(nextRating("A", floor + 1)).toBe("A");
    expect(nextRating("A", floor + PARAMS.markets.ratingMargin + 1)).toBe("AA");
    expect(CREDIT_RATINGS).toContain(creditRating(0));
  });

  it("lose confidence with heavy debt and deficits", () => {
    const g = fresh();
    const calm = confidenceTarget(g).target;
    g.federal.budget.debt *= 2.5;
    const heavy = confidenceTarget(g);
    expect(heavy.target).toBeLessThan(calm);
    expect(heavy.debt).toBeGreaterThan(0);
    g.federal.budget.accounts.deficit += (0.05 * nationalGdp(g)) / 4;
    expect(confidenceTarget(g).deficit).toBeGreaterThan(heavy.deficit);
    expect(confidenceTarget(g).target).toBeLessThan(heavy.target);
  });

  it("break out a sovereign debt crisis when confidence collapses", async () => {
    const def = EVENT_DEFINITIONS.find((d) => d.id === "debt-crisis")!;
    expect(def.major).toBe(true);
    let g = fresh("debt-stress");
    g.economy.marketConfidence = 25;
    g.federal.budget.debt *= 2.2;
    let seen = false;
    for (let q = 0; q < 12 && !seen; q++) {
      g = processTurn(g, [], { autopilot: true }).state;
      seen = g.crises.some((c) => c.definitionId === "debt-crisis");
      expect(checkInvariants(g)).toEqual([]);
      await breathe();
    }
    expect(seen).toBe(true);
  });

  it("stay calm and solvent on autopilot over 25 years", async () => {
    const g = await run(fresh("markets-longrun"), 100);
    expect(g.economy.marketConfidence).toBeGreaterThan(50);
    expect(g.crises.some((c) => c.definitionId === "debt-crisis")).toBe(false);
    expect(checkInvariants(g)).toEqual([]);
    // The electorate has changed shape by then: older, more urban, fewer farmers.
    const share = (group: string, pick: (id: string) => number) =>
      statesOf(g).reduce((a, s) => a + pick(s.id) * s.economy.population, 0) / statesOf(g).reduce((a, s) => a + s.economy.population, 0);
    const now = (group: string) => share(group, (id) => g.states[id]!.demographics[group] ?? 0);
    const opening = (group: string) => share(group, (id) => config.states.find((c) => c.id === id)!.demographics[group] ?? 0);
    expect(now("retirees")).toBeGreaterThan(opening("retirees") + 0.01);
    expect(now("rural-farmers")).toBeLessThan(opening("rural-farmers") - 0.01);
    for (const s of statesOf(g)) expect(Object.values(s.demographics).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    // and the campaign is scored.
    expect(campaignOver(g)).toBe(true);
    const scores = partiesOf(g).map((p) => legacyOf(g, p.id).score);
    expect(Math.max(...scores)).toBeGreaterThan(Math.min(...scores));
  }, 120_000);
});

describe("the changing electorate", () => {
  it("lets migration acts change net immigration", () => {
    const g = fresh();
    expect(migrationPolicy(g, g.turn)).toBe(0);
    expect(netMigration(g, g.turn)).toBe(PARAMS.electorate.baseMigration);
    g.turn = 1;
    const p = withAct(g, "lib", "skilled-migration");
    const later = p.startTurn + Math.max(1, p.effects.rampQuarters);
    expect(migrationPolicy(g, later)).toBeGreaterThan(0);
    expect(netMigration(g, later)).toBeGreaterThan(PARAMS.electorate.baseMigration);
  });

  it("brings in young adults and professionals when immigration rises", async () => {
    const base = await run(fresh("migration"), 1);
    const opened = fresh("migration");
    opened.turn = 0;
    withAct(opened, "lib", "skilled-migration");
    const a = await run(base, 30);
    const b = await run(processTurn(opened, [], { autopilot: true }).state, 30);
    const young = (g: GameState) => statesOf(g).reduce((s, st) => s + (st.demographics["young-adults"] ?? 0), 0);
    expect(young(b)).toBeGreaterThan(young(a));
  }, 60_000);

  it("derives an inequality index that welfare narrows and sales tax widens", () => {
    const g = fresh();
    const start = inequalityIndex(g, config);
    expect(start).toBeCloseTo(PARAMS.electorate.inequalityBase, 0);
    g.federal.budget.accounts.spending.welfare = (g.federal.budget.accounts.spending.welfare ?? 0) * 1.5;
    expect(inequalityIndex(g, config)).toBeLessThan(start);
    const h = fresh();
    for (const s of statesOf(h)) s.budget.taxRates.salesTax += 0.03;
    expect(inequalityIndex(h, config)).toBeGreaterThan(start);
    expect(g.history[0]?.indicators.inequality).toBeCloseTo(start, 6);
  });
});

describe("objectives and legacy", () => {
  it("start with nothing achieved and a full campaign ahead", () => {
    const g = fresh();
    for (const p of partiesOf(g)) {
      const l = legacyOf(g, p.id);
      expect(l.quartersLeft).toBe(PARAMS.goals.campaignQuarters);
      expect(l.objectives.every((o) => o.achievedTurn === null)).toBe(true);
      expect(l.score).toBe(0);
      expect(l.rating).toBe(ratingFor(0));
    }
    expect(campaignOver(g)).toBe(false);
  });

  it("add up to 100 for every party, national or regional", () => {
    const g = fresh();
    for (const p of partiesOf(g)) {
      const total = legacyOf(g, p.id).objectives.reduce((a, o) => a + o.points, 0) + PARAMS.goals.legacy;
      expect(total).toBe(100);
    }
  });

  it("credit legacy for a live act on a manifesto priority, and the flagship for the first", () => {
    const g = fresh();
    g.turn = 4;
    const party = g.parties.sdp!;
    const area = party.manifesto.priorities[0]!;
    const template = BILL_TEMPLATES.find((t) => t.area === area);
    expect(template).toBeDefined();
    if (!template) return;
    withAct(g, "sdp", template.id);
    const l = legacyOf(g, "sdp");
    expect(l.delivered).toContain(area);
    expect(l.legacyPoints).toBeCloseTo(PARAMS.goals.legacy / l.priorities.length, 6);
    expect(l.objectives.find((o) => o.id === "flagship")?.achievedTurn).toBe(4);
  });

  it("rate scores on the configured floors", () => {
    expect(ratingFor(100)).toBe(PARAMS.goals.ratings[0]);
    expect(ratingFor(PARAMS.goals.ratingFloors[1]!)).toBe(PARAMS.goals.ratings[1]);
    expect(ratingFor(0)).toBe(PARAMS.goals.ratings[PARAMS.goals.ratings.length - 1]);
  });
});
