/**
 * Policy implementation engine. Enacted legislation becomes an `EnactedPolicy`
 * with a schedule:
 *
 *   enacted (t)  →  preparation (funding, administration)  →  start  →  phasing in  →  in force  →  expired
 *                   t+1 … start−1                             budget     strength k/ramp            (if temporary)
 *                                                             changes
 *
 * - At `startTurn` the policy's budget changes are made once (department
 *   spending in pp of GDP, tax rates in points). A permanent policy's changes
 *   stay in the budget (later governments change them by budget decisions);
 *   a temporary programme's are reversed when it expires.
 * - Every other effect is multiplied by its strength,
 *     s(t) = 0 before the start, min(1, (t − start)/ramp) while running, 0 once expired,
 *   so nothing is felt in the quarter implementation begins and the full
 *   effect arrives `ramp` quarters later.
 * - Effects reach every state the legislating jurisdiction governs, and only
 *   its own taxes and departments (constitutional powers, `withinFiscalPowers`).
 *   A state may refuse to implement a federal policy in a shared area: its
 *   non-budget effects then skip that state (the federal budget is unchanged).
 *
 * - An act can end early: a repeal bill, or an opposing act replacing it, sets
 *   `endTurn`. From then on it is "repealed": the budget changes it made are
 *   reversed once in that quarter (if it had started and not yet expired), and
 *   if it ends before its start it never touches the budget.
 * - Its benefits are scaled by `delivery`, the implementation capacity fixed at
 *   enactment (policies/implementation.ts).
 *
 * The stage and strength are derived from the schedule, never stored. The
 * economy and service phases read `policyImpulse`, so a policy cannot act
 * before its start. Milestones are recorded as events and each policy keeps a
 * running total of its net budget cost.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp } from "../../core/math.js";
import { statesIn } from "../../selectors.js";
import {
  FEDERAL,
  POLICY_TARGETS,
  SECTORS,
  SERVICES,
  type EnactedPolicy,
  type GameState,
  type PolicyStage,
  type PolicyTarget,
  type SectorId,
  type ServiceId,
  type StateId,
} from "../../model/types.js";
import type { TurnContext } from "../../turn/context.js";
import { applyBudgetChanges, budgetOf, fiscalImpact, withinFiscalPowers } from "../economy/fiscal.js";

export function policyStage(p: EnactedPolicy, turn: number): PolicyStage {
  if (p.endTurn !== null && turn >= p.endTurn) return "repealed";
  if (turn < p.startTurn) return "preparation";
  const d = p.effects.durationQuarters;
  if (d !== null && turn >= p.startTurn + d) return "expired";
  return turn - p.startTurn < p.effects.rampQuarters ? "phasingIn" : "inForce";
}

/** Whether an act still stands in a quarter: enacted and neither expired nor repealed. */
export function isLive(p: EnactedPolicy, turn: number): boolean {
  const stage = policyStage(p, turn);
  return stage !== "expired" && stage !== "repealed";
}

/** Whether the act's budget changes are in the budget in a quarter: started, and not yet expired or repealed. */
function budgetActive(p: EnactedPolicy, turn: number): boolean {
  const stage = policyStage(p, turn);
  return stage === "phasingIn" || stage === "inForce";
}

/** Share of a policy's full effect felt in a quarter (0..1). */
export function policyStrength(p: EnactedPolicy, turn: number): number {
  const stage = policyStage(p, turn);
  if (stage === "preparation" || stage === "expired" || stage === "repealed") return 0;
  const ramp = p.effects.rampQuarters;
  return ramp <= 0 ? 1 : Math.min(1, (turn - p.startTurn) / ramp);
}

/** Combined effect of every policy reaching a state in a quarter. */
export interface PolicyImpulse {
  targets: Record<PolicyTarget, number>;
  sectors: Record<SectorId, number>;
  /** Service efficiency gain (fraction), capped. */
  efficiency: Record<ServiceId, number>;
}

function zeros<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
}

/** A policy reaches the states its jurisdiction governs, except states refusing to implement a federal policy (federal-state/relations.ts). */
export function reachesState(p: EnactedPolicy, stateId: StateId): boolean {
  return (p.jurisdictionId === FEDERAL && !p.resistedBy.includes(stateId)) || p.jurisdictionId === stateId;
}

