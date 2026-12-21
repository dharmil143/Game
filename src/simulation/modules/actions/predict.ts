/**
 * Action predictions: what an action is expected to do, for any front end (and for tests), from the engine's own
 * functions, the same ones the turn, the NPCs and the CLI use. Nothing here is a parallel heuristic: each prediction
 * calls the function that decides or applies the action (assessTerms/readAssessment, conductVote through billVote,
 * motionVote, investitureVote and ratificationVote, questionImpact and impactEffects, campaignShift, positionOutcome,
 * slateOutcome, courtOutcome, concessionEffects, regimeMood, actImpact, ...).
 *
 * `predictAction(game, action)` describes the action as if submitted alone this quarter:
 *  - `problem`: validateActions' verdict on it alone (null when it would be accepted).
 *  - `certainty`: "exact" when the engine will apply exactly this (a cost, a formula with no later inputs); "estimate"
 *    when the outcome depends on the rest of the quarter (other parties' actions, the economy, noise) or on how one
 *    party reads another; "none" when the engine has no forecast for it (appointments, withdrawals, foreign exits).
 *  - `effects`: numeric changes, each with what it measures, whose it is, its unit and when it lands.
 *  - `votes`: the predicted result of every vote the action leads to (bills, motions, investiture, supply,
 *    ratification), on the quarter's opening state.
 *  - `verdicts`: other parties' (or countries') predicted answers: coalition partners, foreign partners, states
 *    invited to a programme. Coalition verdicts are the acting party's *reading* (readAssessment), as in the talks.
 *
 * Everything is plain data (JSON-safe). Text belongs to src/presentation.
 */
import { billTemplate } from "../../config/bills.js";
import { RESPONSES } from "../../config/events.js";
import { getScenario } from "../../config/index.js";
import { PARAMS } from "../../config/parameters.js";
import { must, sortedKeys } from "../../core/math.js";
import {
  FEDERAL,
  VERIDIA,
  type Action,
  type ActionType,
  type AgreementTerms,
  type GameState,
  type JurisdictionId,
  type Motion,
  type PartyId,
  type PolicyEffects,
  type VoteResult,
} from "../../model/types.js";
import { demographicsOf, formationOf, governmentOf, jurisdictionIds, nationalSupport, statesIn, statesOf } from "../../selectors.js";
import { assessTerms, readAssessment } from "../coalition/negotiation.js";
import { investitureVote } from "../coalition/formation.js";
import { proportionalChanges, fiscalImpact } from "../economy/fiscal.js";
import { crisisMoveImpact, findCrisis, responseProblem, responseSpending } from "../events/crises.js";
import { draftProgramme, programmeStance } from "../federal-state/programmes.js";
import { challengeApprovalEffects } from "../federal-state/relations.js";
import { actImpact, actOf, agreementVerdicts, ratificationVote, draftAgreement } from "../international/diplomacy.js";
import { courtOutcome } from "../interests/interests.js";
import { campaignFit, campaignReach, campaignShift, priorityApproval } from "../opinion/update.js";
import { expansionProspect, nationalStrain } from "../parties/expansion.js";
import { splitShares } from "../parties/splits.js";
import { findMergerOffer } from "../parties/mergers.js";
import { withdrawalCost } from "../parliament/withdrawal.js";
import { droppedCost } from "../government/reshuffle.js";
import { findDemand } from "../coalition/demands.js";
import { amendedBill, amendmentStance, createBill, createBudgetBill, createRepealBill, responsibleMinister } from "../parliament/bills.js";
import { billVote } from "../parliament/legislation.js";
import { motionId, motionVote } from "../parliament/motions.js";
import { criticismImpact, expectedQuestions, impactEffects, questionImpact, scrutinyImpact } from "../parliament/opposition.js";
import { conductVote, effectiveDiscipline } from "../parliament/voting.js";
import { visitSupport } from "../parties/branches.js";
import { slateOutcome } from "../parties/candidates.js";
import { concessionEffects, regimeMood } from "../parties/factions.js";
import { fundraisingYield } from "../parties/finance.js";
import { backing, contestShares } from "../parties/leadership.js";
import { organizeCost } from "../parties/organizing.js";
import { positionOutcome } from "../parties/positioning.js";
import { plannedCampaigns, plannedQuestions } from "../parties/standing.js";
import { implementationCapacity } from "../policies/implementation.js";
import { validateActions } from "./validate.js";

