/**
 * The action catalogue: every action a party could take this quarter, ready to submit, for any front
 * end (CLI, web) and for tests. The catalogue only proposes; `validateActions` decides, and the
 * catalogue reports each option's verdict from it, so the two can never disagree.
 *
 * Each option carries:
 *  - `action`: a complete Action. Numeric fields hold a sensible default; terms, packages and
 *    appointments hold the engine's own suggestion, standing orders the ones in force (`editable` says which part a front end may rework,
 *    with draftTerms / applyDemand / counterProposal / readAssessment, or packageProblem).
 *  - `group`: options that differ only in one target or area share a group, so a front end can
 *    show them as one picker (e.g. "askQuestion:federal" with one option per policy area).
 *  - `amounts`: numeric fields the player may change, with their range. `choices`: fields with a
 *    fixed set of always-valid values (accept/decline, how to whip, a budget's focus).
 *  - `cost`: action slots used (actionCost), counted in `jurisdictionId` (actionJurisdiction).
 *  - `problem`: why validateActions would reject it if submitted alone this quarter, or null.
 *    Several options can each be fine alone and still not fit together (slots, money, one question a
 *    quarter): validate the whole queue with validateActions before submitting.
 *
 * Options are generated where the party can plausibly act (legislatures it sits in, its branches,
 * running crises, Veridia's pending agreements); options it can never take in its position are left
 * out rather than listed with a reason. Everything is derived from the game state; nothing is stored.
 */
import { BILL_TEMPLATES } from "../../config/bills.js";
import { INTERESTS } from "../../config/interests.js";
import { PARAMS } from "../../config/parameters.js";
import { canActOn, departmentsFor, taxesFor } from "../../config/powers.js";
import { getScenario } from "../../config/index.js";
import {
  AGREEMENT_KINDS,
  CRISIS_MOVES,
  FEDERAL,
  INITIATIVE_KINDS,
  OFFICIAL_POSTS,
  POLICY_AREAS,
  RESPONSE_IDS,
  SELECTION_APPROACHES,
  VERIDIA,
  type Action,
  type AgreementTerms,
  type GameState,
  type JurisdictionId,
  type Party,
  type PartyId,
  type PolicyArea,
} from "../../model/types.js";
import { formationOf, governmentOf, jurisdictionIds, legislatureOf, levelOf, statesOf } from "../../selectors.js";
import { bestProposal } from "../coalition/formation.js";
import { draftTerms } from "../coalition/agreement.js";
import { unresolved } from "../events/triggers.js";
import { PROGRAMME_AREAS } from "../federal-state/programmes.js";
import { aidRoom, foreignIds } from "../international/world.js";
import { nationalGdp } from "../../selectors.js";
import { choosePackage } from "../npc/decide.js";
import { budgetQuarterNext, repealableActs } from "../parliament/statute.js";
import { fundsInState } from "../parties/branches.js";
import { campaignRoom } from "../parties/finance.js";
import { contenders } from "../parties/leadership.js";
import { candidateMoves } from "../parties/positioning.js";
import { eligibleFor } from "../politicians/careers.js";
import { actionCost, actionJurisdiction, validateActions } from "./validate.js";

export type ActionCategory =
  | "formation" | "government" | "budget" | "legislation" | "voting" | "opposition"
  | "crisis" | "federalState" | "foreign" | "campaign" | "party";

export interface AmountRange {
  /** Field of the action, e.g. "amount", "change", "spendingChange". */
  field: string;
  min: number;
  max: number;
  step: number;
  unit: "$" | "pp of GDP" | "rate points" | "share";
}

export interface ActionChoice {
  field: string;
  values: Array<string | number | boolean | null>;
}

