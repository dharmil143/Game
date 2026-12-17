/**
 * NPC decision-making. A party's choices depend only on the previous-quarter
 * snapshot, its own data and a random stream keyed by its id, so NPCs never
 * see each other's moves of the same quarter and order cannot matter. NPCs
 * predict outcomes with the very functions the engine uses to resolve them
 * (assessTerms, conductVote with the real stances), so they are never
 * smarter or dumber about the rules than the player can be.
 *
 * The same function can play for the human's party ("autopilot"), which is
 * also how tests check that the player's party is subject to the same rules.
 *
 * Parties differ in style, not in rules: each one's derived temperament (strategy.ts: aggression,
 * risk, thrift, from ideology, leader, size and polls) scales the thresholds below. Strategic
 * judgements read the poll average (selectors.ts pollIn), the same figures the CLI shows.
 *
 * In order of precedence (at most `maxActionsPerParty` counted actions):
 *  1. Coalition: partners walk out when satisfaction is below the threshold
 *     (unless an election is near); lead parties renegotiate with an unhappy
 *     partner at most once a year.
 *  2. Formation: answer offers made to it; propose its best government.
 *  3. Crises: governments respond to the crises they answer for; opposition
 *     parties take a stand on one (events/npc.ts). Federal-state business:
 *     programmes offered and answered, challenges to the federation
 *     (federal-state/npc.ts).
 *  4. Government: set the priority, adjust the budget, legislate from the
 *     coalition programme when a bill is predicted to pass.
 *  5. Opposition: appoint a shadow cabinet; move no confidence when it would
 *     carry; amend government bills to its liking when an amendment would
 *     pass; open inquiries and introduce private bills against minority
 *     governments; question ministers on the government's weakest area;
 *     scrutinise spending when the deficit is high.
 *  6. Party: fundraise when low on cash, otherwise campaign; state branches
 *     with funds campaign in their own state as its election nears.
 *  7. Internal party politics (npc/party.ts): endorse in leadership contests,
 *     stand down after a heavy defeat, concede to unhappy factions, set the
 *     whip, choose candidates and invest in branches. Campaigns respect the
 *     spending limit (parties/finance.ts).
 *
 * Counted actions are kept in this order up to the limit of the jurisdiction
 * each belongs to (actions/validate.ts `actionJurisdiction`), so each state
 * branch has its own capacity alongside the national party.
 */
import { foreignDecisions } from "../international/actions.js";
import { BILL_TEMPLATES } from "../../config/bills.js";
import { PARAMS } from "../../config/parameters.js";
import { canFund, canActOn } from "../../config/powers.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import type { Rng } from "../../core/rng.js";
import {
  FEDERAL,
  POLICY_AREAS,
  type Action,
  type GameState,
  type JurisdictionId,
  type Party,
  type PartyId,
  type PolicyArea,
} from "../../model/types.js";
import {
  approvalOf,
  areaSalience,
  contestsState,
  demographicsOf,
  formationOf,
  governmentOf,
  jurisdictionIds,
  lastElectionShare,
  legislatureOf,
  levelOf,
  nationalGdp,
  nationalUnemployment,
  nextElectionOf,
  officialOpposition,
  prioritiesIn,
  seatsOf,
  statesOf,
  pollIn,
} from "../../selectors.js";
import { bestProposal } from "../coalition/formation.js";
import type { BudgetPackage } from "../../model/types.js";
import { applyDemand, assessTerms } from "../coalition/negotiation.js";
import { amendedBill, amendmentStance, billMerit, billStance, createBill, createBudgetBill, createRepealBill } from "../parliament/bills.js";
import { supplyStance } from "../parliament/legislation.js";
import { budgetQuarterNext, packageProblem, repealableActs, repealProblem } from "../parliament/statute.js";
import { investitureThreshold, toleranceStance } from "../coalition/formation.js";
import { noConfidenceStance } from "../parliament/motions.js";
import { areaPerformance, deficitRatio, expectedQuestions, questionImpact } from "../parliament/opposition.js";
import { conductVote } from "../parliament/voting.js";
import { fiscalImpact, revenueRatio } from "../economy/fiscal.js";
import { AREA_TO_SERVICE } from "../services/update.js";
import { inForceIn, liveAct } from "../policies/effects.js";
import { opposedTemplates } from "../../config/bills.js";
import { crisisDecisions } from "../events/npc.js";
import { intergovernmentalDecisions } from "../federal-state/npc.js";
import { actionCost, actionJurisdiction, actionLimit } from "../actions/validate.js";
import { campaignRoom } from "../parties/finance.js";
import { internalDecisions } from "./party.js";
import { lean, temperamentOf } from "./strategy.js";

