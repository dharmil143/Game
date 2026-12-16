/**
 * Implementation capacity: how well an administration can carry out a new act.
 * Fixed when the act is enacted, from the conditions then:
 *
 *   capacity = clamp(base + competence·(c/100 − ½)
 *                    − load·max(0, reforms underway − freeLoad)
 *                    + admin·(administration share of spending / opening share − 1), min, 1)
 *
 * - c: competence of the minister responsible for the bill;
 * - reforms underway: the jurisdiction's acts still in preparation or phasing in;
 * - administration share: the administration department's share of the
 *   jurisdiction's programme spending, against the scenario's opening share
 *   (an administration reform that cuts staff saves money but costs capacity).
 *
 * The act then delivers `capacity` of its intended benefits (`EnactedPolicy.delivery`)
 * and phases in over ramp × (1 + delay·(1 − capacity)) quarters. Its budget changes
 * are made in full: a poorly run reform costs as much and achieves less.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, sum } from "../../core/math.js";
import { FEDERAL, type GameState, type JurisdictionId, type PoliticianId } from "../../model/types.js";
import { BUDGET_TEMPLATE_ID } from "../../config/bills.js";
import { budgetOf, totalSpendingRatio } from "../economy/fiscal.js";
import { policyStage } from "./effects.js";

const I = PARAMS.implementation;

/** Acts of a jurisdiction still being prepared or phased in (appropriations excluded). */
export function reformsUnderway(game: GameState, j: JurisdictionId, turn: number): number {
  return game.policies.filter((p) => {
    if (p.jurisdictionId !== j || game.bills[p.billId]?.templateId === BUDGET_TEMPLATE_ID) return false;
    const stage = policyStage(p, turn);
    return stage === "preparation" || stage === "phasingIn";
  }).length;
}

/** The administration department's share of programme spending at the start of the scenario. */
function openingAdminShare(config: ScenarioConfig, j: JurisdictionId): number {
  const mix: Readonly<Record<string, number | undefined>> = j === FEDERAL ? config.country.federalBudget.spending : config.country.stateBudget.spendingMix;
  const total = sum(Object.values(mix).map((v) => v ?? 0));
  return total > 0 ? (mix.administration ?? 0) / total : 0;
}

export interface Capacity {
  capacity: number;
  competence: number;
  underway: number;
  adminRatio: number;
}

/** Implementation capacity for an act enacted in `j` now, with `ministerId` responsible. */
export function implementationCapacity(game: GameState, config: ScenarioConfig, j: JurisdictionId, ministerId: PoliticianId | null, turn: number): Capacity {
  const competence = (ministerId ? game.politicians[ministerId]?.competence : undefined) ?? 50;
  const underway = reformsUnderway(game, j, turn);
  const budget = budgetOf(game, j);
  const total = totalSpendingRatio(budget);
  const opening = openingAdminShare(config, j);
  const adminRatio = total > 0 && opening > 0 ? (budget.spending.administration ?? 0) / total / opening : 1;
  const capacity = clamp(
    I.base + I.competence * (competence / 100 - 0.5) - I.load * Math.max(0, underway - I.freeLoad) + I.admin * (adminRatio - 1),
    I.min,
    1,
  );
  return { capacity, competence, underway, adminRatio };
}

/** Phase-in of an act run at this capacity. */
export function stretchedRamp(ramp: number, capacity: number): number {
  return ramp <= 0 ? ramp : Math.round(ramp * (1 + I.delay * (1 - capacity)));
}
