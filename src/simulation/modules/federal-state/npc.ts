/**
 * NPC federal-state decisions, using the same functions the engine and the
 * CLI use (proposeProblem, answerProblem, programmeStance, challengeProblem,
 * grievance).
 *  - A federal lead party offers one programme at a time for a service it has
 *    made a priority, when the federal deficit leaves room (at most every two years).
 *  - A state government answers each invitation by its stance, and restores
 *    its own spending when a grant is suspended, if it can still borrow.
 *  - A state government led by a federal opposition party challenges the
 *    federation when it has a case, the federal government is unpopular and
 *    the state votes within six quarters; when relations are already poor, it
 *    refuses a federal policy in a shared area far from its own views (distance > 0.8).
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { FEDERAL, type Action, type DepartmentId, type GameState, type Party } from "../../model/types.js";
import { governmentOf, prioritiesIn, statesOf } from "../../selectors.js";
import { ideologyDistance } from "../coalition/formCoalition.js";
import { deficitRatio } from "../parliament/opposition.js";
import { policyStage } from "../policies/effects.js";
import { answerProblem, PROGRAMME_AREAS, programmeStance, proposeProblem } from "./programmes.js";
import { challengeProblem, grievance } from "./relations.js";

const GRANT = 0.3;

function federalOffer(game: GameState, party: Party): Action | null {
  const gov = governmentOf(game, FEDERAL);
  if (gov?.leadPartyId !== party.id || gov.status !== "active") return null;
  if (game.programmes.some((p) => p.partyId === party.id && game.turn - p.proposedTurn < 8)) return null;
  if (deficitRatio(game, FEDERAL) > 0.03) return null;
  const areas = [gov.priority, ...gov.agreement.priorities, ...prioritiesIn(game, party.id, FEDERAL)];
  for (const area of areas) {
    const department = (Object.keys(PROGRAMME_AREAS) as DepartmentId[]).find((d) => PROGRAMME_AREAS[d] === area);
    if (department && !proposeProblem(game, party.id, department, GRANT)) return { type: "proposeProgramme", partyId: party.id, department, grant: GRANT };
  }
  return null;
}

export function intergovernmentalDecisions(game: GameState, config: ScenarioConfig, party: Party): Action[] {
  const out: Action[] = [];
  const offer = federalOffer(game, party);
  if (offer) out.push(offer);
  for (const state of statesOf(game)) {
    const gov = state.government;
    if (gov?.leadPartyId !== party.id || gov.status !== "active") continue;
    for (const p of game.programmes) {
      if (p.proposedTurn !== game.turn || !p.participants.some((x) => x.stateId === state.id && x.status === "invited")) continue;
      const accept = programmeStance(game, config, p, state.id, party.id) > 0 && !answerProblem(game, party.id, p.id, state.id, true);
      out.push({ type: "answerProgramme", partyId: party.id, programmeId: p.id, stateId: state.id, accept });
    }
    for (const p of game.programmes) {
      const part = p.participants.find((x) => x.stateId === state.id);
      if (p.endedTurn !== null || part?.status !== "suspended" || deficitRatio(game, state.id) > PARAMS.crises.stateBorrowingLimit) continue;
      const shortfall = (part.requiredSpending - (state.budget.spending[p.department] ?? 0)) * 100;
      const change = Math.min(PARAMS.actions.maxBudgetChange, Math.ceil((shortfall + 0.005) * 100) / 100);
      out.push({ type: "adjustSpending", partyId: party.id, jurisdictionId: state.id, department: p.department, change });
    }
    if (challengeProblem(game, party.id, state.id, null)) continue;
    const resist = state.federalRelations < 0 && game.policies.find((p) =>
      p.jurisdictionId === FEDERAL && policyStage(p, game.turn + 1) !== "expired" &&
      ideologyDistance(game.bills[p.billId]?.ideology ?? party.ideology, party.ideology) > 0.8 &&
      !challengeProblem(game, party.id, state.id, p.billId));
    if (resist) {
      out.push({ type: "challengeFederal", partyId: party.id, stateId: state.id, policyId: resist.billId });
      continue;
    }
    const soon = state.nextElectionTurn - game.turn <= 6;
    if (soon && game.federal.approval < 45 && grievance(game, party.id, state.id, null).credible) {
      out.push({ type: "challengeFederal", partyId: party.id, stateId: state.id, policyId: null });
    }
  }
  return out;
}