const ST = PARAMS.strategy;

const CASH_RESERVE = 400_000;
const BRANCH_RESERVE = 50_000;
const CAMPAIGN_SHARE = 0.3;
const LOW_APPROVAL = 40;
const S = PARAMS.stability;
const P_PARL = PARAMS.parliament;

interface Plan {
  free: Action[];
  counted: Action[];
}

function level(j: JurisdictionId): "federal" | "state" {
  return levelOf(j);
}

// --- 1. Formation ---------------------------------------------------------------

function formationActions(game: GameState, party: Party, plan: Plan): void {
  for (const j of jurisdictionIds(game)) {
    const formation = formationOf(game, j);
    if (!formation || (legislatureOf(game, j).seats[party.id] ?? 0) === 0) continue;
    for (const offer of formation.pendingOffers) {
      if (!offer.awaiting.includes(party.id)) continue;
      plan.free.push({ type: "respondToOffer", partyId: party.id, agreementId: offer.agreement.id, accept: assessTerms(game, offer.agreement, party.id).accepts });
    }
    const terms = bestProposal(game, j, party.id);
    if (terms) plan.counted.push({ type: "proposeGovernment", partyId: party.id, terms });
  }
}

// --- 2. Coalition management ------------------------------------------------------

function coalitionActions(game: GameState, party: Party, humans: ReadonlySet<PartyId>, plan: Plan): void {
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (!gov || gov.status !== "active") continue;
    const electionNear = nextElectionOf(game, j) - game.turn <= 2;
    const sat = gov.partnerSatisfaction[party.id];
    if (sat !== undefined && !electionNear) {
      // A bold party walks out sooner, a cautious one later.
      const limit = (gov.partyIds.includes(party.id) ? S.partnerWithdrawal : S.supportWithdrawal) * lean(temperamentOf(game, party).risk, ST.withdrawSpread);
      if (sat < limit) plan.counted.push({ type: "withdrawFromGovernment", partyId: party.id, jurisdictionId: j });
    }
    if (gov.leadPartyId !== party.id || game.turn - gov.agreement.signedTurn < 4) continue;
    const members = sortedKeys(gov.partnerSatisfaction);
    if (members.some((p) => humans.has(p))) continue;
    const unhappy = members
      .filter((p) => (gov.partnerSatisfaction[p] ?? 100) < S.renegotiateBelow)
      .sort((a, b) => (gov.partnerSatisfaction[a] ?? 0) - (gov.partnerSatisfaction[b] ?? 0))[0];
    if (!unhappy) continue;
    const { id: _id, signedTurn: _signed, seats: _seats, ...terms } = gov.agreement;
    const demand = assessTerms(game, terms, unhappy).demands.find((d) => d.kind !== "headOfGovernment");
    const area = prioritiesIn(game, unhappy, j).find((a) => canActOn(level(j), a) && !terms.priorities.includes(a));
    const revised = demand ? applyDemand(game, terms, unhappy, demand)
      : area ? applyDemand(game, terms, unhappy, { kind: "priority", area }) : null;
    if (revised && JSON.stringify(revised) !== JSON.stringify(terms)) plan.counted.push({ type: "renegotiate", partyId: party.id, terms: revised });
  }
}

// --- 3. Government ------------------------------------------------------------------

function choosePriority(game: GameState, party: Party, j: JurisdictionId, config: ScenarioConfig): PolicyArea | null {
  const lvl = level(j);
  const gov = governmentOf(game, j);
  if (approvalOf(game, j) < LOW_APPROVAL) {
    const demo = demographicsOf(game, j);
    const allowed = POLICY_AREAS.filter((a) => canActOn(lvl, a));
    return [...allowed].sort((a, b) => areaSalience(demo, config.groups, b) - areaSalience(demo, config.groups, a))[0] ?? null;
  }
  return gov?.agreement.priorities[0] ?? prioritiesIn(game, party.id, j).find((a) => canActOn(lvl, a)) ?? null;
}

