/**
 * The legislative process: DRAFT → INTRODUCED → DEBATE → AMENDMENTS → VOTE →
 * ENACTED / REJECTED (or LAPSED).
 *
 * A bill is drafted and introduced in one quarter. In the next quarter it is
 * debated, amendments tabled by any party are voted on one by one (in party
 * order; once an amendment of a kind has carried, later ones of the same kind
 * are moot), and the amended bill is put to a final vote (more yes than no). Government bills
 * lapse if the government that introduced them is no longer in office.
 *
 * Consequences:
 * - Enacted bills take effect at their implementation quarter (see policies.ts).
 * - Every party's vote moves its support in proportion to
 *     voteConsequence × salience(area) × net yes share × (½ public view + ½ own voters' view)
 *   so opposing a popular bill costs, opposing an unpopular one pays.
 * - Rebellions cost the party credibility.
 * - Defeat of the budget bill means loss of supply: the government falls.
 *   Supply votes follow confidence: parties judge the budget with the
 *   investiture rule applied to the sitting government, without dissent.
 * Each government presents a budget in the fourth quarter of every year.
 */
import { BUDGET_TEMPLATE_ID } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type Bill, type BillStatus, type EnactedPolicy, type GameState, type VoteChoice, type VoteResult } from "../../model/types.js";
import { areaSalience, gdpOf, governmentOf, jurisdictionIds, nationalUnemployment, nationalWeight, statesIn } from "../../selectors.js";
import { serviceQualityIn } from "../policies/effects.js";
import { AREA_TO_SERVICE } from "../services/update.js";
import type { TurnContext } from "../../turn/context.js";
import { addSupport, whipsOf } from "../../turn/context.js";
import { endGovernment } from "../government/formGovernment.js";
import { investitureThreshold, toleranceStance } from "../coalition/formation.js";
import { recordDefections } from "../coalition/stability.js";
import { amendedBill, amendmentStance, billStance, createBill, createBudgetBill } from "./bills.js";
import { debate, deficitRatio } from "./opposition.js";
import { conductVote, publicView, rebelsIn, votersView } from "./voting.js";

const P = PARAMS.parliament;

function advance(bill: Bill, status: BillStatus, turn: number, note?: string): void {
  bill.status = status;
  bill.statusHistory.push(note ? { turn, status, note } : { turn, status });
}

function billWhips(ctx: TurnContext, billId: string): Record<string, VoteChoice> {
  const out: Record<string, VoteChoice> = {};
  for (const w of whipsOf(ctx)) if (w.target.kind === "bill" && w.target.billId === billId) out[w.partyId] = w.choice;
  return out;
}

function shouldLapse(ctx: TurnContext, bill: Bill): boolean {
  if (bill.kind === "private") return false;
  const gov = governmentOf(ctx.next, bill.jurisdictionId);
  return !gov || gov.status !== "active" || gov.leadPartyId !== bill.sponsorPartyId || gov.formedTurn > bill.introducedTurn;
}

function runAmendments(ctx: TurnContext, bill: Bill): Bill {
  let current = bill;
  const proposals = ctx.accepted.flatMap((a) => (a.type === "proposeAmendment" && a.billId === bill.id ? [a] : []));
  for (const a of proposals) {
    // Each kind of amendment can change a bill once: a second "scale down" would be moot.
    if (current.amendments.some((x) => x.kind === a.kind && x.passed)) continue;
    const candidate = amendedBill(ctx.next, current, a.kind);
    const result = conductVote(ctx.next, bill.jurisdictionId, amendmentStance(ctx.next, ctx.config, current, candidate, a.partyId), {
      turn: ctx.turn, rule: "relative", dissent: true,
    });
    ctx.events.push({ kind: "amendmentVote", turn: ctx.turn, billId: bill.id, partyId: a.partyId, amendment: a.kind, result });
    const passed = result.passed;
    current = passed ? { ...candidate, amendments: [...current.amendments, { partyId: a.partyId, kind: a.kind, passed }] }
      : { ...current, amendments: [...current.amendments, { partyId: a.partyId, kind: a.kind, passed }] };
  }
  return current;
}

function voteConsequences(ctx: TurnContext, bill: Bill, result: VoteResult): void {
  if (bill.kind === "budget") return;
  for (const state of statesIn(ctx.next, bill.jurisdictionId)) {
    const salience = areaSalience(state.demographics, ctx.config.groups, bill.area);
    const general = publicView(state.demographics, ctx.config.groups, bill.ideology);
    for (const v of result.byParty) {
      const party = must(ctx.next.parties, v.partyId);
      if (!(party.id in state.support)) continue;
      const net = (v.yes - v.no) / Math.max(1, v.yes + v.no + v.abstain);
      const own = votersView(state.demographics, ctx.config.groups, party, bill.ideology);
      addSupport(ctx, [state.id], party.id, P.voteConsequence * salience * net * (0.5 * general + 0.5 * own));
    }
  }
}

function recordRebellions(ctx: TurnContext, bill: Bill, result: VoteResult): void {
  for (const v of result.byParty) {
    const rebels = rebelsIn(v);
    if (rebels === 0) continue;
    const party = must(ctx.next.parties, v.partyId);
    const share = rebels / (v.yes + v.no + v.abstain);
    party.credibility = clamp(party.credibility - P.rebellionCredibilityCost * share * 10 * nationalWeight(ctx.next, bill.jurisdictionId), 0, 100);
    ctx.events.push({ kind: "rebellion", turn: ctx.turn, partyId: v.partyId, subject: bill.title, rebels });
  }
}

