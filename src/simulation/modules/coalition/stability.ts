/**
 * Coalition stability and mid-term coalition changes.
 *
 * Each quarter every junior partner and support party updates its
 * satisfaction with the arrangement (0..100):
 *   s' = s + reversion × (resting − s)
 *        − compatibilityCost × max(0, distance(party, government centre) − 0.3)
 *        + deliveryGain × (bills enacted this quarter in its manifesto or concession areas)
 *        − disagreementCost × (bills enacted this quarter that it voted against)
 *        + pollSensitivity × (its support now − its last election result, pp)
 *          (junior partners that bleed support grow restless)
 *        + approvalSensitivity × (government approval − 45)
 *        + relationSensitivity × relation(lead party) / 100
 *        − crisis strain (poorly handled crises, a dispute with this partner: events/crises.ts)
 * Low satisfaction makes NPC partners renegotiate, withdraw or vote against
 * the government on confidence. Breaking with a government (see breakWith)
 * collapses trust with its lead party. Nothing here is random.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import type { AgreementTerms, GameState, Government, JurisdictionId, PartyId, VoteChoice, VoteResult } from "../../model/types.js";
import { approvalOf, governmentOf, ideologicalCentre, jurisdictionIds, lastElectionShare, mutualRelation, nationalWeight, prioritiesIn, supportIn } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { ministerPool, validateTerms } from "./agreement.js";
import { crisisStrain } from "../events/crises.js";
import { partyUnity } from "../parties/factions.js";
import { ideologyDistance } from "./formCoalition.js";
import { assessTerms } from "./negotiation.js";
import { buildCabinet, governmentKind, INITIAL_PARTNER_SATISFACTION, noteChange, signAgreement } from "../government/formGovernment.js";

const S = PARAMS.stability;

function deliveredAndOpposed(ctx: TurnContext, gov: Government, partyId: PartyId): { delivered: number; opposed: number } {
  const party = must(ctx.next.parties, partyId);
  let delivered = 0;
  let opposed = 0;
  for (const id of ctx.effects.enactedBillIds) {
    const bill = must(ctx.next.bills, id);
    if (bill.jurisdictionId !== gov.jurisdictionId) continue;
    const vote = bill.vote?.byParty.find((v) => v.partyId === partyId);
    if (vote?.whip === "no") opposed += 1;
    else if (prioritiesIn(ctx.next, party.id, gov.jurisdictionId).includes(bill.area) || gov.agreement.supportConcessions[partyId] === bill.area) delivered += 1;
  }
  return { delivered, opposed };
}

export function updateSatisfaction(ctx: TurnContext): void {
  for (const j of jurisdictionIds(ctx.next)) {
    const gov = governmentOf(ctx.next, j);
    if (!gov || gov.status !== "active") continue;
    const centre = ideologicalCentre(ctx.next, j, gov.partyIds);
    const approval = approvalOf(ctx.next, j);
    for (const p of sortedKeys(gov.partnerSatisfaction)) {
      const s = gov.partnerSatisfaction[p] ?? S.restingSatisfaction;
      const party = must(ctx.next.parties, p);
      const { delivered, opposed } = deliveredAndOpposed(ctx, gov, p);
      const polls = (supportIn(ctx.next, p, j) - lastElectionShare(ctx.next, p, j)) * 100;
      const delta =
        S.reversion * (S.restingSatisfaction - s) -
        S.compatibilityCost * Math.max(0, ideologyDistance(party.ideology, centre) - 0.3) +
        S.deliveryGain * delivered -
        S.disagreementCost * opposed +
        S.pollSensitivity * polls +
        S.approvalSensitivity * (approval - 45) +
        (S.relationSensitivity * mutualRelation(ctx.next, gov.leadPartyId, p)) / 100 -
        crisisStrain(ctx.next, j, p) -
        PARAMS.internal.unityCoalition * Math.max(0, 50 - partyUnity(ctx.next, party)) / 50;
      gov.partnerSatisfaction[p] = clamp(s + delta, 0, 100);
    }
  }
}

/**
 * A party breaks with the government it belonged to (walks out, or votes down
 * its supply or confidence). Trust between it and the lead party collapses:
 *   relation ← min(relation, 2 × satisfaction − 100) − withdrawalRelationCost
 * in both directions. A party that leaves at satisfaction 25 ends at −80, past
 * the veto, and with relationReversion 0.03 it takes about a parliamentary term
 * before the two can govern together again.
 */
export function breakWith(game: GameState, partyId: PartyId, leadId: PartyId, satisfaction: number): void {
  const cap = 2 * satisfaction - 100;
  for (const [a, b] of [[partyId, leadId], [leadId, partyId]] as const) {
    const party = must(game.parties, a);
    party.relations[b] = clamp(Math.min(party.relations[b] ?? 0, cap) - S.withdrawalRelationCost, -100, 100);
  }
}

/**
 * After a government loses a supply or confidence vote: every partner or
 * support party whose whip was `hostile` broke with it.
 */