interface FiscalSituation {
  deficitRatio: number;
  unemploymentGap: number;
  deficitLimit: number;
}

function fiscalSituation(game: GameState, j: JurisdictionId): FiscalSituation {
  if (j === FEDERAL) {
    return {
      deficitRatio: (game.federal.budget.accounts.deficit * 4) / nationalGdp(game),
      unemploymentGap: nationalUnemployment(game) - PARAMS.economy.nairu,
      // Nervous markets halve the deficit a federal government will run (economy/markets.ts).
      deficitLimit: game.economy.marketConfidence < PARAMS.markets.npcNervous ? 0.02 : 0.04,
    };
  }
  const s = must(game.states, j);
  return {
    deficitRatio: (s.budget.accounts.deficit * 4) / s.economy.gdp,
    unemploymentGap: s.economy.unemployment - s.economy.naturalUnemployment,
    deficitLimit: 0.02,
  };
}

/** The government's fiscal stance: its agreed budget direction, or the lead party's manifesto. */
function fiscalStanceOf(game: GameState, party: Party, j: JurisdictionId): number {
  const commitment = governmentOf(game, j)?.agreement.budget;
  return commitment ? -commitment.spendingChange / 0.6 : party.manifesto.fiscalStance;
}

/**
 * In-year budget changes are for emergencies only: consolidation when the deficit is past its
 * limit (across the board for a right-leaning government, half cuts and half taxes otherwise),
 * of 0.3pp of GDP, rising with the overshoot (15 % of it a quarter) up to the action limit.
 * Everything else waits for the annual package.
 */
function chooseBudget(game: GameState, party: Party, j: JurisdictionId): Action | null {
  const f = fiscalSituation(game, j);
  if (f.deficitRatio <= f.deficitLimit) return null;
  const stance = fiscalStanceOf(game, party, j);
  const size = Math.round(clamp(0.15 * (f.deficitRatio - f.deficitLimit) * 100, 0.3, PARAMS.actions.maxBudgetChange) * 20) / 20;
  return { type: "adjustBudget", partyId: party.id, jurisdictionId: j, spendingChange: stance >= 0 ? -size : -size / 2, taxChange: stance >= 0 ? 0 : size / 2 };
}

/** The revenue ratio a government of this fiscal stance aims for: the opening ratio, shifted by its stance. */
export function targetRevenue(config: ScenarioConfig, j: JurisdictionId, stance: number): number {
  const opening = j === FEDERAL ? config.country.federalBudget.revenueRatio : config.country.stateBudget.revenueRatio;
  return opening * (1 - PARAMS.budgetPackage.targetSwing * stance);
}

/**
 * The year's budget package, from the fiscal situation and the government's stance s, moving revenue
 * towards the government's target (`targetRevenue`) and stopping there:
 *   deficit past its limit           consolidation (cuts; cuts and taxes when s < 0)
 *   s > 0.2, revenue above target    tax cuts with room under ¾ of the limit, otherwise cuts and smaller tax cuts
 *   s < −0.2, revenue below target   more for the priority's department, paid by taxes (half with room under ½ the limit)
 *   otherwise, unemployment gap > 1  stimulus to the priority's department
 * Shrunk (halved, then dropped) until the supply vote is predicted to pass, with the same stance parliament uses.
 */
