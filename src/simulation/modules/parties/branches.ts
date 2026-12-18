/**
 * State branches of parties: one per state a party contests. A branch has its
 * own funds, campaign organisation and state manifesto; its leader is the
 * party's state leader and its vote intention is the state's support.
 *
 *   members'        = m (1 + memberElasticity × Δsupport_s (pp) + retention × (satisfaction − 50)/50) + recruits
 *   satisfaction'   = s + k (50 + 0.4 (unity − 55) + 0.2 (leadership approval − 55) − s) + engagement
 *   volunteers      = members × (0.5 + satisfaction / 100)
 *   branch income   = branchDuesShare × members_s × dues + branchFundingPerSeat × assembly seats
 *   branch cost     = costPerSeat × assembly seats
 *   organisation'   = o + k (target − o) + organizationCampaign × sqrt(campaign $ per resident) + investment
 *   target          = organizationBase + organizationRange × tanh(volunteers / (population × organizationMemberScale))
 *   campaign effect × (0.5 + organisation / 100)    (opinion/update.ts; 1 at organisation 50)
 *
 * Organising (the `organize` action) is paid when ordered and takes effect
 * over the next initiativeQuarters quarters: recruitment adds amount /
 * recruitCost members (more where the party is popular), engagement adds
 * engagementEffect × sqrt($ per member) satisfaction, investment adds
 * investmentEffect × sqrt($ per resident) organisation. A leader's visit
 * (visitCost) moves support next quarter by visitSupport × (leader popularity − 40)/50,
 * so an unpopular leader does harm.
 *
 * State manifesto: the party's national priorities a state may act on rank
 * first, then whatever the state's voters care about most; the top four. It is
 * rewritten for each state election, so it follows the electorate.
 */
import { PARAMS } from "../../config/parameters.js";
import { canActOn } from "../../config/powers.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { POLICY_AREAS, type GameState, type Initiative, type Party, type PartyBranch, type PartyId, type PolicyArea, type StateId } from "../../model/types.js";
import { areaSalience, foundingState, statesOf } from "../../selectors.js";
import { addSupport, type TurnContext } from "../../turn/context.js";
import { ledgerOf } from "./finance.js";
import { leadershipApproval, partyUnity } from "./factions.js";

const S = PARAMS.states;
const P = PARAMS.parties;
const I = PARAMS.internal;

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

/** Active members: more of them turn out when they are content. */
export function volunteers(branch: PartyBranch): number {
  return branch.members * (0.5 + branch.memberSatisfaction / 100);
}

export function organizationTarget(game: GameState, branch: PartyBranch, stateId: StateId): number {
  const population = must(game.states, stateId).economy.population;
  return S.organizationBase + S.organizationRange * Math.tanh(volunteers(branch) / (population * S.organizationMemberScale));
}

/**
 * Branches for every state a party contests: its members shared out by where
 * its voters are, at their resting organisation and with a year of income in hand.
 */
export function initialBranches(game: GameState, config: ScenarioConfig, party: Party, members: number): Record<StateId, PartyBranch> {
  const out: Record<StateId, PartyBranch> = {};
  const contested = statesOf(game).filter((s) => foundingState(party, s.id));
  const weight = (s: (typeof contested)[number]) => (s.support[party.id] ?? 0) * s.economy.population;
  const total = contested.reduce((a, s) => a + weight(s), 0);
  for (const s of contested) {
    const branchMembers = Math.round(total > 0 ? members * weight(s) / total : members / contested.length);
    const branch: PartyBranch = {
      members: branchMembers,
      memberSatisfaction: 55,
      cash: Math.round(4 * S.branchDuesShare * branchMembers * P.duesPerMember),
      organization: 0,
      priorities: statePriorities(game, config, party, s.id),
    };
    branch.organization = organizationTarget(game, branch, s.id);
    out[s.id] = branch;
  }
  return out;
}

/** Organising whose effect arrives this quarter (ordered in the last initiativeQuarters quarters). */
const arriving = (i: Initiative, turn: number) => i.turn < turn && turn <= i.turn + I.initiativeQuarters;

