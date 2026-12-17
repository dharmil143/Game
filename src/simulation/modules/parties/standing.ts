/**
 * Standing orders: the routine work a party repeats every quarter, set once and carried out until changed.
 *
 * Campaigning and question time were half of all actions, re-entered every quarter. They are now orders on
 * the party (`Party.standingOrders`, set with `setStandingOrders`, in force from the next quarter) that the
 * turn turns into ordinary `campaign` and `askQuestion` actions marked `standing`. Those go through the same
 * validation, spending and history as any other action and use no action slots. A party can still campaign
 * or ask a question by hand; a hand-made question in a legislature replaces the standing one there.
 *
 * Campaign plan, each quarter, for a party with plan (share s, reserve R, states S or all it contests):
 *   national:  target = the state with the highest urgency × √population × stake that still has campaign room,
 *              urgency = 1/(1 + quarters to the state election) + 1/(1 + quarters to the federal one) (if it
 *              contests federal elections), stake = 0.5 + min(support, 0.35);
 *              amount = ⌊min(s × cash, left − R, room left)⌋, cash as the quarter opens, `left` and `room left`
 *              after the party's own actions this quarter (validate.ts fundsLeft, the validator's own accounting).
 *   branches:  in each state whose election is at most `branchWindow` quarters away, a branch with at least
 *              twice `branchReserve` left spends ⌊min(branch cash left − branchReserve, room left)⌋ (campaigns draw
 *              on branch funds first).
 * The plan picks one target among every state (or the plan's states) the party contests now; a listed state it
 * no longer contests is skipped. The target is the most urgent state, with no random element: parties in a
 * similar position campaign in the same state, as voters would expect before an election.
 * Question time, in each legislature where the party sits in opposition (not supporting the government):
 *   ask on bestQuestionArea when its impact > questionThreshold = npcQuestionThreshold × lean(1 − aggression,
 *   questionSpread), the party's own temperament, as before. The rules are the same for every party.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { must, sortedKeys } from "../../core/math.js";
import type { Action, CampaignPlan, GameState, Party, PartyId, StandingOrders, StateId } from "../../model/types.js";
import { contestsState, governmentOf, jurisdictionIds, legislatureOf, partiesOf } from "../../selectors.js";
import { lean, temperamentOf } from "../npc/strategy.js";
import { bestQuestionArea } from "../parliament/opposition.js";
import { fundsLeft } from "../actions/validate.js";
import { campaignRoom } from "./finance.js";

const S = PARAMS.standing;

export function defaultStandingOrders(): StandingOrders {
  return { campaign: { share: S.defaultShare, reserve: S.defaultReserve, stateIds: null, branches: true }, questions: true };
}

/** Why a party may not adopt these orders, or null. */
export function standingOrdersProblem(game: GameState, partyId: PartyId, orders: StandingOrders): string | null {
  const party = game.parties[partyId];
  if (!party) return `unknown party ${partyId}`;
  const plan = orders.campaign;
  if (plan) {
    if (!(plan.share >= 0 && plan.share <= S.maxShare)) return `campaign share must be between 0 and ${S.maxShare}`;
    if (!(plan.reserve >= 0)) return "the cash reserve cannot be negative";
    if (plan.stateIds) {
      if (plan.stateIds.length === 0) return "choose at least one state, or every state";
      if (new Set(plan.stateIds).size !== plan.stateIds.length) return "a state is listed twice";
      const outside = plan.stateIds.find((s) => !game.states[s] || !contestsState(party, s));
      if (outside) return `${party.shortName} does not contest ${outside}`;
    }
  }
  return null;
}

/** How much a quarter's campaigning in a state is worth to the party (the plan's targeting rule). */
export function campaignUrgency(game: GameState, party: Party, stateId: StateId): number {
  const s = must(game.states, stateId);
  const stateUrgency = 1 / (1 + Math.max(0, s.nextElectionTurn - game.turn));
  const federalUrgency = party.contestsFederalElections ? 1 / (1 + Math.max(0, game.federal.nextElectionTurn - game.turn)) : 0;
  const stake = 0.5 + Math.min(s.support[party.id] ?? 0, 0.35);
  return (stateUrgency + federalUrgency) * Math.sqrt(s.economy.population) * stake;
}

