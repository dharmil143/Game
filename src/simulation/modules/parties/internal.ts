/**
 * Internal party politics phases.
 *
 * partyPolitics (before approval and vote intention):
 *   - leaders' visits ordered last quarter move support (branches.ts);
 *   - politicians retire (keyed draw, careers.ts) and a newcomer takes their
 *     place in the same pool; their offices are refilled;
 *   - leadership contests are decided, resignations and challenges take effect,
 *     and emergent challenges are called (leadership.ts);
 *   - disunity costs the governments a party leads approval:
 *       −unityApproval × max(0, 50 − unity)/50,
 *     and moves the party's support everywhere it stands by
 *       unitySupport × (unity − 55)/45 (log-odds): a divided party's message is weaker.
 * careers (last): offices nobody may hold together are separated, vacant
 *   posts are filled, and every change of role is written as a careerChange event.
 */
import { PARAMS } from "../../config/parameters.js";
import { must, sortedKeys } from "../../core/math.js";
import type { GameState } from "../../model/types.js";
import { contestsState, governmentOf, jurisdictionIds, partiesOf, statesOf } from "../../selectors.js";
import { addApproval, addSupport, type TurnContext } from "../../turn/context.js";
import { careerEvents, currentAge, fillVacancies, isActive, resolveConflicts, retire, topUpBenches } from "../politicians/careers.js";
import { visitEffects } from "./branches.js";
import { partyUnity } from "./factions.js";
import { processLeadership } from "./leadership.js";

const I = PARAMS.internal;

function retirements(ctx: TurnContext): void {
  for (const id of sortedKeys(ctx.next.politicians)) {
    const p = must(ctx.next.politicians, id);
    const party = must(ctx.next.parties, p.partyId);
    if (!isActive(p) || p.id === party.leaderId) continue;
    const hazard = I.retirementHazard * Math.max(0, currentAge(ctx.next, p) - I.retirementAge);
    if (hazard > 0 && ctx.rng("retire", id).next() < hazard) retire(ctx, p, "retired from politics");
  }
}

function unityEffects(ctx: TurnContext): void {
  for (const before of partiesOf(ctx.prev as GameState)) {
    const unity = partyUnity(ctx.prev as GameState, before);
    const states = statesOf(ctx.next).filter((s) => contestsState(before, s.id)).map((s) => s.id);
    addSupport(ctx, states, before.id, I.unitySupport * (unity - 55) / 45);
    if (unity >= 50) continue;
    for (const j of jurisdictionIds(ctx.next)) {
      const gov = governmentOf(ctx.next, j);
      if (gov?.status === "active" && gov.leadPartyId === before.id) addApproval(ctx, j, -I.unityApproval * (50 - unity) / 50);
    }
  }
}

export function processPartyPolitics(ctx: TurnContext): void {
  visitEffects(ctx);
  retirements(ctx);
  processLeadership(ctx);
  unityEffects(ctx);
}

export function recordCareers(ctx: TurnContext): void {
  resolveConflicts(ctx.next);
  for (const party of partiesOf(ctx.next)) {
    fillVacancies(ctx.next, party);
    // After officials are chosen (they leave the minister pool), so every bench can staff a cabinet next quarter.
    topUpBenches(ctx.next, party, ctx.turn);
  }
  ctx.events.push(...careerEvents(ctx.prev as GameState, ctx.next, ctx.turn));
}