export interface ActionOption {
  /** Unique within one call. */
  key: string;
  /** Options a front end may present as one picker. */
  group: string;
  category: ActionCategory;
  /** The slot pool it counts against (actionJurisdiction). */
  jurisdictionId: JurisdictionId;
  action: Action;
  cost: number;
  problem: string | null;
  amounts: AmountRange[];
  choices: ActionChoice[];
  /** A composed part a front end may rework before submitting. */
  editable: "terms" | "package" | "appointments" | "orders" | null;
}

interface Draft {
  category: ActionCategory;
  action: Action;
  group?: string;
  amounts?: AmountRange[];
  choices?: ActionChoice[];
  editable?: ActionOption["editable"];
}

const areasIn = (j: JurisdictionId): PolicyArea[] => POLICY_AREAS.filter((a) => canActOn(levelOf(j), a));
const seated = (game: GameState, partyId: PartyId) => jurisdictionIds(game).filter((j) => (legislatureOf(game, j).seats[partyId] ?? 0) > 0);
const termsOf = (t: AgreementTerms): AgreementTerms => ({
  jurisdictionId: t.jurisdictionId, formateurId: t.formateurId, headPartyId: t.headPartyId, governingPartyIds: [...t.governingPartyIds],
  supportPartyIds: [...t.supportPartyIds], portfolios: { ...t.portfolios }, priorities: [...t.priorities], budget: { ...t.budget },
  supportConcessions: { ...t.supportConcessions }, durationQuarters: t.durationQuarters,
});

