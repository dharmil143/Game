/**
 * Quarterly economic update. All growth and inflation figures are annualised
 * percentages; budget flows are quarterly dollars.
 *
 * Central bank (independent, federal):
 *   target  = r* + π + 0.5(π − π*) + 0.5(u* − u)                (Taylor rule)
 *   i'      = ρ·i + (1 − ρ)·target                              (smoothing)
 *
 * Real growth, common national component:
 *   g_nat = g* + φ(g_prev − g*)
 *         + m_s·Δ(federal spending ratio, pp) − m_t·Δ(federal tax ratio, pp)
 *         − d_m·((i' − π) − r*)                                 (monetary stance)
 *         − d_debt·max(0, debt/GDP − 0.9)·10                    (debt overhang)
 *         + ε_nat
 * State growth:
 *   g_s = g_nat + (structural_s − GDP-weighted mean structural)
 *       + m_s·Δ(state spending ratio, pp) − m_t·Δ(state revenue ratio, pp)
 *       + growth effects of enacted policies in force + ε_s
 *   GDP_s' = GDP_s · (1 + g_s/400) · (1 + π/400)                (nominal)
 *   National GDP and growth are always derived from the states.
 *
 * Unemployment (Okun + reversion to the state's natural rate):
 *   u_s' = u_s − okun·(g_s − g*)/4 + λ(u*_s − u_s)
 * Inflation (anchored expectations + Phillips curve):
 *   π' = π + κ(π* − π) + β(u* − u_nat) + f·(federal fiscal impulse) + ε_π
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sum } from "../../core/math.js";
import type { ScenarioConfig } from "../../config/schema.js";
import type { State } from "../../model/types.js";
import { federalDebtToGdp, gdpWeights, nationalGdp, nationalUnemployment, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { transferShares } from "../federal-state/transfers.js";

const E = PARAMS.economy;

export function targetPolicyRate(inflation: number, unemployment: number): number {
  return Math.max(0, E.neutralRealRate + inflation + 0.5 * (inflation - E.inflationTarget) + 0.5 * (E.nairu - unemployment));
}

/** Market rate at which new federal debt is financed, including a risk premium. */
export function federalMarketRate(policyRate: number, debtToGdp: number): number {
  return policyRate + Math.max(0, debtToGdp - 0.6) * 10 * E.riskPremiumPer10pp;
}

export function stateInterestRate(federalEffectiveRate: number): number {
  return federalEffectiveRate + E.stateRatePremium;
}

/** Growth effect (annual pp) of changes in a government's spending and revenue ratios. */
function fiscalImpulse(spendingBefore: number, spendingAfter: number, taxBefore: number, taxAfter: number): number {
  return E.spendingMultiplier * (spendingAfter - spendingBefore) * 100 - E.taxMultiplier * (taxAfter - taxBefore) * 100;
}

function structuralGrowth(config: ScenarioConfig, stateId: string): number {
  const c = config.states.find((s) => s.id === stateId);
  if (!c) throw new Error(`No configuration for state ${stateId}`);
  return c.structuralGrowth;
}

function updateStateEconomy(ctx: TurnContext, prevState: State, state: State, commonGrowth: number, meanStructural: number): number {
  const impulse = fiscalImpulse(
    prevState.budget.spendingRatio, state.budget.spendingRatio,
    prevState.budget.revenueRatio, state.budget.revenueRatio,
  );
  const shock = ctx.rng("economy", state.id).normal(0, E.stateGrowthShockSd);
  const policy = ctx.effects.growthBonus[state.id] ?? 0;
  const g = commonGrowth + (structuralGrowth(ctx.config, state.id) - meanStructural) + impulse + policy + shock;

  const eco = state.economy;
  eco.realGrowth = g;
  eco.gdp = prevState.economy.gdp * (1 + g / 400) * (1 + ctx.prev.economy.inflation / 400);
  const u = prevState.economy.unemployment;
  eco.unemployment = clamp(u - (E.okun * (g - E.trendGrowth)) / 4 + E.unemploymentReversion * (eco.naturalUnemployment - u), 1, 35);
  return g;
}

