/**
 * The world economy, updated before Veridia's (so Veridian exports respond to
 * this quarter's foreign demand). All growth and inflation figures are annual %.
 *
 * Global cycle:  c' = ρ_c·c + ε_c − crash (shared by every economy and the rest of the world)
 *   crash = U(crashShock) with probability crashChance a quarter, else 0: the rare deep global
 *   bust (a financial panic abroad) that a normal cycle never produces. Its own stream, so it
 *   does not move the ordinary cycle's draws.
 *
 * Commodities (real price indices, 100 at the start):
 *   ln p' = ln p + κ·(ln(100·(1 + premium)) − ln p) + commodityCycle·c/100 + ε_k
 *   energy premium = Σ exporters (net exports/0.35)·(conflictEnergy·war intensity
 *                    + sanctionEnergy·[sanctioned by a major economy] + unrest)
 *                    − 0.2·health emergency severity
 *   food premium   = conflictFood·intensity of conflicts involving agricultural exporters
 *
 * Foreign country c:
 *   g' = g* + φ(g − g*) + (1 − φ)·[c' + energyIncome·energyBalance·%Δp_energy
 *        + stabilityGrowth·(stability − 60)/40 − sanctionDrag·Σ_sanctioners gdp_s/(gdp_s + 4·gdp_c)
 *        − conflictDrag·war intensity − healthDrag·severity] + ε     (each effect's long-run size is its parameter)
 *   π' = π + anchoring·(π* − π) + inflationGap·(g − g*) + energyInflation·%Δp_energy + ε
 *   u' = u − okun·(g − g*)/4 + reversion·(u* − u);  GDP' = GDP·(1 + g/400)·(1 + π/400)
 *
 * Veridia's trade links (exports and imports by partner; flows = national totals × weights):
 *   demand_c   = world trend + importDemandElasticity·(g_c − g*_c)
 *   access     → target at accessAdjustment a quarter, target
 *              = exp(−tariffAccess·tariff·(1 − preference))·(1 − sanctionCut·[either sanctions])
 *                ·(1 + agreementAccess·[agreement] + blocAccess·[bloc])·(1 − conflictAccess·war intensity)
 *              (import access also gains exp(tariffAccess·customs·preference) from Veridia's own preference)
 *   foreign demand growth (economy.worldGrowth)
 *              = Σ_c w_c·(demand_c + 400·Δln exportAccess_c) + w_rest·restGrowth
 *   weights    w_c' ∝ w_c·(1 + (demand_c + 400·Δln access_c)/400)
 * Veridia's exports X and imports M stay in its own demand model
 * (economy/update.ts); the world only sets the growth of foreign demand and
 * splits the totals by partner, so GDP = C + I + G + X − M is untouched.
 * Effects on Veridia's prices and sectors (`worldImpulse`, `worldInflation`):
 *   inflation += energyIntensity·%Δp_energy + foodIntensity·%Δp_food
 *                + importCost·Σ_c m_c·(−Δ importAccess_c)
 *   energy sector += energySector·%Δp_energy;  agriculture += agricultureSector·%Δp_food
 *   consumption −= 0.03·%Δp_energy (real incomes)
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sum } from "../../core/math.js";
import { COMMODITIES, POLICY_TARGETS, SECTORS, VERIDIA, type CommodityId, type GameState, type PolicyTarget, type SectorId } from "../../model/types.js";
import type { TurnContext } from "../../turn/context.js";
import {
  agreementBetween,
  atWar,
  countryConfig,
  foreignIds,
  inTradeBloc,
  sanctionsBetween,
} from "./world.js";

const W = PARAMS.world;
const D = PARAMS.demand;

function healthSeverity(game: GameState): number {
  const h = game.world.healthEmergency;
  return h && h.endedTurn === null ? h.severity : 0;
}

/** Price premium on each commodity's long-run level from conflicts, sanctions and unrest. */
export function commodityPremium(game: GameState, config: TurnContext["config"]): Record<CommodityId, number> {
  let energy = -0.2 * healthSeverity(game);
  let food = 0;
  for (const id of foreignIds(game)) {
    const cfg = countryConfig(config, id);
    const c = must(game.world.countries, id);
    const war = atWar(game, id);
    if (cfg.energyBalance > 0.05) {
      const weight = cfg.energyBalance / 0.35;
      const majorSanctions = game.world.sanctions.filter((s) => s.endTurn === null && s.target === id && (game.world.countries[s.by]?.economy.gdp ?? 0) > 1e12).length;
      const unrest = Math.max(0, W.unrestStability - c.stability) / 100;
      energy += weight * (W.conflictEnergy * war + W.sanctionEnergy * Math.min(1, majorSanctions) + unrest);
    }
    if (cfg.sectors.includes("agriculture")) food += W.conflictFood * war;
  }
  return { energy, food, metals: 0 };
}

