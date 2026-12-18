/**
 * Public opinion: government approval, then party vote intention.
 *
 * Approval change per quarter (federal and state use the same rule; caretaker
 * governments are judged the same way):
 *   ΔA = Σ_groups share_g × response_g      (economy, taxes, welfare, sectors, services; see groups.ts)
 *      + r(A_rest − A) − fatigue
 *      + a_p × salience(priority)
 *      + softCap(parliamentary effects, cap)    (questions, debates, motions, inquiries)
 *      + ε
 *      + softCap(crisis responses, crisisCap)    (each group's verdict on crises: events/crises.ts)
 * Federal approval sums the reactions of every state, weighted by population;
 * salience(priority) is how much the population cares about the government's
 * headline priority.
 *
 * Vote intention is a multinomial logit. Each quarter every party's log-odds in
 * a state shift by:
 *   + coupling × ΔA for parties in the federal / state government
 *     (lead parties are coupled more strongly than junior partners)
 *   + portfolioCredit × Σ_{areas of its portfolios} salience_s(a) × performance(a)   for junior partners:
 *     a partner is judged on the departments it runs, so a well-run ministry can pay (parliament/opposition.ts)
 *   + c × room × sqrt(campaign dollars per resident),
 *       room = max(0, 1 − ln(current/baseline)⁺ / liftCap)  (campaigns persuade the persuadable)
 *   + ρ × (ln baseline + shift − ln current) (reversion to the normal vote, moved by how voters see the
 *                                              party's position and manifesto: opinion/appeal.ts)
 *   + credibilityEffect × (credibility − 50) / 50   (last quarter's credibility)
 *   + endorseEffect × base share of each interest endorsing it before an election (interests/interests.ts)
 *   + protest against an unpopular state government it is not part of, and ownership of the state's issues in the
 *     news (opinion/challengers.ts; the federal counterparts move the lean below)
 *   + parliamentary effects (how it voted on bills, effective scrutiny)
 *   + ε
 * Losses by governing parties flow to everyone else through renormalisation.
 * The baseline drifts slowly towards current support and is pulled towards the
 * state's structural support:  b' ∝ b^(1−d−s)·current^d·structural^s,  so
 * sustained gains (or losses) become partly permanent but cannot ratchet without limit. Campaign effect is scaled by the
 * branch's organisation (parties/branches.ts).
 *
 * Federal vote intention in a state is state support × exp(lean), renormalised
 * over federal parties (selectors.ts). The lean records how the state's voters
 * judge a party federally rather than in state politics:
 *   lean' = (1 − leanDecay) × lean
 *         + leanFederalExtra × (federal government coupling × ΔA_federal)
 *         − leanStateDiscount × (state government coupling × ΔA_state)
 *         + protest against an unpopular federal government, and ownership of federal issues (opinion/challengers.ts) + ε
 * so a popular state government helps its party less federally, and a federal
 * government's record weighs more in federal than in state elections.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, must, normalize, shiftShares, sortedKeys, sum } from "../../core/math.js";
import type { CampaignFocus, GameState, Government, PartyId, PolicyArea, State } from "../../model/types.js";
import { ideologyDistance } from "../../core/ideology.js";
import { organizationFactor } from "../parties/branches.js";
import { partyUnity } from "../parties/factions.js";

/** Campaign effectiveness from the party's unity and its leader's popularity: 1 for an ordinary party and leader. */
export function messageFactor(game: GameState, partyId: string): number {
  const party = game.parties[partyId];
  if (!party) return 1;
  const leader = game.politicians[party.leaderId];
  return Math.max(0.3, 1 + PARAMS.internal.campaignUnity * (partyUnity(game, party) - 55) / 45) *
    Math.max(0.3, 1 + PARAMS.internal.campaignLeader * ((leader?.popularity ?? 50) - 50) / 50);
}
import { areaSalience, nationalDemographics, populationWeights, statesOf } from "../../selectors.js";
import { stateGroupResponses } from "./groups.js";
import { appealShift, brandOf, issuesIn } from "./appeal.js";
import { PORTFOLIO_AREAS } from "../../config/powers.js";
import { areaPerformance } from "../parliament/opposition.js";
import { endorsementShift } from "../interests/interests.js";
import { challengerShift } from "./challengers.js";
import { crisisGroupResponses } from "../events/crises.js";
import type { TurnContext } from "../../turn/context.js";

