/**
 * How each demographic group reacts to the quarter's economy, budget decisions
 * and public services, in approval points (before weighting by population).
 *
 *   response_g = S_g × economic_g + services_g
 *   economic_g = w_growth·a_g·(g − g*) − w_jobs·a_u·Δu − w_prices·a_π·max(0, π − tol)
 *              − w_taxes·a_t·Δ(household taxes, pp of GDP)
 *              − w_business·(a_c·Δ(corporate tax, pp) − a_i·(investment growth − g*))
 *              + w_welfare·a_w·Δ(income support, pp) − w_welfare·a_q·Δ(inequality index)
 *              + Σ_k w_sector,k·a_k·(g_k − g)
 *   services_g = a_s·Σ_d w_service,d·Δ(satisfaction with d)
 * S_g is the group's economic sensitivity; the w are its concern weights
 * (config: workers weigh jobs, retirees prices, health and pensions,
 * business owners taxes and investment, farmers agriculture, students
 * education and housing).
 *
 * Voters attribute tax decisions to the level that made them: federal approval
 * reacts to federal taxes, state approval to state taxes. Both react to the
 * economy and to services, which both levels fund.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { must, sum } from "../../core/math.js";
import { SECTORS, SERVICES, type GameState, type SectorId, type ServiceId, type StateId } from "../../model/types.js";
import { fiscalChange } from "../economy/fiscal.js";
import { getScenario } from "../../config/index.js";
import { inequalityIndex } from "../demographics/inequality.js";

const O = PARAMS.opinion;

/** What a population experienced over a quarter. Tax and welfare changes are pp of GDP. */
export interface Conditions {
  growth: number;
  unemploymentChange: number;
  inflation: number;
  householdTax: number;
  corporateTax: number;
  welfare: number;
  /** Real investment growth minus trend growth, annual pp. */
  investmentGap: number;
  satisfactionChange: Record<ServiceId, number>;
  /** Sector growth minus state growth, annual pp. */
  sectorGap: Record<SectorId, number>;
  /** Change in the national inequality index (demographics/inequality.ts). */
  inequalityChange: number;
}

export function groupResponse(group: DemographicGroup, c: Conditions): number {
  const w = group.concerns;
  const economic =
    w.growth * O.growthEffect * (c.growth - PARAMS.economy.trendGrowth) -
    w.jobs * O.unemploymentEffect * c.unemploymentChange -
    w.prices * O.inflationEffect * Math.max(0, c.inflation - O.inflationTolerance) -
    w.taxes * O.taxEffect * c.householdTax -
    w.business * (O.corporateTaxEffect * c.corporateTax - O.investmentEffect * c.investmentGap) +
    w.welfare * O.welfareEffect * c.welfare -
    w.welfare * O.inequalityEffect * c.inequalityChange +
    sum(SECTORS.map((k) => (w.sectors[k] ?? 0) * O.sectorEffect * c.sectorGap[k]));
  const services = O.serviceEffect * sum(SERVICES.map((d) => (w.services[d] ?? 0) * c.satisfactionChange[d]));
  return group.economicSensitivity * economic + services;
}

/** Conditions in one state over the quarter; `level` decides which taxes voters attribute. */
export function stateConditions(prev: GameState, next: GameState, stateId: StateId, level: "federal" | "state", inequalityChange = 0): Conditions {
  const before = must(prev.states, stateId, "state");
  const after = must(next.states, stateId, "state");
  const fiscal = fiscalChange(prev, next, stateId);
  const P = 1 + prev.economy.inflation / 400;
  const investment = after.economy.demand.investment * after.economy.gdp;
  const investmentGrowth = ((investment / P / (before.economy.demand.investment * before.economy.gdp)) - 1) * 400;
  const satisfactionChange = {} as Record<ServiceId, number>;
  for (const d of SERVICES) satisfactionChange[d] = after.services[d].satisfaction - before.services[d].satisfaction;
  const sectorGap = {} as Record<SectorId, number>;
  for (const k of SECTORS) sectorGap[k] = after.economy.sectors[k].growth - after.economy.realGrowth;
  return {
    growth: after.economy.realGrowth,
    unemploymentChange: after.economy.unemployment - before.economy.unemployment,
    inflation: next.economy.inflation,
    householdTax: 100 * (level === "federal" ? fiscal.householdFederal : fiscal.householdState),
    corporateTax: level === "federal" ? 100 * fiscal.corporate : 0,
    welfare: level === "federal" ? 100 * fiscal.welfare : 0,
    investmentGap: investmentGrowth - PARAMS.economy.trendGrowth,
    satisfactionChange,
    sectorGap,
    inequalityChange,
  };
}

/** Each group's population-weighted reaction in a state, approval points. */
export function stateGroupResponses(
  prev: GameState,
  next: GameState,
  stateId: StateId,
  groups: readonly DemographicGroup[],
  level: "federal" | "state",
): Record<string, number> {
  const config = getScenario(prev.scenarioId);
  const c = stateConditions(prev, next, stateId, level, inequalityIndex(next, config) - inequalityIndex(prev, config));
  const demographics = must(prev.states, stateId, "state").demographics;
  const out: Record<string, number> = {};
  for (const g of groups) out[g.id] = (demographics[g.id] ?? 0) * groupResponse(g, c);
  return out;
}