export function updateEconomy(ctx: TurnContext): void {
  const { prev, next } = ctx;
  const uPrev = nationalUnemployment(prev);

  next.economy.policyRate =
    E.rateSmoothing * prev.economy.policyRate + (1 - E.rateSmoothing) * targetPolicyRate(prev.economy.inflation, uPrev);

  const pb = prev.federal.budget;
  const nb = next.federal.budget;
  const federalImpulse = fiscalImpulse(pb.spendingRatio, nb.spendingRatio, pb.taxRatio, nb.taxRatio);
  const monetary = -E.monetaryDrag * (next.economy.policyRate - prev.economy.inflation - E.neutralRealRate);
  const debtDrag = -E.debtDragPer10pp * Math.max(0, federalDebtToGdp(prev) - E.debtDragThreshold) * 10;
  const common =
    E.trendGrowth +
    E.growthPersistence * (prev.economy.realGrowth - E.trendGrowth) +
    federalImpulse + monetary + debtDrag +
    ctx.rng("economy", "national").normal(0, E.growthShockSd);

  const weights = gdpWeights(prev);
  const meanStructural = sum(statesOf(prev).map((s) => must(weights, s.id) * structuralGrowth(ctx.config, s.id)));
  let national = 0;
  for (const prevState of statesOf(prev)) {
    const g = updateStateEconomy(ctx, prevState, must(next.states, prevState.id), common, meanStructural);
    national += must(weights, prevState.id) * g;
  }
  next.economy.realGrowth = national;

  next.economy.inflation = clamp(
    prev.economy.inflation +
      E.inflationAnchoring * (E.inflationTarget - prev.economy.inflation) +
      E.phillips * (E.nairu - uPrev) +
      E.fiscalInflation * federalImpulse +
      ctx.rng("economy", "inflation").normal(0, E.inflationShockSd),
    -3,
    40,
  );
}

/**
 * Quarterly budgets. Runs after GDP is updated.
 *   federal deficit = programme spending + transfers + interest − revenue
 *   state deficit   = programme spending + interest − own revenue − transfer
 * Debt accumulates deficits. The average rate on debt drifts towards the market rate.
 */
export function updatePublicFinances(ctx: TurnContext): void {
  const { next } = ctx;
  const gdp = nationalGdp(next);
  const fed = next.federal.budget;

  fed.effectiveInterestRate +=
    E.debtRateAdjustment * (federalMarketRate(next.economy.policyRate, fed.debt / gdp) - fed.effectiveInterestRate);

  const transferPool = (fed.transferRatio * gdp) / 4;
  const federalDeficit =
    ((fed.spendingRatio - fed.taxRatio) * gdp) / 4 + transferPool + (fed.debt * fed.effectiveInterestRate) / 400;
  fed.debt += federalDeficit;
  fed.lastDeficit = federalDeficit;

  const shares = transferShares(statesOf(next));
  const stateRate = stateInterestRate(fed.effectiveInterestRate);
  for (const state of statesOf(next)) {
    const b = state.budget;
    const transfer = transferPool * must(shares, state.id);
    const deficit = ((b.spendingRatio - b.revenueRatio) * state.economy.gdp) / 4 + (b.debt * stateRate) / 400 - transfer;
    b.debt += deficit;
    b.lastTransfer = transfer;
    b.lastDeficit = deficit;
  }
}

/** Initial state spending ratio that produces the configured opening deficit. */
export function calibrateStateSpendingRatio(
  state: Pick<State, "economy" | "budget">,
  annualTransfer: number,
  deficitRatio: number,
  interestRate: number,
): number {
  const gdp = state.economy.gdp;
  return state.budget.revenueRatio + annualTransfer / gdp + deficitRatio - (state.budget.debt * interestRate) / 100 / gdp;
}