function updateCommodities(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  const premium = commodityPremium(prev, ctx.config);
  for (const k of COMMODITIES) {
    const p = prev.world.commodities[k];
    const target = Math.log(100 * Math.max(0.3, 1 + premium[k]));
    const ln = Math.log(p) + W.commodityReversion * (target - Math.log(p)) + (W.commodityCycle * ctx.next.world.cycle) / 100 +
      ctx.rng("world", "commodity", k).normal(0, W.commodityShockSd[k]);
    ctx.next.world.commodities[k] = clamp(Math.exp(ln), 30, 400);
  }
}

/** % change in a commodity price this quarter (log points × 100). */
export function commodityChange(prev: GameState, next: GameState, k: CommodityId): number {
  return 100 * Math.log(next.world.commodities[k] / prev.world.commodities[k]);
}

function sanctionWeight(game: GameState, target: string): number {
  const gdpOf = (id: string) => (id === VERIDIA ? sum(Object.values(game.states).map((s) => s.economy.gdp)) : (game.world.countries[id]?.economy.gdp ?? 0));
  const t = gdpOf(target);
  return sum(game.world.sanctions.filter((s) => s.endTurn === null && s.target === target).map((s) => gdpOf(s.by) / (gdpOf(s.by) + 4 * t)));
}

function updateCountries(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  const energy = commodityChange(prev, ctx.next, "energy");
  const health = healthSeverity(prev);
  for (const id of foreignIds(prev)) {
    const cfg = countryConfig(ctx.config, id);
    const before = must(prev.world.countries, id);
    const e = must(ctx.next.world.countries, id).economy;
    const gStar = cfg.potentialGrowth;
    // Effects enter the persistent part scaled by (1 − φ), so each parameter is its long-run effect.
    const effects = ctx.next.world.cycle + W.energyIncome * cfg.energyBalance * energy + (W.stabilityGrowth * (before.stability - 60)) / 40 -
      W.sanctionDrag * sanctionWeight(prev, id) - W.conflictDrag * atWar(prev, id) - W.healthDrag * health;
    const g = gStar + W.growthPersistence * (before.economy.growth - gStar) + (1 - W.growthPersistence) * effects +
      ctx.rng("world", "growth", id).normal(0, W.countryShockSd);
    e.growth = clamp(g, -15, 15);
    e.inflation = clamp(
      before.economy.inflation + W.inflationAnchoring * (cfg.inflationTarget - before.economy.inflation) + W.inflationGap * (e.growth - gStar) / 4 +
        W.energyInflation * energy + ctx.rng("world", "inflation", id).normal(0, 0.3),
      -5, 60,
    );
    e.unemployment = clamp(before.economy.unemployment - (W.okun * (e.growth - gStar)) / 4 + W.unemploymentReversion * (cfg.naturalUnemployment - before.economy.unemployment), 1, 40);
    e.gdp = before.economy.gdp * (1 + e.growth / 400) * (1 + before.economy.inflation / 400);
  }
}

/** Long-run access of Veridian goods to a partner, and of the partner's goods to Veridia. */
export function accessTargets(game: GameState, config: TurnContext["config"], id: string): { exportAccess: number; importAccess: number } {
  const c = game.world.countries[id];
  if (!c) return { exportAccess: 1, importAccess: 1 };
  const bloc = inTradeBloc(game, config, VERIDIA, id);
  const deal = agreementBetween(game, VERIDIA, id, "trade");
  const preference = bloc ? 1 : (deal?.terms.tariffCut ?? 0);
  const sanctions = sanctionsBetween(game, VERIDIA, id) > 0 ? 1 - W.sanctionCut : 1;
  const extras = (1 + (deal ? W.agreementAccess : 0) + (bloc ? W.blocAccess : 0)) * (1 - W.conflictAccess * atWar(game, id));
  const exportAccess = Math.exp(-W.tariffAccess * c.tariff * (1 - preference)) / Math.exp(-W.tariffAccess * countryConfig(config, id).tariff) * sanctions * extras;
  // Veridia's own tariff preference makes the partner's goods cheaper at home.
  const importAccess = sanctions * extras * Math.exp(W.tariffAccess * game.federal.budget.taxRates.customs * preference);
  return { exportAccess, importAccess };
}

