/**
 * Quarterly economic update. Growth, inflation and rates are annualised
 * percentages; GDP and its components are annual dollar flows.
 *
 * Central bank (independent, federal):
 *   target = r* + π + 0.5(π − π*) + 0.5(u* − u);   i' = ρ·i + (1 − ρ)·target
 * World demand:  w = trade-weighted growth of foreign demand, set by the world phase (international/economy.ts)
 *
 * Per state, with real rate gap ρ = (i' − π) − r* + spreadPassThrough·panic premium (economy/markets.ts), output gap gap = Y/Y* − 1,
 * and impulses from enacted policies (policies/effects.ts) and running crises (events/crises.ts):
 *
 * Potential (supply side):
 *   p = g* + (structural − mean structural)
 *     + k_I·(investment share − opening share)·100
 *     + k_S·(mean infrastructure & education quality − opening)/10
 *     + Σ_sectors (share − opening share)·trend_sector
 *     + policy productivity
 *   Y*' = Y*·(1 + p/400)·(1 + π/400)
 *
 * Demand (GDP = C + I + G + X − M), private components in last quarter's prices:
 *   base = p − 400·λ·gap − debt drag + ε_s                         (private demand returns to potential)
 *   C' = C·(1 + [base − c_r·ρ − c_u·(u − u_nat) − c_π·max(0, π − tol) + consumption policy/c + mix]/400)
 *        − mpc_t·Δ(household taxes) + mpc_w·Δ(income support)       (level effects of decisions)
 *   I' = I·(1 + [base + a·(g − p) − i_r·ρ + investment policy/i + mix + ε_I]/400) − i_t·Δ(corporate tax)
 *   X' = X·(1 + [w + x_p·(p − g*) − x_π·(π − π*) + export policy/x + mix]/400)
 *   M' = M·(1 + [p + m_d·(domestic demand growth − p) + m_π·(π − π*) + 400·Σ m_c·Δln importAccess_c]/400)·(1 − e_t·Δcustoms rate)
 *   G' = government purchases from the budgets (fiscal.ts): set by decisions, not behaviour
 *   Y' = (C' + I' + X' − M')·(1 + π/400) + G'
 * where `mix` pulls each share slowly towards the opening composition. The
 * component shares are stored, so C + I + G + X − M = GDP exactly. Policy
 * targets are pp of GDP growth through their channel, hence divided by the share.
 *
 * Unemployment (Okun on growth against potential, reversion, policy):
 *   u' = u − okun·(g − p)/4 + λ_u(u_nat − u) − employment policy/4
 * Inflation (anchored expectations + Phillips curve + demand pull + tariffs):
 *   π' = π + κ(π* + inflation policy − π) + β(u* − u) + γ·national gap + pass-through·Δcustoms·import share
 *        + world prices and dearer imports (international/economy.ts) + ε_π
 *
 * Sectors (shares of state GDP, renormalised so they always sum to 1):
 *   g_k = g + β_k(g − p) + trend_k − r_k·ρ + e_k(g_X − g) + Δ(linked department spending)/share_k + sector policy + ε_k
 * Employment shares shift towards sectors growing faster than their productivity.
 * National GDP is the sum of state GDPs, and sector GDP is share × state GDP.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sum } from "../../core/math.js";
import type { ScenarioConfig, StateConfig } from "../../config/schema.js";
import { SECTORS, type DemandShares, type GameState, type SectorId, type State } from "../../model/types.js";
import { federalDebtToGdp, gdpWeights, nationalGdp, nationalUnemployment, populationWeights, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { policyImpulse, type PolicyImpulse } from "../policies/effects.js";
import { crisisImpulse, withCrises } from "../events/crises.js";
import { fiscalChange, governmentPurchases, plannedGdp, plannedNationalGdp } from "./fiscal.js";
import { importAccessGrowth, worldImpulse, worldInflation } from "../international/economy.js";
import { panicPremium } from "./markets.js";

const E = PARAMS.economy;
const D = PARAMS.demand;

export function targetPolicyRate(inflation: number, unemployment: number): number {
  return Math.max(0, E.neutralRealRate + inflation + 0.5 * (inflation - E.inflationTarget) + 0.5 * (E.nairu - unemployment));
}

export function stateInterestRate(federalEffectiveRate: number): number {
  return federalEffectiveRate + E.stateRatePremium;
}

export function stateConfigOf(config: ScenarioConfig, stateId: string): StateConfig {
  const c = config.states.find((s) => s.id === stateId);
  if (!c) throw new Error(`No configuration for state ${stateId}`);
  return c;
}

/** Tradable output of a sector mix: Σ share × export exposure. */
export function tradableShare(sectors: Readonly<Record<SectorId, number>>): number {
  return sum(SECTORS.map((k) => sectors[k] * PARAMS.sectors[k].exportExposure));
}