export function choosePackage(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId): BudgetPackage | null {
  const f = fiscalSituation(game, j);
  const stance = fiscalStanceOf(game, party, j);
  const gov = governmentOf(game, j);
  const service = gov?.priority ? AREA_TO_SERVICE[gov.priority] : undefined;
  const focus = service && canFund(level(j), service) ? service : null;
  const revenue = revenueRatio(game, j);
  const target = targetRevenue(config, j, stance);
  let pkg: BudgetPackage | null = null;
  if (f.deficitRatio > f.deficitLimit) pkg = stance >= 0 ? { spendingChange: -0.6, taxChange: 0, focus: null } : { spendingChange: -0.3, taxChange: 0.3, focus: null };
  else if (stance > 0.2 && revenue > target) pkg = f.deficitRatio < 0.75 * f.deficitLimit ? { spendingChange: 0, taxChange: -0.3, focus: null } : { spendingChange: -0.3, taxChange: -0.15, focus: null };
  else if (stance < -0.2 && revenue < target) pkg = { spendingChange: 0.3, taxChange: f.deficitRatio < f.deficitLimit / 2 ? 0.15 : 0.3, focus };
  else if (f.unemploymentGap > 1) pkg = { spendingChange: 0.3, taxChange: 0, focus };
  const tolerance = toleranceStance(game, j);
  for (const scale of [1, 0.5]) {
    if (!pkg || !tolerance) return null;
    const scaled = { ...pkg, spendingChange: pkg.spendingChange * scale, taxChange: pkg.taxChange * scale };
    if (packageProblem(game, party.id, j, scaled)) continue;
    const bill = createBudgetBill(game, j, game.turn + 1, scaled);
    const vote = conductVote(game, j, supplyStance(tolerance, bill), { turn: game.turn + 1, rule: "relative", dissent: false, threshold: investitureThreshold() });
    if (vote.passed) return scaled;
  }
  return null;
}

/**
 * A repeal a party would move: an act that stands, older than `repealMinAge`, not enacted by its own
 * current government, whose repeal is worth more than `npcRepealStance` to the party on its merits
 * (`billMerit`) and which is predicted to pass (`billStance`, as parliament votes).
 */
export function chooseRepeal(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId, tight = false): { policyId: string; stance: number } | null {
  const gov = governmentOf(game, j);
  let best: { policyId: string; stance: number } | null = null;
  for (const act of repealableActs(game, j)) {
    if (game.turn + 1 - act.enactedTurn < P_PARL.repealMinAge) continue;
    if (gov?.partyIds.includes(party.id) && act.enactedTurn >= gov.formedTurn && game.bills[act.billId]?.sponsorPartyId === party.id) continue;
    if (repealProblem(game, party.id, j, act.billId)) continue;
    const bill = createRepealBill(game, j, party.id, act.billId, game.turn + 1);
    if (tight && bill.fiscalImpact > 0) continue;
    const own = billMerit(game, config, bill)(party, party.ideology);
    if (own <= P_PARL.npcRepealStance || (best && own <= best.stance)) continue;
    if (!conductVote(game, j, billStance(game, config, bill), { turn: game.turn + 1, rule: "relative", dissent: true }).passed) continue;
    best = { policyId: act.billId, stance: own };
  }
  return best;
}

/** What a new act from a template is worth to a party on its merits. */
function ownMerit(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId, templateId: string): number {
  return billMerit(game, config, createBill(game, j, party.id, templateId, game.turn + 1))(party, party.ideology);
}

/** A bill or a repeal, whichever the party backs more. */
function legislate(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId, areas: readonly PolicyArea[]): Action | null {
  const tight = fiscallyTight(game, j);
  const templateId = chooseBill(game, config, party, j, areas, tight);
  const repeal = chooseRepeal(game, config, party, j, tight);
  if (repeal && (!templateId || repeal.stance > ownMerit(game, config, party, j, templateId))) {
    return { type: "introduceRepeal", partyId: party.id, jurisdictionId: j, policyId: repeal.policyId };
  }
  return templateId ? { type: "introduceBill", partyId: party.id, jurisdictionId: j, templateId } : null;
}

function recentlyHandled(game: GameState, j: JurisdictionId, templateId: string): boolean {
  if (inForceIn(game, j, templateId, game.turn + 1)) return true;
  return Object.values(game.bills).some((b) =>
    b.jurisdictionId === j && b.templateId === templateId &&
    (b.status === "introduced" || (b.status === "enacted" && game.turn - b.introducedTurn < 12)));
}

function predictedMargin(game: GameState, config: ScenarioConfig, j: JurisdictionId, partyId: PartyId, templateId: string): number {
  const bill = createBill(game, j, partyId, templateId, game.turn + 1);
  const vote = conductVote(game, j, billStance(game, config, bill), { turn: game.turn + 1, rule: "relative", dissent: true });
  return vote.yes - vote.no;
}

