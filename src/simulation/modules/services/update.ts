/**
 * Public services: health, education, infrastructure, safety, housing and the
 * environment, in every state. Each is funded by the department of the same
 * name, at both levels.
 *
 *   funding    F = (state + population share of federal department spending) per resident
 *                  ÷ national GDP per resident       (share of national income, so growth alone doesn't buy services)
 *   efficiency η = 1 + policy efficiency gains (capped)
 *   target capacity  K* = K₀·(1 + ε·(F·η/F₀ − 1))   clamped to 0..100
 *   capacity   K' = K + b·(K* − K)                   b: build rate (hospitals, schools and housing are slow)
 *   quality    Q' = Q + q·(K + pressure − Q) + priority
 *   expectation E' = E + e·(Q' − E)
 *   satisfaction S' = S + s·(50 + a·(Q' − E') + l·(Q' − 50) − S)
 * Pressures: running crises (events/crises.ts, e.g. a flood on infrastructure);
 * unemployment above its natural rate erodes safety; growth of
 * polluting sectors (energy, manufacturing, ½ agriculture) erodes the
 * environment; a larger construction sector adds housing.
 *
 * So extra money raises capacity over years, quality follows capacity, and
 * satisfaction rises while quality beats expectations, then settles as people
 * get used to it. F₀ and K₀ are each state's opening funding and capacity.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, sum } from "../../core/math.js";
import { SERVICES, type GameState, type PolicyArea, type ServiceId, type State } from "../../model/types.js";
import { nationalGdp, nationalPopulation, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { departmentSpendingIn } from "../economy/fiscal.js";
import { stateConfigOf } from "../economy/update.js";
import { policyImpulse } from "../policies/effects.js";
import { crisisServicePressure } from "../events/crises.js";

const S = PARAMS.services;

/** The service a policy area is about, if any. */
export const AREA_TO_SERVICE: Partial<Record<PolicyArea, ServiceId>> = {
  education: "education",
  healthcare: "health",
  regionalInfrastructure: "infrastructure",
  localTransport: "infrastructure",
  infrastructureStandards: "infrastructure",
  statePolice: "safety",
  disasterManagement: "safety",
  urbanPlanning: "housing",
  housing: "housing",
  environment: "environment",
};

/** Funding of a service in a state: spending per resident as a share of national income per resident. */
export function serviceFunding(game: GameState, stateId: string, service: ServiceId): number {
  const state = game.states[stateId];
  if (!state) throw new Error(`unknown state ${stateId}`);
  const perResident = departmentSpendingIn(game, stateId, service) / state.economy.population;
  return perResident / (nationalGdp(game) / nationalPopulation(game));
}

/** Efficiency of a service in a state this quarter (1 = as at the start). */
export function serviceEfficiency(game: GameState, stateId: string, service: ServiceId, turn = game.turn): number {
  return 1 + policyImpulse(game, stateId, turn).efficiency[service];
}

/** Share of output from polluting sectors. */
export function pollutingShare(sectors: Readonly<Record<"energy" | "manufacturing" | "agriculture", number>>): number {
  return sectors.energy + sectors.manufacturing + 0.5 * sectors.agriculture;
}

function pressure(ctx: TurnContext, state: State, service: ServiceId): number {
  const opening = stateConfigOf(ctx.config, state.id).sectors;
  const share = (k: "energy" | "manufacturing" | "agriculture" | "construction") => state.economy.sectors[k].share;
  switch (service) {
    case "safety":
      return -S.safetyUnemployment * Math.max(0, state.economy.unemployment - state.economy.naturalUnemployment);
    case "environment":
      return -S.pollution * (pollutingShare({ energy: share("energy"), manufacturing: share("manufacturing"), agriculture: share("agriculture") }) - pollutingShare(opening));
    case "housing":
      return S.housingSupply * (share("construction") - opening.construction);
    default:
      return 0;
  }
}

function priorityService(area: PolicyArea | null | undefined): ServiceId | undefined {
  return area ? AREA_TO_SERVICE[area] : undefined;
}

export function updateServices(ctx: TurnContext): void {
  const federalPriority = priorityService(ctx.next.federal.government?.priority);
  for (const state of statesOf(ctx.next)) {
    const statePriority = priorityService(state.government?.priority);
    const impulse = policyImpulse(ctx.next, state.id, ctx.turn);
    for (const service of SERVICES) {
      const sv = state.services[service];
      const funding = serviceFunding(ctx.next, state.id, service) * (1 + impulse.efficiency[service]);
      const target = clamp(sv.baselineCapacity * (1 + S.fundingElasticity * (funding / sv.baselineFunding - 1)), 0, 100);
      sv.capacity = sv.capacity + S.buildRate[service] * (target - sv.capacity);
      const priority = (statePriority === service ? S.priorityGain : 0) + (federalPriority === service ? S.priorityGain / 2 : 0);
      const strain = pressure(ctx, state, service) + crisisServicePressure(ctx.next, state.id, service, ctx.turn);
      sv.quality = clamp(sv.quality + S.qualityAdjustment * (sv.capacity + strain - sv.quality) + priority, 0, 100);
      sv.expectation = sv.expectation + S.expectationAdjustment * (sv.quality - sv.expectation);
      const satisfactionTarget = 50 + S.satisfactionGap * (sv.quality - sv.expectation) + S.satisfactionLevel * (sv.quality - 50);
      sv.satisfaction = clamp(sv.satisfaction + S.satisfactionAdjustment * (satisfactionTarget - sv.satisfaction), 0, 100);
    }
  }
}

/** Steady satisfaction for a quality people are used to. */
export function settledSatisfaction(quality: number): number {
  return clamp(50 + S.satisfactionLevel * (quality - 50), 0, 100);
}

/** Population-weighted national mean of a service field. */
export function nationalService(game: GameState, service: ServiceId, field: "quality" | "capacity" | "satisfaction"): number {
  const pop = nationalPopulation(game);
  return sum(statesOf(game).map((s) => s.services[service][field] * s.economy.population)) / pop;
}

/** Regional disparity of a service: highest minus lowest state quality. */
export function serviceDisparity(game: GameState, service: ServiceId): number {
  const q = statesOf(game).map((s) => s.services[service].quality);
  return Math.max(...q) - Math.min(...q);
}