/** Legislature business: formation, government, budget, bills, votes and opposition, per legislature it sits in. */
function legislatureDrafts(game: GameState, party: Party, out: Draft[]): void {
  const me = party.id;
  const config = getScenario(game.scenarioId);
  const M = PARAMS.actions;
  for (const j of seated(game, me)) {
    const gov = governmentOf(game, j);
    const forming = formationOf(game, j);
    const active = gov?.status === "active";
    const leads = active && gov.leadPartyId === me;
    const governing = active && gov.partyIds.includes(me);
    const supporting = active && gov.supportPartyIds.includes(me);
    const opposition = active && !governing;

    if (forming) {
      const terms = bestProposal(game, j, me) ?? draftTerms(game, j, me, []);
      out.push({ category: "formation", action: { type: "proposeGovernment", partyId: me, terms }, editable: "terms" });
      for (const o of forming.pendingOffers.filter((x) => x.awaiting.includes(me))) {
        out.push({ category: "formation", group: `respondToOffer:${j}`, action: { type: "respondToOffer", partyId: me, agreementId: o.agreement.id, accept: true }, choices: [{ field: "accept", values: [true, false] }] });
      }
    }

    if (leads) {
      for (const area of areasIn(j)) out.push({ category: "government", group: `setPriority:${j}`, action: { type: "setPriority", partyId: me, jurisdictionId: j, area } });
      for (const department of departmentsFor(levelOf(j))) {
        out.push({ category: "budget", group: `adjustSpending:${j}`, action: { type: "adjustSpending", partyId: me, jurisdictionId: j, department, change: 0.1 },
          amounts: [{ field: "change", min: -M.maxBudgetChange, max: M.maxBudgetChange, step: 0.05, unit: "pp of GDP" }] });
      }
      for (const tax of taxesFor(levelOf(j))) {
        out.push({ category: "budget", group: `adjustTax:${j}`, action: { type: "adjustTax", partyId: me, jurisdictionId: j, tax, change: 0.5 },
          amounts: [{ field: "change", min: -M.maxTaxChange, max: M.maxTaxChange, step: 0.1, unit: "rate points" }] });
      }
      out.push({ category: "budget", action: { type: "adjustBudget", partyId: me, jurisdictionId: j, spendingChange: 0, taxChange: 0 },
        amounts: [{ field: "spendingChange", min: -M.maxBudgetChange, max: M.maxBudgetChange, step: 0.05, unit: "pp of GDP" }, { field: "taxChange", min: -M.maxBudgetChange, max: M.maxBudgetChange, step: 0.05, unit: "pp of GDP" }] });
      if (budgetQuarterNext(game)) {
        const pkg = choosePackage(game, config, party, j) ?? { spendingChange: 0, taxChange: 0, focus: null };
        out.push({ category: "budget", action: { type: "setBudgetPackage", partyId: me, jurisdictionId: j, package: pkg }, editable: "package",
          amounts: [{ field: "package.spendingChange", min: -M.maxBudgetChange, max: M.maxBudgetChange, step: 0.05, unit: "pp of GDP" }, { field: "package.taxChange", min: -M.maxBudgetChange, max: M.maxBudgetChange, step: 0.05, unit: "pp of GDP" }],
          choices: [{ field: "package.focus", values: [null, ...departmentsFor(levelOf(j))] }] });
      }
      if (gov.partyIds.length > 1 || gov.supportPartyIds.length > 0) {
        out.push({ category: "government", action: { type: "renegotiate", partyId: me, terms: termsOf(gov.agreement) }, editable: "terms" });
      }
      out.push({ category: "government", action: { type: "tableMotion", partyId: me, jurisdictionId: j, kind: "confidence", area: null } });
    }
    if ((governing || supporting) && !leads) out.push({ category: "government", action: { type: "withdrawFromGovernment", partyId: me, jurisdictionId: j } });

    // Legislation: a governing lead party's bills, or an opposition party's private bills.
    if (leads || opposition) {
      for (const t of BILL_TEMPLATES.filter((x) => canActOn(levelOf(j), x.area))) {
        out.push({ category: "legislation", group: `introduceBill:${j}`, action: { type: "introduceBill", partyId: me, jurisdictionId: j, templateId: t.id } });
      }
    }
    if (!(governing && !leads) && !(supporting)) {
      for (const p of repealableActs(game, j)) out.push({ category: "legislation", group: `introduceRepeal:${j}`, action: { type: "introduceRepeal", partyId: me, jurisdictionId: j, policyId: p.billId } });
    }
    for (const b of Object.values(game.bills).filter((x) => x.jurisdictionId === j && x.status === "introduced" && x.kind !== "budget").sort((a, b) => (a.id < b.id ? -1 : 1))) {
      for (const kind of ["scaleDown", "expand", "delay"] as const) {
        out.push({ category: "legislation", group: `proposeAmendment:${b.id}`, action: { type: "proposeAmendment", partyId: me, billId: b.id, kind } });
      }
    }

    // Votes awaiting the party's whip (free).
    const whip = (target: Extract<Action, { type: "setWhip" }>["target"]) =>
      out.push({ category: "voting", group: `setWhip:${j}`, action: { type: "setWhip", partyId: me, target, choice: "yes" }, choices: [{ field: "choice", values: ["yes", "no", "abstain"] }] });
    for (const b of Object.values(game.bills).filter((x) => x.jurisdictionId === j && x.status === "introduced").sort((a, b) => (a.id < b.id ? -1 : 1))) whip({ kind: "bill", billId: b.id });
    for (const m of Object.values(game.motions).filter((x) => x.jurisdictionId === j && x.status === "tabled").sort((a, b) => (a.id < b.id ? -1 : 1))) whip({ kind: "motion", motionId: m.id });
    if (j === FEDERAL) for (const a of game.world.agreements.filter((x) => x.status === "proposed" && x.parties.includes(VERIDIA))) whip({ kind: "agreement", agreementId: a.id });
    if (forming) whip({ kind: "investiture", jurisdictionId: j });

    if (opposition) {
      for (const area of areasIn(j)) out.push({ category: "opposition", group: `askQuestion:${j}`, action: { type: "askQuestion", partyId: me, jurisdictionId: j, area } });
      out.push({ category: "opposition", action: { type: "scrutinizeSpending", partyId: me, jurisdictionId: j } });
      const funds = Math.floor(fundsInState(party, j === FEDERAL ? null : j));
      for (const area of areasIn(j)) {
        out.push({ category: "opposition", group: `criticismCampaign:${j}`, action: { type: "criticismCampaign", partyId: me, jurisdictionId: j, area, amount: Math.max(1, Math.min(250_000, funds)) },
          amounts: [{ field: "amount", min: 1, max: Math.max(1, funds), step: 10_000, unit: "$" }] });
      }
      for (const kind of ["opposition", "inquiry"] as const) {
        for (const area of areasIn(j)) out.push({ category: "opposition", group: `tableMotion:${kind}:${j}`, action: { type: "tableMotion", partyId: me, jurisdictionId: j, kind, area } });
      }
      out.push({ category: "opposition", action: { type: "tableMotion", partyId: me, jurisdictionId: j, kind: "noConfidence", area: null } });
      out.push({ category: "opposition", action: { type: "appointShadowCabinet", partyId: me, jurisdictionId: j, appointments: null }, editable: "appointments" });
    }
  }
}