const O = PARAMS.opinion;
const S = PARAMS.states;

interface ApprovalInputs {
  approval: number;
  /** Population-weighted reaction of the demographic groups this quarter, approval points. */
  response: number;
  demographics: Readonly<Record<string, number>>;
  groups: readonly DemographicGroup[];
  government: Government | null;
  /** Approval points from parliamentary events this quarter (scrutiny, debates, motions). */
  parliamentary: number;
  /** Approval points from the public's verdict on crises, before the soft cap. */
  crises: number;
  noise: number;
}

/** Diminishing returns: approaches ±cap as |x| grows; ≈ x for small x. */
export function softCap(x: number, cap: number): number {
  return Math.sign(x) * cap * (1 - Math.exp(-Math.abs(x) / cap));
}

/** Approval points a quarter a government earns from its headline priority: a_p × salience(priority) for these voters. */
export function priorityApproval(demographics: Readonly<Record<string, number>>, groups: readonly DemographicGroup[], area: PolicyArea): number {
  return O.priorityEffect * areaSalience(demographics, groups, area);
}

export function nextApproval(i: ApprovalInputs): number {
  const priority = i.government?.priority ? priorityApproval(i.demographics, i.groups, i.government.priority) : 0;
  const delta =
    i.response +
    O.approvalReversion * (O.approvalRestingLevel - i.approval) -
    O.fatigue +
    priority +
    softCap(i.parliamentary, O.parliamentaryCap) +
    softCap(i.crises, O.crisisCap) +
    i.noise;
  return clamp(i.approval + delta, 5, 95);
}

export function updateApproval(ctx: TurnContext): void {
  const { prev, next, config } = ctx;
  const weights = populationWeights(prev);
  const national: Record<string, number> = {};
  const nationalCrises: Record<string, number> = {};
  for (const state of statesOf(next)) {
    const w = must(weights, state.id);
    const federal = stateGroupResponses(prev, next, state.id, config.groups, "federal");
    for (const g of sortedKeys(federal)) national[g] = (national[g] ?? 0) + w * must(federal, g);
    const crises = crisisGroupResponses(next, config.groups, state.id, "federal", ctx.turn);
    for (const g of sortedKeys(crises)) nationalCrises[g] = (nationalCrises[g] ?? 0) + w * must(crises, g);
  }
  const crisisTotal = sum(Object.values(nationalCrises));
  // Record what each group contributed, with crises scaled to the capped total actually applied.
  const scale = crisisTotal === 0 ? 0 : softCap(crisisTotal, O.crisisCap) / crisisTotal;
  ctx.effects.groupResponses = Object.fromEntries(
    sortedKeys({ ...national, ...nationalCrises }).map((g) => [g, (national[g] ?? 0) + scale * (nationalCrises[g] ?? 0)]),
  );
  next.federal.approval = nextApproval({
    approval: prev.federal.approval,
    response: sum(Object.values(national)),
    demographics: nationalDemographics(prev),
    groups: config.groups,
    government: next.federal.government,
    parliamentary: ctx.effects.approvalDelta.federal ?? 0,
    crises: crisisTotal,
    noise: ctx.rng("approval", "federal").normal(0, O.approvalNoiseSd),
  });

  for (const state of statesOf(next)) {
    const before = must(prev.states, state.id);
    state.approval = nextApproval({
      approval: before.approval,
      response: sum(Object.values(stateGroupResponses(prev, next, state.id, config.groups, "state"))),
      demographics: before.demographics,
      groups: config.groups,
      government: state.government,
      parliamentary: ctx.effects.approvalDelta[state.id] ?? 0,
      crises: sum(Object.values(crisisGroupResponses(next, config.groups, state.id, "state", ctx.turn))),
      noise: ctx.rng("approval", state.id).normal(0, O.approvalNoiseSd),
    });
  }
}