function relationsAfterVote(ctx: TurnContext, bill: Bill, result: VoteResult): void {
  const sponsor = must(ctx.next.parties, bill.sponsorPartyId);
  for (const v of result.byParty) {
    if (v.partyId === bill.sponsorPartyId || v.whip === "abstain") continue;
    // Relations warm slowly through support and sour quickly through opposition.
    const delta = v.whip === "yes" ? 0.25 : -1;
    const other = must(ctx.next.parties, v.partyId);
    sponsor.relations[v.partyId] = clamp((sponsor.relations[v.partyId] ?? 0) + delta, -100, 100);
    other.relations[sponsor.id] = clamp((other.relations[sponsor.id] ?? 0) + delta, -100, 100);
  }
}

/** The record of an enacted bill, with the conditions it was enacted in. */
export function enactPolicy(game: GameState, bill: Bill, turn: number): EnactedPolicy {
  const gdp = gdpOf(game, bill.jurisdictionId);
  const unemployment = bill.jurisdictionId === FEDERAL ? nationalUnemployment(game) : must(game.states, bill.jurisdictionId).economy.unemployment;
  return {
    billId: bill.id,
    title: bill.title,
    jurisdictionId: bill.jurisdictionId,
    area: bill.area,
    effects: structuredClone(bill.effects),
    enactedTurn: turn,
    startTurn: bill.implementationTurn,
    atEnactment: {
      gdp,
      unemployment,
      deficitToGdp: deficitRatio(game, bill.jurisdictionId),
      serviceQuality: serviceQualityIn(game, bill.jurisdictionId, AREA_TO_SERVICE[bill.area] ?? null),
    },
    cumulativeCost: 0,
    resistedBy: [],
  };
}

function decide(ctx: TurnContext, original: Bill): void {
  const turn = ctx.turn;
  advance(original, "debate", turn);
  debate(ctx, original);
  advance(original, "amendments", turn);
  const bill = runAmendments(ctx, original);
  advance(bill, "vote", turn);
  // Supply follows confidence: parties judge the budget by whether they tolerate the government.
  const tolerance = bill.kind === "budget" ? toleranceStance(ctx.next, bill.jurisdictionId) : null;
  const result = tolerance
    ? conductVote(ctx.next, bill.jurisdictionId, tolerance, { turn, rule: "relative", whips: billWhips(ctx, bill.id), dissent: false, threshold: investitureThreshold() })
    : conductVote(ctx.next, bill.jurisdictionId, billStance(ctx.next, ctx.config, bill), { turn, rule: "relative", whips: billWhips(ctx, bill.id), dissent: true });
  bill.vote = result;
  advance(bill, result.passed ? "enacted" : "rejected", turn, `${result.yes}–${result.no} (${result.abstain} abstained)`);
  ctx.next.bills[bill.id] = bill;
  ctx.events.push({ kind: "billVote", turn, billId: bill.id, result });
  voteConsequences(ctx, bill, result);
  recordRebellions(ctx, bill, result);
  relationsAfterVote(ctx, bill, result);

  if (result.passed && bill.kind !== "budget") {
    ctx.next.policies.push(enactPolicy(ctx.next, bill, turn));
    ctx.effects.enactedBillIds.push(bill.id);
  }
  if (!result.passed && bill.kind === "budget") {
    recordDefections(ctx.next, bill.jurisdictionId, result, "no");
    ctx.events.push(...endGovernment(ctx.next, bill.jurisdictionId, "budgetDefeat", turn));
  }
}

/** Decide bills introduced in earlier quarters. */
export function processBills(ctx: TurnContext): void {
  for (const id of sortedKeys(ctx.next.bills)) {
    const bill = must(ctx.next.bills, id);
    if (bill.status !== "introduced" || bill.introducedTurn >= ctx.turn) continue;
    if (shouldLapse(ctx, bill)) advance(bill, "lapsed", ctx.turn, "the government that introduced it left office");
    else decide(ctx, bill);
  }
}

function introduce(ctx: TurnContext, bill: Bill): void {
  ctx.next.bills[bill.id] = bill;
  ctx.events.push({ kind: "billIntroduced", turn: ctx.turn, billId: bill.id });
}

/** Introduce bills submitted this quarter, and the annual budget in the fourth quarter. */
export function introduceBills(ctx: TurnContext): void {
  for (const a of ctx.accepted) {
    if (a.type !== "introduceBill") continue;
    const bill = createBill(ctx.next, a.jurisdictionId, a.partyId, a.templateId, ctx.turn);
    const gov = governmentOf(ctx.next, a.jurisdictionId);
    if (gov?.leadPartyId === a.partyId && gov.status !== "active") {
      // The government fell earlier this quarter; a caretaker cannot introduce bills.
      bill.status = "lapsed";
      bill.statusHistory = [{ turn: ctx.turn, status: "draft" }, { turn: ctx.turn, status: "lapsed", note: "the government fell before it could be introduced" }];
      ctx.next.bills[bill.id] = bill;
      continue;
    }
    introduce(ctx, bill);
  }
  if (ctx.turn % 4 !== 3) return;
  for (const j of jurisdictionIds(ctx.next)) {
    const gov = governmentOf(ctx.next, j);
    if (gov?.status !== "active") continue;
    const budget = createBudgetBill(ctx.next, j, ctx.turn);
    if (!ctx.next.bills[budget.id]) introduce(ctx, budget);
  }
}

export { BUDGET_TEMPLATE_ID };