/** A party legislates at most every other quarter in a jurisdiction. */
function readyToLegislate(game: GameState, partyId: PartyId, j: JurisdictionId): boolean {
  return !Object.values(game.bills).some((b) => b.jurisdictionId === j && b.sponsorPartyId === partyId && b.kind !== "budget" && game.turn - b.introducedTurn < 2);
}

/** When the deficit is past its limit, NPCs only legislate bills that do not cost money. */
function fiscallyTight(game: GameState, j: JurisdictionId): boolean {
  if (j === FEDERAL && game.economy.marketConfidence < PARAMS.markets.npcNervous) return true;
  return deficitRatio(game, j) > (j === FEDERAL ? PARAMS.opposition.federalDeficitLimit : PARAMS.opposition.stateDeficitLimit);
}

const OFF_AGENDA_RANK = 5;
const OFF_AGENDA_DISTANCE = 0.3;

/** The bill a party would introduce in a jurisdiction: from its programme (or close to its position), predicted to pass. */
function chooseBill(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId, areas: readonly PolicyArea[], tight = false): string | null {
  const lvl = level(j);
  let best: { id: string; score: number } | null = null;
  for (const t of BILL_TEMPLATES) {
    // Off the programme, only acts close to the party's own position.
    const listed = areas.indexOf(t.area);
    const rank = listed < 0 ? OFF_AGENDA_RANK : listed;
    if (!canActOn(lvl, t.area) || recentlyHandled(game, j, t.id)) continue;
    if (listed < 0 && Math.hypot(t.ideology.economic - party.ideology.economic, t.ideology.social - party.ideology.social) > OFF_AGENDA_DISTANCE) continue;
    if (tight && fiscalImpact(game, j, t.effects) > 0) continue;
    // Only acts the party values, and better than any opposing act they would replace.
    const merit = ownMerit(game, config, party, j, t.id);
    if (merit <= 0) continue;
    const replaced = opposedTemplates(t.id).map((o) => liveAct(game, j, o, game.turn + 1)).filter((a) => a !== undefined);
    if (replaced.some((a) => { const old = game.bills[a.billId]; return old !== undefined && billMerit(game, config, old)(party, party.ideology) >= merit; })) continue;
    const margin = predictedMargin(game, config, j, party.id, t.id);
    if (margin <= 0) continue;
    const score = merit - 0.1 * rank + margin / 1000;
    if (!best || score > best.score || (score === best.score && t.id < best.id)) best = { id: t.id, score };
  }
  return best?.id ?? null;
}

function governmentActions(game: GameState, party: Party, config: ScenarioConfig): Action[] {
  const actions: Action[] = [];
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (gov?.leadPartyId !== party.id || gov.status !== "active") continue;
    const priority = choosePriority(game, party, j, config);
    if (priority && gov.priority !== priority) actions.push({ type: "setPriority", partyId: party.id, jurisdictionId: j, area: priority });
    if (readyToLegislate(game, party.id, j)) {
      const bill = legislate(game, config, party, j, [...gov.agreement.priorities, ...prioritiesIn(game, party.id, j)]);
      if (bill) actions.push(bill);
    }
    if (budgetQuarterNext(game)) {
      const pkg = choosePackage(game, config, party, j);
      if (pkg) actions.push({ type: "setBudgetPackage", partyId: party.id, jurisdictionId: j, package: pkg });
    } else {
      const budget = chooseBudget(game, party, j);
      if (budget) actions.push(budget);
    }
  }
  return actions;
}

// --- 4. Opposition -----------------------------------------------------------------

function wouldCarryNoConfidence(game: GameState, j: JurisdictionId): boolean {
  return conductVote(game, j, noConfidenceStance(game, j), { turn: game.turn + 1, rule: "absolute", dissent: false }).passed;
}

/**
 * Whether bringing the government down serves the party: the fall forces new
 * talks or an election, so it moves only when it is polling above its last
 * result or the government is deeply unpopular.
 */
export function worthToppling(game: GameState, party: Party, j: JurisdictionId): boolean {
  // Before a jurisdiction's first election there is no result to beat: its opening seat share stands in for one.
  const leg = legislatureOf(game, j);
  const result = game.elections.some((e) => e.jurisdictionId === j) ? lastElectionShare(game, party.id, j) : (leg.seats[party.id] ?? 0) / leg.totalSeats;
  const risk = temperamentOf(game, party).risk;
  return pollIn(game, party.id, j) > result + PARAMS.confidence.topplingPollGain * lean(1 - risk, ST.topplingSpread) ||
    approvalOf(game, j) < PARAMS.confidence.topplingApproval * lean(risk, ST.topplingSpread / 3);
}