export type PredictionCertainty = "exact" | "estimate" | "none";

/** What a predicted effect measures. */
export type EffectMeasure =
  | "support" // log-odds of the party's vote intention in a state (target: state id)
  | "lean" // log-odds of the party's federal vote in a state
  | "voteShare" // eventual national vote, points (positioning)
  | "approval" // a government's approval, points (target: jurisdiction id)
  | "credibility" // the acting party's credibility, points
  | "cash" // the party's money, $ (negative: spent)
  | "spending" // a government's spending, pp of its GDP (target: jurisdiction id)
  | "budgetBalance" // annual change in a government's balance, $ (negative: worse; target: jurisdiction id)
  | "delivery" // share of an act's effect its government can deliver (0..1)
  | "impact" // an opposition, question or crisis move's impact (positive: it lands on the government; never a state challenge)
  | "factionMood" // a faction's satisfaction, points (target: faction id)
  | "discipline" // share of MPs who follow the whip
  | "standing" // standing with an organised interest, points (target: interest id)
  | "donations" // interest money a quarter, $
  | "endorsement" // 1 where an interest would endorse the party (target: jurisdiction id)
  | "candidateShare" // a leadership candidate's predicted share of the vote (target: politician id)
  | "backing" // share of the party behind a challenger (target: politician id)
  | "quality" // candidate slate quality (target: jurisdiction id)
  | "relations" // relations with a country (target: country id)
  | "trust" // trust with a country (target: country id)
  | "talks" // progress of talks with a country
  | "dispute" // how much a running dispute with a country eases
  | "members" // party members gained (target: state id)
  | "partnerMood" // a coalition partner's satisfaction, points (target: party id)
  | "seats" // seats a party would hold, or lose to a breakaway (target: jurisdiction id)
  | "fit"; // how well a campaign's message fits the state (1 = a general campaign; reach scales by it)

export interface PredictedEffect {
  measure: EffectMeasure;
  /** Whose: a state, jurisdiction, faction, interest, politician or country id; null for the acting party itself. */
  target: string | null;
  value: number;
  unit: "log-odds" | "points" | "$" | "$ a year" | "pp of GDP" | "share" | "index" | "count";
  /** "now": this quarter; "next": next quarter; "perQuarter": each quarter while it lasts; "eventual": once voters catch up. */
  when: "now" | "next" | "perQuarter" | "eventual";
}

export interface PredictedVote {
  /** What is voted on. */
  subject: "bill" | "repeal" | "budget" | "amendment" | "motion" | "investiture" | "ratification";
  jurisdictionId: JurisdictionId;
  yes: number;
  no: number;
  abstain: number;
  passes: boolean;
}

export interface PredictedVerdict {
  /** A party, state or country id. */
  id: string;
  kind: "party" | "state" | "country";
  accepts: boolean;
  /** The value it puts on the deal, and what it needs (for coalition and foreign verdicts). */
  value: number;
  needed: number;
  reasons: string[];
}

export interface ActionPrediction {
  type: ActionType;
  problem: string | null;
  certainty: PredictionCertainty;
  effects: PredictedEffect[];
  votes: PredictedVote[];
  verdicts: PredictedVerdict[];
}

type Parts = Omit<ActionPrediction, "type" | "problem">;

const NONE: Parts = { certainty: "none", effects: [], votes: [], verdicts: [] };
/** Six decimals, and never −0 (JSON has no −0). */
const round = (x: number) => Math.round(x * 1e6) / 1e6 + 0;

function effect(measure: EffectMeasure, target: string | null, value: number, unit: PredictedEffect["unit"], when: PredictedEffect["when"]): PredictedEffect {
  return { measure, target, value: round(value), unit, when };
}

