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
 * Each government presents a budget in the fourth quarter of every year. The
 *   lead party may give it a package (`setBudgetPackage`); every party adds its
 *   view of the package (`packageStance`) to whether it tolerates the government.
 *   An enacted package is recorded as a permanent act and changes the budget at its start.
 *
 * Repeal and replacement:
 * - An enacted repeal bill ends its act `repealLag` quarters later (`endTurn`).
 * - An enacted act replaces any opposing act in force in the same jurisdiction
 *   (`OPPOSING_ACTS`): the old act ends in the quarter the new one starts.
 * - Either way the old act's budget changes are reversed once (policies/effects.ts).
 *
 * Every enacted act carries the implementation capacity at enactment
 * (policies/implementation.ts): its delivery and stretched phase-in.
 */
import { BUDGET_TEMPLATE_ID, opposedTemplates } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type Bill, type BillStatus, type EnactedPolicy, type GameState, type PartyId, type VoteChoice, type VoteResult } from "../../model/types.js";
import { areaSalience, gdpOf, governmentOf, jurisdictionIds, nationalUnemployment, nationalWeight, statesIn } from "../../selectors.js";
import { liveAct, serviceQualityIn } from "../policies/effects.js";
import { implementationCapacity, stretchedRamp } from "../policies/implementation.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { AREA_TO_SERVICE } from "../services/update.js";
import type { TurnContext } from "../../turn/context.js";
import { addSupport, whipsOf } from "../../turn/context.js";
import { endGovernment } from "../government/formGovernment.js";
import { investitureThreshold, toleranceStance } from "../coalition/formation.js";
import { recordDefections } from "../coalition/stability.js";
import { amendedBill, amendmentStance, billStance, createBill, createBudgetBill, createRepealBill, packageStance } from "./bills.js";
import { debate, deficitRatio } from "./opposition.js";
import { conductVote, publicView, rebelsIn, votersView, type StanceFn } from "./voting.js";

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
    // A repeal is as popular as the act it ends is unpopular.
    const sign = bill.repeals !== null ? -1 : 1;
    const general = sign * publicView(state.demographics, ctx.config.groups, bill.ideology);
    for (const v of result.byParty) {
      const party = must(ctx.next.parties, v.partyId);
      if (!(party.id in state.support)) continue;
      const net = (v.yes - v.no) / Math.max(1, v.yes + v.no + v.abstain);
      const own = sign * votersView(state.demographics, ctx.config.groups, party, bill.ideology);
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

/** The record of an enacted bill, with the conditions it was enacted in and the capacity to implement it. */
export function enactPolicy(game: GameState, config: ScenarioConfig, bill: Bill, turn: number): EnactedPolicy {
  const gdp = gdpOf(game, bill.jurisdictionId);
  const budget = bill.kind === "budget";
  const capacity = budget ? 1 : implementationCapacity(game, config, bill.jurisdictionId, bill.responsibleId, turn).capacity;
  const effects = structuredClone(bill.effects);
  effects.rampQuarters = stretchedRamp(effects.rampQuarters, capacity);
  const unemployment = bill.jurisdictionId === FEDERAL ? nationalUnemployment(game) : must(game.states, bill.jurisdictionId).economy.unemployment;
  return {
    billId: bill.id,
    title: bill.title,
    jurisdictionId: bill.jurisdictionId,
    area: bill.area,
    effects,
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
    delivery: capacity,
    endTurn: null,
    endedBy: null,
  };
}

/** End an act: from `endTurn` on it no longer applies, and its budget changes are reversed then. */
function endAct(ctx: TurnContext, policyId: string, endTurn: number, byBillId: string): void {
  const act = ctx.next.policies.find((p) => p.billId === policyId);
  if (!act || act.endTurn !== null) return;
  act.endTurn = endTurn;
  act.endedBy = byBillId;
}

/** What an enacted bill does to the statute book. */
function enact(ctx: TurnContext, bill: Bill, turn: number): void {
  if (bill.repeals !== null) {
    endAct(ctx, bill.repeals, bill.implementationTurn, bill.id);
    return;
  }
  if (bill.kind === "budget") {
    const changes = Object.keys(bill.effects.spending).length + Object.keys(bill.effects.taxes).length;
    if (changes > 0) ctx.next.policies.push(enactPolicy(ctx.next, ctx.config, bill, turn));
    return;
  }
  for (const other of opposedTemplates(bill.templateId)) {
    const act = liveAct(ctx.next, bill.jurisdictionId, other, turn + 1);
    if (act) endAct(ctx, act.billId, bill.implementationTurn, bill.id);
  }
  ctx.next.policies.push(enactPolicy(ctx.next, ctx.config, bill, turn));
  ctx.effects.enactedBillIds.push(bill.id);
}

/**
 * The final vote on a bill. Supply follows confidence: parties judge a budget by whether they tolerate the government
 * (no dissent, investiture threshold); other bills on their merits, with rebels.
 */
export function billVote(game: GameState, config: ScenarioConfig, bill: Bill, turn: number, whips: Record<PartyId, VoteChoice> = {}): VoteResult {
  const tolerance = bill.kind === "budget" ? toleranceStance(game, bill.jurisdictionId) : null;
  return tolerance
    ? conductVote(game, bill.jurisdictionId, supplyStance(tolerance, bill), { turn, rule: "relative", whips, dissent: false, threshold: investitureThreshold() })
    : conductVote(game, bill.jurisdictionId, billStance(game, config, bill), { turn, rule: "relative", whips, dissent: true });
}

function decide(ctx: TurnContext, original: Bill): void {
  const turn = ctx.turn;
  advance(original, "debate", turn);
  debate(ctx, original);
  advance(original, "amendments", turn);
  const bill = runAmendments(ctx, original);
  advance(bill, "vote", turn);
  const result = billVote(ctx.next, ctx.config, bill, turn, billWhips(ctx, bill.id));
  bill.vote = result;
  advance(bill, result.passed ? "enacted" : "rejected", turn, `${result.yes}–${result.no} (${result.abstain} abstained)`);
  ctx.next.bills[bill.id] = bill;
  ctx.events.push({ kind: "billVote", turn, billId: bill.id, result });
  voteConsequences(ctx, bill, result);
  recordRebellions(ctx, bill, result);
  relationsAfterVote(ctx, bill, result);

  if (result.passed) enact(ctx, bill, turn);
  if (!result.passed && bill.kind === "budget") {
    recordDefections(ctx.next, bill.jurisdictionId, result, "no");
    ctx.events.push(...endGovernment(ctx.next, bill.jurisdictionId, "budgetDefeat", turn));
  }
}

/** Supply follows confidence, adjusted by each party's view of the year's package. */
export function supplyStance(tolerance: StanceFn, bill: Bill): StanceFn {
  return (party, ideology) => tolerance(party, ideology) + packageStance(party, bill.budgetPackage);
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

/** A bill already before parliament that would do the same: the same act, or a repeal of the same act. */
function duplicateOf(ctx: TurnContext, bill: Bill): Bill | undefined {
  return Object.values(ctx.next.bills).find((b) => b.status === "introduced" && b.jurisdictionId === bill.jurisdictionId &&
    b.templateId === bill.templateId && b.repeals === bill.repeals && b.id !== bill.id);
}

function introduce(ctx: TurnContext, bill: Bill): void {
  if (bill.kind !== "budget" && duplicateOf(ctx, bill)) {
    // Another party introduced the same measure earlier this quarter: parliament takes up that one.
    bill.status = "lapsed";
    bill.statusHistory = [{ turn: ctx.turn, status: "draft" }, { turn: ctx.turn, status: "lapsed", note: "an identical bill was introduced first" }];
    ctx.next.bills[bill.id] = bill;
    return;
  }
  ctx.next.bills[bill.id] = bill;
  ctx.events.push({ kind: "billIntroduced", turn: ctx.turn, billId: bill.id });
}

/** Introduce bills submitted this quarter, and the annual budget in the fourth quarter. */
export function introduceBills(ctx: TurnContext): void {
  for (const a of ctx.accepted) {
    if (a.type !== "introduceBill" && a.type !== "introduceRepeal") continue;
    const bill = a.type === "introduceBill"
      ? createBill(ctx.next, a.jurisdictionId, a.partyId, a.templateId, ctx.turn)
      : createRepealBill(ctx.next, a.jurisdictionId, a.partyId, a.policyId, ctx.turn);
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
    const pkg = ctx.accepted.find((a): a is Extract<typeof a, { type: "setBudgetPackage" }> =>
      a.type === "setBudgetPackage" && a.jurisdictionId === j && a.partyId === gov.leadPartyId)?.package ?? null;
    const budget = createBudgetBill(ctx.next, j, ctx.turn, pkg);
    if (!ctx.next.bills[budget.id]) introduce(ctx, budget);
  }
}

export { BUDGET_TEMPLATE_ID };
