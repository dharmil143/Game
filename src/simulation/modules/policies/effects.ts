/**
 * Effects of enacted legislation. Nothing happens when a bill passes; effects
 * begin at its implementation quarter:
 * - spending and revenue changes adjust the budget ratios once (the economy
 *   then responds through the usual fiscal impulse);
 * - indicator gains and growth effects apply every quarter for
 *   `durationQuarters`, in every state the legislating jurisdiction governs.
 */
import { clamp, must } from "../../core/math.js";
import { FEDERAL, type EnactedPolicy } from "../../model/types.js";
import { statesIn } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

function applyFiscal(ctx: TurnContext, p: EnactedPolicy): void {
  const { spendingChange, revenueChange } = p.effects;
  if (p.jurisdictionId === FEDERAL) {
    ctx.next.federal.budget.spendingRatio += spendingChange / 100;
    ctx.next.federal.budget.taxRatio += revenueChange / 100;
  } else {
    const b = must(ctx.next.states, p.jurisdictionId).budget;
    b.spendingRatio += spendingChange / 100;
    b.revenueRatio += revenueChange / 100;
  }
}

export function applyPolicyEffects(ctx: TurnContext): void {
  for (const p of ctx.next.policies) {
    if (ctx.turn === p.startTurn) applyFiscal(ctx, p);
    const running = ctx.turn >= p.startTurn && ctx.turn < p.startTurn + p.effects.durationQuarters;
    if (!running) continue;
    for (const state of statesIn(ctx.next, p.jurisdictionId)) {
      if (p.effects.indicator) {
        const key = p.effects.indicator;
        state.indicators[key] = clamp(state.indicators[key] + p.effects.indicatorGain, 0, 100);
      }
      ctx.effects.growthBonus[state.id] = (ctx.effects.growthBonus[state.id] ?? 0) + p.effects.growthEffect;
    }
  }
}
