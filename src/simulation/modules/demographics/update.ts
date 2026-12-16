/**
 * Population. Each state grows at the national rate plus a migration term that
 * follows its structural growth differential (people move to growing regions):
 *   pop' = round(pop × (1 + (n + 0.25 × structural_s) / 400))
 * Group compositions are held fixed for now.
 */
import { PARAMS } from "../../config/parameters.js";
import { statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const MIGRATION_RESPONSE = 0.25;

export function updateDemographics(ctx: TurnContext): void {
  for (const state of statesOf(ctx.next)) {
    const c = ctx.config.states.find((s) => s.id === state.id);
    const structural = c?.structuralGrowth ?? 0;
    const rate = (PARAMS.economy.populationGrowth + MIGRATION_RESPONSE * structural) / 400;
    state.economy.population = Math.round(state.economy.population * (1 + rate));
  }
}