/** Crises: government responses and opposition stands, for every running crisis. */
function crisisDrafts(game: GameState, party: Party, out: Draft[]): void {
  for (const c of unresolved(game).sort((a, b) => (a.id < b.id ? -1 : 1))) {
    for (const response of RESPONSE_IDS) out.push({ category: "crisis", group: `respondToCrisis:${c.id}`, action: { type: "respondToCrisis", partyId: party.id, crisisId: c.id, response } });
    for (const move of CRISIS_MOVES) out.push({ category: "crisis", group: `crisisOpposition:${c.id}`, action: { type: "crisisOpposition", partyId: party.id, crisisId: c.id, move } });
  }
}

/** Federal-state business: programmes offered and answered, challenges to the federation. */
function federalStateDrafts(game: GameState, party: Party, out: Draft[]): void {
  const me = party.id;
  const S = PARAMS.states;
  if (governmentOf(game, FEDERAL)?.leadPartyId === me) {
    for (const department of Object.keys(PROGRAMME_AREAS) as Array<keyof typeof PROGRAMME_AREAS>) {
      out.push({ category: "federalState", group: "proposeProgramme", action: { type: "proposeProgramme", partyId: me, department, grant: 0.3 },
        amounts: [{ field: "grant", min: S.minGrant, max: S.maxGrant, step: 0.05, unit: "pp of GDP" }] });
    }
  }
  for (const p of game.programmes.filter((x) => x.endedTurn === null && x.proposedTurn === game.turn)) {
    for (const part of p.participants.filter((x) => x.status === "invited" && game.states[x.stateId]?.government?.leadPartyId === me)) {
      out.push({ category: "federalState", group: `answerProgramme:${p.id}`, action: { type: "answerProgramme", partyId: me, programmeId: p.id, stateId: part.stateId, accept: true }, choices: [{ field: "accept", values: [true, false] }] });
    }
  }
  for (const s of statesOf(game).filter((x) => x.government?.leadPartyId === me)) {
    out.push({ category: "federalState", group: `challengeFederal:${s.id}`, action: { type: "challengeFederal", partyId: me, stateId: s.id, policyId: null } });
    for (const pol of game.policies.filter((x) => x.jurisdictionId === FEDERAL && (x.endTurn === null || x.endTurn > game.turn))) {
      out.push({ category: "federalState", group: `challengeFederal:${s.id}`, action: { type: "challengeFederal", partyId: me, stateId: s.id, policyId: pol.billId } });
    }
  }
}

