/**
 * The quarterly turn pipeline.
 *
 *  1. Validate player actions (ownership + the common rules).
 *  2. Generate NPC party decisions             } from the previous-quarter
 *  3. Generate NPC government decisions         } snapshot only
 *  4. Legislation and parliamentary votes       (not yet implemented)
 *  5. Coalition and government changes          (only after elections, for now)
 *  6. Apply state and federal decisions
 *  7. Update the economy and public finances
 *  8. Update demographics, public services, approval, vote intention, parties
 *  9. Events and crises                         (not yet implemented)
 * 10. Hold scheduled elections, form governments
 * 11. Record history
 *
 * `processTurn` is pure: it never mutates its input and returns a new state.
 */
import { getScenario } from "../config/index.js";
import { turnToDate } from "../core/calendar.js";
import { streamFor } from "../core/rng.js";
import type { Action, ActionOutcome, GameState, TurnRecord } from "../model/types.js";
import { applyAction } from "../modules/actions/apply.js";
import { checkPlayerOwnership, validateActions } from "../modules/actions/validate.js";
import { updateDemographics } from "../modules/demographics/update.js";
import { updateEconomy, updatePublicFinances } from "../modules/economy/update.js";
import { runScheduledElections } from "../modules/elections/scheduled.js";
import { decideForParty } from "../modules/npc/decide.js";
import { updateApproval, updateSupport } from "../modules/opinion/update.js";
import { updatePartyOrganizations } from "../modules/parties/organization.js";
import { updateIndicators } from "../modules/states/indicators.js";
import { indicatorSnapshot, partiesOf } from "../selectors.js";
import { createTurnContext, type TurnContext } from "./context.js";

export interface Phase {
  name: string;
  run(ctx: TurnContext): void;
}

/** Simulation phases after actions are applied, in order. New systems slot in here. */
export const PHASES: readonly Phase[] = [
  { name: "economy", run: updateEconomy },
  { name: "publicFinances", run: updatePublicFinances },
  { name: "demographics", run: updateDemographics },
  { name: "publicServices", run: updateIndicators },
  { name: "approval", run: updateApproval },
  { name: "voteIntention", run: updateSupport },
  { name: "partyOrganizations", run: updatePartyOrganizations },
  { name: "elections", run: runScheduledElections },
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
  return partiesOf(prev)
    .filter((p) => includePlayer || p.id !== prev.playerPartyId)
    .flatMap((p) => decideForParty(prev, p.id, config, streamForParty(prev, p.id)));
}

/** The NPC stream of a party for the coming turn: keyed, so independent of other parties. */
function streamForParty(prev: GameState, partyId: string) {
  return streamFor(prev.seed, prev.turn + 1, "npc", partyId);
}

export function processTurn(prev: GameState, playerActions: readonly Action[] = [], options: TurnOptions = {}): TurnResult {
  const ctx = createTurnContext(prev, getScenario(prev.scenarioId));

  const { own, rejected } = checkPlayerOwnership(ctx.prev, playerActions);
  const submitted = [...own, ...npcActions(ctx.prev, options.autopilot ?? false)];
  const outcomes: ActionOutcome[] = [...rejected, ...validateActions(ctx.prev, submitted)];
  for (const o of outcomes) if (o.status === "applied") applyAction(ctx, o.action);

  for (const phase of PHASES) phase.run(ctx);

  const record: TurnRecord = {
    turn: ctx.turn,
    date: turnToDate(ctx.turn, ctx.next.startYear).label,
    actions: outcomes,
    events: ctx.events,
    indicators: indicatorSnapshot(ctx.next),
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
