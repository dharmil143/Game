/**
 * Turns a coalition outcome into a government with a cabinet.
 *
 * - The head of government is the formateur's leader (federal) or the
 *   formateur's state leader (state).
 * - Remaining portfolios are handed out in order of importance, each to the
 *   coalition party with the highest D'Hondt quotient seats / (posts held + 1).
 *   This approximates Gamson's law (posts proportional to seats).
 * - Within a party, posts go to its unassigned politicians at that level by
 *   standing (competence + charisma).
 */
import { canActOn, FEDERAL_PORTFOLIOS, STATE_PORTFOLIOS } from "../../config/powers.js";
import { must, sortedKeys } from "../../core/math.js";
import {
  FEDERAL,
  type CabinetPost,
  type GameState,
  type Government,
  type JurisdictionId,
  type PartyId,
  type PolicyArea,
  type Politician,
} from "../../model/types.js";
import type { CoalitionOutcome } from "../coalition/formCoalition.js";
import { standing } from "../politicians/generate.js";

function availablePool(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): Politician[] {
  return sortedKeys(game.politicians)
    .map((id) => must(game.politicians, id))
    .filter((p) =>
      p.partyId === partyId &&
      (jurisdictionId === FEDERAL ? p.level === "federal" : p.level === "state" && p.homeStateId === jurisdictionId),
    )
    .sort((a, b) => standing(b) - standing(a) || (a.id < b.id ? -1 : 1));
}

export function headOfGovernment(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): string {
  const party = must(game.parties, partyId, "party");
  return jurisdictionId === FEDERAL ? party.leaderId : must(party.stateLeaderIds, jurisdictionId, "state leader");
}

/** First manifesto priority the government is constitutionally allowed to pursue. */
export function initialPriority(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): PolicyArea | null {
  const level = jurisdictionId === FEDERAL ? "federal" : "state";
  return must(game.parties, partyId).manifesto.priorities.find((a) => canActOn(level, a)) ?? null;
}

export function buildGovernment(
  game: GameState,
  jurisdictionId: JurisdictionId,
  coalition: CoalitionOutcome,
  seats: Readonly<Record<PartyId, number>>,
  turn: number,
): Government {
  const portfolios = jurisdictionId === FEDERAL ? FEDERAL_PORTFOLIOS : STATE_PORTFOLIOS;
  const lead = coalition.formateurId;
  const headId = headOfGovernment(game, lead, jurisdictionId);

  const pools = new Map<PartyId, Politician[]>();
  for (const p of coalition.partyIds) {
    pools.set(p, availablePool(game, p, jurisdictionId).filter((pol) => pol.id !== headId));
  }
  const held = new Map<PartyId, number>(coalition.partyIds.map((p) => [p, p === lead ? 1 : 0]));
  const cabinet: CabinetPost[] = [{ portfolio: portfolios[0], politicianId: headId, partyId: lead }];

  for (const portfolio of portfolios.slice(1)) {
    const candidates = coalition.partyIds.filter((p) => (pools.get(p)?.length ?? 0) > 0);
    const quotient = (p: PartyId) => (seats[p] ?? 0) / ((held.get(p) ?? 0) + 1);
    const winner = candidates.sort((a, b) => quotient(b) - quotient(a) || (a < b ? -1 : 1))[0];
    const politician = winner === undefined ? undefined : pools.get(winner)?.shift();
    if (winner === undefined || !politician) continue;
    held.set(winner, (held.get(winner) ?? 0) + 1);
    cabinet.push({ portfolio, politicianId: politician.id, partyId: winner });
  }

  return {
    jurisdictionId,
    headId,
    leadPartyId: lead,
    partyIds: [...coalition.partyIds],
    kind: coalition.kind,
    cabinet,
    formedTurn: turn,
    priority: initialPriority(game, lead, jurisdictionId),
  };
}
