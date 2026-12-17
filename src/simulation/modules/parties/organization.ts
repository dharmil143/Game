/**
 * Party organisations: finances, branches, factions and careers. One rule for
 * all parties. "Reach" is the share of the national electorate that intends to
 * vote for a party, which treats national and regional parties alike.
 *
 *   income  = (1 − branchDuesShare) × members × dues + publicFundingPerPoint × reach (pp)
 *             + donations (finance.ts) + interest money (interests/interests.ts), capped together with fundraising
 *   cost    = baseCost + costPerSeat × federal seats (paid up to the cash available)
 *   (state branches keep the rest of the dues, recruit, and pay for their assembly seats: branches.ts)
 *   factions: factions.ts; politicians: politicians/careers.ts
 *   credibility' = c + credibilityReversion × (restingCredibility − c)
 *   relation'    = r + relationReversion × (configured relation − r)   (time heals, and sours)
 *   credibility += reputation × Σ_{state governments it leads} population share × (approval − 50) / 50
 * Credibility is earned and lost in parliament (effective or backfiring
 * scrutiny, rebellions, walking out of a coalition), by the state governments
 * a party runs and in state elections, and feeds vote intention (see opinion/update.ts).
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import type { GameState, PartyId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, membersOf, partiesOf, populationWeights, statesOf } from "../../selectors.js";
import { updateBranches } from "./branches.js";
import type { TurnContext } from "../../turn/context.js";
import { donationsFor, ledgerOf } from "./finance.js";
import { leadershipApproval, updateFactions } from "./factions.js";
import { interestGifts } from "../interests/interests.js";
import { updateCareers } from "../politicians/careers.js";

const P = PARAMS.parties;
const I = PARAMS.internal;

/** Share of the national population that supports the party, 0..1. */
export function partyReach(game: Readonly<GameState>, partyId: PartyId): number {
  const states = statesOf(game);
  const pop = sum(states.map((s) => s.economy.population));
  return sum(states.map((s) => (s.support[partyId] ?? 0) * s.economy.population)) / pop;
}

export function isGoverningAnywhere(game: Readonly<GameState>, partyId: PartyId): boolean {
  return jurisdictionIds(game).some((j) => governmentOf(game, j)?.partyIds.includes(partyId));
}

/** The scenario's configured relation between two parties (0 for parties founded in play). */
function historicalRelation(ctx: TurnContext, a: PartyId, b: PartyId): number {
  const r = ctx.config.relations.find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
  return r?.value ?? 0;
}

/** Credibility a party earns (or loses) this quarter from the state governments it leads. */
export function stateReputation(game: Readonly<GameState>, partyId: PartyId): number {
  const weights = populationWeights(game as GameState);
  let out = 0;
  for (const s of statesOf(game)) {
    if (s.government?.leadPartyId !== partyId || s.government.status !== "active") continue;
    out += must(weights, s.id) * (s.approval - 50) / 50;
  }
  return PARAMS.states.reputation * out;
}

export function updatePartyOrganizations(ctx: TurnContext): void {
  updateBranches(ctx);
  const gifts = interestGifts(ctx.prev as GameState);
  for (const party of partiesOf(ctx.next)) {
    for (const other of sortedKeys(party.relations)) {
      const r = party.relations[other] ?? 0;
      party.relations[other] = r + PARAMS.stability.relationReversion * (historicalRelation(ctx, party.id, other) - r);
    }
    const reach = partyReach(ctx.next, party.id) * 100;
    const reachChange = reach - partyReach(ctx.prev, party.id) * 100;
    const before = must(ctx.prev.parties, party.id);
    const ledger = ledgerOf(ctx, party.id);

    const dues = (1 - PARAMS.states.branchDuesShare) * membersOf(before) * P.duesPerMember;
    const publicFunding = P.publicFundingPerPoint * reach;
    const room = Math.max(0, I.donationCap - ledger.fundraising);
    const donations = Math.min(donationsFor(ctx.prev as GameState, before), room);
    const interestDonations = Math.min(sum(Object.values(gifts[party.id] ?? {})), room - donations);
    const admin = P.baseCost;
    const seats = P.costPerSeat * (ctx.next.federal.parliament.seats[party.id] ?? 0);
    const available = party.cash + dues + publicFunding + donations + interestDonations;
    const paid = Math.min(admin + seats, available);
    party.cash = available - paid;
    ledger.dues += dues;
    ledger.publicFunding += publicFunding;
    ledger.donations += donations;
    ledger.interestDonations += interestDonations;
    ledger.administration += paid * admin / (admin + seats);
    ledger.seatCosts += paid * seats / (admin + seats);

    party.credibility = clamp(
      party.credibility + P.credibilityReversion * (P.restingCredibility - party.credibility) + stateReputation(ctx.next, party.id),
      0, 100,
    );

    updateFactions(ctx.next, party, reachChange, isGoverningAnywhere(ctx.next, party.id));
  }
  const approval = Object.fromEntries(partiesOf(ctx.next).map((p) => [p.id, leadershipApproval(ctx.next, p)]));
  updateCareers({ prev: ctx.prev as GameState, next: ctx.next }, approval);
}
