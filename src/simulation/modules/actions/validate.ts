/**
 * Action validation. Every party's actions, the player's included, pass through
 * `validateActions` against the previous-quarter snapshot.
 *
 * Actions are considered in a canonical order (party id, then submission order
 * within the party), so the outcome never depends on who submitted first.
 * Answering coalition offers and programme invitations and issuing whip instructions are free; every other action
 * counts towards a quarterly limit in the jurisdiction it belongs to
 * (`actionJurisdiction`): maxActionsPerParty for federal and party-wide
 * business, maxStateActions for each state, so a party's state branches act
 * alongside its national leadership rather than competing for its time.
 * Money spent in a state comes from the branch first, then the national party.
 * Campaign spending in a state is capped over four quarters (finance.ts).
 * Big moves cost `PARAMS.actions.bigMoveCost` slots (`actionCost`): a no-confidence motion, a repeal
 * bill, a treaty proposal, a challenge to the federation, a leadership challenge and leading a breakaway. They take the
 * time and political capital of several ordinary actions.
 * Internal party business (leadership, factions, discipline, officials, courting interests) counts
 * as federal and party business; candidate selection and organising count in
 * the jurisdiction concerned.
 */
import { billTemplate } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { canActOn, canFund, canLevy, portfoliosFor } from "../../config/powers.js";
import { budgetOf, revenueRatio, taxRate, totalSpendingRatio } from "../economy/fiscal.js";
import { inForceIn } from "../policies/effects.js";
import { crisisMoveProblem, responseProblem } from "../events/crises.js";
import { answerProblem, proposeProblem } from "../federal-state/programmes.js";
import { challengeProblem } from "../federal-state/relations.js";
import { challengeLeaderProblem, endorseProblem, resignProblem } from "../parties/leadership.js";
import { concessionProblem } from "../parties/factions.js";
import { courtProblem } from "../interests/interests.js";
import { positionProblem } from "../parties/positioning.js";
import { packageProblem, repealProblem } from "../parliament/statute.js";
import { selectionProblem, slateOutcome } from "../parties/candidates.js";
import { campaignRoom } from "../parties/finance.js";
import { standingOrdersProblem } from "../parties/standing.js";
import { appointProblem, organizeCost, organizeProblem } from "../parties/organizing.js";
import {
  FEDERAL,
  VERIDIA,
  type Action,
  type ActionOutcome,
  type ActionType,
  type DepartmentId,
  type GameState,
  type JurisdictionId,
  type TaxId,
  type PartyId,
} from "../../model/types.js";
import { contestsState, formationOf, governmentOf, jurisdictionIds, legislatureOf, levelOf } from "../../selectors.js";
import { ministerPool, validateTerms } from "../coalition/agreement.js";
import { ActionSchema } from "./schema.js";
import { foreignActionProblem } from "../international/actions.js";
import { getScenario } from "../../config/index.js";
import { appointmentProblem } from "../government/reshuffle.js";
import { withdrawalProblem } from "../parliament/withdrawal.js";
import { answerProblem as demandAnswerProblem } from "../coalition/demands.js";
import { branchCost, expansionProblem, nationalProblem } from "../parties/expansion.js";
import { breakawayProblem } from "../parties/splits.js";
import { answerMergerProblem, mergerProblem } from "../parties/mergers.js";

interface PartyBudget {
  /** Counted actions so far, by jurisdiction. */
  counts: Map<JurisdictionId, number>;
  cash: number;
  branchCash: Record<string, number>;
  used: Set<string>;
  /** Campaign spending allowed in each state, left this quarter. */
  campaignRoom: Record<string, number>;
}

