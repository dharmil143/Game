/**
 * Partners' demands outside renegotiation. A junior partner or support party that is unhappy with its government
 * may put one demand to the lead party between renegotiations: what it would ask for at the table (the first of its
 * own `assessTerms` demands, never the head of government). The lead party answers within `answerQuarters`:
 *
 *   raised     with chance  chance × (threshold − satisfaction) / threshold  a quarter, when satisfaction < threshold,
 *              no demand of its own is pending, none was answered in the last `cooldown` quarters, and no
 *              election is due within two quarters. A decision of the partner, so human partners raise none
 *              automatically (they renegotiate or walk out themselves; keyed off humanPartyIds as for offers).
 *   accepted   the agreement changes by `applyDemand` (cabinet rebuilt if posts move), satisfaction + acceptedBoost
 *   refused    satisfaction − refusedCost
 *   lapsed     unanswered by `expiresTurn`: satisfaction − lapsedCost
 *
 * Every step is noted in the government's record (`noteChange`), which is the coalition's disagreement history.
 * NPC lead parties accept a demand when they would still accept the changed terms themselves (`assessTerms`).
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must } from "../../core/math.js";
import type { AgreementTerms, Demand, GameState, Government, JurisdictionId, PartnerDemand, PartyId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, nextElectionOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { buildCabinet, noteChange } from "../government/formGovernment.js";
import { validateTerms } from "./agreement.js";
import { applyDemand, assessTerms } from "./negotiation.js";

const D = PARAMS.demands;

/** The agreement's terms without its signature fields. */
export function termsOf(gov: Government): AgreementTerms {
  const { id: _id, signedTurn: _signed, seats: _seats, ...terms } = gov.agreement;
  return terms;
}

/** The agreement as it would stand if the lead party met the demand, or null if the change would not be valid. */
export function termsWithDemand(game: GameState, gov: Government, d: PartnerDemand): AgreementTerms | null {
  const revised = applyDemand(game, termsOf(gov), d.partyId, d.demand);
  return validateTerms(game, revised, "renegotiation") ? null : revised;
}

export function findDemand(game: GameState, j: JurisdictionId, demandId: string): PartnerDemand | undefined {
  return governmentOf(game, j)?.demands.find((d) => d.id === demandId);
}

export function answerProblem(game: GameState, partyId: PartyId, j: JurisdictionId, demandId: string, accept: boolean): string | null {
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active") return `there is no active ${j} government`;
  if (gov.leadPartyId !== partyId) return "only the lead party answers its partners' demands";
  const d = gov.demands.find((x) => x.id === demandId);
  if (!d) return "no such demand is waiting";
  if (accept && !termsWithDemand(game, gov, d)) return "meeting this demand would break the agreement's rules";
  return null;
}

/** What a partner would ask for now, if anything (never the head of government outside renegotiation). */
export function demandOf(game: GameState, gov: Government, partyId: PartyId): Demand | null {
  const terms = termsOf(gov);
  for (const d of assessTerms(game, terms, partyId).demands) {
    if (d.kind === "headOfGovernment") continue;
    if (d.kind === "concession" && !terms.supportPartyIds.includes(partyId)) continue;
    const revised = applyDemand(game, terms, partyId, d);
    if (JSON.stringify(revised) !== JSON.stringify(terms) && !validateTerms(game, revised, "renegotiation")) return d;
  }
  return null;
}

/** NPC lead party: meet a demand when it would still accept the changed terms itself. */
export function wouldMeet(game: GameState, gov: Government, d: PartnerDemand): boolean {
  const revised = termsWithDemand(game, gov, d);
  return !!revised && assessTerms(game, revised, gov.leadPartyId).accepts;
}

function answeredRecently(game: GameState, j: JurisdictionId, partyId: PartyId, turn: number): boolean {
  return game.history.slice(-D.cooldown).some((r) => turn - r.turn <= D.cooldown &&
    r.events.some((e) => e.kind === "demandAnswered" && e.jurisdictionId === j && e.partyId === partyId));
}