/** GDP-weighted tradable share of the opening economy (normalises state export shares). */
export function nationalTradableShare(config: ScenarioConfig): number {
  const weights = config.states.map((s) => s.populationWeight * s.productivityIndex);
  const total = sum(weights);
  return sum(config.states.map((s, i) => ((weights[i] ?? 0) / total) * tradableShare(s.sectors)));
}

/** Opening export share of a state: the national share scaled by how tradable its output is. */
export function openingExportShare(config: ScenarioConfig, stateId: string): number {
  return (config.country.demand.exports * tradableShare(stateConfigOf(config, stateId).sectors)) / nationalTradableShare(config);
}

/** Output gap of a state, fraction (positive = overheating). */
export function outputGap(state: State): number {
  return state.economy.gdp / state.economy.potentialGdp - 1;
}

export function nationalOutputGap(game: GameState): number {
  return nationalGdp(game) / sum(statesOf(game).map((s) => s.economy.potentialGdp)) - 1;
}

/** Mean infrastructure and education quality: the services that raise productivity. */
function productiveServices(infrastructure: number, education: number): number {
  return (infrastructure + education) / 2;
}

/** Potential growth of a state this quarter, annual %. */
export function potentialGrowth(config: ScenarioConfig, state: State, meanStructural: number, impulse: PolicyImpulse): number {
  const c = stateConfigOf(config, state.id);
  const investment = PARAMS.productivity.investment * (state.economy.demand.investment - config.country.demand.investment) * 100;
  const services = (PARAMS.productivity.services *
    (productiveServices(state.services.infrastructure.quality, state.services.education.quality) -
      productiveServices(c.services.infrastructure, c.services.education))) / 10;
  const composition = sum(SECTORS.map((k) => (state.economy.sectors[k].share - c.sectors[k]) * PARAMS.sectors[k].trend));
  return E.trendGrowth + (c.structuralGrowth - meanStructural) + investment + services + composition + impulse.targets.productivity;
}

/** GDP-weighted mean structural growth of the states (the national component is the trend). */
export function meanStructuralGrowth(game: GameState, config: ScenarioConfig): number {
  const weights = gdpWeights(game);
  return sum(statesOf(game).map((s) => must(weights, s.id) * stateConfigOf(config, s.id).structuralGrowth));
}

interface StateGrowth {
  growth: number;
  exportsGrowth: number;
  potential: number;
}

const mix = (share: number, target: number) => 400 * D.compositionReversion * Math.log(target / share);

