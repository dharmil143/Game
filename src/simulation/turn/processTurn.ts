/**
 * The quarterly turn pipeline.
 *
 *  1. Validate player actions (ownership + the common rules).
 *  2. Generate NPC party decisions             } from the previous-quarter
 *  3. Generate NPC government decisions         } snapshot only
 *     All actions are validated together and the immediate ones applied.
 *  4. Parliament: government formation; coalition renegotiations and
 *     withdrawals and answers to partners' demands (raised after satisfaction, coalition/demands.ts); motions (confidence, no confidence, opposition, inquiries);
 *     bills (debate, amendments, votes); new business; scrutiny.
 *  5. Enacted policies reaching implementation make their budget changes;
 *     running policies feed the economy and services (policies/effects.ts).
 *  6. State and federal budget decisions (applied with the actions).
 *  7. Update the economy (demand, sectors, potential, prices) and public finances.
 *  8. Update demographics, public services, approval (demographic group
 *     responses), vote intention, parties and coalition satisfaction.
 *  9. Events and crises: responses and opposition moves are handled and
 *     running crises move on before the economy (they feed it); new events
 *     emerge from the quarter's conditions after public services, so approval
 *     reacts to them at once (modules/events/).
 *     Federal-state business follows the crises: programme offers, answers
 *     and conditions, state challenges, and relations (modules/federal-state/).
 *     The world moves first (foreign economies, politics, disputes and
 *     diplomacy, modules/international/), so Veridia trades with this quarter's world.
 *     Organised interests then judge the quarter's votes, deals and sanctions (modules/interests/).
 * 10. Hold scheduled (or snap) elections; formation opens for the next quarter.
 *     A state election's swing has national consequences (elections/consequences.ts).
 *     Branches opened this quarter open, and parties that turned national do so (parties/expansion.ts).
 *     The party system changes shape last: merger offers are made and answered (parties/mergers.ts), breakaways
 *     happen and, rarely, a long-unhappy faction walks out (parties/splits.ts).
 * 11. Record history.
 *
 * `processTurn` is pure: it never mutates (or freezes) its input and returns a new state. The new state shares the
 * input's past turn records (they never change once written); everything else is a fresh copy.
 *
 * Standing orders (parties/standing.ts) are drawn after every party's own actions, sized to the money those leave,
 * and validated last. A standing action that still fails is an order not carried out this quarter: it is left out
 * of the record rather than logged as a rejection.
 */
import { isStanding, standingActions, withoutStandingFlag } from "../modules/parties/standing.js";
import { getScenario } from "../config/index.js";
import { turnToDate } from "../core/calendar.js";
import { streamFor } from "../core/rng.js";
import type { Action, ActionOutcome, GameState, TurnRecord } from "../model/types.js";
import { applyAction } from "../modules/actions/apply.js";
import { checkPlayerOwnership, validateActions } from "../modules/actions/validate.js";
import { updateDemographics } from "../modules/demographics/update.js";
import { updateEconomy } from "../modules/economy/update.js";
import { updatePublicFinances } from "../modules/economy/finances.js";
import { runScheduledElections } from "../modules/elections/scheduled.js";
import { decideForParty } from "../modules/npc/decide.js";
import { updateApproval, updateSupport } from "../modules/opinion/update.js";
import { updatePartyOrganizations } from "../modules/parties/organization.js";
import { updateServices } from "../modules/services/update.js";
import { processFormation } from "../modules/coalition/formation.js";
import { processCoalitionChanges, updateSatisfaction } from "../modules/coalition/stability.js";
import { processMotions, tableMotions } from "../modules/parliament/motions.js";
import { introduceBills, processBills } from "../modules/parliament/legislation.js";
import { processScrutiny } from "../modules/parliament/opposition.js";
import { applyPolicyEffects } from "../modules/policies/effects.js";
import { firstQuarterEffects, processCrises } from "../modules/events/crises.js";
import { triggerEvents } from "../modules/events/triggers.js";
import { processProgrammes } from "../modules/federal-state/programmes.js";
import { processChallenges, updateRelations } from "../modules/federal-state/relations.js";
import { processPartyPolitics, recordCareers } from "../modules/parties/internal.js";
import { processDemandAnswers, processPartnerDemands } from "../modules/coalition/demands.js";
import { processMergers } from "../modules/parties/mergers.js";
import { processSplits } from "../modules/parties/splits.js";
import { processExpansion } from "../modules/parties/expansion.js";
import { processWorld } from "../modules/international/phase.js";
import { updateInterests } from "../modules/interests/interests.js";
import { indicatorSnapshot, partiesOf } from "../selectors.js";
import { createTurnContext, type TurnContext } from "./context.js";

