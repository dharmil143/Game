/**
 * Derived values. Anything that can be computed from stored state is computed
 * here rather than stored, so it can never drift out of sync.
 */
import { must, normalize, sortedKeys, sum } from "./core/math.js";
import type { DemographicGroup } from "./config/schema.js";
import {
  FEDERAL,
  type GameState,
  type Government,
  type IndicatorSnapshot,
  type JurisdictionId,
  type Legislature,
  type Party,
  type PartyId,
  type PolicyArea,
  type State,
} from "./model/types.js";

export function statesOf(game: GameState): State[] {
  return sortedKeys(game.states).map((id) => must(game.states, id, "state"));
}

export function partiesOf(game: GameState): Party[] {
  return sortedKeys(game.parties).map((id) => must(game.parties, id, "party"));
}

/** "federal" followed by every state id, in canonical order. */
export function jurisdictionIds(game: GameState): JurisdictionId[] {
  return [FEDERAL, ...sortedKeys(game.states)];
}

export function legislatureOf(game: GameState, jurisdictionId: JurisdictionId): Legislature {
  return jurisdictionId === FEDERAL
    ? game.federal.parliament
    : must(game.states, jurisdictionId, "state").assembly;
}

export function governmentOf(game: GameState, jurisdictionId: JurisdictionId): Government | null {
  return jurisdictionId === FEDERAL
    ? game.federal.government
    : must(game.states, jurisdictionId, "state").government;
}

// --- National aggregates ----------------------------------------------------

export function nationalPopulation(game: GameState): number {
  return sum(statesOf(game).map((s) => s.economy.population));
}

export function nationalGdp(game: GameState): number {
  return sum(statesOf(game).map((s) => s.economy.gdp));
}

export function gdpPerCapita(game: GameState): number {
  return nationalGdp(game) / nationalPopulation(game);
}

/** Population-weighted (labour force assumed proportional to population). */
export function nationalUnemployment(game: GameState): number {
  const pop = nationalPopulation(game);
  return sum(statesOf(game).map((s) => s.economy.unemployment * s.economy.population)) / pop;
}

export function federalDebtToGdp(game: GameState): number {
  return game.federal.budget.debt / nationalGdp(game);
}

/** Population shares of each state. */
export function populationWeights(game: GameState): Record<string, number> {
  const w: Record<string, number> = {};
  for (const s of statesOf(game)) w[s.id] = s.economy.population;
  return normalize(w);
}

/** GDP shares of each state. */
export function gdpWeights(game: GameState): Record<string, number> {
  const w: Record<string, number> = {};
  for (const s of statesOf(game)) w[s.id] = s.economy.gdp;
  return normalize(w);
}

/** National demographic composition, weighted by state population. */
export function nationalDemographics(game: GameState): Record<string, number> {
  const weights = populationWeights(game);
  const out: Record<string, number> = {};
  for (const s of statesOf(game)) {
    for (const g of sortedKeys(s.demographics)) {
      out[g] = (out[g] ?? 0) + must(weights, s.id) * must(s.demographics, g);
    }
  }
  return out;
}

/**
 * National vote intention for federal elections: state support of parties that
 * contest federal elections, renormalised per state, then weighted by population.
 */
export function nationalSupport(game: GameState): Record<PartyId, number> {
  const weights = populationWeights(game);
  const out: Record<PartyId, number> = {};
  for (const s of statesOf(game)) {
    const federalShares = federalSupportIn(game, s);
    for (const p of sortedKeys(federalShares)) {
      out[p] = (out[p] ?? 0) + must(weights, s.id) * must(federalShares, p);
    }
  }
  return out;
}

/** A state's vote intention restricted to parties contesting federal elections. */
export function federalSupportIn(game: GameState, state: State): Record<PartyId, number> {
  const raw: Record<PartyId, number> = {};
  for (const p of sortedKeys(state.support)) {
    if (must(game.parties, p, "party").contestsFederalElections) raw[p] = must(state.support, p);
  }
  return normalize(raw);
}

/** How much the population of a region cares about a policy area (0..1). */
export function areaSalience(
  demographics: Readonly<Record<string, number>>,
  groups: readonly DemographicGroup[],
  area: PolicyArea,
): number {
  let salience = 0;
  for (const g of groups) {
    const weights = Object.values(g.priorities);
    const total = sum(weights.filter((w): w is number => w !== undefined));
    const share = demographics[g.id] ?? 0;
    if (total > 0) salience += share * ((g.priorities[area] ?? 0) / total);
  }
  return salience;
}

/** Average economic sensitivity of a population (1 = national average group). */
export function economicSensitivity(
  demographics: Readonly<Record<string, number>>,
  groups: readonly DemographicGroup[],
): number {
  return sum(groups.map((g) => (demographics[g.id] ?? 0) * g.economicSensitivity));
}

// --- Party status -----------------------------------------------------------

export type PartyStatus =
  | "governing"
  | "coalitionPartner"
  | "officialOpposition"
  | "opposition"
  | "unrepresented";

/** Largest party in the legislature that is not in government (ties by id). */
export function officialOpposition(legislature: Legislature, government: Government | null): PartyId | null {
  const inGov = new Set(government?.partyIds ?? []);
  const candidates = sortedKeys(legislature.seats)
    .filter((p) => !inGov.has(p) && must(legislature.seats, p) > 0)
    .sort((a, b) => must(legislature.seats, b) - must(legislature.seats, a));
  return candidates[0] ?? null;
}

/** A party's role in one jurisdiction. Statuses at different levels are independent. */
export function partyStatus(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): PartyStatus {
  const gov = governmentOf(game, jurisdictionId);
  if (gov?.leadPartyId === partyId) return "governing";
  if (gov?.partyIds.includes(partyId)) return "coalitionPartner";
  const leg = legislatureOf(game, jurisdictionId);
  if ((leg.seats[partyId] ?? 0) === 0) return "unrepresented";
  return officialOpposition(leg, gov) === partyId ? "officialOpposition" : "opposition";
}

export function totalSeatsHeld(game: GameState, partyId: PartyId): number {
  return sum(jurisdictionIds(game).map((j) => legislatureOf(game, j).seats[partyId] ?? 0));
}

/** Whether a party fields candidates in a given state's elections. */
export function contestsState(party: Party, stateId: string): boolean {
  return party.scope === "national" || party.homeStateId === stateId;
}

/** Headline indicators recorded in the history every turn. */
export function indicatorSnapshot(game: GameState): IndicatorSnapshot {
  return {
    population: nationalPopulation(game),
    gdp: nationalGdp(game),
    gdpPerCapita: gdpPerCapita(game),
    realGrowth: game.economy.realGrowth,
    unemployment: nationalUnemployment(game),
    inflation: game.economy.inflation,
    debtToGdp: federalDebtToGdp(game),
    federalApproval: game.federal.approval,
    nationalSupport: nationalSupport(game),
  };
}
