/**
 * The statute book: which acts can be repealed, and the rules for the annual
 * budget package. Shared by the validator, the NPCs and the CLI.
 *
 * - Any party with seats may move a repeal of an act that stands in its
 *   jurisdiction (not an appropriation), once no repeal of it is pending.
 *   Junior partners act through the government, as with other bills.
 * - The lead party of an active government sets the package of the budget
 *   introduced this quarter (the fourth quarter of the year), within the same
 *   ratio limits as any budget change.
 */
import { BUDGET_TEMPLATE_ID, REPEAL_TEMPLATE_ID } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { canFund, departmentsFor } from "../../config/powers.js";
import type { BudgetPackage, EnactedPolicy, GameState, JurisdictionId, PartyId } from "../../model/types.js";
import { governmentOf, legislatureOf, levelOf } from "../../selectors.js";
import { budgetOf, revenueRatio, totalSpendingRatio } from "../economy/fiscal.js";
import { isLive } from "../policies/effects.js";

/** Whether the appropriation bill is introduced in the coming quarter (when actions take effect). */
export function budgetQuarterNext(game: GameState): boolean {
  return (game.turn + 1) % 4 === 3;
}

/** Acts that stand in a jurisdiction next quarter and could be repealed, oldest first. */
export function repealableActs(game: GameState, j: JurisdictionId): EnactedPolicy[] {
  return game.policies.filter((p) =>
    p.jurisdictionId === j && p.endTurn === null && isLive(p, game.turn + 1) &&
    game.bills[p.billId] !== undefined && game.bills[p.billId]?.templateId !== BUDGET_TEMPLATE_ID &&
    !Object.values(game.bills).some((b) => b.status === "introduced" && b.templateId === REPEAL_TEMPLATE_ID && b.repeals === p.billId));
}

export function repealProblem(game: GameState, partyId: PartyId, j: JurisdictionId, policyId: string): string | null {
  if (j !== "federal" && !game.states[j]) return `unknown jurisdiction ${j}`;
  if ((legislatureOf(game, j).seats[partyId] ?? 0) === 0) return `${partyId} has no seats in the ${j} legislature`;
  const gov = governmentOf(game, j);
  if (gov?.partyIds.includes(partyId) && gov.leadPartyId !== partyId) return "junior partners legislate through the government, not on their own";
  if (gov?.leadPartyId === partyId && gov.status !== "active") return "a caretaker government cannot introduce bills";
  const act = game.policies.find((p) => p.billId === policyId);
  if (!act || act.jurisdictionId !== j) return `no act ${policyId} in ${j}`;
  if (game.bills[act.billId]?.templateId === BUDGET_TEMPLATE_ID) return "an appropriation cannot be repealed: change the budget instead";
  if (act.endTurn !== null || !isLive(act, game.turn + 1)) return "this act no longer stands";
  return repealableActs(game, j).some((p) => p.billId === policyId) ? null : "a repeal of this act is already before parliament";
}

export function packageProblem(game: GameState, partyId: PartyId, j: JurisdictionId, pkg: BudgetPackage): string | null {
  const gov = governmentOf(game, j);
  if (gov?.leadPartyId !== partyId) return `only the party leading the ${j} government can set its budget`;
  if (gov.status !== "active") return `the ${j} government is only a caretaker`;
  if (!budgetQuarterNext(game)) return "the budget is presented in the fourth quarter of the year";
  if (pkg.spendingChange === 0 && pkg.taxChange === 0) return "the package is empty: a neutral budget needs no package";
  const level = levelOf(j);
  if (pkg.focus && !canFund(level, pkg.focus)) return `${pkg.focus} is not a ${level} responsibility`;
  if (pkg.focus && !departmentsFor(level).includes(pkg.focus)) return `${pkg.focus} is not a ${level} department`;
  const budget = budgetOf(game, j);
  // 1e-9 of slack: a change that lands exactly on a bound is accepted (actions/validate.ts, Bounds).
  if (pkg.focus && (budget.spending[pkg.focus] ?? 0) + pkg.spendingChange / 100 < -1e-11) return `${pkg.focus} spending cannot go below zero`;
  const { minRatio, maxRatio } = PARAMS.actions;
  const inRange = (r: number) => r >= minRatio - 1e-11 && r <= maxRatio + 1e-11;
  if (!inRange(totalSpendingRatio(budget) + pkg.spendingChange / 100) || !inRange(revenueRatio(game, j) + pkg.taxChange / 100)) {
    return `budget ratios must stay between ${minRatio * 100}% and ${maxRatio * 100}% of GDP`;
  }
  return null;
}
