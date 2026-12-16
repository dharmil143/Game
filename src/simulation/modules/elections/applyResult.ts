/**
 * After an election: seat the new legislature, make the outgoing government a
 * caretaker and open government formation. The new government is formed by
 * the formation phase in the following quarters.
 */
import { PARAMS } from "../../config/parameters.js";
import { must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type ElectionResult, type GameEvent, type GameState, type PartyId } from "../../model/types.js";
import { legislatureOf } from "../../selectors.js";
import { endGovernment } from "../government/formGovernment.js";

/** Replace the seats of a legislature with an election result. Every party gets an entry. */
export function seatLegislature(game: GameState, result: ElectionResult): void {
  const legislature = legislatureOf(game, result.jurisdictionId);
  const seats: Record<PartyId, number> = {};
  for (const p of sortedKeys(game.parties)) seats[p] = result.seats[p] ?? 0;
  legislature.seats = seats;
}

/** Seat the result, record it, open formation and schedule the next election. */
export function applyElectionResult(game: GameState, result: ElectionResult, turn: number, termQuarters: number): GameEvent[] {
  seatLegislature(game, result);
  game.elections.push(result);
  const j = result.jurisdictionId;
  if (j === FEDERAL) game.federal.nextElectionTurn = turn + termQuarters;
  else must(game.states, j).nextElectionTurn = turn + termQuarters;
  // Shadow cabinets are reappointed after every election.
  for (const p of Object.values(game.parties)) delete p.shadowCabinets[j];
  return [{ kind: "electionHeld", turn, jurisdictionId: j, electionId: result.id }, ...endGovernment(game, j, "election", turn)];
}

/** Honeymoon for a newly formed government. */
export function honeymoon(approval: number): number {
  return Math.min(95, approval + PARAMS.opinion.honeymoon);
}
