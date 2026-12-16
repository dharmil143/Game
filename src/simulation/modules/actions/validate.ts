/**
 * Action validation. Every party's actions, the player's included, pass through
 * `validateActions` against the previous-quarter snapshot.
 *
 * Actions are considered in a canonical order (party id, then submission order
 * within the party), so the outcome never depends on who submitted first.
 */
import { PARAMS } from "../../config/parameters.js";
import { canActOn } from "../../config/powers.js";
import { must } from "../../core/math.js";
import { FEDERAL, type Action, type ActionOutcome, type GameState, type PartyId } from "../../model/types.js";
import { contestsState, governmentOf } from "../../selectors.js";
import { ActionSchema } from "./schema.js";

interface PartyBudget {
  count: number;
  cash: number;
  used: Set<string>;
}

type Check = string | null;

function leadsGovernment(game: GameState, partyId: PartyId, jurisdictionId: string): Check {
  if (jurisdictionId !== FEDERAL && !game.states[jurisdictionId]) return `unknown jurisdiction ${jurisdictionId}`;
  const gov = governmentOf(game, jurisdictionId);
  if (gov?.leadPartyId !== partyId) return `only the party leading the ${jurisdictionId} government can do this`;
  return null;
}

function checkBudgetRatios(game: GameState, a: Extract<Action, { type: "adjustBudget" }>): Check {
  if (a.spendingChange === 0 && a.taxChange === 0) return "budget change is empty";
  const { minRatio, maxRatio } = PARAMS.actions;
  const [spending, revenue] =
    a.jurisdictionId === FEDERAL
      ? [game.federal.budget.spendingRatio, game.federal.budget.taxRatio]
      : [must(game.states, a.jurisdictionId).budget.spendingRatio, must(game.states, a.jurisdictionId).budget.revenueRatio];
  const inRange = (r: number) => r >= minRatio && r <= maxRatio;
  if (!inRange(spending + a.spendingChange / 100) || !inRange(revenue + a.taxChange / 100)) {
    return `budget ratios must stay between ${minRatio * 100}% and ${maxRatio * 100}% of GDP`;
  }
  return null;
}

function checkAction(game: GameState, a: Action, budget: PartyBudget): Check {
  const party = game.parties[a.partyId];
  if (!party) return `unknown party ${a.partyId}`;
  if (budget.count >= PARAMS.actions.maxActionsPerParty) {
    return `a party may take at most ${PARAMS.actions.maxActionsPerParty} actions per quarter`;
  }
  switch (a.type) {
    case "setPriority": {
      const key = `priority:${a.jurisdictionId}`;
      if (budget.used.has(key)) return "priority already set this quarter";
      const lead = leadsGovernment(game, a.partyId, a.jurisdictionId);
      if (lead) return lead;
      const level = a.jurisdictionId === FEDERAL ? "federal" : "state";
      if (!canActOn(level, a.area)) return `${a.area} is not a ${level} power`;
      budget.used.add(key);
      return null;
    }
    case "adjustBudget": {
      const key = `budget:${a.jurisdictionId}`;
      if (budget.used.has(key)) return "budget already adjusted this quarter";
      const problem = leadsGovernment(game, a.partyId, a.jurisdictionId) ?? checkBudgetRatios(game, a);
      if (problem) return problem;
      budget.used.add(key);
      return null;
    }
    case "campaign": {
      if (!game.states[a.stateId]) return `unknown state ${a.stateId}`;
      if (!contestsState(party, a.stateId)) return `${party.shortName} does not contest ${a.stateId}`;
      if (a.amount > budget.cash) return `insufficient funds (available $${Math.floor(budget.cash)})`;
      budget.cash -= a.amount;
      return null;
    }
    case "fundraise": {
      if (budget.used.has("fundraise")) return "already fundraised this quarter";
      budget.used.add("fundraise");
      return null;
    }
  }
}

/** Canonical order: by party id; within a party, submission order. */
export function canonicalOrder(actions: readonly Action[]): Action[] {
  return actions
    .map((action, index) => ({ action, index }))
    .sort((x, y) => (x.action.partyId < y.action.partyId ? -1 : x.action.partyId > y.action.partyId ? 1 : x.index - y.index))
    .map((x) => x.action);
}

export function validateActions(game: GameState, submitted: readonly unknown[]): ActionOutcome[] {
  const budgets = new Map<PartyId, PartyBudget>();
  const parsed: ActionOutcome[] = [];
  const valid: Action[] = [];
  for (const raw of submitted) {
    const result = ActionSchema.safeParse(raw);
    if (result.success) valid.push(result.data);
    else parsed.push({ status: "rejected", action: raw as Action, reason: `invalid action: ${result.error.issues[0]?.message ?? "malformed"}` });
  }

  for (const action of canonicalOrder(valid)) {
    let budget = budgets.get(action.partyId);
    if (!budget) {
      budget = { count: 0, cash: game.parties[action.partyId]?.cash ?? 0, used: new Set() };
      budgets.set(action.partyId, budget);
    }
    const problem = checkAction(game, action, budget);
    if (problem) {
      parsed.push({ status: "rejected", action, reason: problem });
    } else {
      budget.count += 1;
      parsed.push({ status: "applied", action });
    }
  }
  return parsed;
}

/** A player may only submit actions on behalf of their own party. */
export function checkPlayerOwnership(game: GameState, actions: readonly Action[]): { own: Action[]; rejected: ActionOutcome[] } {
  const own: Action[] = [];
  const rejected: ActionOutcome[] = [];
  for (const a of actions) {
    if (a.partyId === game.playerPartyId) own.push(a);
    else rejected.push({ status: "rejected", action: a, reason: "you can only act for your own party" });
  }
  return { own, rejected };
}
