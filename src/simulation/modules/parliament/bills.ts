/**
 * Bills: creation from templates, amendments, and how each party values a bill.
 *
 * A party's stance on a bill (utility of voting yes), computed for the party's
 * ideology or for one of its factions:
 *   policy      policyBase − distance(ideology, bill position)
 *             + manifestoBonus if the bill's area is a manifesto priority
 *   role        governing party, government bill: + governmentBillBonus
 *                 + agreementPriorityBonus if the area is in the coalition programme
 *                 − budgetCommitmentPenalty if the bill's fiscal direction breaks the agreed budget
 *               support party: + supportPartyBonus (+ supplyBonus on the budget)
 *                 + agreementPriorityBonus if the area is its concession
 *               opposition, government bill: − oppositionPenalty
 *               sponsor: + sponsorBonus
 *   electoral   electoralWeight × popularity of the bill with the party's own voters
 *   relations   relation with the sponsor / 400
 * The budget bill's policy term is replaced by 0.6 − distance to the government's centre.
 * `billMerit` is the policy and electoral terms alone: what NPCs weigh when choosing what to legislate.
 *
 * A repeal bill carries the position of the act it would end, and is judged inversely:
 *   policy = distance(ideology, act position) − policyBase,  electoral = −electoralWeight × popularity of the act
 * so a party that would have voted for the act votes against its repeal, and vice versa.
 *
 * The appropriation bill may carry a package (`BudgetPackage`); see `packageStance`.
 */
import { billTemplate, BUDGET_TEMPLATE_ID, REPEAL_TEMPLATE_ID } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { portfolioForArea } from "../../config/powers.js";
import { clamp, must } from "../../core/math.js";
import { turnToDate } from "../../core/calendar.js";
import {
  FEDERAL,
  type AmendmentKind,
  type Bill,
  type BillEffects,
  type BudgetPackage,
  type GameState,
  type Ideology,
  type JurisdictionId,
  type Party,
  type PartyId,
} from "../../model/types.js";
import { demographicsOf, governmentOf, ideologicalCentre, levelOf, mutualRelation, prioritiesIn } from "../../selectors.js";
import { fiscalImpact, proportionalChanges, revenueChangePp, spendingChangePp } from "../economy/fiscal.js";
import { headIdFor } from "../coalition/agreement.js";
import { ideologyDistance } from "../coalition/formCoalition.js";
import type { ScenarioConfig } from "../../config/schema.js";
import type { StanceFn } from "./voting.js";
import { votersView } from "./voting.js";
import { billStake, lobby } from "../interests/stakes.js";

const P = PARAMS.parliament;

export { fiscalImpact };

/** Whether a party may introduce government legislation: it leads an active government there. */
export function isGovernmentSponsor(game: GameState, partyId: PartyId, j: JurisdictionId): boolean {
  const gov = governmentOf(game, j);
  return gov?.status === "active" && gov.leadPartyId === partyId;
}

/** The minister responsible for an area, or the head of government. */
export function responsibleMinister(game: GameState, j: JurisdictionId, area: Bill["area"]): string | null {
  const gov = governmentOf(game, j);
  if (!gov) return null;
  const portfolio = portfolioForArea(levelOf(j), area);
  return gov.cabinet.find((c) => c.portfolio === portfolio)?.politicianId ?? gov.headId;
}

export function billId(j: JurisdictionId, turn: number, partyId: PartyId, templateId: string): string {
  return `bill-${j}-${turn}-${partyId}-${templateId}`;
}