function bestQuestionArea(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId): { area: PolicyArea; impact: number } | null {
  const gov = governmentOf(game, j);
  const lvl = level(j);
  const areas = [...new Set([...(gov?.agreement.priorities ?? []), ...prioritiesIn(game, party.id, j), "healthcare", "education", "economicDevelopment"] as PolicyArea[])]
    .filter((a) => canActOn(lvl, a));
  let best: { area: PolicyArea; impact: number } | null = null;
  for (const area of areas) {
    const impact = questionImpact(game, game, config.groups, party.id, j, area, expectedQuestions(game, j));
    if (!best || impact > best.impact) best = { area, impact };
  }
  return best;
}

function oppositionActionsIn(game: GameState, config: ScenarioConfig, party: Party, j: JurisdictionId): Action[] {
  const gov = governmentOf(game, j);
  const leg = legislatureOf(game, j);
  if (!gov || gov.status !== "active" || gov.partyIds.includes(party.id) || (leg.seats[party.id] ?? 0) === 0) return [];
  const isOfficial = officialOpposition(leg, gov) === party.id;
  const supporting = gov.supportPartyIds.includes(party.id);
  const minority = seatsOf(game, j, [...gov.partyIds, ...gov.supportPartyIds]) < leg.majority;
  const actions: Action[] = [];
  const temper = temperamentOf(game, party);

  if (isOfficial && !party.shadowCabinets[j]) actions.push({ type: "appointShadowCabinet", partyId: party.id, jurisdictionId: j, appointments: null });
  const noConfidence = isOfficial && worthToppling(game, party, j) && wouldCarryNoConfidence(game, j);
  if (noConfidence) actions.push({ type: "tableMotion", partyId: party.id, jurisdictionId: j, kind: "noConfidence", area: null });
  for (const bill of Object.values(game.bills).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    if (bill.status !== "introduced" || bill.jurisdictionId !== j || bill.kind !== "government") continue;
    const stance = amendmentStance(game, config, bill, amendedBill(game, bill, "scaleDown"), party.id);
    if (stance(party, party.ideology) - 3 > 0.3 * lean(temper.aggression, ST.amendSpread) &&
      conductVote(game, j, stance, { turn: game.turn + 1, rule: "relative", dissent: true }).passed) {
      actions.push({ type: "proposeAmendment", partyId: party.id, billId: bill.id, kind: "scaleDown" });
      break;
    }
  }
  if (isOfficial && minority && !supporting) {
    const weakest = bestQuestionArea(game, config, party, j);
    if (!noConfidence && weakest && areaPerformance(game, game, j, weakest.area) < -0.3) {
      actions.push({ type: "tableMotion", partyId: party.id, jurisdictionId: j, kind: "inquiry", area: weakest.area });
    }
    const bill = readyToLegislate(game, party.id, j) ? legislate(game, config, party, j, prioritiesIn(game, party.id, j)) : null;
    if (bill) actions.push(bill);
  }
  if (!supporting) {
    const q = bestQuestionArea(game, config, party, j);
    if (q && q.impact > PARAMS.opposition.npcQuestionThreshold * lean(1 - temper.aggression, ST.questionSpread)) actions.push({ type: "askQuestion", partyId: party.id, jurisdictionId: j, area: q.area });
    if (isOfficial && deficitRatio(game, j) > (j === FEDERAL ? PARAMS.opposition.federalDeficitLimit : PARAMS.opposition.stateDeficitLimit) * lean(1 - temper.aggression, ST.scrutinySpread)) {
      actions.push({ type: "scrutinizeSpending", partyId: party.id, jurisdictionId: j });
    }
  }
  return actions;
}

function oppositionActions(game: GameState, config: ScenarioConfig, party: Party): Action[] {
  // Federal business first, then states by how soon they vote.
  const order = jurisdictionIds(game).sort((a, b) =>
    a === FEDERAL ? -1 : b === FEDERAL ? 1 : nextElectionOf(game, a) - nextElectionOf(game, b) || (a < b ? -1 : 1));
  return order.flatMap((j) => oppositionActionsIn(game, config, party, j));
}