/** A junior partner's credit for the portfolios it holds in a government, as seen by one state's voters (log-odds). */
export function portfolioCredit(game: GameState, prev: GameState, groups: readonly DemographicGroup[], gov: Government | null, partyId: PartyId, state: State): number {
  if (!gov || gov.leadPartyId === partyId || !gov.partyIds.includes(partyId)) return 0;
  let credit = 0;
  for (const [portfolio, holder] of Object.entries(gov.agreement.portfolios)) {
    if (holder !== partyId) continue;
    for (const area of PORTFOLIO_AREAS[portfolio] ?? []) {
      credit += areaSalience(state.demographics, groups, area) * areaPerformance(game, prev, gov.jurisdictionId, area);
    }
  }
  return O.portfolioCredit * credit;
}

function governmentEffect(gov: Government | null, partyId: PartyId, approvalChange: number, lead: number, partner: number): number {
  if (!gov) return 0;
  if (gov.leadPartyId === partyId) return lead * approvalChange;
  return gov.partyIds.includes(partyId) ? partner * approvalChange : 0;
}

/**
 * b' ∝ b^(1 − drift − pull) · underlying^drift · structural^pull, where underlying is current
 * support with the policy-appeal shift taken out (the shift is applied on top of the baseline, not absorbed into it).
 */
function driftBaseline(
  baseline: Readonly<Record<PartyId, number>>,
  current: Readonly<Record<PartyId, number>>,
  structural: Readonly<Record<PartyId, number>>,
  shift: Readonly<Record<PartyId, number>>,
) {
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(baseline)) {
    const b = must(baseline, p);
    const c = (current[p] ?? 0) * Math.exp(-(shift[p] ?? 0));
    const s = structural[p] ?? b;
    out[p] = b > 0 && c > 0 && s > 0 ? b ** (1 - O.baselineDrift - O.structuralPull) * c ** O.baselineDrift * s ** O.structuralPull : b;
  }
  return normalize(out);
}

/** Share of the campaign effect still available: campaigns stop working as support rises well above the normal vote. */
export function persuadable(current: number, baseline: number): number {
  return Math.max(0, 1 - Math.max(0, Math.log(current / baseline)) / O.campaignLiftCap);
}

/**
 * Log-odds a campaign of `dollars` moves the party's support in a state this quarter:
 *   campaignEffect × persuadable × organisation × message × sqrt(dollars per resident)
 * (the campaign term of the support equation above), from the state at the start of the quarter. The turn passes the
 * quarter's updated population; a prediction uses the current one.
 */
export function campaignShift(game: GameState, partyId: PartyId, stateId: string, dollars: number, population?: number): number {
  const state = must(game.states, stateId);
  const current = state.support[partyId] ?? 0;
  if (current <= 0 || dollars <= 0) return 0;
  const baseline = state.baselineSupport[partyId] ?? current;
  return O.campaignEffect * persuadable(current, baseline) * organizationFactor(game, partyId, stateId) * messageFactor(game, partyId) *
    Math.sqrt(dollars / (population ?? state.economy.population));
}

function updateStateSupport(ctx: TurnContext, state: State): void {
  const before = must(ctx.prev.states, state.id);
  const fedChange = ctx.next.federal.approval - ctx.prev.federal.approval;
  const stateChange = state.approval - before.approval;
  const spend = ctx.effects.campaignReach[state.id] ?? {};
  const parliamentary = ctx.effects.supportDelta[state.id] ?? {};

  const shift = appealShift(ctx.prev as GameState, ctx.config.groups, state.id);
  const endorsed = endorsementShift(ctx.prev as GameState, state.id);
  const challengers = challengerShift(ctx.prev as GameState, state.id);
  const deltas: Record<PartyId, number> = {};
  for (const p of sortedKeys(before.support)) {
    const current = must(before.support, p);
    const baseline = before.baselineSupport[p] ?? current;
    if (current <= 0) continue;
    deltas[p] =
      governmentEffect(ctx.next.federal.government, p, fedChange, O.leadPartyCoupling, O.partnerCoupling) +
      governmentEffect(state.government, p, stateChange, O.stateLeadCoupling, O.statePartnerCoupling) +
      portfolioCredit(ctx.next as GameState, ctx.prev as GameState, ctx.config.groups, ctx.next.federal.government, p, state) +
      portfolioCredit(ctx.next as GameState, ctx.prev as GameState, ctx.config.groups, state.government, p, state) +
      campaignShift(ctx.prev as GameState, p, state.id, spend[p] ?? 0, state.economy.population) +
      O.supportReversion * (Math.log(baseline) + (shift[p] ?? 0) - Math.log(current)) +
      O.credibilityEffect * ((must(ctx.prev.parties, p).credibility - 50) / 50) +
      (endorsed[p] ?? 0) +
      (challengers.support[p] ?? 0) +
      (parliamentary[p] ?? 0) +
      ctx.rng("support", state.id, p).normal(0, O.supportNoiseSd);
  }
  state.support = shiftShares(before.support, deltas);
  state.baselineSupport = driftBaseline(before.baselineSupport, state.support, before.structuralSupport, shift);

  const lean: Record<PartyId, number> = {};
  for (const p of sortedKeys(before.federalLean)) {
    lean[p] = (1 - S.leanDecay) * must(before.federalLean, p) +
      S.leanFederalExtra * governmentEffect(ctx.next.federal.government, p, fedChange, O.leadPartyCoupling, O.partnerCoupling) -
      S.leanStateDiscount * governmentEffect(state.government, p, stateChange, O.stateLeadCoupling, O.statePartnerCoupling) +
      (challengers.lean[p] ?? 0) +
      ctx.rng("lean", state.id, p).normal(0, S.leanNoiseSd);
  }
  state.federalLean = lean;
}

