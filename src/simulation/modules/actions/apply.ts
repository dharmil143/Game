import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import { portfoliosFor } from "../../config/powers.js";
import { FEDERAL, type Action, type GameState, type JurisdictionId, type PartyId, type PoliticianId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, levelOf } from "../../selectors.js";
import { headIdFor, ministerPool } from "../coalition/agreement.js";
import { applyBudgetChanges, budgetOf, proportionalChanges } from "../economy/fiscal.js";
import type { TurnContext } from "../../turn/context.js";
import { spendInState } from "../parties/branches.js";

/** Fundraising yield for a party with the given membership. */
export function fundraisingYield(members: number): number {
  return PARAMS.parties.fundraiseBase + PARAMS.parties.fundraisePerMember * members;
}

/**
 * Apply validated actions to `next`. Effects are computed from the previous
 * snapshot and are additive, so the order of application does not matter.
 */
export function applyAction(ctx: TurnContext, action: Action): void {
  const { next, prev } = ctx;
  switch (action.type) {
    case "setPriority": {
      const gov = governmentOf(next, action.jurisdictionId);
      if (gov) gov.priority = action.area;
      return;
    }
    case "adjustBudget": {
      // Across the board: every department and tax in proportion, measured on last quarter's economy.
      const { spending, taxes } = proportionalChanges(prev, action.jurisdictionId, action.spendingChange, action.taxChange);
      applyBudgetChanges(budgetOf(next, action.jurisdictionId), spending, taxes);
      return;
    }
    case "adjustSpending":
      applyBudgetChanges(budgetOf(next, action.jurisdictionId), { [action.department]: action.change }, {});
      return;
    case "adjustTax":
      applyBudgetChanges(budgetOf(next, action.jurisdictionId), {}, { [action.tax]: action.change });
      return;
    case "campaign": {
      spendInState(must(next.parties, action.partyId), action.stateId, action.amount);
      const byParty = (ctx.effects.campaignSpend[action.stateId] ??= {});
      byParty[action.partyId] = (byParty[action.partyId] ?? 0) + action.amount;
      return;
    }
    case "fundraise": {
      must(next.parties, action.partyId).cash += fundraisingYield(must(prev.parties, action.partyId).members);
      return;
    }
    case "criticismCampaign":
      spendInState(must(next.parties, action.partyId), action.jurisdictionId === FEDERAL ? null : action.jurisdictionId, action.amount);
      return;
    case "appointShadowCabinet":
      must(next.parties, action.partyId).shadowCabinets[action.jurisdictionId] =
        action.appointments ?? defaultShadowCabinet(next, action.partyId, action.jurisdictionId);
      return;
    case "changeLeader":
      changeLeader(ctx, action.partyId, action.politicianId);
      return;
    // Formation, coalition changes, legislation, motions and scrutiny are
    // processed by the parliament phases, which read ctx.accepted.
    default:
      return;
  }
}

/** Best available politician for every portfolio. */
export function defaultShadowCabinet(game: GameState, partyId: PartyId, j: JurisdictionId): Record<string, PoliticianId> {
  const pool = ministerPool(game, partyId, j).map((p) => p.id);
  const out: Record<string, PoliticianId> = {};
  for (const portfolio of portfoliosFor(levelOf(j))) {
    const next = pool.shift();
    if (next) out[portfolio] = next;
  }
  return out;
}

/**
 * Change a party's leader. The new leader's faction is pleased, the others
 * less so. If the party leads the federal government, the new leader becomes
 * Prime Minister.
 */
function changeLeader(ctx: TurnContext, partyId: PartyId, politicianId: PoliticianId): void {
  const party = must(ctx.next.parties, partyId);
  const newLeader = must(ctx.next.politicians, politicianId);
  if (party.deputyLeaderId === politicianId) party.deputyLeaderId = party.leaderId;
  party.leaderId = politicianId;
  if (party.scope === "regional" && party.homeStateId) party.stateLeaderIds[party.homeStateId] = politicianId;
  for (const f of party.factions) {
    f.satisfaction = Math.max(0, Math.min(100, f.satisfaction + (f.id === newLeader.factionId ? 10 : -5)));
  }
  for (const j of jurisdictionIds(ctx.next)) {
    const gov = governmentOf(ctx.next, j);
    if (gov?.leadPartyId !== partyId || headIdFor(ctx.next, partyId, j) !== politicianId) continue;
    const head = gov.cabinet[0];
    gov.cabinet = gov.cabinet.filter((c, i) => i === 0 || c.politicianId !== politicianId);
    if (head) head.politicianId = politicianId;
    gov.headId = politicianId;
  }
  ctx.events.push({ kind: "leaderChanged", turn: ctx.turn, partyId, politicianId });
}
