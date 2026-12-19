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
import { streamFor, type Rng } from "../../core/rng.js";
import type { CabinetPost, Politician } from "../../model/types.js";
import { ministerPool } from "../coalition/agreement.js";
import { standing } from "../politicians/generate.js";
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
import { areaPerformance, bestQuestionArea, deficitRatio } from "../parliament/opposition.js";
import { conductVote } from "../parliament/voting.js";
import { fiscalImpact, revenueRatio } from "../economy/fiscal.js";
import { AREA_TO_SERVICE } from "../services/update.js";
import { inForceIn, liveAct } from "../policies/effects.js";
import { opposedTemplates } from "../../config/bills.js";
import { crisisDecisions } from "../events/npc.js";
import { intergovernmentalDecisions } from "../federal-state/npc.js";
import { actionCost, actionJurisdiction, actionLimit, validateActions } from "../actions/validate.js";
import { internalDecisions } from "./party.js";
import { wouldMeet } from "../coalition/demands.js";
import { assessMerger, mergerProblem } from "../parties/mergers.js";
import { appointmentProblem } from "../government/reshuffle.js";
import { lean, temperamentOf } from "./strategy.js";

const ST = PARAMS.strategy;

const CASH_RESERVE = 400_000;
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
    if (gov.leadPartyId !== party.id) continue;
    // Partners' demands: met when the lead would still accept the changed terms itself (coalition/demands.ts).
    for (const d of gov.demands) plan.counted.push({ type: "answerDemand", partyId: party.id, jurisdictionId: j, demandId: d.id, accept: wouldMeet(game, gov, d) });
    if (gov.demands.length > 0 || game.turn - gov.agreement.signedTurn < 4) continue;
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
    if (!revised || JSON.stringify(revised) === JSON.stringify(terms)) continue;
    // Only put terms forward that the validator will accept (e.g. a partner with too few politicians for its portfolios).
    const action: Action = { type: "renegotiate", partyId: party.id, terms: revised };
    if (validateActions(game, [action])[0]?.status === "applied") plan.counted.push(action);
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
    const weakest = bestQuestionArea(game, config, party.id, j);
    if (!noConfidence && weakest && areaPerformance(game, game, j, weakest.area) < -0.3) {
      actions.push({ type: "tableMotion", partyId: party.id, jurisdictionId: j, kind: "inquiry", area: weakest.area });
    }
    const bill = readyToLegislate(game, party.id, j) ? legislate(game, config, party, j, prioritiesIn(game, party.id, j)) : null;
    if (bill) actions.push(bill);
  }
  // Questions are a standing order (parties/standing.ts).
  if (!supporting) {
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

/**
 * Fundraise when cash runs low; otherwise keep the standing campaign plan in line with the party's temperament
 * (thriftier parties spend a smaller share and keep more back). The plan itself spends every quarter.
 */
function partyActions(game: GameState, party: Party): Action[] {
  const thrift = temperamentOf(game, party).thrift;
  const reserve = Math.round(CASH_RESERVE * lean(thrift, ST.reserveSpread) / 10_000) * 10_000;
  if (party.cash < reserve * 2) return [{ type: "fundraise", partyId: party.id }];
  return [];
}

/** The campaign plan the party's temperament calls for, when the one in force has drifted from it. */
function standingOrdersDecision(game: GameState, party: Party): Action[] {
  const thrift = temperamentOf(game, party).thrift;
  const share = Math.round(CAMPAIGN_SHARE * lean(1 - thrift, ST.campaignSpread) * 100) / 100;
  const reserve = Math.round(CASH_RESERVE * lean(thrift, ST.reserveSpread) / 10_000) * 10_000;
  const now = party.standingOrders;
  const plan = now.campaign;
  const drifted = !plan || plan.stateIds !== null || !plan.branches || Math.abs(plan.share - share) > 0.04 || Math.abs(plan.reserve - reserve) > 0.25 * reserve;
  if (!drifted && now.questions) return [];
  return [{ type: "setStandingOrders", partyId: party.id, orders: { campaign: { share, reserve, stateIds: null, branches: true }, questions: true } }];
}

/**
 * A governing party replaces a clearly failing minister now and then: one in a post the agreement gives it whose
 * performance is below `performanceBelow`, by the strongest member of its pool outside the cabinet, when that
 * politician's standing beats the minister's by `margin`; with chance `chance` a quarter. The same appointMinister
 * rules and costs as a player's reshuffle (government/reshuffle.ts).
 */
function reshuffleDecision(game: GameState, party: Party): Action | null {
  const R = PARAMS.npcReshuffle;
  const governs = jurisdictionIds(game).filter((j) => {
    const gov = governmentOf(game, j);
    return !!gov && gov.status === "active" && gov.partyIds.includes(party.id);
  });
  if (!governs.length || streamFor(game.seed, game.turn + 1, "reshuffle", party.id).next() >= R.chance) return null;
  for (const j of governs) {
    const gov = governmentOf(game, j)!;
    const inCabinet = new Set(gov.cabinet.map((c) => c.politicianId));
    const failing = gov.cabinet.slice(1)
      .filter((c) => gov.agreement.portfolios[c.portfolio] === party.id)
      .map((c) => ({ c, m: game.politicians[c.politicianId] }))
      .filter((x): x is { c: CabinetPost; m: Politician } => !!x.m && x.m.performance < R.performanceBelow)
      .sort((a, b) => a.m.performance - b.m.performance || (a.c.portfolio < b.c.portfolio ? -1 : 1))[0];
    if (!failing) continue;
    const pick = ministerPool(game, party.id, j).find((p) => !inCabinet.has(p.id) && p.id !== gov.headId);
    if (!pick || standing(pick) < standing(failing.m) + R.margin) continue;
    if (appointmentProblem(game, party.id, j, failing.c.portfolio, pick.id)) continue;
    return { type: "appointMinister", partyId: party.id, jurisdictionId: j, portfolio: failing.c.portfolio, politicianId: pick.id };
  }
  return null;
}

/**
 * A party's NPC stream for the coming turn, keyed by its id so it is independent of other parties. The turn
 * (processTurn) and the suggested moves (actions/suggest.ts) both draw from it, so a suggestion is the move the
 * party's rules would make this quarter.
 */
export function npcStream(game: GameState, partyId: PartyId): Rng {
  return streamFor(game.seed, game.turn + 1, "npc", partyId);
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
  // Merger offers made to the party: answered by the same assessment the proposer read (parties/mergers.ts).
  for (const offer of game.mergerOffers.filter((m) => m.toId === party.id && m.agreedTurn === null)) {
    plan.free.push({ type: "answerMerger", partyId: party.id, offerId: offer.id, accept: !mergerProblem(game, offer.fromId, offer.toId, offer.id) && assessMerger(game, party.id, offer.fromId).accepts });
  }
  const reshuffle = reshuffleDecision(game, party);
  const internal = internalDecisions(game, party);
  const foreign = foreignDecisions(game, party.id);
  plan.free.push(...foreign.free, ...standingOrdersDecision(game, party));
  plan.counted.push(
    ...crisisDecisions(game, config, party),
    ...foreign.counted,
    ...intergovernmentalDecisions(game, config, party),
    ...governmentActions(game, party, config),
    ...(reshuffle ? [reshuffle] : []),
    ...internal.partyWide,
    ...oppositionActions(game, config, party),
    ...internal.local,
  );

  // Party work always keeps one federal slot; everything else fits each jurisdiction's limit.
  const own = partyActions(game, party).slice(0, 1);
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
