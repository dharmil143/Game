/**
 * Bond markets: how much lenders trust the federation, and what that costs.
 *
 * Confidence (0..100, `NationalEconomy.marketConfidence`) follows the fundamentals
 * and the quarter's political shocks:
 *   target = base − debt·max(0, debt − debtFree)·100 − deficit·max(0, primary deficit − deficitFree)·100
 *            − inflation·max(0, π − inflationFree) − recession·max(0, −growth) − caretaker [no active government]
 *            + min(consolidationCap, consolidation·max(0, primary deficit a year ago − now)·100)   (a credible plan)
 * Markets judge the primary deficit (before interest): what the government controls. A government
 * that cuts it wins confidence back, which lowers the premium and the interest bill.
 *   c'     = c + adjustment·(target − c) − Σ political shocks + ε
 *   shocks: a government defeated on confidence, a budget voted down, a snap election called.
 * Spread over the policy rate (pp):
 *   premium = riskPremiumPer10pp·max(0, debt − 0.6)·10              (the old, linear premium)
 *           + panic·max(0, (calm − c)/calm)²                         (fear: small at first, then steep)
 * The panic part also lifts the real rate private borrowers pay (× spreadPassThrough,
 * economy/update.ts), and when confidence is low more debt rolls over at the market rate
 * (debtRateAdjustment + rollover·max(0, (50 − c)/50), economy/finances.ts).
 * The credit rating follows confidence across fixed floors, moving only once confidence is
 * ratingMargin past a floor (`nextRating`); a change of rating is an event. A collapse of
 * confidence triggers a sovereign debt crisis (config/events.ts, metric "marketStress").
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp } from "../../core/math.js";
import { FEDERAL, type GameState } from "../../model/types.js";
import { federalDebtToGdp, governmentOf, nationalGdp } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const M = PARAMS.markets;

export const CREDIT_RATINGS = ["AAA", "AA", "A", "BBB", "BB", "B", "CCC"] as const;
export type CreditRating = (typeof CREDIT_RATINGS)[number];

/** The rating a confidence level earns, ignoring the margin (the opening rating). */
export function creditRating(confidence: number): CreditRating {
  const i = M.ratingFloors.findIndex((floor) => confidence >= floor);
  return CREDIT_RATINGS[i === -1 ? CREDIT_RATINGS.length - 1 : i]!;
}

/** The agencies' next rating: down a notch while confidence is ratingMargin below the floor, up while it is that far above the next one. */
export function nextRating(current: string, confidence: number): CreditRating {
  let i = Math.max(0, CREDIT_RATINGS.indexOf(current as CreditRating));
  const floors = M.ratingFloors;
  while (i < CREDIT_RATINGS.length - 1 && confidence < floors[i]! - M.ratingMargin) i++;
  while (i > 0 && confidence >= floors[i - 1]! + M.ratingMargin) i--;
  return CREDIT_RATINGS[i]!;
}

/** Spread from fear alone, pp: nothing while markets are calm, steep as confidence collapses. */
export function panicPremium(confidence: number): number {
  return M.panic * Math.max(0, (M.calm - confidence) / M.calm) ** 2;
}

/** Market rate on new federal debt: policy rate + the debt premium + the panic premium. */
export function federalMarketRate(policyRate: number, debtToGdp: number, confidence: number): number {
  return policyRate + Math.max(0, debtToGdp - 0.6) * 10 * PARAMS.economy.riskPremiumPer10pp + panicPremium(confidence);
}

/** Share of the debt that reprices towards the market rate each quarter. */
export function rolloverRate(confidence: number): number {
  return PARAMS.economy.debtRateAdjustment + M.rollover * Math.max(0, (50 - confidence) / 50);
}

/** Federal deficit before interest, annualised, fraction of GDP. */
export function primaryDeficitToGdp(game: GameState): number {
  const a = game.federal.budget.accounts;
  return ((a.deficit - a.interest) * 4) / nationalGdp(game);
}

/** Mean national growth over the last two quarters, from the record (current quarter included). */
function recentGrowth(game: GameState): number {
  const past = game.history[game.history.length - 1]?.indicators.realGrowth ?? game.economy.realGrowth;
  return (game.economy.realGrowth + past) / 2;
}

/** Where confidence is heading on the fundamentals, with the parts that make it up (for the CLI). */
export function confidenceTarget(game: GameState): { target: number; debt: number; deficit: number; inflation: number; recession: number; caretaker: number; consolidation: number } {
  const debt = M.debtWeight * Math.max(0, federalDebtToGdp(game) - M.debtFree) * 100;
  const primary = primaryDeficitToGdp(game);
  const deficit = M.deficitWeight * Math.max(0, primary - M.deficitFree) * 100;
  const inflation = M.inflationWeight * Math.max(0, game.economy.inflation - M.inflationFree);
  const recession = M.recessionWeight * Math.max(0, -recentGrowth(game));
  const caretaker = governmentOf(game, FEDERAL)?.status === "active" ? 0 : M.caretaker;
  const yearAgo = game.history[game.history.length - 4]?.indicators.primaryDeficitToGdp ?? primary;
  const consolidation = Math.min(M.consolidationCap, M.consolidationWeight * Math.max(0, yearAgo - primary) * 100);
  return { target: clamp(M.base - debt - deficit - inflation - recession - caretaker + consolidation, 0, 100), debt, deficit, inflation, recession, caretaker, consolidation };
}

/** Confidence lost to this quarter's political shocks. */
function politicalShock(ctx: TurnContext): number {
  let shock = 0;
  for (const e of ctx.events) {
    if (e.kind === "governmentFell" && e.jurisdictionId === FEDERAL && e.reason === "noConfidence") shock += M.governmentFell;
    if (e.kind === "snapElectionCalled" && e.jurisdictionId === FEDERAL) shock += M.snapElection;
    if (e.kind === "billVote" && !e.result.passed) {
      const bill = ctx.next.bills[e.billId];
      if (bill?.kind === "budget" && bill.jurisdictionId === FEDERAL) shock += M.budgetDefeated;
    }
  }
  return shock;
}

/** Markets react to the quarter (after the public finances): confidence moves, and a change of rating is announced. */
export function updateMarkets(ctx: TurnContext): void {
  const economy = ctx.next.economy;
  const before = ctx.prev.economy.marketConfidence;
  const { target } = confidenceTarget(ctx.next);
  economy.marketConfidence = clamp(
    before + M.adjustment * (target - before) - politicalShock(ctx) + ctx.rng("markets").normal(0, M.noiseSd),
    0, 100,
  );
  const was = ctx.prev.economy.creditRating;
  const now = nextRating(was, economy.marketConfidence);
  economy.creditRating = now;
  if (was !== now) {
    const up = CREDIT_RATINGS.indexOf(now) < CREDIT_RATINGS.indexOf(was as CreditRating);
    ctx.events.push({
      kind: "creditRating", turn: ctx.turn, from: was, to: now, confidence: economy.marketConfidence,
      detail: `Rating agencies ${up ? "upgraded" : "downgraded"} Veridia from ${was} to ${now}`,
    });
  }
}