function updateState(ctx: TurnContext, prevState: State, state: State, rateGap: number, meanStructural: number): void {
  const { prev, next, config } = ctx;
  const pi = prev.economy.inflation;
  const P = 1 + pi / 400;
  const eco = prevState.economy;
  const y = eco.gdp;
  const d = eco.demand;
  // Enacted policies and running crises (events/crises.ts) move the same channels.
  const impulse = withCrises(withCrises(policyImpulse(next, state.id, ctx.turn), crisisImpulse(next, state.id, ctx.turn)), worldImpulse(prev, next));
  const p = potentialGrowth(config, prevState, meanStructural, impulse);
  const fiscal = fiscalChange(prev, next, state.id);

  const debtDrag = E.debtDragPer10pp * Math.max(0, federalDebtToGdp(prev) - E.debtDragThreshold) * 10;
  const base = p - 400 * D.gapClosure * outputGap(prevState) - debtDrag + ctx.rng("economy", state.id).normal(0, D.stateShockSd);
  const nationalShock = ctx.rng("economy", "consumption").normal(0, D.consumptionShockSd);

  const gC = base + nationalShock - D.consumptionRateDrag * rateGap - D.consumptionJobsDrag * (eco.unemployment - eco.naturalUnemployment) -
    D.consumptionInflationDrag * Math.max(0, pi - PARAMS.opinion.inflationTolerance) + impulse.targets.consumption / d.consumption +
    mix(d.consumption, config.country.demand.consumption);
  const gI = base + D.accelerator * (eco.realGrowth - p) - D.investmentRateDrag * rateGap + impulse.targets.investment / d.investment +
    mix(d.investment, config.country.demand.investment) + ctx.rng("economy", "investment", state.id).normal(0, D.investmentShockSd);
  const gX = next.economy.worldGrowth + D.exportProductivity * (p - E.trendGrowth) - D.exportPrices * (pi - E.inflationTarget) +
    impulse.targets.exports / d.exports + mix(d.exports, openingExportShare(config, state.id));
  const domestic = (gC * d.consumption + gI * d.investment) / (d.consumption + d.investment);
  const gM = p + D.importDemand * (domestic - p) + D.importPrices * (pi - E.inflationTarget) + importAccessGrowth(prev, next);

  // Private components in last quarter's prices, with the level effects of this quarter's decisions.
  const C = Math.max(0.2 * y, d.consumption * y * (1 + gC / 400) - D.mpcTax * fiscal.household * y + D.mpcWelfare * fiscal.welfare * y);
  const I = Math.max(0.03 * y, d.investment * y * (1 + gI / 400) - D.investmentTaxResponse * fiscal.corporate * y);
  const X = Math.max(0.02 * y, d.exports * y * (1 + gX / 400));
  const M = Math.max(0.02 * y, d.imports * y * (1 + gM / 400) * (1 - D.tariffElasticity * fiscal.customs));
  const G = governmentPurchases(prev, next.federal.budget, state.id, state.budget);
  const gdp = (C + I + X - M) * P + G;

  const s = state.economy;
  s.gdp = gdp;
  s.demand = shares({ consumption: C * P, investment: I * P, government: G, exports: X * P, imports: M * P }, gdp);
  s.realGrowth = (gdp / P / y - 1) * 400;
  s.potentialGdp = eco.potentialGdp * (1 + p / 400) * P;
  s.unemployment = clamp(
    eco.unemployment - (E.okun * (s.realGrowth - p)) / 4 + E.unemploymentReversion * (eco.naturalUnemployment - eco.unemployment) -
      impulse.targets.employment / 4,
    1,
    35,
  );
  updateSectors(ctx, prevState, state, { growth: s.realGrowth, exportsGrowth: gX, potential: p }, rateGap, impulse);
}

function shares(flows: DemandShares, gdp: number): DemandShares {
  return {
    consumption: flows.consumption / gdp,
    investment: flows.investment / gdp,
    government: flows.government / gdp,
    exports: flows.exports / gdp,
    imports: flows.imports / gdp,
  };
}

/** Extra demand for a sector from linked department spending decided this quarter, fraction of state GDP. */
function departmentDemand(ctx: TurnContext, prevState: State, state: State, k: SectorId): number {
  const linked: readonly string[] = PARAMS.sectors[k].departments;
  if (linked.length === 0) return 0;
  const popShare = must(populationWeights(ctx.prev), state.id);
  const fedPlanned = plannedNationalGdp(ctx.prev);
  const planned = plannedGdp(prevState, ctx.prev.economy.inflation);
  let change = 0;
  for (const dep of linked) {
    const key = dep as keyof typeof state.budget.spending;
    change += ((state.budget.spending[key] ?? 0) - (prevState.budget.spending[key] ?? 0)) * planned;
    change += ((ctx.next.federal.budget.spending[key] ?? 0) - (ctx.prev.federal.budget.spending[key] ?? 0)) * fedPlanned * popShare;
  }
  return change / prevState.economy.gdp;
}