/** Foreign affairs: only the federal government's lead party acts abroad. */
function foreignDrafts(game: GameState, party: Party, out: Draft[]): void {
  const me = party.id;
  const gov = governmentOf(game, FEDERAL);
  if (gov?.leadPartyId !== me) return;
  const config = getScenario(game.scenarioId);
  for (const a of game.world.agreements.filter((x) => x.status === "offered" && x.parties.includes(VERIDIA))) {
    out.push({ category: "foreign", group: "answerAgreement", action: { type: "answerAgreement", partyId: me, agreementId: a.id, accept: true }, choices: [{ field: "accept", values: [true, false] }] });
  }
  const room = aidRoom(game, VERIDIA, nationalGdp(game));
  for (const id of foreignIds(game)) {
    out.push({ category: "foreign", group: "diplomaticTalks", action: { type: "diplomaticTalks", partyId: me, countryId: id } });
    out.push({ category: "foreign", group: "humanitarianAid", action: { type: "humanitarianAid", partyId: me, countryId: id, amount: Math.max(1e6, Math.round((0.25 * room) / 1e6) * 1e6) },
      amounts: [{ field: "amount", min: 1e6, max: Math.max(1e6, Math.floor(room)), step: 1e6, unit: "$" }] });
    for (const impose of [true, false]) out.push({ category: "foreign", group: "sanctions", action: { type: "sanctions", partyId: me, countryId: id, impose } });
    for (const recall of [true, false]) out.push({ category: "foreign", group: "ambassador", action: { type: "ambassador", partyId: me, countryId: id, recall } });
    for (const kind of AGREEMENT_KINDS.filter((k) => k !== "membership")) {
      out.push({ category: "foreign", group: `proposeAgreement:${kind}`, action: { type: "proposeAgreement", partyId: me, kind, counterpartId: id, depth: kind === "trade" ? 0.5 : 0 },
        ...(kind === "trade" ? { choices: [{ field: "depth", values: [0.25, 0.5, 0.75, 1] }] } : {}) });
    }
  }
  for (const o of config.world.organizations) {
    out.push({ category: "foreign", group: "proposeAgreement:membership", action: { type: "proposeAgreement", partyId: me, kind: "membership", counterpartId: o.id, depth: 0 } });
    out.push({ category: "foreign", group: "withdrawAgreement", action: { type: "withdrawAgreement", partyId: me, agreementId: `member-${o.id}` } });
  }
  for (const a of game.world.agreements.filter((x) => x.status === "active" && x.parties.includes(VERIDIA) && x.organizationId === null)) {
    out.push({ category: "foreign", group: "withdrawAgreement", action: { type: "withdrawAgreement", partyId: me, agreementId: a.id } });
  }
}