// --- 5. Party organisation -----------------------------------------------------------

function campaignValue(game: GameState, party: Party, stateId: string, rng: Rng): number {
  const s = must(game.states, stateId);
  const stateUrgency = 1 / (1 + Math.max(0, s.nextElectionTurn - game.turn));
  const federalUrgency = party.contestsFederalElections ? 1 / (1 + Math.max(0, game.federal.nextElectionTurn - game.turn)) : 0;
  const share = s.support[party.id] ?? 0;
  const stake = 0.5 + Math.min(share, 0.35);
  return (stateUrgency + federalUrgency) * Math.sqrt(s.economy.population) * stake * (0.9 + 0.2 * rng.next());
}

/** A state branch with money campaigns in its own state in the year before its election. */
function branchCampaigns(game: GameState, party: Party): Action[] {
  const out: Action[] = [];
  for (const stateId of sortedKeys(party.branches)) {
    const branch = must(party.branches, stateId);
    const s = must(game.states, stateId);
    if (s.nextElectionTurn - game.turn > 4 || branch.cash < BRANCH_RESERVE * 2) continue;
    const amount = Math.floor(Math.min(branch.cash - BRANCH_RESERVE, campaignRoom(game, party.id, stateId)));
    if (amount > 0) out.push({ type: "campaign", partyId: party.id, stateId, amount });
  }
  return out;
}

/** What the branch itself plans to spend campaigning in a state this quarter. */
function branchSpend(game: GameState, party: Party, stateId: string): number {
  return branchCampaigns(game, party).reduce((a, x) => a + (x.type === "campaign" && x.stateId === stateId ? x.amount : 0), 0);
}

function partyActions(game: GameState, party: Party, rng: Rng): Action[] {
  const thrift = temperamentOf(game, party).thrift;
  const reserve = CASH_RESERVE * lean(thrift, ST.reserveSpread);
  if (party.cash < reserve * 2) return [{ type: "fundraise", partyId: party.id }];
  const contested = statesOf(game).filter((s) => contestsState(party, s.id));
  const target = contested
    .map((s) => ({ id: s.id, value: campaignValue(game, party, s.id, rng) }))
    .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))[0];
  if (!target) return [];
  const amount = Math.floor(Math.min(party.cash * CAMPAIGN_SHARE * lean(1 - thrift, ST.campaignSpread), party.cash - reserve, campaignRoom(game, party.id, target.id) - branchSpend(game, party, target.id)));
  return amount > 0 ? [{ type: "campaign", partyId: party.id, stateId: target.id, amount }] : [];
}

export function decideForParty(
  game: GameState,
  partyId: string,
  config: ScenarioConfig,
  rng: Rng,
  humans: ReadonlySet<PartyId> = new Set(),
): Action[] {
  const party = must(game.parties, partyId, "party");
  const plan: Plan = { free: [], counted: [] };
  coalitionActions(game, party, humans, plan);
  formationActions(game, party, plan);
  const internal = internalDecisions(game, party);
  const foreign = foreignDecisions(game, party.id);
  plan.free.push(...foreign.free);
  plan.counted.push(
    ...crisisDecisions(game, config, party),
    ...foreign.counted,
    ...intergovernmentalDecisions(game, config, party),
    ...governmentActions(game, party, config),
    ...internal.partyWide,
    ...oppositionActions(game, config, party),
    ...branchCampaigns(game, party),
    ...internal.local,
  );

  // Party work always keeps one federal slot; everything else fits each jurisdiction's limit.
  const own = partyActions(game, party, rng).slice(0, 1);
  const used = new Map<JurisdictionId, number>();
  const take = (a: Action) => {
    const j = actionJurisdiction(game, a);
    const n = used.get(j) ?? 0;
    const cost = actionCost(a);
    if (n + cost > actionLimit(j)) return false;
    used.set(j, n + cost);
    return true;
  };
  for (const a of own) take(a);
  const counted = plan.counted.filter((a) => a.type === "answerProgramme" || take(a));
  return [...plan.free, ...counted, ...own];
}