/** The jurisdiction whose action limit an action counts against. */
export function actionJurisdiction(game: GameState, a: Action): JurisdictionId {
  switch (a.type) {
    case "setPriority":
    case "adjustBudget":
    case "adjustSpending":
    case "adjustTax":
    case "withdrawFromGovernment":
    case "introduceBill":
    case "introduceRepeal":
    case "setBudgetPackage":
    case "tableMotion":
    case "askQuestion":
    case "scrutinizeSpending":
    case "criticismCampaign":
    case "appointShadowCabinet":
    case "appointMinister":
    case "answerDemand":
      return a.jurisdictionId;
    case "withdrawBill":
      return game.bills[a.billId]?.jurisdictionId ?? FEDERAL;
    case "campaign":
    case "organize":
    case "answerProgramme":
    case "challengeFederal":
      return a.stateId;
    case "proposeGovernment":
    case "renegotiate":
      return a.terms.jurisdictionId;
    case "selectCandidates":
      return a.jurisdictionId;
    case "proposeAmendment":
      return game.bills[a.billId]?.jurisdictionId ?? FEDERAL;
    case "respondToCrisis": {
      const check = responseProblem(game, a.partyId, a.crisisId, a.response);
      return typeof check === "string" ? FEDERAL : check.jurisdictionId;
    }
    case "crisisOpposition":
      return game.crises.find((c) => c.id === a.crisisId)?.jurisdictionId ?? FEDERAL;
    case "fundraise":
    case "challengeLeader":
    case "endorseCandidate":
    case "resignLeader":
    case "negotiateFaction":
    case "courtInterest":
    case "setDiscipline":
    case "setStandingOrders":
    case "reposition":
    case "emphasise":
    case "appointOfficial":
    case "proposeProgramme":
    case "respondToOffer":
    case "setWhip":
    // Foreign affairs are a federal power (config/powers.ts).
    case "proposeAgreement":
    case "answerAgreement":
    case "withdrawAgreement":
    case "sanctions":
    case "ambassador":
    case "diplomaticTalks":
    case "humanitarianAid":
    // Founding branches and going national are party-wide decisions.
    case "establishBranch":
    case "goNational":
    case "leadBreakaway":
    case "proposeMerger":
    case "answerMerger":
      return FEDERAL;
  }
}

/** Counted actions a party may take per quarter in a jurisdiction. */
export function actionLimit(j: JurisdictionId): number {
  return j === FEDERAL ? PARAMS.actions.maxActionsPerParty : PARAMS.states.maxStateActions;
}

/** Spend in a state (branch first) or nationally; a reason if the money is not there. */
function spend(budget: PartyBudget, stateId: string | null, amount: number): Check {
  const branch = stateId ? (budget.branchCash[stateId] ?? 0) : 0;
  if (amount > budget.cash + branch) return `insufficient funds (available $${Math.floor(budget.cash + branch)})`;
  const fromBranch = Math.min(branch, amount);
  if (stateId) budget.branchCash[stateId] = branch - fromBranch;
  budget.cash -= amount - fromBranch;
  return null;
}

type Check = string | null;

const FREE_ACTIONS: ReadonlySet<ActionType> = new Set(["respondToOffer", "setWhip", "answerProgramme", "answerAgreement", "setStandingOrders", "answerDemand", "answerMerger"]);

/** Action slots an action uses: 0 for answers and whips, bigMoveCost for big moves, otherwise 1. */
export function actionCost(a: Action): number {
  if (FREE_ACTIONS.has(a.type)) return 0;
  if ((a.type === "campaign" || a.type === "askQuestion") && a.standing) return 0;
  const big = (a.type === "tableMotion" && a.kind === "noConfidence") || a.type === "introduceRepeal" || a.type === "proposeAgreement" ||
    a.type === "challengeFederal" || a.type === "challengeLeader" || a.type === "leadBreakaway";
  return big ? PARAMS.actions.bigMoveCost : 1;
}

function jurisdictionExists(game: GameState, j: JurisdictionId): Check {
  return j === FEDERAL || game.states[j] ? null : `unknown jurisdiction ${j}`;
}

function hasSeats(game: GameState, partyId: PartyId, j: JurisdictionId): Check {
  return (legislatureOf(game, j).seats[partyId] ?? 0) > 0 ? null : `${partyId} has no seats in the ${j} legislature`;
}

function leadsGovernment(game: GameState, partyId: PartyId, j: JurisdictionId): Check {
  const gov = governmentOf(game, j);
  if (gov?.leadPartyId !== partyId) return `only the party leading the ${j} government can do this`;
  if (gov.status !== "active") return `the ${j} government is only a caretaker`;
  return null;
}

