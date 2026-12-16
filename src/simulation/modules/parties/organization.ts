/**
 * Party organisations: finances, membership and faction mood. One rule for all
 * parties. "Reach" is the share of the national electorate that intends to vote
 * for a party, which treats national and regional parties alike.
 *
 *   income  = members × dues + publicFundingPerPoint × reach (pp)
 *   cost    = baseCost + costPerSeat × seats held in all legislatures
 *   members' = members × (1 + elasticity × Δreach (pp))
 *   faction satisfaction' = s + r(60 − s) + governingBonus + 2 × Δreach (pp)
 *   credibility' = c + credibilityReversion × (restingCredibility − c)
 *   relation'    = r + relationReversion × (configured relation − r)   (time heals, and sours)
 * Credibility is earned and lost in parliament (effective or backfiring
 * scrutiny, rebellions, walking out of a coalition) and feeds vote intention
 * (see opinion/update.ts).
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import type { GameState, PartyId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, partiesOf, statesOf, totalSeatsHeld } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const P = PARAMS.parties;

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

export function updatePartyOrganizations(ctx: TurnContext): void {
  for (const party of partiesOf(ctx.next)) {
    for (const other of sortedKeys(party.relations)) {
      const r = party.relations[other] ?? 0;
      party.relations[other] = r + PARAMS.stability.relationReversion * (historicalRelation(ctx, party.id, other) - r);
    }
    const reach = partyReach(ctx.next, party.id) * 100;
    const reachChange = reach - partyReach(ctx.prev, party.id) * 100;
    const before = must(ctx.prev.parties, party.id);

    const income = before.members * P.duesPerMember + P.publicFundingPerPoint * reach;
    const cost = P.baseCost + P.costPerSeat * totalSeatsHeld(ctx.next, party.id);
    party.cash = Math.max(0, party.cash + income - cost);
    party.members = Math.max(100, Math.round(before.members * (1 + P.memberElasticity * reachChange)));

    party.credibility = clamp(party.credibility + P.credibilityReversion * (P.restingCredibility - party.credibility), 0, 100);

    const governing = isGoverningAnywhere(ctx.next, party.id);
    for (const f of party.factions) {
      f.satisfaction = clamp(
        f.satisfaction + P.factionReversion * (60 - f.satisfaction) + (governing ? P.factionGoverningBonus : 0) + 2 * reachChange,
        0,
        100,
      );
    }
  }
}