export function createBill(game: GameState, j: JurisdictionId, partyId: PartyId, templateId: string, turn: number): Bill {
  const t = billTemplate(templateId);
  if (!t) throw new Error(`Unknown bill template ${templateId}`);
  const government = isGovernmentSponsor(game, partyId, j);
  const responsibleId = (government ? responsibleMinister(game, j, t.area) : null) ?? headIdFor(game, partyId, j) ?? must(game.parties, partyId).leaderId;
  return {
    id: billId(j, turn, partyId, templateId),
    templateId,
    title: t.title,
    description: t.description,
    jurisdictionId: j,
    kind: government ? "government" : "private",
    sponsorPartyId: partyId,
    responsibleId,
    area: t.area,
    ideology: { ...t.ideology },
    effects: structuredClone(t.effects),
    fiscalImpact: fiscalImpact(game, j, t.effects),
    benefits: [...t.benefits],
    disadvantages: [...t.disadvantages],
    implementationTurn: turn + 1 + (t.implementationLag ?? P.implementationLag),
    status: "introduced",
    introducedTurn: turn,
    statusHistory: [
      { turn, status: "draft" },
      { turn, status: "introduced" },
    ],
    amendments: [],
    vote: null,
    repeals: null,
    budgetPackage: null,
  };
}

export function repealBillId(j: JurisdictionId, turn: number, partyId: PartyId, policyId: string): string {
  return `repeal-${j}-${turn}-${partyId}-${policyId}`;
}

/** A bill ending an act in force (`policyId` is the act's bill id). */
export function createRepealBill(game: GameState, j: JurisdictionId, partyId: PartyId, policyId: string, turn: number): Bill {
  const act = must(game.bills, policyId);
  const government = isGovernmentSponsor(game, partyId, j);
  const responsibleId = (government ? responsibleMinister(game, j, act.area) : null) ?? headIdFor(game, partyId, j) ?? must(game.parties, partyId).leaderId;
  return {
    id: repealBillId(j, turn, partyId, policyId),
    templateId: REPEAL_TEMPLATE_ID,
    title: `Repeal of the ${act.title}`,
    description: `Ends the ${act.title} and reverses its budget changes.`,
    jurisdictionId: j,
    kind: government ? "government" : "private",
    sponsorPartyId: partyId,
    responsibleId,
    area: act.area,
    ideology: { ...act.ideology },
    effects: { category: act.effects.category, spending: {}, taxes: {}, targets: {}, sectors: {}, services: {}, rampQuarters: 0, durationQuarters: 0 },
    fiscalImpact: -fiscalImpact(game, j, act.effects),
    benefits: [...act.disadvantages.map((d) => `Ends: ${d}`)],
    disadvantages: [...act.benefits.map((b) => `Loses: ${b}`)],
    implementationTurn: turn + 1 + P.repealLag,
    status: "introduced",
    introducedTurn: turn,
    statusHistory: [
      { turn, status: "draft" },
      { turn, status: "introduced" },
    ],
    amendments: [],
    vote: null,
    repeals: policyId,
    budgetPackage: null,
  };
}

/** The spending and tax changes a budget package makes in a jurisdiction. */
export function packageEffects(game: GameState, j: JurisdictionId, pkg: BudgetPackage): Pick<BillEffects, "spending" | "taxes"> {
  const spread = proportionalChanges(game, j, pkg.focus ? 0 : pkg.spendingChange, pkg.taxChange);
  return { spending: pkg.focus ? { [pkg.focus]: pkg.spendingChange } : spread.spending, taxes: spread.taxes };
}