/**
 * Log-odds a leader's visit moves the party's support in the state the quarter after it is ordered:
 *   visitSupport × (popularity − 40)/50   (an unpopular leader costs support)
 */
export function visitSupport(game: GameState, partyId: PartyId): number {
  const party = game.parties[partyId];
  const leader = party ? game.politicians[party.leaderId] : undefined;
  return I.visitSupport * ((leader?.popularity ?? 50) - 40) / 50;
}

/** A leader's visit ordered last quarter moves support now (before vote intention is updated). */
export function visitEffects(ctx: TurnContext): void {
  for (const party of Object.values(ctx.next.parties)) {
    for (const i of party.initiatives) {
      if (i.kind !== "visit" || i.turn !== ctx.turn - 1) continue;
      addSupport(ctx, [i.stateId], party.id, visitSupport(ctx.next, party.id));
    }
  }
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

/** Branch membership, member satisfaction, finances and organisation, each quarter (after vote intention). */
export function updateBranches(ctx: TurnContext): void {
  for (const id of sortedKeys(ctx.next.parties)) {
    const party = must(ctx.next.parties, id);
    const before = must(ctx.prev.parties, id);
    const unity = partyUnity(ctx.next, party);
    const approval = leadershipApproval(ctx.next, party);
    const ledger = ledgerOf(ctx, id);
    for (const stateId of sortedKeys(party.branches)) {
      const branch = must(party.branches, stateId);
      const old = before.branches[stateId] ?? branch;
      const state = must(ctx.next.states, stateId);
      const seats = state.assembly.seats[id] ?? 0;

      // Finances: dues on last quarter's members and statutory funding per seat, less the cost of the seats.
      const dues = S.branchDuesShare * old.members * P.duesPerMember;
      const funding = S.branchFundingPerSeat * seats;
      const seatCost = Math.min(P.costPerSeat * seats, branch.cash + dues + funding);
      branch.cash += dues + funding - seatCost;
      ledger.dues += dues;
      ledger.publicFunding += funding;
      ledger.seatCosts += seatCost;

      const supportChange = ((state.support[id] ?? 0) - (must(ctx.prev.states, stateId).support[id] ?? 0)) * 100;
      let recruits = 0;
      let engagement = 0;
      let investment = 0;
      for (const i of party.initiatives) {
        if (i.stateId !== stateId || !arriving(i, ctx.turn)) continue;
        if (i.kind === "recruitment") recruits += i.amount / I.recruitCost / I.initiativeQuarters * Math.min(1.5, 0.5 + 5 * (state.support[id] ?? 0));
        if (i.kind === "engagement") engagement += I.engagementEffect * Math.sqrt(i.amount / Math.max(1, old.members)) / I.initiativeQuarters;
        if (i.kind === "investment") investment += I.investmentEffect * Math.sqrt(i.amount / state.economy.population) / I.initiativeQuarters;
        if (i.kind === "visit" && i.turn === ctx.turn - 1) engagement += 3;
      }
      branch.members = Math.max(50, Math.round(old.members * (1 + P.memberElasticity * supportChange + I.retention * (old.memberSatisfaction - 50) / 50) + recruits));
      branch.memberSatisfaction = clamp(
        old.memberSatisfaction + I.memberSatisfactionAdjustment * (50 + 0.4 * (unity - 55) + 0.2 * (approval - 55) - old.memberSatisfaction) + engagement,
        0, 100,
      );
      const spend = ctx.effects.campaignSpend[stateId]?.[id] ?? 0;
      const target = organizationTarget(ctx.next, branch, stateId);
      branch.organization = clamp(
        branch.organization + S.organizationAdjustment * (target - branch.organization) + S.organizationCampaign * Math.sqrt(spend / state.economy.population) + investment,
        0, 100,
      );
    }
    party.initiatives = party.initiatives.filter((i) => ctx.turn < i.turn + I.initiativeQuarters);
  }
}
