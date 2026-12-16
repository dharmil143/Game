/**
 * Checks and costs for party management actions: organising in a state and
 * appointing the deputy leader or a party official. Effects are in
 * branches.ts (organising) and careers.ts (who may hold what).
 */
import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import type { GameState, InitiativeKind, OfficialPost, PartyId, PoliticianId, StateId } from "../../model/types.js";
import { contestsState } from "../../selectors.js";
import { eligibleFor } from "../politicians/careers.js";

/** What an organising action costs: a leader's visit has a fixed cost, the rest what is committed. */
export function organizeCost(kind: InitiativeKind, amount: number): number {
  return kind === "visit" ? PARAMS.internal.visitCost : Math.round(amount);
}

export function organizeProblem(game: GameState, partyId: PartyId, stateId: StateId, _kind: InitiativeKind): string | null {
  const party = must(game.parties, partyId);
  if (!game.states[stateId]) return `unknown state ${stateId}`;
  if (!contestsState(party, stateId)) return `${party.shortName} has no branch in ${stateId}`;
  return null;
}

export function appointProblem(game: GameState, partyId: PartyId, post: OfficialPost | "deputy", politicianId: PoliticianId): string | null {
  const party = must(game.parties, partyId);
  const p = game.politicians[politicianId];
  if (!p || p.partyId !== partyId) return "not a member of the party";
  if ((post === "deputy" ? party.deputyLeaderId : party.officials[post]) === politicianId) return "already holds the post";
  if (!eligibleFor(game, party, post).some((x) => x.id === politicianId)) {
    return post === "deputy" ? "cannot be deputy leader (must work at the party's leadership level, without other party office)" : "holds an office that cannot be combined with a party post";
  }
  return null;
}
