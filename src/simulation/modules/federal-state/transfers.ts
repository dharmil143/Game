/**
 * Federal-state fiscal relations: equalisation transfers.
 *
 * The federation pays `transferRatio × national GDP` a year to the states.
 * Each state's share is proportional to
 *     population × (national GDP per capita / state GDP per capita) ^ equalisation
 * so poorer states receive more per resident. equalisation = 0 is a pure
 * per-capita grant; 1 fully weights need.
 */
import { PARAMS } from "../../config/parameters.js";
import { normalize, sum } from "../../core/math.js";
import type { State, StateId } from "../../model/types.js";

export function transferShares(states: readonly State[]): Record<StateId, number> {
  const pop = sum(states.map((s) => s.economy.population));
  const avgPerCapita = sum(states.map((s) => s.economy.gdp)) / pop;
  const weights: Record<StateId, number> = {};
  for (const s of states) {
    const perCapita = s.economy.gdp / s.economy.population;
    weights[s.id] = s.economy.population * (avgPerCapita / perCapita) ** PARAMS.economy.equalisation;
  }
  return normalize(weights);
}
