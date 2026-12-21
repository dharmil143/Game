/**
 * Relations between each state government and the federal government, and
 * the challenges a state can mount.
 *
 * Relations r ∈ [−100, 100] revert each quarter towards a partisan baseline:
 *   base = sameParty                  when one party leads both governments
 *        = federalPartnerInState       when either lead party governs at the other level
 *        = relationsPerPartyRelation × relation between the two lead parties   otherwise
 *   r' = r + relationsReversion × (base − r) + shocks
 * Shocks: joining a programme (+), a suspended grant (−), federal assistance in
 * a crisis (+), an ignored request for help (− each quarter), a challenge (−).
 * Poor relations cost the federal government approval:
 *   relationsApproval × population share × min(0, r) / 100   a quarter.
 *
 * A challenge (`challengeFederal`) is a state government taking on the
 * federation, over funding (no policy) or over a federal policy in a shared
 * area, which the state then declines to implement (the policy's non-budget
 * effects skip the state: policies/effects.ts). It is judged on its merits:
 *   credible  funding: the state gets less per resident than the average, runs
 *             a deficit above 2 % of GDP, or has had a request for help ignored;
 *             policy: the policy is far from the state party's ideology (> 0.5)
 *   impact  = credible ? 1 + (50 − federal approval) / 50 : −0.6
 *   state approval   += challengeApproval × impact
 *   federal approval −= challengeFederalApproval × 4 × population share × max(0, impact)
 * Standing up to an unpopular federal government pays; picking a fight
 * without a case backfires on the state government.
 */
import { PARAMS } from "../../config/parameters.js";
import { POWERS } from "../../config/powers.js";
import { clamp, must } from "../../core/math.js";
import { FEDERAL, type GameState, type PartyId, type StateId } from "../../model/types.js";
import { governmentOf, mutualRelation, populationWeights, statesOf } from "../../selectors.js";
import { addApproval, type TurnContext } from "../../turn/context.js";
import { ideologyDistance } from "../../core/ideology.js";
import { federalVerdict } from "../events/crises.js";
import { deficitRatio } from "../parliament/opposition.js";
import { isLive } from "../policies/effects.js";

const S = PARAMS.states;

/** The level relations settle at, given who governs where. */
export function relationsBase(game: GameState, stateId: StateId): number {
  const fed = governmentOf(game, FEDERAL);
  const st = governmentOf(game, stateId);
  if (!fed || !st) return 0;
  if (fed.leadPartyId === st.leadPartyId) return S.sameParty;
  if (fed.partyIds.includes(st.leadPartyId) || st.partyIds.includes(fed.leadPartyId)) return S.federalPartnerInState;
  return S.relationsPerPartyRelation * mutualRelation(game, fed.leadPartyId, st.leadPartyId);
}

/** Quarters since the state last challenged the federation (Infinity if never). */
function sinceLastChallenge(game: GameState, stateId: StateId): number {
  for (let i = game.history.length - 1; i >= 0; i--) {
    const r = game.history[i]!;
    if (r.events.some((e) => e.kind === "federalChallenge" && e.stateId === stateId)) return game.turn - r.turn;
  }
  return Infinity;
}

export function challengeProblem(game: GameState, partyId: PartyId, stateId: StateId, policyId: string | null): string | null {
  const gov = governmentOf(game, stateId);
  if (!game.states[stateId]) return `unknown state ${stateId}`;
  if (gov?.leadPartyId !== partyId || gov.status !== "active") return `only the party leading the ${stateId} government can challenge the federation`;
  const fed = governmentOf(game, FEDERAL);
  if (!fed || fed.status !== "active") return "there is no active federal government to challenge";
  if (fed.partyIds.includes(partyId)) return "your party is in the federal government";
  if (sinceLastChallenge(game, stateId) < S.challengeCooldown) return "this state has challenged the federation too recently";
  if (policyId === null) return null;
  const policy = game.policies.find((p) => p.billId === policyId);
  if (!policy || policy.jurisdictionId !== FEDERAL) return "no such federal policy";
  if (POWERS[policy.area] !== "shared") return `${policy.area} is a federal power: the state cannot refuse it`;
  if (!isLive(policy, game.turn + 1)) return "this policy has expired or been repealed";
  if (policy.resistedBy.includes(stateId)) return "the state already refuses to implement it";
  return null;
}

