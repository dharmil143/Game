/**
 * Election engine, shared by federal and state elections.
 *
 * Electoral system (see docs/DECISIONS.md):
 * - State assemblies: one statewide multi-member district, D'Hondt, with the
 *   country's threshold unless the state sets its own (assemblyThreshold).
 * - Federal parliament: each state is a multi-member district. Seats are
 *   apportioned to states by population (largest remainder) at every election;
 *   within a state, seats are allocated by D'Hondt with a 3 % threshold.
 *
 * Votes = current vote intention among contesting parties, shifted by a small
 * election-day error drawn per party from a keyed stream.
 */
import { largestRemainder, must, normalize, shiftShares, sortedKeys, sum } from "../../core/math.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { FEDERAL, type ElectionResult, type GameState, type PartyId, type State } from "../../model/types.js";
import { federalSupportIn, populationWeights, statesOf } from "../../selectors.js";
import { dhondt } from "./apportionment.js";

/** Election-day error for a party, in log-odds. Use `noNoise` for deterministic set-ups. */
export type VoteNoise = (jurisdictionId: string, partyId: PartyId) => number;
export const noNoise: VoteNoise = () => 0;

/** Votes: intention shifted by election-day error and by the quality of each party's candidates (candidates.ts). */
function castVotes(intention: Readonly<Record<PartyId, number>>, jurisdictionId: string, noise: VoteNoise, candidates: Readonly<Record<PartyId, number>>) {
  const deltas: Record<PartyId, number> = {};
  for (const p of sortedKeys(intention)) deltas[p] = noise(jurisdictionId, p) + (candidates[p] ?? 0);
  return shiftShares(intention, deltas);
}

export function runStateElection(
  game: GameState,
  state: State,
  config: ScenarioConfig,
  noise: VoteNoise,
  candidates: Readonly<Record<PartyId, number>> = {},
): ElectionResult {
  const votes = castVotes(state.support, state.id, noise, candidates);
  const threshold = config.states.find((s) => s.id === state.id)?.assemblyThreshold ?? config.country.stateAssemblyThreshold;
  const seats = dhondt(votes, state.assembly.totalSeats, threshold);
  return { id: `${state.id}-${game.turn}`, turn: game.turn, jurisdictionId: state.id, votes, seats, totalSeats: state.assembly.totalSeats };
}

/** Federal seats per state, apportioned by current population. */
export function apportionFederalSeats(game: GameState): Record<string, number> {
  return largestRemainder(populationWeights(game), game.federal.parliament.totalSeats);
}

export function runFederalElection(game: GameState, config: ScenarioConfig, noise: VoteNoise, candidates: Readonly<Record<PartyId, number>> = {}): ElectionResult {
  const districtSeats = apportionFederalSeats(game);
  const weights = populationWeights(game);
  const seats: Record<PartyId, number> = {};
  const votes: Record<PartyId, number> = {};
  const byState: NonNullable<ElectionResult["byState"]> = {};

  for (const state of statesOf(game)) {
    const stateVotes = castVotes(federalSupportIn(game, state), `${FEDERAL}:${state.id}`, noise, candidates);
    const won = dhondt(stateVotes, must(districtSeats, state.id), config.country.federalThreshold);
    for (const p of sortedKeys(won)) seats[p] = (seats[p] ?? 0) + must(won, p);
    for (const p of sortedKeys(stateVotes)) votes[p] = (votes[p] ?? 0) + must(stateVotes, p) * must(weights, state.id);
    byState[state.id] = { votes: normalize(stateVotes), seats: won };
  }
  const totalSeats = sum(Object.values(seats));
  return { id: `${FEDERAL}-${game.turn}`, turn: game.turn, jurisdictionId: FEDERAL, votes: normalize(votes), seats, totalSeats, byState };
}