/** Opposition business: needs seats, an active government, and not being in it. */
function inOpposition(game: GameState, partyId: PartyId, j: JurisdictionId): Check {
  const problem = jurisdictionExists(game, j) ?? hasSeats(game, partyId, j);
  if (problem) return problem;
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active") return `there is no active ${j} government to hold to account`;
  if (gov.partyIds.includes(partyId)) return "governing parties cannot do this";
  return null;
}

function areaAllowed(j: JurisdictionId, area: string): Check {
  const level = levelOf(j);
  return canActOn(level, area as Parameters<typeof canActOn>[1]) ? null : `${area} is not a ${level} power`;
}

function once(budget: PartyBudget, key: string, what: string): Check {
  if (budget.used.has(key)) return `${what} already done this quarter`;
  budget.used.add(key);
  return null;
}

// --- Amount bounds ---------------------------------------------------------------------------------
// The ranges the checks below accept for a budget or tax change now, in the action's units (pp of GDP, rate points),
// within the schema's per-action limits. The catalogue offers exactly these; the checks use them, so the two agree.

export interface Bounds {
  min: number;
  max: number;
}

/** Room for rounding: a change that lands exactly on a bound is accepted. */
const SLACK = 1e-9;
const within = (x: number, b: Bounds) => x >= b.min - SLACK && x <= b.max + SLACK;

/** Changes to the total spending ratio that keep it within [minRatio, maxRatio], pp of GDP. */
export function spendingRatioBounds(game: GameState, j: JurisdictionId): Bounds {
  const { minRatio, maxRatio, maxBudgetChange } = PARAMS.actions;
  const total = totalSpendingRatio(budgetOf(game, j));
  return { min: Math.max(-maxBudgetChange, (minRatio - total) * 100), max: Math.min(maxBudgetChange, (maxRatio - total) * 100) };
}

/** Changes to the revenue ratio that keep it within [minRatio, maxRatio], pp of GDP. */
export function revenueRatioBounds(game: GameState, j: JurisdictionId): Bounds {
  const { minRatio, maxRatio, maxBudgetChange } = PARAMS.actions;
  const revenue = revenueRatio(game, j);
  return { min: Math.max(-maxBudgetChange, (minRatio - revenue) * 100), max: Math.min(maxBudgetChange, (maxRatio - revenue) * 100) };
}

/** Changes `adjustSpending` accepts for a department: it cannot go below zero, nor the total past maxRatio. */
export function spendingChangeBounds(game: GameState, j: JurisdictionId, department: DepartmentId): Bounds {
  const { maxRatio, maxBudgetChange } = PARAMS.actions;
  const budget = budgetOf(game, j);
  return {
    min: Math.max(-maxBudgetChange, -(budget.spending[department] ?? 0) * 100),
    max: Math.min(maxBudgetChange, (maxRatio - totalSpendingRatio(budget)) * 100),
  };
}

/** Changes `adjustTax` accepts: the rate stays within 0 and its maximum. */
export function taxChangeBounds(game: GameState, j: JurisdictionId, tax: TaxId): Bounds {
  const rate = taxRate(budgetOf(game, j), tax);
  const { maxTaxChange } = PARAMS.actions;
  return { min: Math.max(-maxTaxChange, -rate * 100), max: Math.min(maxTaxChange, (PARAMS.taxes.maxRates[tax] - rate) * 100) };
}

function checkBudgetRatios(game: GameState, a: Extract<Action, { type: "adjustBudget" }>): Check {
  if (a.spendingChange === 0 && a.taxChange === 0) return "budget change is empty";
  const { minRatio, maxRatio } = PARAMS.actions;
  if (!within(a.spendingChange, spendingRatioBounds(game, a.jurisdictionId)) || !within(a.taxChange, revenueRatioBounds(game, a.jurisdictionId))) {
    return `budget ratios must stay between ${minRatio * 100}% and ${maxRatio * 100}% of GDP`;
  }
  return null;
}

/** Department spending: the level must have the power to fund it, and it cannot go below zero or the total past the cap. */
function checkSpending(game: GameState, a: Extract<Action, { type: "adjustSpending" }>): Check {
  if (a.change === 0) return "spending change is empty";
  const level = levelOf(a.jurisdictionId);
  if (!canFund(level, a.department)) return `${a.department} is not a ${level} responsibility`;
  const b = spendingChangeBounds(game, a.jurisdictionId, a.department);
  if (a.change < b.min - SLACK) return `${a.department} spending cannot go below zero`;
  if (a.change > b.max + SLACK) return `spending cannot exceed ${PARAMS.actions.maxRatio * 100}% of GDP`;
  return null;
}

