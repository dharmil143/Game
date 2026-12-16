/**
 * After an election: seat the new legislature, form a coalition, and install
 * the new government. Used both at world creation and by the turn processor.
 */
import { PARAMS } from "../../config/parameters.js";
import { must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type ElectionResult, type GameEvent, type GameState, type JurisdictionId, type PartyId } from "../../model/types.js";
import { legislatureOf } from "../../selectors.js";
import { formCoalition, type CoalitionCandidate } from "../coalition/formCoalition.js";
import { buildGovernment } from "../government/formGovernment.js";

function coalitionCandidates(game: GameState): Record<PartyId, CoalitionCandidate> {
  const out: Record<PartyId, CoalitionCandidate> = {};
  for (const id of sortedKeys(game.parties)) {
    const p = must(game.parties, id);
    out[id] = { ideology: p.ideology, relations: p.relations };
  }
  return out;
}

/** Form a government from the current legislature of a jurisdiction. Mutates `game`. */
export function formGovernmentIn(game: GameState, jurisdictionId: JurisdictionId, turn: number): GameEvent {
  const legislature = legislatureOf(game, jurisdictionId);
  const coalition = formCoalition(legislature.seats, legislature.majority, coalitionCandidates(game));
  const government = buildGovernment(game, jurisdictionId, coalition, legislature.seats, turn);
  if (jurisdictionId === FEDERAL) game.federal.government = government;
  else must(game.states, jurisdictionId).government = government;
  return {
    kind: "governmentFormed",
    turn,
    jurisdictionId,
    leadPartyId: government.leadPartyId,
    partyIds: government.partyIds,
    governmentKind: government.kind,
  };
}

/** Replace the seats of a legislature with an election result. Every party gets an entry. */
export function seatLegislature(game: GameState, result: ElectionResult): void {
  const legislature = legislatureOf(game, result.jurisdictionId);
  const seats: Record<PartyId, number> = {};
  for (const p of sortedKeys(game.parties)) seats[p] = result.seats[p] ?? 0;
  legislature.seats = seats;
}

/**
 * Seat the result, record it, form a government, schedule the next election
 * and give the new government its honeymoon. Returns the events produced.
 */
export function applyElectionResult(game: GameState, result: ElectionResult, turn: number, termQuarters: number): GameEvent[] {
  seatLegislature(game, result);
  game.elections.push(result);
  const formed = formGovernmentIn(game, result.jurisdictionId, turn);
  const honeymoon = (approval: number) => Math.min(95, approval + PARAMS.opinion.honeymoon);
  if (result.jurisdictionId === FEDERAL) {
    game.federal.nextElectionTurn = turn + termQuarters;
    game.federal.approval = honeymoon(game.federal.approval);
  } else {
    const state = must(game.states, result.jurisdictionId);
    state.nextElectionTurn = turn + termQuarters;
    state.approval = honeymoon(state.approval);
  }
  return [{ kind: "electionHeld", turn, jurisdictionId: result.jurisdictionId, electionId: result.id }, formed];
}