function vote(subject: PredictedVote["subject"], j: JurisdictionId, r: Pick<VoteResult, "yes" | "no" | "abstain" | "passed">): PredictedVote {
  return { subject, jurisdictionId: j, yes: r.yes, no: r.no, abstain: r.abstain, passes: r.passed };
}

function partyVerdicts(game: GameState, viewerId: PartyId, terms: AgreementTerms): PredictedVerdict[] {
  return [...terms.governingPartyIds, ...terms.supportPartyIds].filter((p) => p !== viewerId).map((p) => {
    const r = readAssessment(game, viewerId, terms, p);
    return { id: p, kind: "party", accepts: r.accepts, value: round(r.value), needed: round(r.reservation), reasons: r.reasons };
  });
}

/** Changes in each faction's satisfaction, one effect per faction that moves. */
function moods(satisfaction: Readonly<Record<string, number>>, when: PredictedEffect["when"]): PredictedEffect[] {
  return sortedKeys(satisfaction).filter((f) => satisfaction[f] !== 0).map((f) => effect("factionMood", f, satisfaction[f]!, "points", when));
}

/** An opposition activity's impact and what it does (impactEffects, as applyImpact applies it). */
function scrutiny(game: GameState, j: JurisdictionId, impact: number, approvalScale: number): Parts {
  const e = impactEffects(game, j, impact, approvalScale);
  return {
    certainty: "estimate",
    effects: [
      effect("impact", j, impact, "index", "now"),
      effect("approval", j, e.approval, "points", "now"),
      effect("credibility", null, e.credibility, "points", "now"),
      ...(e.support ? statesIn(game, j).map((s) => effect("support", s.id, e.support, "log-odds", "now")) : []),
    ],
    votes: [],
    verdicts: [],
  };
}

/** A change to a government's budget: spending (pp of GDP) and the annual change in its balance. */
function budgetChange(game: GameState, j: JurisdictionId, spendingPp: number, effects: Pick<PolicyEffects, "spending" | "taxes">): Parts {
  const cost = fiscalImpact(game, j, effects);
  return {
    certainty: "exact",
    effects: [...(spendingPp ? [effect("spending", j, spendingPp, "pp of GDP", "now")] : []), effect("budgetBalance", j, -cost, "$ a year", "now")],
    votes: [],
    verdicts: [],
  };
}