/** Tax rates: only the level's own taxes, within 0 and the maximum rate. */
function checkTax(game: GameState, a: Extract<Action, { type: "adjustTax" }>): Check {
  if (a.change === 0) return "tax change is empty";
  const level = levelOf(a.jurisdictionId);
  if (!canLevy(level, a.tax)) return `${a.tax} is not a ${level} tax`;
  return within(a.change, taxChangeBounds(game, a.jurisdictionId, a.tax)) ? null : `the ${a.tax} rate must stay between 0% and ${PARAMS.taxes.maxRates[a.tax] * 100}%`;
}

function checkPendingOffer(game: GameState, a: Extract<Action, { type: "respondToOffer" }>): Check {
  for (const j of jurisdictionIds(game)) {
    const offer = formationOf(game, j)?.pendingOffers.find((o) => o.agreement.id === a.agreementId);
    if (offer) return offer.awaiting.includes(a.partyId) ? null : "this offer was not made to your party";
  }
  return `no pending offer ${a.agreementId}`;
}

function checkBill(game: GameState, a: Extract<Action, { type: "introduceBill" }>): Check {
  const t = billTemplate(a.templateId);
  if (!t) return `unknown bill ${a.templateId}`;
  const problem = jurisdictionExists(game, a.jurisdictionId) ?? hasSeats(game, a.partyId, a.jurisdictionId) ?? areaAllowed(a.jurisdictionId, t.area);
  if (problem) return problem;
  const gov = governmentOf(game, a.jurisdictionId);
  if (gov?.partyIds.includes(a.partyId) && gov.leadPartyId !== a.partyId) return "junior partners legislate through the government, not on their own";
  if (gov?.leadPartyId === a.partyId && gov.status !== "active") return "a caretaker government cannot introduce bills";
  const pending = Object.values(game.bills).some((b) => b.status === "introduced" && b.jurisdictionId === a.jurisdictionId && b.templateId === a.templateId);
  if (pending) return "an identical bill is already before parliament";
  return inForceIn(game, a.jurisdictionId, a.templateId, game.turn + 1) ? "this act is already law here" : null;
}

function checkAmendment(game: GameState, a: Extract<Action, { type: "proposeAmendment" }>): Check {
  const bill = game.bills[a.billId];
  if (!bill || bill.status !== "introduced") return "amendments need a bill awaiting its vote";
  if (bill.kind === "budget") return "the budget cannot be amended";
  return hasSeats(game, a.partyId, bill.jurisdictionId);
}

function checkWhip(game: GameState, a: Extract<Action, { type: "setWhip" }>): Check {
  const t = a.target;
  if (t.kind === "bill") {
    const bill = game.bills[t.billId];
    return bill?.status === "introduced" ? hasSeats(game, a.partyId, bill.jurisdictionId) : "no such bill awaiting a vote";
  }
  if (t.kind === "motion") {
    const motion = game.motions[t.motionId];
    return motion?.status === "tabled" ? hasSeats(game, a.partyId, motion.jurisdictionId) : "no such motion awaiting a vote";
  }
  if (t.kind === "agreement") {
    const ag = game.world.agreements.find((x) => x.id === t.agreementId);
    return ag && (ag.status === "proposed" || ag.status === "offered") && ag.parties.includes(VERIDIA) ? hasSeats(game, a.partyId, FEDERAL) : "no such agreement awaiting ratification";
  }
  const problem = jurisdictionExists(game, t.jurisdictionId);
  if (problem) return problem;
  return formationOf(game, t.jurisdictionId) ? hasSeats(game, a.partyId, t.jurisdictionId) : `${t.jurisdictionId} is not forming a government`;
}

function checkMotion(game: GameState, a: Extract<Action, { type: "tableMotion" }>): Check {
  if (a.kind === "confidence") return leadsGovernment(game, a.partyId, a.jurisdictionId);
  const problem = inOpposition(game, a.partyId, a.jurisdictionId);
  if (problem) return problem;
  if (a.kind === "noConfidence" && governmentOf(game, a.jurisdictionId)?.supportPartyIds.includes(a.partyId)) {
    return "withdraw confidence and supply before moving no confidence";
  }
  if (a.kind === "opposition" || a.kind === "inquiry") return a.area ? areaAllowed(a.jurisdictionId, a.area) : "this motion needs a policy area";
  return null;
}

