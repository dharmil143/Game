import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import { portfoliosFor } from "../../config/powers.js";
import { FEDERAL, type Action, type GameState, type JurisdictionId, type PartyId, type PoliticianId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, levelOf } from "../../selectors.js";
import { headIdFor, ministerPool } from "../coalition/agreement.js";
import { applyBudgetChanges, budgetOf, proportionalChanges } from "../economy/fiscal.js";
import type { TurnContext } from "../../turn/context.js";
import { spendInState } from "../parties/branches.js";
import { fundraisingYield, ledgerOf } from "../parties/finance.js";
import { concessionEffects } from "../parties/factions.js";
import { applySelection, slateOutcome } from "../parties/candidates.js";
import { organizeCost } from "../parties/organizing.js";
import { clamp } from "../../core/math.js";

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
      ledgerOf(ctx, action.partyId).campaigns += action.amount;
      const byParty = (ctx.effects.campaignSpend[action.stateId] ??= {});
      byParty[action.partyId] = (byParty[action.partyId] ?? 0) + action.amount;
      return;
    }
    case "fundraise": {
      // Donation rules: a drive raises at most the quarter's cap.
      const raised = Math.min(fundraisingYield(prev as GameState, must(prev.parties, action.partyId)), PARAMS.internal.donationCap);
      must(next.parties, action.partyId).cash += raised;
      ledgerOf(ctx, action.partyId).fundraising += raised;
      return;
    }
    case "criticismCampaign":
      spendInState(must(next.parties, action.partyId), action.jurisdictionId === FEDERAL ? null : action.jurisdictionId, action.amount);
      ledgerOf(ctx, action.partyId).campaigns += action.amount;
      return;
    case "endorseCandidate": {
      const contest = must(next.parties, action.partyId).contest;
      if (contest) contest.endorsedId = action.candidateId;
      return;
    }
    case "negotiateFaction": {
      const party = must(next.parties, action.partyId);
      const { satisfaction, priorities } = concessionEffects(prev as GameState, action.partyId, action.factionId, action.concession);
      for (const f of party.factions) f.satisfaction = clamp(f.satisfaction + (satisfaction[f.id] ?? 0), 0, 100);
      const added = priorities.find((a) => !party.manifesto.priorities.includes(a));
      party.manifesto.priorities = priorities;
      const faction = party.factions.find((f) => f.id === action.factionId);
      ctx.events.push({
        kind: "factionDeal", turn: ctx.turn, partyId: action.partyId, factionId: action.factionId, concession: action.concession,
        detail: action.concession === "priority" ? `adopted ${added ?? "their priority"} in the manifesto` : `consulted the ${faction?.name ?? action.factionId}`,
      });
      return;
    }
    case "setDiscipline":
      must(next.parties, action.partyId).whipRegime = action.regime;
      return;
    case "appointOfficial": {
      const party = must(next.parties, action.partyId);
      if (action.post === "deputy") party.deputyLeaderId = action.politicianId;
      else party.officials[action.post] = action.politicianId;
      return;
    }
    case "selectCandidates": {
      const cost = slateOutcome(prev as GameState, action.partyId, action.jurisdictionId, action.approach).cost;
      if (cost > 0) {
        spendInState(must(next.parties, action.partyId), action.jurisdictionId === FEDERAL ? null : action.jurisdictionId, cost);
        ledgerOf(ctx, action.partyId).organising += cost;
      }
      applySelection(ctx, action.partyId, action.jurisdictionId, action.approach, false);
      return;
    }
    case "organize": {
      const cost = organizeCost(action.kind, action.amount);
      const party = must(next.parties, action.partyId);
      spendInState(party, action.stateId, cost);
      ledgerOf(ctx, action.partyId).organising += cost;
      party.initiatives = [...party.initiatives, { kind: action.kind, stateId: action.stateId, amount: cost, turn: ctx.turn }];
      return;
    }
    case "appointShadowCabinet":
      must(next.parties, action.partyId).shadowCabinets[action.jurisdictionId] =
        action.appointments ?? defaultShadowCabinet(next, action.partyId, action.jurisdictionId);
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
