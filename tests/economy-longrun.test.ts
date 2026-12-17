import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  consolidatedSpending,
  federalDebtToGdp,
  nationalGdp,
  nationalUnemployment,
  processTurn,
  statesOf,
  total,
  type GameState,
} from "../src/simulation/index.js";
import { breathe, newGame } from "./helpers.js";

const QUARTERS = 120; // thirty years
const SEEDS = ["alpha", "beta", "gamma"];

interface Sample { turn: number; inflation: number; unemployment: number; debt: number; growth: number; stateDebt: number }

async function run(seed: string) {
  let game: GameState = newGame(seed);
  const gdp0 = nationalGdp(game);
  const samples: Sample[] = [];
  const problems: string[] = [];
  for (let q = 0; q < QUARTERS; q++) {
    const r = processTurn(game, [], { autopilot: true });
    game = r.state;
    const t = game.turn;
    problems.push(...checkInvariants(game).map((v) => `q${t}: ${v}`));
    // No policy begins, phases in or reaches full force before its implementation quarter.
    for (const e of r.record.events) {
      if (e.kind !== "policyMilestone") continue;
      const p = game.policies.find((x) => x.billId === e.billId);
      if (!p || t < p.startTurn) problems.push(`q${t}: milestone ${e.stage} for ${e.billId} before its start ${p?.startTurn}`);
    }
    // Consolidated spending counts transfers once: never more than the gross outlays of both levels.
    const fed = game.federal.budget.accounts;
    const gross = total(fed.spending) + fed.interest + fed.transfers + fed.abroad + statesOf(game).reduce((s, st) => s + total(st.budget.accounts.spending) + st.budget.accounts.interest, 0);
    if (consolidatedSpending(game) > gross - fed.transfers + 1) problems.push(`q${t}: transfers counted twice`);
    samples.push({
      turn: t,
      inflation: game.economy.inflation,
      unemployment: nationalUnemployment(game),
      debt: federalDebtToGdp(game),
      growth: game.economy.realGrowth,
      stateDebt: Math.max(...statesOf(game).map((s) => s.budget.debt / s.economy.gdp)),
    });
    await breathe();
  }
  return { game, samples, problems, gdpRatio: nationalGdp(game) / gdp0 };
}

const runs = new Map(await Promise.all(SEEDS.map(async (s) => [s, await run(s)] as const)));
const range = (seed: string, k: keyof Sample) => {
  const xs = runs.get(seed)!.samples.map((s) => s[k]);
  return [Math.min(...xs), Math.max(...xs)] as const;
};

describe(`the economy over ${QUARTERS / 4} years on ${SEEDS.length} seeds`, () => {
  it.each(SEEDS)("keeps every invariant and timing rule (%s)", (seed) => {
    expect(runs.get(seed)!.problems).toEqual([]);
  });

  it.each(SEEDS)("keeps inflation, unemployment and growth in plausible ranges (%s)", (seed) => {
    const [piLo, piHi] = range(seed, "inflation");
    expect(piLo).toBeGreaterThan(-3);
    expect(piHi).toBeLessThan(12);
    const [uLo, uHi] = range(seed, "unemployment");
    expect(uLo).toBeGreaterThan(1);
    expect(uHi).toBeLessThan(20);
    const [gLo, gHi] = range(seed, "growth");
    expect(gLo).toBeGreaterThan(-10);
    expect(gHi).toBeLessThan(12);
  });

  it.each(SEEDS)("keeps public debt bounded (%s)", (seed) => {
    expect(range(seed, "debt")[1]).toBeLessThan(1.2);
    expect(range(seed, "stateDebt")[1]).toBeLessThan(0.6);
  });

  it.each(SEEDS)("grows the economy without explosion (%s)", (seed) => {
    // Nominal GDP over 30 years: real trend ~2.5% plus ~2% inflation gives ~3.8×.
    const { gdpRatio } = runs.get(seed)!;
    expect(gdpRatio).toBeGreaterThan(1.5);
    expect(gdpRatio).toBeLessThan(8);
  });

  it("enacts and retires policies along the way", () => {
    const all = [...runs.values()].flatMap((r) => r.game.policies);
    expect(all.length).toBeGreaterThan(5);
    for (const p of all) expect(p.startTurn).toBeGreaterThan(p.enactedTurn);
  });
});