/** Party business: campaigning, money, organisation, leadership, factions, interests, discipline, officials, candidates, positioning. */
function partyDrafts(game: GameState, party: Party, out: Draft[]): void {
  const me = party.id;
  const groups = getScenario(game.scenarioId).groups;
  out.push({ category: "campaign", action: { type: "fundraise", partyId: me } });
  // The orders in force, to edit: campaign share 0..maxShare, reserve, states (null = all), branches; question time on/off.
  out.push({ category: "campaign", action: { type: "setStandingOrders", partyId: me, orders: structuredClone(party.standingOrders) }, editable: "orders" });
  for (const s of statesOf(game).filter((x) => party.branches[x.id])) {
    const max = Math.max(1, Math.floor(Math.min(fundsInState(party, s.id), campaignRoom(game, me, s.id))));
    out.push({ category: "campaign", group: "campaign", action: { type: "campaign", partyId: me, stateId: s.id, amount: Math.max(1, Math.floor(Math.min(max, 0.3 * party.cash))) },
      amounts: [{ field: "amount", min: 1, max, step: 10_000, unit: "$" }] });
    const funds = Math.max(10_000, Math.floor(fundsInState(party, s.id)));
    for (const kind of INITIATIVE_KINDS) {
      out.push({ category: "campaign", group: `organize:${s.id}`, action: { type: "organize", partyId: me, stateId: s.id, kind, amount: kind === "visit" ? PARAMS.internal.visitCost : Math.min(250_000, funds) },
        amounts: kind === "visit" ? [] : [{ field: "amount", min: 10_000, max: funds, step: 10_000, unit: "$" }] });
    }
  }
  for (const move of candidateMoves(game, groups, me)) {
    out.push({ category: "campaign", group: "positioning", action: move.kind === "reposition"
      ? { type: "reposition", partyId: me, axis: move.axis, direction: move.direction }
      : { type: "emphasise", partyId: me, area: move.area } });
  }
  if (party.contest) {
    for (const c of party.contest.candidateIds) out.push({ category: "party", group: "endorseCandidate", action: { type: "endorseCandidate", partyId: me, candidateId: c } });
  } else {
    for (const p of contenders(game, party).slice(0, 6)) out.push({ category: "party", group: "challengeLeader", action: { type: "challengeLeader", partyId: me, candidateId: p.id } });
    out.push({ category: "party", action: { type: "resignLeader", partyId: me } });
  }
  for (const f of party.factions) {
    for (const concession of ["consult", "priority"] as const) out.push({ category: "party", group: `negotiateFaction:${f.id}`, action: { type: "negotiateFaction", partyId: me, factionId: f.id, concession } });
  }
  for (const def of INTERESTS) out.push({ category: "party", group: "courtInterest", action: { type: "courtInterest", partyId: me, interestId: def.id } });
  for (const regime of (["free", "normal", "strict"] as const).filter((r) => r !== party.whipRegime)) out.push({ category: "party", group: "setDiscipline", action: { type: "setDiscipline", partyId: me, regime } });
  for (const post of ["deputy", ...OFFICIAL_POSTS] as const) {
    for (const p of eligibleFor(game, party, post).slice(0, 8)) out.push({ category: "party", group: `appointOfficial:${post}`, action: { type: "appointOfficial", partyId: me, post, politicianId: p.id } });
  }
  for (const j of [...(party.contestsFederalElections ? [FEDERAL] : []), ...Object.keys(party.branches).sort()]) {
    for (const approach of SELECTION_APPROACHES) out.push({ category: "party", group: `selectCandidates:${j}`, action: { type: "selectCandidates", partyId: me, jurisdictionId: j, approach } });
  }
}

function keyOf(a: Action): string {
  const { type, partyId: _p, ...rest } = a as Action & Record<string, unknown>;
  const parts = Object.entries(rest)
    .filter(([, v]) => v === null || typeof v !== "object")
    .filter(([k]) => !["amount", "change", "spendingChange", "taxChange", "grant", "accept", "choice", "depth"].includes(k))
    .map(([k, v]) => `${k}=${String(v)}`);
  if (a.type === "setWhip") parts.push(`target=${JSON.stringify(a.target)}`);
  return [type, ...parts].join("|");
}

/**
 * Everything `partyId` could do this quarter (see the module comment). With `available`, only the
 * options validateActions would accept on their own.
 */
export function availableActions(game: GameState, partyId: PartyId, options: { available?: boolean } = {}): ActionOption[] {
  const party = game.parties[partyId];
  if (!party) return [];
  const drafts: Draft[] = [];
  legislatureDrafts(game, party, drafts);
  crisisDrafts(game, party, drafts);
  federalStateDrafts(game, party, drafts);
  foreignDrafts(game, party, drafts);
  partyDrafts(game, party, drafts);
  const seen = new Set<string>();
  const out: ActionOption[] = [];
  for (const d of drafts) {
    let key = keyOf(d.action);
    while (seen.has(key)) key += "'";
    seen.add(key);
    const verdict = validateActions(game, [d.action])[0]!;
    const problem = verdict.status === "rejected" ? verdict.reason : null;
    if (options.available && problem) continue;
    out.push({
      key, group: d.group ?? d.action.type, category: d.category, jurisdictionId: actionJurisdiction(game, d.action), action: d.action,
      cost: actionCost(d.action), problem, amounts: d.amounts ?? [], choices: d.choices ?? [], editable: d.editable ?? null,
    });
  }
  return out;
}