function updateTrade(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  const next = ctx.next;
  const world = next.world;
  world.restGrowth = D.worldTrend + D.worldPersistence * (prev.world.restGrowth - D.worldTrend) + world.cycle * (1 - D.worldPersistence) +
    ctx.rng("world", "rest").normal(0, D.worldShockSd * 0.6);
  const exportGrowth: Record<string, number> = { rest: world.restGrowth };
  const importGrowth: Record<string, number> = { rest: 0 };
  for (const id of foreignIds(prev)) {
    const link = must(world.trade, id);
    const before = must(prev.world.trade, id);
    const target = accessTargets(prev, ctx.config, id);
    link.exportAccess = before.exportAccess + W.accessAdjustment * (target.exportAccess - before.exportAccess);
    link.importAccess = before.importAccess + W.accessAdjustment * (target.importAccess - before.importAccess);
    const demand = D.worldTrend + W.importDemandElasticity * (must(next.world.countries, id).economy.growth - countryConfig(ctx.config, id).potentialGrowth);
    exportGrowth[id] = demand + 400 * Math.log(link.exportAccess / before.exportAccess);
    importGrowth[id] = 400 * Math.log(link.importAccess / before.importAccess);
  }
  next.economy.worldGrowth = sum(Object.keys(exportGrowth).sort().map((id) => must(prev.world.trade, id).exportWeight * must(exportGrowth, id)));
  const reweigh = (key: "exportWeight" | "importWeight", growth: Record<string, number>) => {
    const raw = Object.fromEntries(Object.keys(growth).sort().map((id) => [id, must(prev.world.trade, id)[key] * Math.max(0.01, 1 + must(growth, id) / 400)]));
    const total = sum(Object.values(raw));
    for (const id of Object.keys(raw)) must(world.trade, id)[key] = must(raw, id) / total;
  };
  reweigh("exportWeight", exportGrowth);
  reweigh("importWeight", importGrowth);
}

/** This quarter's global crash, pp off the cycle (0 in almost every quarter). */
function globalCrash(ctx: TurnContext): number {
  const rng = ctx.rng("world", "crash");
  if (rng.next() >= W.crashChance) return 0;
  const [lo, hi] = W.crashShock;
  return lo + (hi - lo) * rng.next();
}

/** Phase step: global cycle, commodity prices, foreign economies, Veridia's trade links. */
export function updateWorldEconomy(ctx: TurnContext): void {
  ctx.next.world.cycle = W.cyclePersistence * ctx.prev.world.cycle + ctx.rng("world", "cycle").normal(0, W.cycleShockSd) - globalCrash(ctx);
  updateCommodities(ctx);
  updateCountries(ctx);
  updateTrade(ctx);
}

// --- Effects on Veridia --------------------------------------------------------------------

export interface WorldImpulse {
  targets: Record<PolicyTarget, number>;
  sectors: Record<SectorId, number>;
}

/**
 * World prices' effect on Veridia's demand and sectors this quarter (same in every state).
 * Financial contagion: a global bust deeper than contagionFloor (well beyond an ordinary cycle) also hits
 * domestic investment and consumption, by contagion× its depth past the floor (annual pp of growth).
 */
export function worldImpulse(prev: GameState, next: GameState): WorldImpulse {
  const energy = commodityChange(prev, next, "energy");
  const food = commodityChange(prev, next, "food");
  const targets = Object.fromEntries(POLICY_TARGETS.map((k) => [k, 0])) as Record<PolicyTarget, number>;
  const sectors = Object.fromEntries(SECTORS.map((k) => [k, 0])) as Record<SectorId, number>;
  const panic = Math.max(0, -W.contagionFloor - next.world.cycle);
  targets.consumption = -0.03 * energy - W.contagionConsumption * panic;
  targets.investment = -W.contagionInvestment * panic;
  sectors.energy = W.energySector * energy;
  sectors.agriculture = W.agricultureSector * food;
  return { targets, sectors };
}

/** Growth of Veridian imports from changes in market access this quarter, annual %. */
export function importAccessGrowth(prev: GameState, next: GameState): number {
  let out = 0;
  for (const id of Object.keys(next.world.trade).sort()) {
    const before = prev.world.trade[id];
    if (before) out += before.importWeight * 400 * Math.log(must(next.world.trade, id).importAccess / before.importAccess);
  }
  return out;
}

/** Inflation pp from world prices and dearer imports this quarter. */
export function worldInflation(prev: GameState, next: GameState): number {
  let lost = 0;
  for (const id of Object.keys(next.world.trade).sort()) {
    const before = prev.world.trade[id];
    const after = must(next.world.trade, id);
    if (before) lost += before.importWeight * (before.importAccess - after.importAccess);
  }
  return W.energyIntensity * commodityChange(prev, next, "energy") + W.foodIntensity * commodityChange(prev, next, "food") + W.importCost * lost;
}