function settle(ctx: TurnContext, gov: Government, d: PartnerDemand, outcome: "accepted" | "refused" | "lapsed", note: string): void {
  gov.demands = gov.demands.filter((x) => x.id !== d.id);
  const change = outcome === "accepted" ? D.acceptedBoost : outcome === "refused" ? -D.refusedCost : -D.lapsedCost;
  if (gov.partnerSatisfaction[d.partyId] !== undefined) gov.partnerSatisfaction[d.partyId] = clamp(must(gov.partnerSatisfaction, d.partyId) + change, 0, 100);
  noteChange(ctx.next, gov, ctx.turn, note);
  ctx.events.push({ kind: "demandAnswered", turn: ctx.turn, jurisdictionId: gov.jurisdictionId, partyId: d.partyId, demandId: d.id, demand: d.demand, outcome });
}

const what = (game: GameState, d: PartnerDemand) => `${must(game.parties, d.partyId).shortName}'s demand (${describeDemand(d.demand)})`;

export function describeDemand(d: Demand): string {
  switch (d.kind) {
    case "headOfGovernment": return "the head of government";
    case "portfolio": return "another cabinet post";
    case "priority": return `${d.area} in the programme`;
    case "budget": return `budget commitment spending ${d.spendingChange >= 0 ? "+" : ""}${d.spendingChange.toFixed(2)}, revenue ${d.taxChange >= 0 ? "+" : ""}${d.taxChange.toFixed(2)}`;
    case "concession": return `a commitment on ${d.area}`;
  }
}

/** Answers given this quarter (coalition changes phase, before withdrawals are decided). */
export function processDemandAnswers(ctx: TurnContext): void {
  for (const a of ctx.accepted) {
    if (a.type !== "answerDemand") continue;
    const gov = governmentOf(ctx.next, a.jurisdictionId);
    const d = gov?.demands.find((x) => x.id === a.demandId);
    if (!gov || !d || gov.status !== "active") continue;
    if (!a.accept) {
      settle(ctx, gov, d, "refused", `refused ${what(ctx.next, d)}`);
      continue;
    }
    const revised = termsWithDemand(ctx.next, gov, d);
    if (!revised) {
      settle(ctx, gov, d, "refused", `could not meet ${what(ctx.next, d)}`);
      continue;
    }
    const postsMove = JSON.stringify(revised.portfolios) !== JSON.stringify(gov.agreement.portfolios);
    gov.agreement = { ...gov.agreement, ...revised };
    if (postsMove) gov.cabinet = buildCabinet(ctx.next, gov.agreement);
    settle(ctx, gov, d, "accepted", `met ${what(ctx.next, d)}`);
  }
}

/** Demands that lapse unanswered, and new demands (after satisfaction is updated). */
export function processPartnerDemands(ctx: TurnContext): void {
  for (const j of jurisdictionIds(ctx.next)) {
    const gov = governmentOf(ctx.next, j);
    if (!gov) continue;
    if (gov.status !== "active") {
      gov.demands = [];
      continue;
    }
    for (const d of gov.demands.filter((x) => x.expiresTurn < ctx.turn)) settle(ctx, gov, d, "lapsed", `left ${what(ctx.next, d)} unanswered`);
    if (nextElectionOf(ctx.next, j) - ctx.turn <= 2) continue;
    for (const p of [...gov.partyIds.slice(1), ...gov.supportPartyIds]) {
      if (p === gov.leadPartyId || ctx.humanPartyIds.has(p) || gov.demands.some((d) => d.partyId === p)) continue;
      const s = gov.partnerSatisfaction[p];
      if (s === undefined || s >= D.threshold || answeredRecently(ctx.prev as GameState, j, p, ctx.turn)) continue;
      if (ctx.rng("partnerDemand", j, p).next() >= D.chance * (D.threshold - s) / D.threshold) continue;
      const demand = demandOf(ctx.prev as GameState, gov, p);
      if (!demand) continue;
      const d: PartnerDemand = { id: `demand-${j}-${ctx.turn}-${p}`, partyId: p, demand, madeTurn: ctx.turn, expiresTurn: ctx.turn + D.answerQuarters };
      gov.demands = [...gov.demands, d];
      noteChange(ctx.next, gov, ctx.turn, `${what(ctx.next, d)} raised`);
      ctx.events.push({ kind: "partnerDemand", turn: ctx.turn, jurisdictionId: j, partyId: p, demandId: d.id, demand });
    }
  }
}