function checkShadowCabinet(game: GameState, a: Extract<Action, { type: "appointShadowCabinet" }>): Check {
  const problem = jurisdictionExists(game, a.jurisdictionId) ?? hasSeats(game, a.partyId, a.jurisdictionId);
  if (problem) return problem;
  if (governmentOf(game, a.jurisdictionId)?.partyIds.includes(a.partyId)) return "governing parties have ministers, not shadow ministers";
  if (!a.appointments) return null;
  const portfolios = portfoliosFor(levelOf(a.jurisdictionId));
  const pool = new Set(ministerPool(game, a.partyId, a.jurisdictionId).map((p) => p.id));
  const seen = new Set<string>();
  for (const [portfolio, politicianId] of Object.entries(a.appointments)) {
    if (!portfolios.includes(portfolio)) return `unknown portfolio ${portfolio}`;
    if (!pool.has(politicianId)) return `${politicianId} cannot serve in this shadow cabinet`;
    if (seen.has(politicianId)) return `${politicianId} is appointed twice`;
    seen.add(politicianId);
  }
  return null;
}

/** Campaign money, within the state's spending limit. */
function campaignSpend(game: GameState, budget: PartyBudget, partyId: PartyId, stateId: string, amount: number): Check {
  const room = (budget.campaignRoom[stateId] ??= campaignRoom(game, partyId, stateId));
  if (amount > room) return `over the campaign spending limit in ${stateId} ($${room.toLocaleString("en-US")} left this year)`;
  const problem = spend(budget, stateId, amount);
  if (!problem) budget.campaignRoom[stateId] = room - amount;
  return problem;
}