/** The campaign actions a plan calls for this quarter, given what the party has already submitted. */
export function plannedCampaigns(game: GameState, party: Party, plan: CampaignPlan, submitted: readonly Action[]): Action[] {
  const out: Action[] = [];
  const left = () => fundsLeft(game, [...submitted, ...out], party.id);
  const roomIn = (funds: ReturnType<typeof left>, stateId: StateId) => funds.campaignRoom[stateId] ?? campaignRoom(game, party.id, stateId);
  if (plan.branches) {
    for (const stateId of sortedKeys(party.branches)) {
      if (must(game.states, stateId).nextElectionTurn - game.turn > S.branchWindow) continue;
      const funds = left();
      const branch = funds.branchCash[stateId] ?? 0;
      if (branch < 2 * S.branchReserve) continue;
      const amount = Math.floor(Math.min(branch - S.branchReserve, roomIn(funds, stateId)));
      if (amount > 0) out.push({ type: "campaign", partyId: party.id, stateId, amount, standing: true });
    }
  }
  const funds = left();
  const target = (plan.stateIds ?? sortedKeys(game.states))
    .filter((s) => game.states[s] && contestsState(party, s) && roomIn(funds, s) > 0)
    .map((id) => ({ id, value: campaignUrgency(game, party, id) }))
    .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))[0];
  if (target) {
    const amount = Math.floor(Math.min(plan.share * party.cash, funds.cash - plan.reserve, roomIn(funds, target.id)));
    if (amount > 0) out.push({ type: "campaign", partyId: party.id, stateId: target.id, amount, standing: true });
  }
  return out;
}

/** The impact a question must clear for the party to ask it: its temperament scales the common threshold. Used by standing orders and the CLI. */
export function questionThreshold(game: GameState, party: Party): number {
  return PARAMS.opposition.npcQuestionThreshold * lean(1 - temperamentOf(game, party).aggression, PARAMS.strategy.questionSpread);
}

/** The questions a party's question-time order calls for this quarter. */
export function plannedQuestions(game: GameState, config: ScenarioConfig, party: Party, submitted: readonly Action[]): Action[] {
  const out: Action[] = [];
  const threshold = questionThreshold(game, party);
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (!gov || gov.status !== "active" || gov.partyIds.includes(party.id) || gov.supportPartyIds.includes(party.id)) continue;
    if ((legislatureOf(game, j).seats[party.id] ?? 0) === 0) continue;
    if (submitted.some((a) => a.partyId === party.id && a.type === "askQuestion" && a.jurisdictionId === j)) continue;
    const q = bestQuestionArea(game, config, party.id, j);
    if (q && q.impact > threshold) out.push({ type: "askQuestion", partyId: party.id, jurisdictionId: j, area: q.area, standing: true });
  }
  return out;
}

/** Every party's standing actions this quarter, from the orders in force in `game` (the frozen snapshot). */
export function standingActions(game: GameState, config: ScenarioConfig, submitted: readonly Action[]): Action[] {
  return partiesOf(game).flatMap((party) => [
    ...(party.standingOrders.questions ? plannedQuestions(game, config, party, submitted) : []),
    ...(party.standingOrders.campaign ? plannedCampaigns(game, party, party.standingOrders.campaign, submitted) : []),
  ]);
}

/** Whether an action was drawn from standing orders. */
export function isStanding(a: Action): boolean {
  return (a.type === "campaign" || a.type === "askQuestion") && a.standing === true;
}

/** Submitted actions cannot claim to be standing orders: the flag is the engine's alone. */
export function withoutStandingFlag(a: Action): Action {
  if ((a.type === "campaign" || a.type === "askQuestion") && isStanding(a)) {
    const { standing: _, ...rest } = a;
    return rest as Action;
  }
  return a;
}