export function updateSupport(ctx: TurnContext): void {
  for (const state of statesOf(ctx.next)) updateStateSupport(ctx, state);
}

export interface CampaignFitParts {
  fit: number;
  /** Area fit and group fit before clamping (1 when not focused). */
  area: number;
  group: number;
}

/**
 * How well a campaign's message fits a state's voters (PARAMS.campaignFocus). A general campaign fits 1.
 *   area fit  = 1 + area × (relative salience × belief − 1)
 *               relative salience: the area's weight in the state's groups' priorities × the number of areas they
 *               name (1 = an average issue); belief: 1 for the party's brand, borrowedIssue for its manifesto or
 *               state priorities, unbelieved otherwise
 *   group fit = 1 + group × (group's share of residents × number of groups − 1) × closeness
 *               closeness = max(0, 1 − distance(group, party's perceived position) / 2)
 *   fit       = clamp(area fit × group fit, min, max)
 * A campaign's reach is dollars × fit² (campaignShift grows with the square root of dollars, so its effect scales by fit).
 */
export function campaignFit(game: GameState, groups: readonly DemographicGroup[], partyId: PartyId, stateId: string, focus: CampaignFocus | undefined): CampaignFitParts {
  if (!focus || (!focus.area && !focus.groupId)) return { fit: 1, area: 1, group: 1 };
  const F = PARAMS.campaignFocus;
  const party = must(game.parties, partyId);
  const demo = must(game.states, stateId).demographics;
  let area = 1;
  if (focus.area) {
    const weights: Partial<Record<PolicyArea, number>> = {};
    for (const g of groups) {
      const total = sum(Object.values(g.priorities).map((w) => w ?? 0));
      if (total <= 0) continue;
      for (const a of Object.keys(g.priorities).sort() as PolicyArea[]) weights[a] = (weights[a] ?? 0) + (demo[g.id] ?? 0) * (g.priorities[a] ?? 0) / total;
    }
    const named = Object.keys(weights).length;
    const relative = named > 0 ? (weights[focus.area] ?? 0) * named : 0;
    const belief = brandOf(party).includes(focus.area) ? 1 : issuesIn(game, partyId, stateId).includes(focus.area) ? PARAMS.appeal.borrowedIssue : F.unbelieved;
    area = 1 + F.area * (relative * belief - 1);
  }
  let group = 1;
  if (focus.groupId) {
    const g = groups.find((x) => x.id === focus.groupId);
    if (g) {
      const closeness = Math.max(0, 1 - ideologyDistance(g.ideology, party.perceived) / 2);
      group = 1 + F.group * ((demo[g.id] ?? 0) * groups.length - 1) * closeness;
    }
  }
  return { fit: clamp(area * group, F.min, F.max), area, group };
}

/** Effective campaign dollars (dollars × fit²). */
export function campaignReach(game: GameState, groups: readonly DemographicGroup[], partyId: PartyId, stateId: string, dollars: number, focus: CampaignFocus | undefined): number {
  return dollars * campaignFit(game, groups, partyId, stateId, focus).fit ** 2;
}