function checkAction(game: GameState, a: Action, budget: PartyBudget): Check {
  const party = game.parties[a.partyId];
  if (!party) return `unknown party ${a.partyId}`;
  const j = actionJurisdiction(game, a);
  const cost = actionCost(a);
  if (cost > 0 && (budget.counts.get(j) ?? 0) + cost > actionLimit(j)) {
    return `a party may use at most ${actionLimit(j)} action slots per quarter ${j === FEDERAL ? "in federal and party business" : `in ${j}`}${cost > 1 ? ` (this big move takes ${cost})` : ""}`;
  }
  switch (a.type) {
    case "setPriority": {
      const lead = jurisdictionExists(game, a.jurisdictionId) ?? leadsGovernment(game, a.partyId, a.jurisdictionId);
      return lead ?? areaAllowed(a.jurisdictionId, a.area) ?? once(budget, `priority:${a.jurisdictionId}`, "setting the priority");
    }
    case "adjustBudget": {
      const problem = jurisdictionExists(game, a.jurisdictionId) ?? leadsGovernment(game, a.partyId, a.jurisdictionId) ?? checkBudgetRatios(game, a);
      return problem ?? once(budget, `budget:${a.jurisdictionId}`, "adjusting the budget");
    }
    case "adjustSpending": {
      const problem = jurisdictionExists(game, a.jurisdictionId) ?? leadsGovernment(game, a.partyId, a.jurisdictionId) ?? checkSpending(game, a);
      return problem ?? once(budget, `spending:${a.jurisdictionId}:${a.department}`, `changing ${a.department} spending`);
    }
    case "adjustTax": {
      const problem = jurisdictionExists(game, a.jurisdictionId) ?? leadsGovernment(game, a.partyId, a.jurisdictionId) ?? checkTax(game, a);
      return problem ?? once(budget, `tax:${a.jurisdictionId}:${a.tax}`, `changing ${a.tax}`);
    }
    case "campaign":
    case "criticismCampaign": {
      if (a.type === "campaign") {
        if (!game.states[a.stateId]) return `unknown state ${a.stateId}`;
        if (!contestsState(party, a.stateId)) return `${party.shortName} does not contest ${a.stateId}`;
        if (a.focus?.groupId && !getScenario(game.scenarioId).groups.some((g) => g.id === a.focus?.groupId)) return `unknown group ${a.focus.groupId}`;
      } else {
        const problem = inOpposition(game, a.partyId, a.jurisdictionId) ?? areaAllowed(a.jurisdictionId, a.area);
        if (problem) return problem;
      }
      const stateId = a.type === "campaign" ? a.stateId : a.jurisdictionId === FEDERAL ? null : a.jurisdictionId;
      return stateId ? campaignSpend(game, budget, a.partyId, stateId, a.amount) : spend(budget, null, a.amount);
    }
    case "fundraise":
      return once(budget, "fundraise", "fundraising");
    case "proposeGovernment": {
      if (a.terms.formateurId !== a.partyId) return "a party can only propose a government it leads the talks for";
      return validateTerms(game, a.terms, "formation") ?? once(budget, `propose:${a.terms.jurisdictionId}`, "proposing a government");
    }
    case "respondToOffer":
      return checkPendingOffer(game, a) ?? once(budget, `respond:${a.agreementId}`, "answering this offer");
    case "withdrawFromGovernment": {
      const gov = governmentOf(game, a.jurisdictionId);
      if (!gov || gov.status !== "active") return `there is no active ${a.jurisdictionId} government`;
      if (gov.leadPartyId === a.partyId) return "the lead party cannot withdraw from its own government";
      if (!gov.partyIds.includes(a.partyId) && !gov.supportPartyIds.includes(a.partyId)) return "not part of this government";
      return once(budget, `withdraw:${a.jurisdictionId}`, "withdrawing");
    }
    case "renegotiate": {
      if (a.terms.formateurId !== a.partyId) return "the lead party must lead a renegotiation";
      const problem = leadsGovernment(game, a.partyId, a.terms.jurisdictionId) ?? validateTerms(game, a.terms, "renegotiation");
      return problem ?? once(budget, `renegotiate:${a.terms.jurisdictionId}`, "renegotiating");
    }
    case "introduceBill":
      return checkBill(game, a) ?? once(budget, `bill:${a.jurisdictionId}`, "introducing a bill");
    case "introduceRepeal":
      return repealProblem(game, a.partyId, a.jurisdictionId, a.policyId) ?? once(budget, `bill:${a.jurisdictionId}`, "introducing a bill");
    case "setBudgetPackage":
      return packageProblem(game, a.partyId, a.jurisdictionId, a.package) ?? once(budget, `package:${a.jurisdictionId}`, "setting the budget package");
    case "proposeAmendment":
      return checkAmendment(game, a) ?? once(budget, `amend:${a.billId}`, "amending this bill");
    case "setWhip":
      return checkWhip(game, a);
    case "tableMotion":
      return checkMotion(game, a) ?? once(budget, `motion:${a.jurisdictionId}`, "tabling a motion");
    case "askQuestion": {
      const problem = inOpposition(game, a.partyId, a.jurisdictionId) ?? areaAllowed(a.jurisdictionId, a.area);
      return problem ?? once(budget, `question:${a.jurisdictionId}`, "asking a question");
    }
    case "scrutinizeSpending":
      return inOpposition(game, a.partyId, a.jurisdictionId) ?? once(budget, `scrutiny:${a.jurisdictionId}`, "scrutinising spending");
    case "appointShadowCabinet":
      return checkShadowCabinet(game, a) ?? once(budget, `shadow:${a.jurisdictionId}`, "appointing a shadow cabinet");
    case "appointMinister":
      return appointmentProblem(game, a.partyId, a.jurisdictionId, a.portfolio, a.politicianId) ?? once(budget, `minister:${a.jurisdictionId}:${a.portfolio}`, "filling this post");
    case "withdrawBill":
      return withdrawalProblem(game, a.partyId, a.billId) ?? once(budget, `withdraw:${a.billId}`, "withdrawing this bill");
    case "answerDemand":
      return demandAnswerProblem(game, a.partyId, a.jurisdictionId, a.demandId, a.accept) ?? once(budget, `demand:${a.demandId}`, "answering this demand");
    case "establishBranch":
      return expansionProblem(game, a.partyId, a.stateId) ?? once(budget, "branch", "opening a branch") ?? spend(budget, null, branchCost(game, a.stateId));
    case "goNational":
      return nationalProblem(game, a.partyId) ?? once(budget, "national", "going national");
    case "leadBreakaway":
      return breakawayProblem(game, a.partyId, a.factionId, a.name, a.shortName) ?? once(budget, "breakaway", "leading a breakaway");
    case "proposeMerger":
      return mergerProblem(game, a.partyId, a.targetId) ?? once(budget, "merger", "proposing a merger");
    case "answerMerger":
      return answerMergerProblem(game, a.partyId, a.offerId, a.accept) ?? once(budget, `mergerAnswer:${a.offerId}`, "answering this offer");
    case "challengeLeader":
      return challengeLeaderProblem(game, a.partyId, a.candidateId) ?? once(budget, "leadership", "acting on the leadership");
    case "endorseCandidate":
      return endorseProblem(game, a.partyId, a.candidateId) ?? once(budget, "leadership", "acting on the leadership");
    case "resignLeader":
      return resignProblem(game, a.partyId) ?? once(budget, "leadership", "acting on the leadership");
    case "negotiateFaction":
      return concessionProblem(game, a.partyId, a.factionId, a.concession) ?? once(budget, `faction:${a.factionId}`, "negotiating with this faction");
    case "courtInterest":
      return courtProblem(game, a.partyId, a.interestId) ?? once(budget, "court", "courting an interest");
    case "reposition":
      return positionProblem(game, a.partyId, { kind: "reposition", axis: a.axis, direction: a.direction }) ?? once(budget, "position", "changing the party's positioning");
    case "emphasise":
      return positionProblem(game, a.partyId, { kind: "emphasise", area: a.area }) ?? once(budget, "position", "changing the party's positioning");
    case "setStandingOrders":
      return standingOrdersProblem(game, a.partyId, a.orders) ?? once(budget, "standing", "changing standing orders");
    case "setDiscipline":
      return (party.whipRegime === a.regime ? `the whip is already ${a.regime}` : null) ?? once(budget, "discipline", "changing discipline");
    case "appointOfficial":
      return appointProblem(game, a.partyId, a.post, a.politicianId) ?? once(budget, `appoint:${a.post}`, "this appointment");
    case "selectCandidates": {
      const problem = selectionProblem(game, a.partyId, a.jurisdictionId, a.approach) ?? once(budget, `select:${a.jurisdictionId}`, "choosing candidates here");
      return problem ?? spend(budget, a.jurisdictionId === FEDERAL ? null : a.jurisdictionId, slateOutcome(game, a.partyId, a.jurisdictionId, a.approach).cost);
    }
    case "organize": {
      const problem = organizeProblem(game, a.partyId, a.stateId, a.kind) ?? (a.kind === "visit" ? once(budget, "visit", "a leader's visit") : null);
      return problem ?? spend(budget, a.stateId, organizeCost(a.kind, a.amount));
    }
    case "respondToCrisis": {
      const check = responseProblem(game, a.partyId, a.crisisId, a.response);
      return typeof check === "string" ? check : once(budget, `crisis:${a.crisisId}`, "responding to this crisis");
    }
    case "crisisOpposition":
      return crisisMoveProblem(game, a.partyId, a.crisisId, a.move) ?? once(budget, `crisismove:${a.crisisId}`, "taking a stand on this crisis");
    case "proposeProgramme":
      return proposeProblem(game, a.partyId, a.department, a.grant) ?? once(budget, "programme", "offering a programme");
    case "answerProgramme":
      return answerProblem(game, a.partyId, a.programmeId, a.stateId, a.accept) ?? once(budget, `answer:${a.programmeId}:${a.stateId}`, "answering this programme");
    case "challengeFederal":
      return challengeProblem(game, a.partyId, a.stateId, a.policyId) ?? once(budget, `challenge:${a.stateId}`, "challenging the federation");
    case "answerAgreement":
      return foreignActionProblem(game, a) ?? once(budget, `answer:${a.agreementId}`, "answering this offer");
    case "proposeAgreement":
    case "withdrawAgreement":
    case "sanctions":
    case "ambassador":
    case "diplomaticTalks":
    case "humanitarianAid":
      return foreignActionProblem(game, a) ?? once(budget, `foreign:${"countryId" in a ? a.countryId : "counterpartId" in a ? a.counterpartId : a.agreementId}`, "acting towards this country");
  }
}