function updateSectors(ctx: TurnContext, prevState: State, state: State, g: StateGrowth, rateGap: number, impulse: PolicyImpulse): void {
  const before = prevState.economy.sectors;
  const opening = stateConfigOf(ctx.config, state.id).sectors;
  const raw: Record<string, number> = {};
  for (const k of SECTORS) {
    const sp = PARAMS.sectors[k];
    const share = before[k].share;
    const gk = g.growth + sp.cyclicality * (g.growth - g.potential) + sp.trend - sp.rateSensitivity * rateGap +
      sp.exportExposure * (g.exportsGrowth - g.growth) + (400 * departmentDemand(ctx, prevState, state, k)) / share +
      impulse.sectors[k] + ctx.rng("sector", state.id, k).normal(0, sp.shockSd) +
      // A slow pull towards the opening mix keeps sectors from vanishing over a long game.
      400 * 0.005 * Math.log(opening[k] / share);
    raw[k] = Math.max(0.002, share * (1 + gk / 400));
  }
  const totalOutput = sum(SECTORS.map((k) => must(raw, k)));
  const employmentRaw: Record<string, number> = {};
  for (const k of SECTORS) {
    const share = must(raw, k) / totalOutput;
    const growth = ((share / before[k].share) * (1 + g.growth / 400) - 1) * 400;
    state.economy.sectors[k] = { share, employment: before[k].employment, growth };
    employmentRaw[k] = Math.max(0.002, before[k].employment * (1 + (growth - PARAMS.sectors[k].productivity) / 400));
  }
  const totalEmployment = sum(SECTORS.map((k) => must(employmentRaw, k)));
  for (const k of SECTORS) state.economy.sectors[k].employment = must(employmentRaw, k) / totalEmployment;
}

export function updateEconomy(ctx: TurnContext): void {
  const { prev, next, config } = ctx;
  const uPrev = nationalUnemployment(prev);
  next.economy.policyRate =
    E.rateSmoothing * prev.economy.policyRate + (1 - E.rateSmoothing) * targetPolicyRate(prev.economy.inflation, uPrev);
  // Foreign demand growth (economy.worldGrowth) was set by the world phase (international/economy.ts).
  // Private borrowers pay part of the bond market's panic premium (economy/markets.ts).
  const rateGap = next.economy.policyRate - prev.economy.inflation - E.neutralRealRate +
    PARAMS.markets.spreadPassThrough * panicPremium(prev.economy.marketConfidence);

  const weights = gdpWeights(prev);
  const meanStructural = meanStructuralGrowth(prev, config);
  let inflationPolicy = 0;
  for (const prevState of statesOf(prev)) {
    updateState(ctx, prevState, must(next.states, prevState.id), rateGap, meanStructural);
    inflationPolicy += must(weights, prevState.id) *
      (policyImpulse(next, prevState.id, ctx.turn).targets.inflation + crisisImpulse(next, prevState.id, ctx.turn).targets.inflation);
  }
  next.economy.realGrowth = sum(statesOf(next).map((s) => must(weights, s.id) * s.economy.realGrowth));

  const pi = prev.economy.inflation;
  const importShare = sum(statesOf(prev).map((s) => must(weights, s.id) * s.economy.demand.imports));
  const customs = next.federal.budget.taxRates.customs - prev.federal.budget.taxRates.customs;
  next.economy.inflation = clamp(
    pi + E.inflationAnchoring * (E.inflationTarget + inflationPolicy - pi) + E.phillips * (E.nairu - uPrev) +
      E.gapInflation * nationalOutputGap(prev) * 100 + E.tariffPassThrough * customs * 100 * importShare + worldInflation(prev, next) +
      ctx.rng("economy", "inflation").normal(0, E.inflationShockSd),
    -5,
    40,
  );
  next.economy.priceLevel = prev.economy.priceLevel * (1 + pi / 400);
}