export function recordDefections(game: GameState, j: JurisdictionId, result: VoteResult, hostile: VoteChoice): void {
  const gov = governmentOf(game, j);
  if (!gov) return;
  for (const v of result.byParty) {
    if (v.partyId === gov.leadPartyId || v.whip !== hostile) continue;
    if (!gov.partyIds.includes(v.partyId) && !gov.supportPartyIds.includes(v.partyId)) continue;
    breakWith(game, v.partyId, gov.leadPartyId, gov.partnerSatisfaction[v.partyId] ?? INITIAL_PARTNER_SATISFACTION);
  }
}

function withdraw(ctx: TurnContext, j: JurisdictionId, partyId: PartyId): void {
  const gov = governmentOf(ctx.next, j);
  if (!gov || gov.status !== "active") return;
  const role = gov.partyIds.includes(partyId) ? "partner" : gov.supportPartyIds.includes(partyId) ? "support" : null;
  if (!role || partyId === gov.leadPartyId) return;

  if (role === "partner") {
    gov.partyIds = gov.partyIds.filter((p) => p !== partyId);
    const lead = gov.leadPartyId;
    const used = new Set(gov.cabinet.map((c) => c.politicianId));
    const spare = ministerPool(ctx.next, lead, j).filter((p) => !used.has(p.id));
    const portfolios = { ...gov.agreement.portfolios };
    gov.cabinet = gov.cabinet.flatMap((post) => {
      if (post.partyId !== partyId) return [post];
      portfolios[post.portfolio] = lead;
      const replacement = spare.shift();
      return replacement ? [{ portfolio: post.portfolio, politicianId: replacement.id, partyId: lead }] : [];
    });
    gov.agreement = { ...gov.agreement, governingPartyIds: gov.agreement.governingPartyIds.filter((p) => p !== partyId), portfolios };
  } else {
    gov.supportPartyIds = gov.supportPartyIds.filter((p) => p !== partyId);
    const concessions = { ...gov.agreement.supportConcessions };
    delete concessions[partyId];
    gov.agreement = { ...gov.agreement, supportPartyIds: gov.supportPartyIds.slice(), supportConcessions: concessions };
  }
  const satisfaction = gov.partnerSatisfaction[partyId] ?? INITIAL_PARTNER_SATISFACTION;
  delete gov.partnerSatisfaction[partyId];
  gov.kind = governmentKind(ctx.next, j, gov.partyIds, gov.supportPartyIds);

  const party = must(ctx.next.parties, partyId);
  if (approvalOf(ctx.next, j) >= 35) party.credibility = clamp(party.credibility - S.withdrawalCredibilityCost * nationalWeight(ctx.next, j), 0, 100);
  breakWith(ctx.next, partyId, gov.leadPartyId, satisfaction);
  noteChange(ctx.next, gov, ctx.turn, `${party.shortName} withdrew ${role === "partner" ? "from the coalition" : "confidence and supply"}; now a ${gov.kind} government`);
  ctx.events.push({ kind: "coalitionWithdrawal", turn: ctx.turn, jurisdictionId: j, partyId, role });
}

function renegotiate(ctx: TurnContext, proposerId: PartyId, terms: AgreementTerms): void {
  const j = terms.jurisdictionId;
  const gov = governmentOf(ctx.next, j);
  if (!gov || validateTerms(ctx.next, terms, "renegotiation")) return;
  const others = [...gov.partyIds, ...gov.supportPartyIds].filter((p) => p !== proposerId);
  const refusal = others
    .map((p) => (ctx.humanPartyIds.has(p) ? { partyId: p, accepts: false, reason: "must be agreed in person" } : (() => {
      const a = assessTerms(ctx.prev, terms, p);
      return { partyId: p, accepts: a.accepts, reason: a.reasons[0] ?? "" };
    })()))
    .find((r) => !r.accepts);
  if (refusal) {
    ctx.events.push({ kind: "renegotiation", turn: ctx.turn, jurisdictionId: j, partyId: proposerId, accepted: false, detail: `${refusal.partyId} refused: ${refusal.reason}` });
    return;
  }
  gov.agreement = signAgreement(ctx.next, terms, ctx.turn);
  gov.cabinet = buildCabinet(ctx.next, gov.agreement);
  gov.priority = terms.priorities[0] ?? gov.priority;
  for (const p of sortedKeys(gov.partnerSatisfaction)) {
    gov.partnerSatisfaction[p] = clamp((gov.partnerSatisfaction[p] ?? 60) + S.renegotiationBoost, 0, 100);
  }
  noteChange(ctx.next, gov, ctx.turn, "coalition agreement renegotiated");
  ctx.events.push({ kind: "renegotiation", turn: ctx.turn, jurisdictionId: j, partyId: proposerId, accepted: true, detail: "all partners agreed" });
}

/** Renegotiations first (a deal may prevent a walk-out), then withdrawals. */
export function processCoalitionChanges(ctx: TurnContext): void {
  for (const a of ctx.accepted) if (a.type === "renegotiate") renegotiate(ctx, a.partyId, a.terms);
  for (const a of ctx.accepted) if (a.type === "withdrawFromGovernment") withdraw(ctx, a.jurisdictionId, a.partyId);
}