/** Canonical order: by party id; within a party, submission order. */
export function canonicalOrder(actions: readonly Action[]): Action[] {
  return canonicalPairs(actions.map((action, index) => ({ action, index }))).map((x) => x.action);
}

function canonicalPairs<T extends { action: Action; index: number }>(pairs: readonly T[]): T[] {
  return [...pairs].sort((x, y) => (x.action.partyId < y.action.partyId ? -1 : x.action.partyId > y.action.partyId ? 1 : x.index - y.index));
}

/** Outcomes in the validator's canonical order (malformed submissions first), as the turn records them. */
export function validateActions(game: GameState, submitted: readonly unknown[]): ActionOutcome[] {
  return check(game, submitted).outcomes;
}

/**
 * The same verdicts as `validateActions`, one per submitted item and in submission order, for a front end that
 * shows a queue: outcome i is the verdict on submitted[i] when the whole queue is submitted together.
 */
export function validateQueue(game: GameState, submitted: readonly unknown[]): ActionOutcome[] {
  return check(game, submitted).bySubmission;
}

/**
 * What a party has left after the given actions, by the validator's own accounting: national cash, branch cash
 * and campaign room per state (only states touched so far are listed; the rest have campaignRoom). Standing
 * orders are sized with it, so they never ask for money the party's own actions have spent.
 */