/** Whether the state has a case, and why. */
export function grievance(game: GameState, partyId: PartyId, stateId: StateId, policyId: string | null): { credible: boolean; reason: string } {
  const state = must(game.states, stateId);
  if (policyId !== null) {
    const bill = game.bills[policyId];
    const distance = bill ? ideologyDistance(bill.ideology, must(game.parties, partyId).ideology) : 0;
    return distance > 0.5
      ? { credible: true, reason: "the policy runs against what the state government stands for" }
      : { credible: false, reason: "the policy is close to the state government's own views" };
  }
  // Equalisation gives richer states less per resident by design, so receiving less than
  // average is a grievance only for a state that is also poorer than average.
  const states = statesOf(game);
  const nationalPop = states.reduce((a, s) => a + s.economy.population, 0);
  const nationalGdp = states.reduce((a, s) => a + s.economy.gdp, 0);
  const poorer = state.economy.gdp / state.economy.population < nationalGdp / nationalPop;
  const shortchanged = state.budget.accounts.transfers / state.economy.population < game.federal.budget.accounts.transfers / nationalPop;
  if (poorer && shortchanged) return { credible: true, reason: "a poorer state receives less per resident than the average" };
  if (deficitRatio(game, stateId) > 0.02) return { credible: true, reason: "the state's finances are under strain" };
  if (game.crises.some((c) => c.status !== "resolved" && c.jurisdictionId === stateId && federalVerdict(c, game.turn) < 0)) {
    return { credible: true, reason: "the federation ignored a request for help" };
  }
  return { credible: false, reason: "the state is treated no worse than others" };
}

/** Political impact of a challenge (> 0: the state government gains and the federal government loses). */
export function challengeImpact(game: GameState, partyId: PartyId, stateId: StateId, policyId: string | null): number {
  return grievance(game, partyId, stateId, policyId).credible ? 1 + (50 - game.federal.approval) / 50 : -0.6;
}

/** What a challenge does to approval: the state government's change and the federal government's (the turn and predictions alike). */
export function challengeApprovalEffects(game: GameState, partyId: PartyId, stateId: StateId, policyId: string | null): { state: number; federal: number } {
  const impact = challengeImpact(game, partyId, stateId, policyId);
  return { state: S.challengeApproval * impact, federal: -S.challengeFederalApproval * 4 * must(populationWeights(game), stateId) * Math.max(0, impact) };
}

/** Intergovernmental phase, part 2: this quarter's challenges. */
export function processChallenges(ctx: TurnContext): void {
  for (const a of ctx.accepted) {
    if (a.type !== "challengeFederal") continue;
    const prev = ctx.prev as GameState;
    const { credible } = grievance(prev, a.partyId, a.stateId, a.policyId);
    const impact = challengeImpact(prev, a.partyId, a.stateId, a.policyId);
    const effects = challengeApprovalEffects(prev, a.partyId, a.stateId, a.policyId);
    addApproval(ctx, a.stateId, effects.state);
    addApproval(ctx, FEDERAL, effects.federal);
    const state = must(ctx.next.states, a.stateId);
    state.federalRelations = clamp(state.federalRelations + (a.policyId ? S.resistanceRelations : S.challengeRelations), -100, 100);
    if (a.policyId) {
      const policy = ctx.next.policies.find((p) => p.billId === a.policyId);
      if (policy && !policy.resistedBy.includes(a.stateId)) policy.resistedBy = [...policy.resistedBy, a.stateId].sort();
    }
    ctx.events.push({ kind: "federalChallenge", turn: ctx.turn, stateId: a.stateId, partyId: a.partyId, policyId: a.policyId, credible, impact });
  }
}

/** Intergovernmental phase, part 3: relations drift, crisis cooperation, and the federal cost of poor relations. */
export function updateRelations(ctx: TurnContext): void {
  const weights = populationWeights(ctx.prev as GameState);
  for (const state of statesOf(ctx.next)) {
    let shock = 0;
    for (const c of ctx.next.crises) {
      if (c.status === "resolved" || !c.stateIds.includes(state.id) || c.jurisdictionId !== state.id) continue;
      if (c.responses.some((r) => r.jurisdictionId === FEDERAL && r.turn === ctx.turn && r.passed !== false)) shock += S.federalAssistanceRelations;
      if (federalVerdict(c, ctx.turn) < 0) shock += S.ignoredRequestRelations;
    }
    const r = state.federalRelations;
    state.federalRelations = clamp(r + S.relationsReversion * (relationsBase(ctx.next, state.id) - r) + shock, -100, 100);
    if (state.federalRelations < 0) addApproval(ctx, FEDERAL, S.relationsApproval * must(weights, state.id) * state.federalRelations / 100);
  }
}