function predictParts(game: GameState, a: Action): Parts {
  const config = getScenario(game.scenarioId);
  const groups = config.groups;
  const party = must(game.parties, a.partyId);
  const turn = game.turn + 1;
  switch (a.type) {
    // --- Government and budget -------------------------------------------------------------------------------
    case "setPriority": {
      const gov = governmentOf(game, a.jurisdictionId);
      const demographics = demographicsOf(game, a.jurisdictionId);
      const now = gov?.priority ? priorityApproval(demographics, groups, gov.priority) : 0;
      return { ...NONE, certainty: "estimate", effects: [effect("approval", a.jurisdictionId, priorityApproval(demographics, groups, a.area) - now, "points", "perQuarter")] };
    }
    case "adjustSpending":
      return budgetChange(game, a.jurisdictionId, a.change, { spending: { [a.department]: a.change }, taxes: {} });
    case "adjustTax":
      return budgetChange(game, a.jurisdictionId, 0, { spending: {}, taxes: { [a.tax]: a.change } });
    case "adjustBudget":
      return budgetChange(game, a.jurisdictionId, a.spendingChange, proportionalChanges(game, a.jurisdictionId, a.spendingChange, a.taxChange));
    case "setBudgetPackage": {
      const bill = createBudgetBill(game, a.jurisdictionId, turn, a.package);
      return { ...NONE, certainty: "estimate", effects: [effect("budgetBalance", a.jurisdictionId, -bill.fiscalImpact, "$ a year", "next")], votes: [vote("budget", a.jurisdictionId, billVote(game, config, bill, turn))] };
    }

    // --- Formation and coalitions ----------------------------------------------------------------------------
    case "proposeGovernment":
      return { ...NONE, certainty: "estimate", verdicts: partyVerdicts(game, a.partyId, a.terms), votes: [vote("investiture", a.terms.jurisdictionId, investitureVote(game, a.terms, turn))] };
    case "respondToOffer": {
      for (const j of jurisdictionIds(game)) {
        const offer = formationOf(game, j)?.pendingOffers.find((o) => o.agreement.id === a.agreementId);
        if (!offer) continue;
        const own = assessTerms(game, offer.agreement, a.partyId);
        return {
          certainty: "estimate", effects: [],
          verdicts: [{ id: a.partyId, kind: "party", accepts: own.accepts, value: round(own.value), needed: round(own.reservation), reasons: own.reasons }],
          votes: a.accept ? [vote("investiture", offer.agreement.jurisdictionId, investitureVote(game, offer.agreement, turn))] : [],
        };
      }
      return NONE;
    }
    case "renegotiate":
      return { ...NONE, certainty: "estimate", verdicts: partyVerdicts(game, a.partyId, a.terms) };
    case "withdrawFromGovernment":
      return NONE;

    // --- Legislation and votes -------------------------------------------------------------------------------
    case "introduceBill": {
      const t = billTemplate(a.templateId);
      if (!t) return NONE;
      const bill = createBill(game, a.jurisdictionId, a.partyId, a.templateId, turn);
      const delivery = implementationCapacity(game, config, a.jurisdictionId, responsibleMinister(game, a.jurisdictionId, t.area), turn).capacity;
      return {
        certainty: "estimate",
        effects: [effect("budgetBalance", a.jurisdictionId, -bill.fiscalImpact, "$ a year", "eventual"), effect("delivery", a.jurisdictionId, delivery, "share", "eventual")],
        votes: [vote("bill", a.jurisdictionId, billVote(game, config, bill, turn))],
        verdicts: [],
      };
    }
    case "introduceRepeal": {
      const bill = createRepealBill(game, a.jurisdictionId, a.partyId, a.policyId, turn);
      return { ...NONE, certainty: "estimate", effects: [effect("budgetBalance", a.jurisdictionId, -bill.fiscalImpact, "$ a year", "eventual")], votes: [vote("repeal", a.jurisdictionId, billVote(game, config, bill, turn))] };
    }
    case "proposeAmendment": {
      const bill = game.bills[a.billId];
      if (!bill) return NONE;
      const amended = amendedBill(game, bill, a.kind);
      const result = conductVote(game, bill.jurisdictionId, amendmentStance(game, config, bill, amended, a.partyId), { turn, rule: "relative", dissent: true });
      return { ...NONE, certainty: "estimate", effects: [effect("budgetBalance", bill.jurisdictionId, bill.fiscalImpact - amended.fiscalImpact, "$ a year", "eventual")], votes: [vote("amendment", bill.jurisdictionId, result)] };
    }
    case "setWhip": {
      const t = a.target;
      const whips = { [a.partyId]: a.choice };
      if (t.kind === "bill") {
        const bill = game.bills[t.billId];
        return bill ? { ...NONE, certainty: "estimate", votes: [vote(bill.kind === "budget" ? "budget" : "bill", bill.jurisdictionId, billVote(game, config, bill, turn, whips))] } : NONE;
      }
      if (t.kind === "motion") {
        const motion = game.motions[t.motionId];
        return motion ? { ...NONE, certainty: "estimate", votes: [vote("motion", motion.jurisdictionId, motionVote(game, game, motion, turn, whips))] } : NONE;
      }
      if (t.kind === "agreement") {
        const ag = game.world.agreements.find((x) => x.id === t.agreementId);
        return ag ? { ...NONE, certainty: "estimate", votes: [vote("ratification", FEDERAL, ratificationVote(game, config, ag, whips))] } : NONE;
      }
      // Investiture: the offers already on the table (proposals made this quarter are not known yet).
      const offers = formationOf(game, t.jurisdictionId)?.pendingOffers ?? [];
      return { ...NONE, certainty: "estimate", votes: offers.map((o) => vote("investiture", t.jurisdictionId, investitureVote(game, o.agreement, turn, whips))) };
    }
    case "tableMotion": {
      const gov = governmentOf(game, a.jurisdictionId);
      if (!gov) return NONE;
      const motion: Motion = {
        id: motionId(a.jurisdictionId, turn, a.partyId, a.kind), kind: a.kind, jurisdictionId: a.jurisdictionId, partyId: a.partyId, area: a.area,
        governmentId: gov.id, tabledTurn: turn, status: "tabled", vote: null, reportTurn: null,
      };
      return { ...NONE, certainty: "estimate", votes: [vote("motion", a.jurisdictionId, motionVote(game, game, motion, turn))] };
    }

    // --- Opposition ------------------------------------------------------------------------------------------
    case "askQuestion":
      return scrutiny(game, a.jurisdictionId, questionImpact(game, game, groups, a.partyId, a.jurisdictionId, a.area, expectedQuestions(game, a.jurisdictionId)), PARAMS.opposition.questionApproval);
    case "scrutinizeSpending":
      return scrutiny(game, a.jurisdictionId, scrutinyImpact(game, a.partyId, a.jurisdictionId), PARAMS.opposition.questionApproval);
    case "criticismCampaign": {
      const parts = scrutiny(game, a.jurisdictionId, criticismImpact(game, game, groups, a.jurisdictionId, a.area, a.amount), 1);
      return { ...parts, effects: [effect("cash", null, -a.amount, "$", "now"), ...parts.effects] };
    }
    case "appointShadowCabinet":
      return NONE;

    // --- Crises and federal-state business --------------------------------------------------------------------
    case "respondToCrisis": {
      const c = findCrisis(game, a.crisisId);
      const check = responseProblem(game, a.partyId, a.crisisId, a.response);
      if (!c || typeof check === "string") return NONE;
      const spend = responseSpending(c, a.response, check.jurisdictionId);
      return { ...NONE, certainty: "exact", effects: spend ? [effect("spending", check.jurisdictionId, spend.pp, "pp of GDP", "perQuarter")] : RESPONSES[a.response].grant > 0
        ? statesOf(game).filter((s) => c.stateIds.includes(s.id)).map((s) => effect("budgetBalance", FEDERAL, -RESPONSES[a.response].grant * s.economy.gdp, "$ a year", "perQuarter"))
        : [] };
    }
    case "crisisOpposition": {
      const c = findCrisis(game, a.crisisId);
      return c ? { ...NONE, certainty: "estimate", effects: [effect("impact", c.jurisdictionId, crisisMoveImpact(game, groups, c, a.partyId, a.move), "index", "now")] } : NONE;
    }
    case "proposeProgramme": {
      const p = draftProgramme(game, a.partyId, a.department, a.grant, turn);
      const verdicts: PredictedVerdict[] = statesOf(game).flatMap((s) => {
        const lead = s.government?.leadPartyId;
        if (!lead) return [];
        const stance = programmeStance(game, config, p, s.id, lead);
        return [{ id: s.id, kind: "state" as const, accepts: stance > 0, value: round(stance), needed: 0, reasons: [] }];
      });
      return { ...NONE, certainty: "estimate", verdicts };
    }
    case "answerProgramme": {
      const p = game.programmes.find((x) => x.id === a.programmeId);
      if (!p) return NONE;
      const stance = programmeStance(game, config, p, a.stateId, a.partyId);
      return { ...NONE, certainty: "estimate", verdicts: [{ id: a.stateId, kind: "state", accepts: stance > 0, value: round(stance), needed: 0, reasons: [] }] };
    }
    case "challengeFederal": {
      // Approval, not "impact": a positive impact helps the challenging state government, the opposite of an opposition move's.
      const e = challengeApprovalEffects(game, a.partyId, a.stateId, a.policyId);
      const effects = [effect("approval", a.stateId, e.state, "points", "now")];
      if (e.federal < 0) effects.push(effect("approval", FEDERAL, e.federal, "points", "now")); // a challenge without a case costs the federation nothing
      return { ...NONE, certainty: "estimate", effects };
    }

    // --- Foreign affairs -------------------------------------------------------------------------------------
    case "proposeAgreement": {
      const draft = { kind: a.kind, proposer: VERIDIA, counterpartId: a.counterpartId, depth: a.depth };
      const verdicts = agreementVerdicts(game, config, draft).map((v): PredictedVerdict => ({ id: v.countryId, kind: "country", accepts: v.accepts, value: round(v.value), needed: round(v.needed), reasons: v.reasons }));
      return { ...NONE, certainty: "estimate", verdicts, votes: [vote("ratification", FEDERAL, ratificationVote(game, config, draftAgreement(game, draft, turn, "proposed")))] };
    }
    case "answerAgreement": {
      const ag = game.world.agreements.find((x) => x.id === a.agreementId);
      return ag && a.accept ? { ...NONE, certainty: "estimate", votes: [vote("ratification", FEDERAL, ratificationVote(game, config, ag))] } : NONE;
    }
    case "withdrawAgreement":
      return NONE;
    case "sanctions":
    case "ambassador":
    case "diplomaticTalks":
    case "humanitarianAid": {
      const act = actOf(a);
      if (!act || !("target" in act)) return NONE;
      const i = actImpact(game, config, VERIDIA, act);
      const dispute = game.world.disputes.some((d) => d.resolvedTurn === null && d.countryIds.includes(VERIDIA) && d.countryIds.includes(act.target));
      return {
        ...NONE, certainty: "exact",
        effects: [
          ...(a.type === "humanitarianAid" ? [effect("budgetBalance", FEDERAL, -a.amount, "$ a year", "perQuarter")] : []),
          ...(i.relations ? [effect("relations", act.target, i.relations, "points", "now")] : []),
          ...(i.trust ? [effect("trust", act.target, i.trust, "points", "now")] : []),
          ...(i.talks ? [effect("talks", act.target, i.talks, "index", "now")] : []),
          ...(i.dispute && dispute ? [effect("dispute", act.target, -i.dispute, "index", "now")] : []),
        ],
      };
    }

    // --- Campaigning and the party ---------------------------------------------------------------------------
    case "campaign": {
      // On top of the standing plan in that state this quarter: the marginal effect of the extra dollars.
      const plan = party.standingOrders.campaign;
      const standing = plan ? plannedCampaigns(game, party, plan, [a]).filter((x) => x.type === "campaign" && x.stateId === a.stateId).reduce((s, x) => s + (x.type === "campaign" ? x.amount : 0), 0) : 0;
      const fit = campaignFit(game, groups, a.partyId, a.stateId, a.focus).fit;
      const reach = campaignReach(game, groups, a.partyId, a.stateId, a.amount, a.focus);
      const gain = campaignShift(game, a.partyId, a.stateId, standing + reach) - campaignShift(game, a.partyId, a.stateId, standing);
      return {
        ...NONE, certainty: "estimate",
        effects: [effect("cash", null, -a.amount, "$", "now"), effect("support", a.stateId, gain, "log-odds", "now"), ...(a.focus?.area || a.focus?.groupId ? [effect("fit", a.stateId, fit, "index", "now")] : [])],
      };
    }
    case "setStandingOrders": {
      // In force from next quarter; predicted on this quarter's state.
      const next = { ...party, standingOrders: a.orders };
      const campaigns = a.orders.campaign ? plannedCampaigns(game, next, a.orders.campaign, []) : [];
      const questions = a.orders.questions ? plannedQuestions(game, config, next, []) : [];
      const effects: PredictedEffect[] = [];
      for (const c of campaigns) {
        if (c.type !== "campaign") continue;
        effects.push(effect("cash", c.stateId, -c.amount, "$", "next"), effect("support", c.stateId, campaignShift(game, a.partyId, c.stateId, c.amount), "log-odds", "next"));
      }
      for (const q of questions) {
        if (q.type !== "askQuestion") continue;
        effects.push(effect("impact", q.jurisdictionId, questionImpact(game, game, groups, a.partyId, q.jurisdictionId, q.area, expectedQuestions(game, q.jurisdictionId)), "index", "next"));
      }
      return { ...NONE, certainty: "estimate", effects };
    }
    case "fundraise":
      return { ...NONE, certainty: "exact", effects: [effect("cash", null, Math.min(fundraisingYield(game, party), PARAMS.internal.donationCap), "$", "now")] };
    case "organize": {
      const cost = effect("cash", a.stateId, -organizeCost(a.kind, a.amount), "$", "now");
      return a.kind === "visit"
        ? { ...NONE, certainty: "exact", effects: [cost, effect("support", a.stateId, visitSupport(game, a.partyId), "log-odds", "next")] }
        : { ...NONE, certainty: "exact", effects: [cost] };
    }
    case "reposition":
    case "emphasise": {
      const move = a.type === "reposition" ? { kind: "reposition" as const, axis: a.axis, direction: a.direction } : { kind: "emphasise" as const, area: a.area };
      const o = positionOutcome(game, groups, a.partyId, move);
      return { ...NONE, certainty: "estimate", effects: [effect("voteShare", null, o.gain, "points", "eventual"), ...(o.credibility ? [effect("credibility", null, o.credibility, "points", "now")] : [])] };
    }
    case "selectCandidates": {
      const o = slateOutcome(game, a.partyId, a.jurisdictionId, a.approach);
      return { ...NONE, certainty: "estimate", effects: [effect("quality", a.jurisdictionId, o.quality, "index", "eventual"), ...(o.cost ? [effect("cash", null, -o.cost, "$", "now")] : []), ...moods(o.satisfaction, "now")] };
    }
    case "challengeLeader": {
      const shares = contestShares(game, party, [party.leaderId, a.candidateId], a.candidateId);
      return {
        ...NONE, certainty: "estimate",
        effects: [effect("backing", a.candidateId, backing(game, party, a.candidateId), "share", "now"), effect("candidateShare", a.candidateId, shares[a.candidateId] ?? 0, "share", "next"), effect("credibility", null, -PARAMS.internal.contestCredibility, "points", "now")],
      };
    }
    case "endorseCandidate": {
      if (!party.contest) return NONE;
      const shares = contestShares(game, party, party.contest.candidateIds, a.candidateId);
      return { ...NONE, certainty: "estimate", effects: party.contest.candidateIds.map((c) => effect("candidateShare", c, shares[c] ?? 0, "share", "next")) };
    }
    case "resignLeader":
      return { ...NONE, certainty: "exact", effects: [effect("credibility", null, -(PARAMS.internal.contestCredibility + PARAMS.internal.changeCredibility), "points", "now")] };
    case "negotiateFaction":
      return { ...NONE, certainty: "exact", effects: moods(concessionEffects(game, a.partyId, a.factionId, a.concession).satisfaction, "now") };
    case "courtInterest": {
      const o = courtOutcome(game, a.partyId, a.interestId);
      return {
        ...NONE, certainty: "estimate",
        effects: [
          ...sortedKeys(o.standing).map((i) => effect("standing", i, o.standing[i]!, "points", "now")),
          effect("donations", null, o.donations, "$", "next"),
          ...o.endorsements.map((j) => effect("endorsement", j, 1, "index", "eventual")),
          ...moods(o.satisfaction, "now"),
        ],
      };
    }
    case "setDiscipline": {
      const after = { ...party, whipRegime: a.regime };
      const mood = Object.fromEntries(party.factions.map((f) => [f.id, regimeMood(game, party, f, a.regime) - regimeMood(game, party, f, party.whipRegime)]));
      return { ...NONE, certainty: "exact", effects: [effect("discipline", null, effectiveDiscipline(after) - effectiveDiscipline(party), "share", "now"), ...moods(mood, "perQuarter")] };
    }
    case "appointOfficial":
      return NONE;
    case "establishBranch": {
      const p = expansionProspect(game, a.partyId, a.stateId);
      // openingShare is the noise-free mean: the engine scales it by lognormal noise (parties/expansion.ts, openBranch).
      return {
        ...NONE, certainty: "estimate",
        effects: [effect("cash", null, -p.cost, "$", "now"), effect("support", a.stateId, p.openingShare, "share", "now"), effect("members", a.stateId, p.members, "count", "now")],
      };
    }
    case "goNational":
      return { ...NONE, certainty: "exact", effects: [effect("credibility", null, PARAMS.expansion.credibilityGain, "points", "now"), ...moods(nationalStrain(party), "now")] };
    case "withdrawBill":
      return { ...NONE, certainty: "exact", effects: [effect("credibility", null, -withdrawalCost(game, a.billId), "points", "now")] };
    case "leadBreakaway": {
      // What the new party starts with (parties/splits.ts splitShares): the founders run it from then on.
      const f = party.factions.find((x) => x.id === a.factionId);
      if (!f) return NONE;
      const shares = splitShares(game, party, f);
      const vote = (nationalSupport(game)[a.partyId] ?? 0) * f.strength * PARAMS.splits.voteShare;
      return {
        ...NONE, certainty: "estimate",
        effects: [
          ...sortedKeys(shares.seats).map((j) => effect("seats", j, must(shares.seats, j), "count", "now")),
          effect("voteShare", null, vote * 100, "points", "now"),
          effect("members", null, shares.members, "count", "now"),
          effect("cash", null, shares.cash, "$", "now"),
        ],
      };
    }
    case "proposeMerger":
    case "answerMerger": {
      // The merged party, if the merger goes ahead (parties/mergers.ts): seats and vote added together.
      const other = a.type === "proposeMerger" ? a.targetId : findMergerOffer(game, a.offerId)?.fromId;
      if (!other || !game.parties[other] || (a.type === "answerMerger" && !a.accept)) return NONE;
      const share = nationalSupport(game);
      return {
        ...NONE, certainty: a.type === "answerMerger" ? "exact" : "estimate",
        effects: [
          effect("seats", FEDERAL, (game.federal.parliament.seats[a.partyId] ?? 0) + (game.federal.parliament.seats[other] ?? 0), "count", "now"),
          effect("voteShare", null, ((share[a.partyId] ?? 0) + (share[other] ?? 0)) * 100, "points", "now"),
          effect("credibility", null, PARAMS.mergers.credibilityGain, "points", "now"),
        ],
      };
    }
    case "appointMinister": {
      const post = governmentOf(game, a.jurisdictionId)?.cabinet.find((c) => c.portfolio === a.portfolio);
      const dropped = post?.politicianId;
      const keepsPost = governmentOf(game, a.jurisdictionId)?.cabinet.some((c) => c.politicianId === dropped && c.portfolio !== a.portfolio) ?? false;
      if (!dropped || keepsPost) return { ...NONE, certainty: "exact" };
      const cost = droppedCost(game, dropped);
      const faction = game.politicians[dropped]?.factionId;
      return {
        ...NONE, certainty: "exact",
        effects: [...(cost.credibility ? [effect("credibility", null, -cost.credibility, "points", "now")] : []), ...(faction && cost.faction ? [effect("factionMood", faction, -cost.faction, "points", "now")] : [])],
      };
    }
    case "answerDemand": {
      const d = findDemand(game, a.jurisdictionId, a.demandId);
      if (!d) return NONE;
      return { ...NONE, certainty: "exact", effects: [effect("partnerMood", d.partyId, a.accept ? PARAMS.demands.acceptedBoost : -PARAMS.demands.refusedCost, "points", "next")] };
    }
  }
}

/** What `action` is expected to do if submitted alone this quarter (see the module comment). */
export function predictAction(game: GameState, action: Action): ActionPrediction {
  const verdict = validateActions(game, [action])[0]!;
  const problem = verdict.status === "rejected" ? verdict.reason : null;
  if (!game.parties[action.partyId]) return { type: action.type, problem, ...NONE };
  return { type: action.type, problem, ...predictParts(game, action) };
}
