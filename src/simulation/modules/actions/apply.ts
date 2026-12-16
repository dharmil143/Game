import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import { FEDERAL, type Action } from "../../model/types.js";
import { governmentOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

/** Fundraising yield for a party with the given membership. */
export function fundraisingYield(members: number): number {
  return PARAMS.parties.fundraiseBase + PARAMS.parties.fundraisePerMember * members;
}

/**
 * Apply validated actions to `next`. Effects are computed from the previous
 * snapshot and are additive, so the order of application does not matter.
 */
export function applyAction(ctx: TurnContext, action: Action): void {
  const { next, prev } = ctx;
  switch (action.type) {
    case "setPriority": {
      const gov = governmentOf(next, action.jurisdictionId);
      if (gov) gov.priority = action.area;
      return;
    }
    case "adjustBudget": {
      if (action.jurisdictionId === FEDERAL) {
        next.federal.budget.spendingRatio += action.spendingChange / 100;
        next.federal.budget.taxRatio += action.taxChange / 100;
      } else {
        const b = must(next.states, action.jurisdictionId).budget;
        b.spendingRatio += action.spendingChange / 100;
        b.revenueRatio += action.taxChange / 100;
      }
      return;
    }
    case "campaign": {
      must(next.parties, action.partyId).cash -= action.amount;
      const byParty = (ctx.effects.campaignSpend[action.stateId] ??= {});
      byParty[action.partyId] = (byParty[action.partyId] ?? 0) + action.amount;
      return;
    }
    case "fundraise": {
      must(next.parties, action.partyId).cash += fundraisingYield(must(prev.parties, action.partyId).members);
      return;
    }
  }
}