/** The annual appropriation bill that keeps a government in supply, with the year's package (if any). */
export function createBudgetBill(game: GameState, j: JurisdictionId, turn: number, pkg: BudgetPackage | null = null): Bill {
  const gov = governmentOf(game, j);
  if (!gov) throw new Error(`No government in ${j} to present a budget`);
  const year = turnToDate(turn + 1, game.startYear).year;
  const area = j === FEDERAL ? "nationalTaxation" : "stateAdministration";
  const changes = pkg ? packageEffects(game, j, pkg) : { spending: {}, taxes: {} };
  const effects: BillEffects = {
    category: "governance", ...changes, targets: {}, sectors: {}, services: {}, rampQuarters: 0, durationQuarters: null,
  };
  return {
    id: billId(j, turn, gov.leadPartyId, BUDGET_TEMPLATE_ID),
    templateId: BUDGET_TEMPLATE_ID,
    title: `Appropriation Act ${year}`,
    description: "Authorises government spending for the coming year.",
    jurisdictionId: j,
    kind: "budget",
    sponsorPartyId: gov.leadPartyId,
    responsibleId: responsibleMinister(game, j, area) ?? gov.headId,
    area,
    ideology: ideologicalCentre(game, j, gov.partyIds),
    effects,
    fiscalImpact: fiscalImpact(game, j, effects),
    benefits: ["Keeps public services funded"],
    disadvantages: [],
    // Voted on next quarter; its package changes the budget the quarter after.
    implementationTurn: turn + 2,
    status: "introduced",
    introducedTurn: turn,
    statusHistory: [
      { turn, status: "draft" },
      { turn, status: "introduced" },
    ],
    amendments: [],
    vote: null,
    repeals: null,
    budgetPackage: pkg,
  };
}

/** Fiscal direction of a package on the fiscal-stance scale: positive is a smaller state (cuts), clamped to ±1. */
export function packageDirection(pkg: BudgetPackage): number {
  return clamp(-(pkg.spendingChange + pkg.taxChange) / PARAMS.budgetPackage.scale, -1, 1);
}

/** How much a party likes a budget package against a neutral budget: positive when it moves the way the party wants. */
export function packageStance(party: Party, pkg: BudgetPackage | null): number {
  if (!pkg) return 0;
  const stance = party.manifesto.fiscalStance;
  return -PARAMS.budgetPackage.weight * (Math.abs(packageDirection(pkg) - stance) - Math.abs(stance));
}

// --- Amendments ---------------------------------------------------------------

function towardCentre(i: Ideology, factor: number): Ideology {
  return { economic: i.economic * factor, social: i.social * factor };
}

function scale<K extends string>(r: Partial<Record<K, number>>, factor: number): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const [k, v] of Object.entries(r) as Array<[K, number | undefined]>) out[k] = (v ?? 0) * factor;
  return out;
}

/** Budget changes scale by `fiscal`; economic, sector and service effects by `benefit`. */
function scaleEffects(e: BillEffects, fiscal: number, benefit: number): BillEffects {
  return {
    ...e,
    spending: scale(e.spending, fiscal),
    taxes: scale(e.taxes, fiscal),
    targets: scale(e.targets, benefit),
    sectors: scale(e.sectors, benefit),
    services: scale(e.services, benefit),
  };
}

/**
 * What an amendment does to a bill:
 * - scaleDown: half the budget change, 60 % of the other effects, position 40 % closer to the centre.
 * - expand: 1.5× the fiscal change, 1.3× the benefits, position 30 % further out (capped).
 * - delay: implementation `amendmentDelay` quarters later.
 */
export function amendedBill(game: GameState, bill: Bill, kind: AmendmentKind): Bill {
  const next = structuredClone(bill);
  if (kind === "scaleDown") {
    next.effects = scaleEffects(bill.effects, 0.5, 0.6);
    next.ideology = towardCentre(bill.ideology, 0.6);
  } else if (kind === "expand") {
    next.effects = scaleEffects(bill.effects, 1.5, 1.3);
    next.ideology = { economic: clamp(bill.ideology.economic * 1.3, -1, 1), social: clamp(bill.ideology.social * 1.3, -1, 1) };
  } else {
    next.implementationTurn = bill.implementationTurn + P.amendmentDelay;
  }
  next.fiscalImpact = fiscalImpact(game, bill.jurisdictionId, next.effects);
  return next;
}

// --- Party stances --------------------------------------------------------------

