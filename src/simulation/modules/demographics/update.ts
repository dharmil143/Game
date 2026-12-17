/**
 * Population and the changing electorate.
 *
 * Population: each state grows at the national rate, plus a migration term that
 * follows its structural growth differential (people move to growing regions), plus
 * the change in net immigration made by acts in force:
 *   pop' = round(pop × (1 + (n + 0.25 × structural_s + Σ migrationActs × strength) / 400))
 *
 * Composition (each state's demographic mix, summing to 1):
 *   target_g ∝ opening_g × exp(trend_g × years) × Π (Σ linked sector shares / opening shares)^elasticity_g
 *   d'_g    = d_g + adjustment × (target_g − d_g)                       (ageing, urbanisation, the economy's shape)
 *   d''_g   = (1 − m) × d'_g + m × migrantMix_g,  m = net immigration this quarter (share of population)
 * so retirees grow and farmers shrink over decades, groups follow the sectors that employ them,
 * and immigration (raised by the Skilled Migration Act, cut by the Border Security Act) brings
 * young adults and professionals. Parties whose voters grow gain through the appeal model
 * (opinion/appeal.ts compares today's policy shares with the opening ones).
 */
import { PARAMS } from "../../config/parameters.js";
import { must, normalize, sortedKeys, sum } from "../../core/math.js";
import { FEDERAL, type GameState, type SectorId } from "../../model/types.js";
import { statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { policyStrength } from "../policies/effects.js";
import { stateConfigOf } from "../economy/update.js";

const MIGRATION_RESPONSE = 0.25;
const L = PARAMS.electorate;

/** Change in net immigration (% of population a year) from federal acts in force this quarter. */
export function migrationPolicy(game: GameState, turn: number): number {
  let out = 0;
  for (const p of game.policies) {
    if (p.jurisdictionId !== FEDERAL) continue;
    const template = game.bills[p.billId]?.templateId;
    const effect = template ? L.migrationActs[template] : undefined;
    if (effect) out += effect * policyStrength(p, turn);
  }
  return out;
}

/** Net immigration this quarter, % of population a year (never negative). */
export function netMigration(game: GameState, turn: number): number {
  return Math.max(0, L.baseMigration + migrationPolicy(game, turn));
}

export function updateDemographics(ctx: TurnContext): void {
  const years = ctx.turn / 4;
  const policy = migrationPolicy(ctx.next, ctx.turn);
  const m = netMigration(ctx.next, ctx.turn) / 400;
  for (const state of statesOf(ctx.next)) {
    const c = stateConfigOf(ctx.config, state.id);
    const rate = (PARAMS.economy.populationGrowth + MIGRATION_RESPONSE * c.structuralGrowth + policy) / 400;
    state.economy.population = Math.round(state.economy.population * (1 + rate));

    const raw: Record<string, number> = {};
    for (const g of sortedKeys(c.demographics)) {
      let w = must(c.demographics, g) * Math.exp((L.trend[g] ?? 0) * years);
      const link = L.sectorLinks[g];
      if (link) {
        const now = sum(link.sectors.map((k) => state.economy.sectors[k as SectorId]?.share ?? 0));
        const opening = sum(link.sectors.map((k) => c.sectors[k as SectorId] ?? 0));
        if (now > 0 && opening > 0) w *= (now / opening) ** link.elasticity;
      }
      raw[g] = w;
    }
    const target = normalize(raw);
    const mixed: Record<string, number> = {};
    for (const g of sortedKeys(target)) {
      const d = state.demographics[g] ?? 0;
      const adjusted = d + L.adjustment * (must(target, g) - d);
      mixed[g] = (1 - m) * adjusted + m * (L.migrantMix[g] ?? 0);
    }
    state.demographics = normalize(mixed);
  }
}
