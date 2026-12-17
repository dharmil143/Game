/**
 * Quarterly budgets, after GDP is updated. Each government's accounts come from
 * fiscal.ts (outlays budgeted on last quarter's snapshot, revenue on this
 * quarter's economy); debt accumulates the deficits. The average rate paid on
 * federal debt drifts towards the market rate (faster when markets are nervous); states pay a premium over it.
 * Bond markets then judge the quarter (markets.ts).
 * Equalisation transfers and targeted grants (emergency assistance, programme
 * grants) are paid by the federation and received by the states, each recorded once.
 */
import { PARAMS } from "../../config/parameters.js";
import { must, sum } from "../../core/math.js";
import { targetedGrants } from "../federal-state/grants.js";
import { nationalGdp, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { transferShares } from "../federal-state/transfers.js";
import { federalAccounts, stateAccounts } from "./fiscal.js";
import { stateInterestRate } from "./update.js";
import { federalMarketRate, rolloverRate, updateMarkets } from "./markets.js";

export function updatePublicFinances(ctx: TurnContext): void {
  const { prev, next } = ctx;
  const fed = next.federal.budget;
  const confidence = prev.economy.marketConfidence;
  fed.effectiveInterestRate +=
    rolloverRate(confidence) * (federalMarketRate(next.economy.policyRate, fed.debt / nationalGdp(next), confidence) - fed.effectiveInterestRate);

  fed.accounts = federalAccounts(prev, next);
  fed.debt += fed.accounts.deficit;

  const shares = transferShares(statesOf(next));
  const rate = stateInterestRate(fed.effectiveInterestRate);
  // Targeted grants go to the states they were made for; equalisation is shared out.
  const grants = targetedGrants(next);
  const equalisation = fed.accounts.transfers - sum(Object.values(grants)) / 4;
  for (const state of statesOf(next)) {
    const transfer = equalisation * must(shares, state.id) + (grants[state.id] ?? 0) / 4;
    const accounts = stateAccounts(prev, next, state.id, transfer, rate);
    state.budget.accounts = accounts;
    state.budget.debt += accounts.deficit;
  }
  updateMarkets(ctx);
}
