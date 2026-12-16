/**
 * Public opinion: government approval, then party vote intention.
 *
 * Approval change per quarter (federal and state use the same rule; caretaker
 * governments are judged the same way):
 *   ΔA = S × (a_g·(g − g*) − a_u·Δu − a_π·max(0, π − tolerance))
 *      + r(A_rest − A) − fatigue
 *      + a_p × salience(priority) + a_i × Δ(mean public-service index)
 *      + softCap(parliamentary effects, cap)    (questions, debates, motions, inquiries)
 *      + ε
 * where S is the economic sensitivity of the population's demographic mix and
 * salience(priority) is how much that population cares about the government's
 * headline priority.
 *
 * Vote intention is a multinomial logit. Each quarter every party's log-odds in
 * a state shift by:
 *   + coupling × ΔA for parties in the federal / state government
 *     (lead parties are coupled more strongly than junior partners)
 *   + c × sqrt(campaign dollars per resident)
 *   + ρ × (ln baseline − ln current)         (reversion to the normal vote)
 *   + credibilityEffect × (credibility − 50) / 50   (last quarter's credibility)
 *   + parliamentary effects (how it voted on bills, effective scrutiny)
 *   + ε
 * Losses by governing parties flow to everyone else through renormalisation.
 * The baseline itself drifts slowly towards current support so sustained
 * gains (or losses) become permanent.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, must, normalize, shiftShares, sortedKeys, sum } from "../../core/math.js";
import type { Government, NationalEconomy, PartyId, SocialIndicators, State } from "../../model/types.js";
import { areaSalience, economicSensitivity, nationalDemographics, nationalUnemployment, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const O = PARAMS.opinion;
const BASELINE_DRIFT = 0.02;

interface ApprovalInputs {
  approval: number;
  growth: number;
  unemploymentChange: number;
  economy: NationalEconomy;
  demographics: Readonly<Record<string, number>>;
  groups: readonly DemographicGroup[];
  government: Government | null;
  indicatorChange: number;
  /** Approval points from parliamentary events this quarter (scrutiny, debates, motions). */
  parliamentary: number;
  noise: number;
}

/** Diminishing returns: approaches ±cap as |x| grows; ≈ x for small x. */
export function softCap(x: number, cap: number): number {
  return Math.sign(x) * cap * (1 - Math.exp(-Math.abs(x) / cap));
}

export function nextApproval(i: ApprovalInputs): number {
  const sensitivity = economicSensitivity(i.demographics, i.groups);
  const economic =
    O.growthEffect * (i.growth - PARAMS.economy.trendGrowth) -
    O.unemploymentEffect * i.unemploymentChange -
    O.inflationEffect * Math.max(0, i.economy.inflation - O.inflationTolerance);
  const priority = i.government?.priority ? O.priorityEffect * areaSalience(i.demographics, i.groups, i.government.priority) : 0;
  const delta =
    sensitivity * economic +
    O.approvalReversion * (O.approvalRestingLevel - i.approval) -
    O.fatigue +
    priority +
    O.indicatorEffect * i.indicatorChange +
    softCap(i.parliamentary, O.parliamentaryCap) +
    i.noise;
  return clamp(i.approval + delta, 5, 95);
}

function meanIndicator(ind: SocialIndicators): number {
  return (ind.education + ind.health + ind.infrastructure + ind.safety) / 4;
}

export function updateApproval(ctx: TurnContext): void {
  const { prev, next, config } = ctx;
  const indicatorChanges = statesOf(next).map(
    (s) => meanIndicator(s.indicators) - meanIndicator(must(prev.states, s.id).indicators),
  );
  next.federal.approval = nextApproval({
    approval: prev.federal.approval,
    growth: next.economy.realGrowth,
    unemploymentChange: nationalUnemployment(next) - nationalUnemployment(prev),
    economy: next.economy,
    demographics: nationalDemographics(prev),
    groups: config.groups,
    government: next.federal.government,
    indicatorChange: sum(indicatorChanges) / indicatorChanges.length,
    parliamentary: ctx.effects.approvalDelta.federal ?? 0,
    noise: ctx.rng("approval", "federal").normal(0, O.approvalNoiseSd),
  });

  for (const state of statesOf(next)) {
    const before = must(prev.states, state.id);
    state.approval = nextApproval({
      approval: before.approval,
      growth: state.economy.realGrowth,
      unemploymentChange: state.economy.unemployment - before.economy.unemployment,
      economy: next.economy,
      demographics: before.demographics,
      groups: config.groups,
      government: state.government,
      indicatorChange: meanIndicator(state.indicators) - meanIndicator(before.indicators),
      parliamentary: ctx.effects.approvalDelta[state.id] ?? 0,
      noise: ctx.rng("approval", state.id).normal(0, O.approvalNoiseSd),
    });
  }
}

function governmentEffect(gov: Government | null, partyId: PartyId, approvalChange: number, lead: number, partner: number): number {
  if (!gov) return 0;
  if (gov.leadPartyId === partyId) return lead * approvalChange;
  return gov.partyIds.includes(partyId) ? partner * approvalChange : 0;
}

function driftBaseline(baseline: Readonly<Record<PartyId, number>>, current: Readonly<Record<PartyId, number>>) {
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(baseline)) {
    const b = must(baseline, p);
    const c = current[p] ?? 0;
    out[p] = b > 0 && c > 0 ? b ** (1 - BASELINE_DRIFT) * c ** BASELINE_DRIFT : b;
  }
  return normalize(out);
}

function updateStateSupport(ctx: TurnContext, state: State): void {
  const before = must(ctx.prev.states, state.id);
  const fedChange = ctx.next.federal.approval - ctx.prev.federal.approval;
  const stateChange = state.approval - before.approval;
  const spend = ctx.effects.campaignSpend[state.id] ?? {};
  const parliamentary = ctx.effects.supportDelta[state.id] ?? {};

  const deltas: Record<PartyId, number> = {};
  for (const p of sortedKeys(before.support)) {
    const current = must(before.support, p);
    const baseline = before.baselineSupport[p] ?? current;
    if (current <= 0) continue;
    deltas[p] =
      governmentEffect(ctx.next.federal.government, p, fedChange, O.leadPartyCoupling, O.partnerCoupling) +
      governmentEffect(state.government, p, stateChange, O.stateLeadCoupling, O.statePartnerCoupling) +
      O.campaignEffect * Math.sqrt((spend[p] ?? 0) / state.economy.population) +
      O.supportReversion * (Math.log(baseline) - Math.log(current)) +
      O.credibilityEffect * ((must(ctx.prev.parties, p).credibility - 50) / 50) +
      (parliamentary[p] ?? 0) +
      ctx.rng("support", state.id, p).normal(0, O.supportNoiseSd);
  }
  state.support = shiftShares(before.support, deltas);
  state.baselineSupport = driftBaseline(before.baselineSupport, state.support);
}

export function updateSupport(ctx: TurnContext): void {
  for (const state of statesOf(ctx.next)) updateStateSupport(ctx, state);
}
