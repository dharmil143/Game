/**
 * State branches of parties: one per state a party contests. A branch has its
 * own funds, campaign organisation and state manifesto; its leader is the
 * party's state leader and its vote intention is the state's support.
 *
 *   branch members  = party members × (support_s × population_s) / Σ_states (support × population)   (derived)
 *   branch income   = branchDuesShare × members_s × dues + branchFundingPerSeat × assembly seats
 *   branch cost     = costPerSeat × assembly seats
 *   organisation'   = o + k (target − o) + organizationCampaign × sqrt(campaign $ per resident)
 *   target          = organizationBase + organizationRange × tanh(members_s / (population × organizationMemberScale))
 *   campaign effect × (0.5 + organisation / 100)    (opinion/update.ts; 1 at organisation 50)
 *
 * State manifesto: the party's national priorities a state may act on rank
 * first, then whatever the state's voters care about most; the top four. It is
 * rewritten for each state election, so it follows the electorate.
 */
import { PARAMS } from "../../config/parameters.js";
import { canActOn } from "../../config/powers.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { POLICY_AREAS, type GameState, type Party, type PartyBranch, type PolicyArea, type StateId } from "../../model/types.js";
import { areaSalience, branchMembers, contestsState, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const S = PARAMS.states;
const P = PARAMS.parties;

export function statePriorities(game: GameState, config: ScenarioConfig, party: Party, stateId: StateId): PolicyArea[] {
  const demographics = must(game.states, stateId).demographics;
  const national = party.manifesto.priorities;
  const score = (a: PolicyArea) => {
    const rank = national.indexOf(a);
    return (rank >= 0 ? 1 - 0.15 * rank : 0) + 3 * areaSalience(demographics, config.groups, a);
  };
  return POLICY_AREAS.filter((a) => canActOn("state", a))
    .sort((a, b) => score(b) - score(a) || (a < b ? -1 : 1))
    .slice(0, 4);
}

function organizationTarget(game: GameState, partyId: string, stateId: StateId): number {
  const population = must(game.states, stateId).economy.population;
  return S.organizationBase + S.organizationRange * Math.tanh(branchMembers(game, partyId, stateId) / (population * S.organizationMemberScale));
}

/** Branches for every state a party contests, at their resting organisation and with a year of income in hand. */
export function initialBranches(game: GameState, config: ScenarioConfig, party: Party): Record<StateId, PartyBranch> {
  const out: Record<StateId, PartyBranch> = {};
  for (const s of statesOf(game)) {
    if (!contestsState(party, s.id)) continue;
    const income = S.branchDuesShare * branchMembers(game, party.id, s.id) * P.duesPerMember;
    out[s.id] = {
      cash: Math.round(4 * income),
      organization: organizationTarget(game, party.id, s.id),
      priorities: statePriorities(game, config, party, s.id),
    };
  }
  return out;
}

/** Campaign effectiveness of a branch: 1 at organisation 50. */
export function organizationFactor(game: GameState, partyId: string, stateId: StateId): number {
  const branch = game.parties[partyId]?.branches[stateId];
  return 0.5 + (branch?.organization ?? 50) / 100;
}

/** Spend from a branch first, then from the national party. */
export function spendInState(party: Party, stateId: StateId | null, amount: number): void {
  const branch = stateId ? party.branches[stateId] : undefined;
  const fromBranch = branch ? Math.min(branch.cash, amount) : 0;
  if (branch) branch.cash -= fromBranch;
  party.cash -= amount - fromBranch;
}

/** Money a party can spend in a state (its branch and the national party). */
export function fundsInState(party: Party, stateId: StateId | null): number {
  return party.cash + (stateId ? (party.branches[stateId]?.cash ?? 0) : 0);
}

/** Branch finances and organisation, each quarter (after vote intention). */
export function updateBranches(ctx: TurnContext): void {
  for (const id of sortedKeys(ctx.next.parties)) {
    const party = must(ctx.next.parties, id);
    for (const stateId of sortedKeys(party.branches)) {
      const branch = must(party.branches, stateId);
      const state = must(ctx.next.states, stateId);
      const seats = state.assembly.seats[id] ?? 0;
      const income = S.branchDuesShare * branchMembers(ctx.prev as GameState, id, stateId) * P.duesPerMember + S.branchFundingPerSeat * seats;
      branch.cash = Math.max(0, branch.cash + income - P.costPerSeat * seats);
      const spend = ctx.effects.campaignSpend[stateId]?.[id] ?? 0;
      const target = organizationTarget(ctx.next, id, stateId);
      branch.organization = clamp(
        branch.organization + S.organizationAdjustment * (target - branch.organization) + S.organizationCampaign * Math.sqrt(spend / state.economy.population),
        0, 100,
      );
    }
  }
}
