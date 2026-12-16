/**
 * Public-service indicators of each state (0..100). Per quarter:
 *   I' = I + spendingGain × (spending ratio − opening ratio, pp)
 *          + priorityGain       if the state government prioritises the area
 *          + priorityGain / 2   if the federal government prioritises it
 *          + reversion × (50 − I)
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp } from "../../core/math.js";
import type { PolicyArea, SocialIndicators } from "../../model/types.js";
import { statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

export const AREA_TO_INDICATOR: Partial<Record<PolicyArea, keyof SocialIndicators>> = {
  education: "education",
  healthcare: "health",
  regionalInfrastructure: "infrastructure",
  localTransport: "infrastructure",
  urbanPlanning: "infrastructure",
  infrastructureStandards: "infrastructure",
  statePolice: "safety",
  disasterManagement: "safety",
};

const INDICATORS: ReadonlyArray<keyof SocialIndicators> = ["education", "health", "infrastructure", "safety"];

export function updateIndicators(ctx: TurnContext): void {
  const P = PARAMS.indicators;
  const federalTarget = ctx.next.federal.government?.priority;
  const federalIndicator = federalTarget ? AREA_TO_INDICATOR[federalTarget] : undefined;

  for (const state of statesOf(ctx.next)) {
    const spendingGap = (state.budget.spendingRatio - state.budget.baselineSpendingRatio) * 100;
    const stateTarget = state.government?.priority;
    const stateIndicator = stateTarget ? AREA_TO_INDICATOR[stateTarget] : undefined;
    for (const key of INDICATORS) {
      const v = state.indicators[key];
      const gain =
        P.spendingGain * spendingGap +
        (stateIndicator === key ? P.priorityGain : 0) +
        (federalIndicator === key ? P.priorityGain / 2 : 0);
      state.indicators[key] = clamp(v + gain + P.reversion * (50 - v), 0, 100);
    }
  }
}