export interface Phase {
  name: string;
  run(ctx: TurnContext): void;
}

/** Simulation phases after actions are applied, in order. New systems slot in here. */
export const PHASES: readonly Phase[] = [
  { name: "formation", run: processFormation },
  { name: "coalitionChanges", run: (ctx) => { processDemandAnswers(ctx); processCoalitionChanges(ctx); } },
  { name: "motions", run: processMotions },
  { name: "legislation", run: processBills },
  { name: "newBusiness", run: (ctx) => { introduceBills(ctx); tableMotions(ctx); } },
  { name: "scrutiny", run: processScrutiny },
  { name: "crises", run: processCrises },
  { name: "intergovernmental", run: (ctx) => { processProgrammes(ctx); processChallenges(ctx); updateRelations(ctx); } },
  { name: "world", run: processWorld },
  { name: "interests", run: updateInterests },
  { name: "policyEffects", run: applyPolicyEffects },
  { name: "economy", run: updateEconomy },
  { name: "publicFinances", run: updatePublicFinances },
  { name: "demographics", run: updateDemographics },
  { name: "publicServices", run: updateServices },
  { name: "events", run: (ctx) => { triggerEvents(ctx); firstQuarterEffects(ctx); } },
  { name: "partyPolitics", run: processPartyPolitics },
  { name: "approval", run: updateApproval },
  { name: "voteIntention", run: updateSupport },
  { name: "partyOrganizations", run: updatePartyOrganizations },
  { name: "coalitionSatisfaction", run: (ctx) => { updateSatisfaction(ctx); processPartnerDemands(ctx); } },
  { name: "elections", run: runScheduledElections },
  { name: "expansion", run: processExpansion },
  { name: "partySystem", run: (ctx) => { processMergers(ctx); processSplits(ctx); } },
  { name: "careers", run: recordCareers },
];

export interface TurnOptions {
  /** Let the NPC logic play the player's party too (used by `simulate --autopilot` and tests). */
  autopilot?: boolean;
}

export interface TurnResult {
  state: GameState;
  record: TurnRecord;
}

/** Decisions of every NPC-controlled party, each made from the same snapshot. */
export function npcActions(prev: GameState, includePlayer: boolean): Action[] {
  const config = getScenario(prev.scenarioId);
  const humans = humanParties(prev, includePlayer);
  return partiesOf(prev)
    .filter((p) => includePlayer || p.id !== prev.playerPartyId)
    .flatMap((p) => decideForParty(prev, p.id, config, streamForParty(prev, p.id), humans));
}

/** Parties controlled by a human this quarter: the player's, unless on autopilot. */
export function humanParties(prev: GameState, autopilot: boolean): ReadonlySet<string> {
  return new Set(autopilot ? [] : [prev.playerPartyId]);
}

/** The NPC stream of a party for the coming turn: keyed, so independent of other parties. */
function streamForParty(prev: GameState, partyId: string) {
  return streamFor(prev.seed, prev.turn + 1, "npc", partyId);
}

export function processTurn(prev: GameState, playerActions: readonly Action[] = [], options: TurnOptions = {}): TurnResult {
  const autopilot = options.autopilot ?? false;
  const ctx = createTurnContext(prev, getScenario(prev.scenarioId), humanParties(prev, autopilot));

  const { own, rejected } = checkPlayerOwnership(ctx.prev, playerActions);
  const chosen = [...own.map(withoutStandingFlag), ...npcActions(ctx.prev, autopilot)];
  const submitted = [...chosen, ...standingActions(ctx.prev, ctx.config, chosen)];
  const outcomes: ActionOutcome[] = [...rejected, ...validateActions(ctx.prev, submitted).filter((o) => o.status === "applied" || !isStanding(o.action))];
  for (const o of outcomes) {
    if (o.status !== "applied") continue;
    ctx.accepted.push(o.action);
    applyAction(ctx, o.action);
  }

  for (const phase of PHASES) phase.run(ctx);

  const record: TurnRecord = {
    turn: ctx.turn,
    date: turnToDate(ctx.turn, ctx.next.startYear).label,
    actions: outcomes,
    events: ctx.events,
    indicators: indicatorSnapshot(ctx.next),
    groupResponses: ctx.effects.groupResponses,
    partyFinances: ctx.effects.ledgers,
  };
  ctx.next.history.push(record);
  return { state: ctx.next, record };
}

/** Run several quarters, with optional player actions per quarter. */
export function processTurns(start: GameState, quarters: number, actionsFor: (s: GameState) => Action[] = () => [], options: TurnOptions = {}): GameState {
  let state = start;
  for (let i = 0; i < quarters; i++) state = processTurn(state, actionsFor(state), options).state;
  return state;
}
