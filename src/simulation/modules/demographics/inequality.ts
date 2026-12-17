/**
 * Inequality index (Gini-like, 0..100), derived from the economy and who pays and receives:
 *   index = base + jobs·(u − NAIRU)
 *         + welfare·(federal welfare spending − opening, pp of GDP)
 *         + incomeTax·(income tax rate − opening, pp)          (progressive: narrows it)
 *         + salesTax·(mean state sales tax − opening, pp)      (regressive: widens it)
 *         + corporate·(opening corporate rate − rate, pp)
 * Recorded every quarter (IndicatorSnapshot.inequality); groups that care about welfare
 * dislike it rising (opinion/groups.ts).
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must, sum } from "../../core/math.js";
import type { GameState } from "../../model/types.js";
import { nationalGdp, nationalUnemployment, populationWeights, statesOf } from "../../selectors.js";

const L = PARAMS.electorate;

export function inequalityIndex(game: GameState, config: ScenarioConfig): number {
  const fb = config.country.federalBudget;
  const welfare = ((game.federal.budget.accounts.spending.welfare ?? 0) * 4) / nationalGdp(game);
  const weights = populationWeights(game);
  const salesTax = sum(statesOf(game).map((s) => must(weights, s.id) * s.budget.taxRates.salesTax));
  const rates = game.federal.budget.taxRates;
  const index = L.inequalityBase +
    L.inequalityJobs * (nationalUnemployment(game) - PARAMS.economy.nairu) +
    L.inequalityWelfare * (welfare - (fb.spending.welfare ?? 0)) * 100 +
    L.inequalityIncomeTax * (rates.incomeTax - fb.taxRates.incomeTax) * 100 +
    L.inequalitySalesTax * (salesTax - config.country.stateBudget.taxRates.salesTax) * 100 +
    L.inequalityCorporate * (fb.taxRates.corporateTax - rates.corporateTax) * 100;
  return clamp(index, 0, 100);
}