export function policyImpulse(game: GameState, stateId: StateId, turn: number): PolicyImpulse {
  const out: PolicyImpulse = { targets: zeros(POLICY_TARGETS), sectors: zeros(SECTORS), efficiency: zeros(SERVICES) };
  for (const p of game.policies) {
    if (!reachesState(p, stateId)) continue;
    const s = policyStrength(p, turn) * p.delivery;
    if (s === 0) continue;
    for (const k of POLICY_TARGETS) out.targets[k] += s * (p.effects.targets[k] ?? 0);
    for (const k of SECTORS) out.sectors[k] += s * (p.effects.sectors[k] ?? 0);
    for (const k of SERVICES) out.efficiency[k] += s * (p.effects.services[k] ?? 0);
  }
  const pc = PARAMS.productivity.policyCap;
  out.targets.productivity = clamp(out.targets.productivity, -pc, pc);
  const ec = PARAMS.services.efficiencyCap;
  for (const k of SERVICES) out.efficiency[k] = clamp(out.efficiency[k], -ec, ec);
  return out;
}

function negate<K extends string>(r: Partial<Record<K, number>>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const [k, v] of Object.entries(r) as Array<[K, number | undefined]>) out[k] = -(v ?? 0);
  return out;
}

function milestone(ctx: TurnContext, p: EnactedPolicy, stage: Exclude<PolicyStage, "preparation">, summary: string): void {
  ctx.events.push({ kind: "policyMilestone", turn: ctx.turn, billId: p.billId, stage, summary });
}

/** Policies phase: start implementation, record milestones and running costs. */
export function applyPolicyEffects(ctx: TurnContext): void {
  for (const p of ctx.next.policies) {
    const t = ctx.turn;
    if (p.endTurn === t) {
      // Ended by repeal or replacement: undo the budget changes if they were made and still stand.
      if (budgetActive(p, t - 1)) {
        applyBudgetChanges(budgetOf(ctx.next, p.jurisdictionId), negate(p.effects.spending), negate(p.effects.taxes));
      }
      milestone(ctx, p, "repealed", `${p.title}: ${p.startTurn < t ? "repealed" : "repealed before it took effect"}`);
      continue;
    }
    if (p.endTurn !== null && t > p.endTurn) continue;
    if (t === p.startTurn) {
      if (!withinFiscalPowers(p.jurisdictionId, p.effects)) throw new Error(`${p.billId}: budget changes outside ${p.jurisdictionId} powers`);
      applyBudgetChanges(budgetOf(ctx.next, p.jurisdictionId), p.effects.spending, p.effects.taxes);
      milestone(ctx, p, p.effects.rampQuarters > 0 ? "phasingIn" : "inForce", `${p.title}: implementation begins`);
    } else if (p.effects.rampQuarters > 0 && t === p.startTurn + p.effects.rampQuarters && policyStage(p, t) === "inForce") {
      milestone(ctx, p, "inForce", `${p.title}: fully in force`);
    }
    const d = p.effects.durationQuarters;
    if (d !== null && t === p.startTurn + d) {
      applyBudgetChanges(budgetOf(ctx.next, p.jurisdictionId), negate(p.effects.spending), negate(p.effects.taxes));
      milestone(ctx, p, "expired", `${p.title}: programme ended`);
    }
    const stage = policyStage(p, t);
    if (stage === "phasingIn" || stage === "inForce") p.cumulativeCost += fiscalImpact(ctx.prev, p.jurisdictionId, p.effects) / 4;
  }
}

/** Population-weighted quality of a service across the states a jurisdiction governs (null if no service). */
export function serviceQualityIn(game: GameState, jurisdictionId: string, service: ServiceId | null): number | null {
  if (!service) return null;
  const states = statesIn(game, jurisdictionId);
  const pop = states.reduce((s, st) => s + st.economy.population, 0);
  return states.reduce((s, st) => s + st.services[service].quality * st.economy.population, 0) / pop;
}

/** The act from this template that stands in a jurisdiction in a quarter, if any. */
export function liveAct(game: GameState, jurisdictionId: string, templateId: string, turn: number): EnactedPolicy | undefined {
  return game.policies.find((p) => p.jurisdictionId === jurisdictionId && game.bills[p.billId]?.templateId === templateId && isLive(p, turn));
}

/** Whether an act from this template is law in a jurisdiction and neither expired nor repealed (it cannot be passed again meanwhile). */
export function inForceIn(game: GameState, jurisdictionId: string, templateId: string, turn: number): boolean {
  return liveAct(game, jurisdictionId, templateId, turn) !== undefined;
}