export function fundsLeft(game: GameState, actions: readonly Action[], partyId: PartyId): { cash: number; branchCash: Record<string, number>; campaignRoom: Record<string, number> } {
  const budget = check(game, actions.filter((a) => a.partyId === partyId)).budgets.get(partyId) ?? newBudget(game, partyId);
  return { cash: budget.cash, branchCash: { ...budget.branchCash }, campaignRoom: { ...budget.campaignRoom } };
}

function newBudget(game: GameState, partyId: PartyId): PartyBudget {
  const party = game.parties[partyId];
  return {
    counts: new Map(), cash: party?.cash ?? 0, used: new Set(),
    branchCash: Object.fromEntries(Object.entries(party?.branches ?? {}).map(([id, b]) => [id, b.cash])),
    campaignRoom: {},
  };
}

function check(game: GameState, submitted: readonly unknown[]): { outcomes: ActionOutcome[]; bySubmission: ActionOutcome[]; budgets: Map<PartyId, PartyBudget> } {
  const budgets = new Map<PartyId, PartyBudget>();
  const outcomes: ActionOutcome[] = [];
  // eslint-disable-next-line unicorn/no-new-array -- filled out of order below, every index exactly once
  const bySubmission: ActionOutcome[] = new Array(submitted.length);
  const valid: Array<{ action: Action; index: number }> = [];
  submitted.forEach((raw, index) => {
    const result = ActionSchema.safeParse(raw);
    if (result.success) valid.push({ action: result.data as Action, index });
    else outcomes.push(bySubmission[index] = { status: "rejected", action: raw as Action, reason: `invalid action: ${result.error.issues[0]?.message ?? "malformed"}` });
  });

  for (const { action, index } of canonicalPairs(valid)) {
    let budget = budgets.get(action.partyId);
    if (!budget) {
      budget = newBudget(game, action.partyId);
      budgets.set(action.partyId, budget);
    }
    const problem = checkAction(game, action, budget);
    if (problem) {
      outcomes.push(bySubmission[index] = { status: "rejected", action, reason: problem });
    } else {
      const cost = actionCost(action);
      if (cost > 0) {
        const j = actionJurisdiction(game, action);
        budget.counts.set(j, (budget.counts.get(j) ?? 0) + cost);
      }
      outcomes.push(bySubmission[index] = { status: "applied", action });
    }
  }
  return { outcomes, bySubmission, budgets };
}

/** A player may only submit actions on behalf of their own party. */
export function checkPlayerOwnership(game: GameState, actions: readonly Action[]): { own: Action[]; rejected: ActionOutcome[] } {
  const own: Action[] = [];
  const rejected: ActionOutcome[] = [];
  for (const a of actions) {
    if (a.partyId === game.playerPartyId) own.push(a);
    else rejected.push({ status: "rejected", action: a, reason: "you can only act for your own party" });
  }
  return { own, rejected };
}