function breaksBudgetCommitment(game: GameState, bill: Bill): boolean {
  const gov = governmentOf(game, bill.jurisdictionId);
  if (!gov) return false;
  const b = gov.agreement.budget;
  const spending = spendingChangePp(bill.effects);
  const revenue = revenueChangePp(game, bill.jurisdictionId, bill.effects);
  return (b.spendingChange < 0 && spending > 0) || (b.taxChange <= 0 && revenue > 0) || (b.taxChange > 0 && revenue < 0);
}

function roleTerm(game: GameState, bill: Bill, party: Party): number {
  const gov = governmentOf(game, bill.jurisdictionId);
  let term = 0;
  if (bill.sponsorPartyId === party.id) term += P.sponsorBonus;
  if (!gov) return term;
  const governmentBill = bill.kind !== "private";
  if (gov.partyIds.includes(party.id)) {
    if (governmentBill) {
      term += P.governmentBillBonus;
      if (gov.agreement.priorities.includes(bill.area)) term += P.agreementPriorityBonus;
      if (bill.kind === "budget") term += P.supplyBonus;
    }
    if (breaksBudgetCommitment(game, bill)) term -= P.budgetCommitmentPenalty;
  } else if (gov.supportPartyIds.includes(party.id)) {
    if (governmentBill) term += P.supportPartyBonus;
    if (bill.kind === "budget") term += P.supplyBonus;
    if (gov.agreement.supportConcessions[party.id] === bill.area) term += P.agreementPriorityBonus;
  } else if (governmentBill) {
    term -= P.oppositionPenalty;
  }
  return term;
}

/**
 * What a bill is worth to a party on its merits: the policy and electoral terms and the pull of its friendly
 * interests (interests/stakes.ts `lobby`), without its role in parliament.
 */
export function billMerit(game: GameState, config: ScenarioConfig, bill: Bill): StanceFn {
  const demographics = demographicsOf(game, bill.jurisdictionId);
  const repeal = bill.repeals !== null;
  return (party: Party, ideology: Ideology) => {
    const policy = repeal
      ? ideologyDistance(ideology, bill.ideology) - P.policyBase
      : P.policyBase - ideologyDistance(ideology, bill.ideology) +
        (bill.kind !== "budget" && prioritiesIn(game, party.id, bill.jurisdictionId).includes(bill.area) ? P.manifestoBonus : 0);
    const electoral = bill.kind === "budget" ? 0 : (repeal ? -1 : 1) * P.electoralWeight * votersView(demographics, config.groups, party, bill.ideology);
    return policy + electoral + lobby(game, party.id, (def) => billStake(game, bill, def));
  };
}

export function billStance(game: GameState, config: ScenarioConfig, bill: Bill): StanceFn {
  const merit = billMerit(game, config, bill);
  return (party: Party, ideology: Ideology) => {
    const relation = bill.sponsorPartyId === party.id ? 0 : mutualRelation(game, party.id, bill.sponsorPartyId) / 400;
    return merit(party, ideology) + roleTerm(game, bill, party) + relation;
  };
}

/**
 * Stance on an amendment: 3 × (stance on the amended bill − stance on the bill as it stands),
 * +1 for the proposer, −1 for the sponsor (unless it proposed it), −0.1 for other governing
 * parties when an outsider amends a government bill.
 */
export function amendmentStance(game: GameState, config: ScenarioConfig, bill: Bill, amended: Bill, proposerId: PartyId): StanceFn {
  const before = billStance(game, config, bill);
  const after = billStance(game, config, amended);
  const gov = governmentOf(game, bill.jurisdictionId);
  return (party, ideology) => {
    let u = after(party, ideology) - before(party, ideology);
    // The proposer backs its amendment; the sponsor defends its bill as introduced.
    if (party.id === proposerId) u += 1;
    else if (party.id === bill.sponsorPartyId) u -= 1;
    else if (bill.kind !== "private" && gov?.partyIds.includes(party.id) && !gov.partyIds.includes(proposerId)) u -= 0.1;
    return u * 3;
  };
}
