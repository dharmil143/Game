/**
 * Derived values. Anything that can be computed from stored state is computed
 * here rather than stored, so it can never drift out of sync.
 */
import { must, normalize, sortedKeys, sum } from "./core/math.js";
import { streamFor } from "./core/rng.js";
import { PARAMS } from "./config/parameters.js";
import { canActOn } from "./config/powers.js";
import { getScenario } from "./config/index.js";
import { inequalityIndex } from "./modules/demographics/inequality.js";
import type { DemographicGroup } from "./config/schema.js";
import {
  FEDERAL,
  type Formation,
  type GameState,
  type Government,
  type Ideology,
  type IndicatorSnapshot,
  type JurisdictionId,
  type Legislature,
  type Party,
  type PartyId,
  type PolicyArea,
  SECTORS,
  type DemandShares,
  type SectorId,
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

export function formationOf(game: GameState, jurisdictionId: JurisdictionId): Formation | null {
  return jurisdictionId === FEDERAL ? game.federal.formation : must(game.states, jurisdictionId, "state").formation;
}

/**
 * The government whose defeat on a no-confidence motion opened the current talks, if any.
 * Talks open in the quarter the government falls (government/formGovernment.ts endGovernment),
 * so its end turn is the formation's start turn; tests/gameplay-health.test.ts pins this.
 */
export function defeatedGovernment(game: GameState, jurisdictionId: JurisdictionId) {
  const formation = formationOf(game, jurisdictionId);
  if (!formation) return undefined;
  return game.governmentHistory.find((g) => g.jurisdictionId === jurisdictionId && g.endReason === "noConfidence" && g.endedTurn === formation.startedTurn);
}

export function setFormation(game: GameState, jurisdictionId: JurisdictionId, formation: Formation | null): void {
  if (jurisdictionId === FEDERAL) game.federal.formation = formation;
  else must(game.states, jurisdictionId, "state").formation = formation;
}

export function setGovernment(game: GameState, jurisdictionId: JurisdictionId, government: Government | null): void {
  if (jurisdictionId === FEDERAL) game.federal.government = government;
  else must(game.states, jurisdictionId, "state").government = government;
}

export function approvalOf(game: GameState, jurisdictionId: JurisdictionId): number {
  return jurisdictionId === FEDERAL ? game.federal.approval : must(game.states, jurisdictionId, "state").approval;
}

export function nextElectionOf(game: GameState, jurisdictionId: JurisdictionId): number {
  return jurisdictionId === FEDERAL ? game.federal.nextElectionTurn : must(game.states, jurisdictionId, "state").nextElectionTurn;
}

export function levelOf(jurisdictionId: JurisdictionId): "federal" | "state" {
  return jurisdictionId === FEDERAL ? "federal" : "state";
}

/** States whose people a jurisdiction governs: all of them federally, otherwise just the one. */
export function statesIn(game: GameState, jurisdictionId: JurisdictionId): State[] {
  return jurisdictionId === FEDERAL ? statesOf(game) : [must(game.states, jurisdictionId, "state")];
}

/** Demographic mix of a jurisdiction. */
export function demographicsOf(game: GameState, jurisdictionId: JurisdictionId): Record<string, number> {
  return jurisdictionId === FEDERAL ? nationalDemographics(game) : { ...must(game.states, jurisdictionId).demographics };
}

/** A party's vote intention in a jurisdiction (national for federal, state otherwise). */
export function supportIn(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): number {
  return jurisdictionId === FEDERAL
    ? (nationalSupport(game)[partyId] ?? 0)
    : (must(game.states, jurisdictionId).support[partyId] ?? 0);
}

/** Vote share at the most recent election in a jurisdiction (0 if it has not stood). */
export function lastElectionShare(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): number {
  for (let i = game.elections.length - 1; i >= 0; i--) {
    const e = game.elections[i];
    if (e?.jurisdictionId === jurisdictionId) return e.votes[partyId] ?? 0;
  }
  return 0;
}

/** Population of a jurisdiction. */
export function populationOf(game: GameState, jurisdictionId: JurisdictionId): number {
  return sum(statesIn(game, jurisdictionId).map((s) => s.economy.population));
}

/** GDP of a jurisdiction. */
export function gdpOf(game: GameState, jurisdictionId: JurisdictionId): number {
  return sum(statesIn(game, jurisdictionId).map((s) => s.economy.gdp));
}

/** Seats a set of parties holds in a jurisdiction. */
export function seatsOf(game: GameState, jurisdictionId: JurisdictionId, partyIds: readonly PartyId[]): number {
  const seats = legislatureOf(game, jurisdictionId).seats;
  return sum(partyIds.map((p) => seats[p] ?? 0));
}

/** Seat-weighted ideological centre of a group of parties. */
export function ideologicalCentre(game: GameState, jurisdictionId: JurisdictionId, partyIds: readonly PartyId[]): Ideology {
  const seats = legislatureOf(game, jurisdictionId).seats;
  let total = 0;
  let economic = 0;
  let social = 0;
  for (const p of partyIds) {
    const w = Math.max(seats[p] ?? 0, 1);
    const ideology = must(game.parties, p, "party").ideology;
    total += w;
    economic += w * ideology.economic;
    social += w * ideology.social;
  }
  return total > 0 ? { economic: economic / total, social: social / total } : { economic: 0, social: 0 };
}

/** Mutual relation: the lower of the two parties' attitudes towards each other. */
export function mutualRelation(game: GameState, a: PartyId, b: PartyId): number {
  return Math.min(game.parties[a]?.relations[b] ?? 0, game.parties[b]?.relations[a] ?? 0);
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

/** Last quarter's federal deficit, annualised, as a fraction of GDP. */
export function federalDeficitToGdp(game: GameState): number {
  return (game.federal.budget.accounts.deficit * 4) / nationalGdp(game);
}

// --- Economy: expenditure components and sectors (derived from stored shares) ---

/** GDP components of a state in dollars (annual). C + I + G + X − M = GDP. */
export function demandOf(state: State): DemandShares {
  const d = state.economy.demand;
  const y = state.economy.gdp;
  return { consumption: d.consumption * y, investment: d.investment * y, government: d.government * y, exports: d.exports * y, imports: d.imports * y };
}

/** National GDP components in dollars: the sum over states. */
export function nationalDemand(game: GameState): DemandShares {
  const out: DemandShares = { consumption: 0, investment: 0, government: 0, exports: 0, imports: 0 };
  for (const s of statesOf(game)) {
    const d = demandOf(s);
    out.consumption += d.consumption;
    out.investment += d.investment;
    out.government += d.government;
    out.exports += d.exports;
    out.imports += d.imports;
  }
  return out;
}

/** Output of a sector in a state, $. */
export function sectorGdp(state: State, sector: SectorId): number {
  return state.economy.sectors[sector].share * state.economy.gdp;
}

/** Output of a sector nationally, $. */
export function nationalSectorGdp(game: GameState, sector: SectorId): number {
  return sum(statesOf(game).map((s) => sectorGdp(s, sector)));
}

/** Labour force participation used to turn population into workers. */
export const PARTICIPATION = 0.5;

export function employedOf(state: State): number {
  return state.economy.population * PARTICIPATION * (1 - state.economy.unemployment / 100);
}

/** Output per worker in a sector, $ a year. */
export function sectorProductivity(state: State, sector: SectorId): number {
  return sectorGdp(state, sector) / (state.economy.sectors[sector].employment * employedOf(state));
}

/** Business investment in a sector, $ a year: state investment split by output weighted by capital intensity (output per worker). */
export function sectorInvestment(state: State, sector: SectorId): number {
  const weights = SECTORS.map((k) => state.economy.sectors[k].share * PARAMS.sectors[k].relativeProductivity);
  const k = SECTORS.indexOf(sector);
  return (demandOf(state).investment * (weights[k] ?? 0)) / sum(weights);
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
const FROZEN_SUPPORT = new WeakMap<GameState, Record<PartyId, number>>();
export function nationalSupport(game: GameState): Record<PartyId, number> {
  const frozen = Object.isFrozen(game) && Object.isFrozen(game.states);
  const cached = frozen ? FROZEN_SUPPORT.get(game) : undefined;
  if (cached) return { ...cached };
  const out = computeNationalSupport(game);
  if (frozen) FROZEN_SUPPORT.set(game, Object.freeze({ ...out }));
  return out;
}

function computeNationalSupport(game: GameState): Record<PartyId, number> {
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

/**
 * Federal vote intention in a state: state support of parties that contest
 * federal elections, shifted by the state's federal lean and renormalised.
 * Federal and state intention move together but are not identical.
 */
export function federalSupportIn(game: GameState, state: State): Record<PartyId, number> {
  const raw: Record<PartyId, number> = {};
  for (const p of sortedKeys(state.support)) {
    if (must(game.parties, p, "party").contestsFederalElections) raw[p] = must(state.support, p) * Math.exp(state.federalLean[p] ?? 0);
  }
  return normalize(raw);
}

/**
 * How much a jurisdiction's politics weighs on a party's national standing
 * (credibility): 1 federally, the state's population share in a state, so all
 * the states together count about as much as federal politics.
 */
export function nationalWeight(game: GameState, jurisdictionId: JurisdictionId): number {
  return jurisdictionId === FEDERAL ? 1 : must(populationWeights(game), jurisdictionId);
}

/** Members of a party's branch in a state. */
export function branchMembers(game: GameState, partyId: PartyId, stateId: string): number {
  return must(game.parties, partyId, "party").branches[stateId]?.members ?? 0;
}

/** A party's national membership: the sum of its branches. */
export function membersOf(party: Party): number {
  return sum(Object.values(party.branches).map((b) => b.members));
}

/** What a party campaigns and governs on in a jurisdiction: its national manifesto federally, its branch's state manifesto in a state. */
export function prioritiesIn(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): PolicyArea[] {
  const party = must(game.parties, partyId, "party");
  if (jurisdictionId === FEDERAL) return party.manifesto.priorities;
  return party.branches[jurisdictionId]?.priorities ?? party.manifesto.priorities.filter((a) => canActOn("state", a));
}

/** Turn of the last election held in a jurisdiction (0 before any). */
function lastElectionTurn(game: GameState, jurisdictionId: JurisdictionId): number {
  for (let i = game.elections.length - 1; i >= 0; i--) if (game.elections[i]!.jurisdictionId === jurisdictionId) return game.elections[i]!.turn;
  return 0;
}

export interface PublishedPoll {
  pollsterId: string;
  name: string;
  shares: Record<PartyId, number>;
}

/**
 * This quarter's published polls (derived, never stored). Each firm reports
 *   poll_p ∝ v_p × exp(house_{firm,p} + industry_p + ε),  ε ~ N(0, firm sd)
 * where v is true vote intention (federal: national), house_{firm,p} ~ N(0, pollHouseSd) is fixed for the
 * game and centred across firms (a firm leans relative to its rivals), and
 * industry_p = sqrt(min(1, quarters since the last election / pollMissQuarters)) × N(0, pollIndustrySd)
 * is shared by every firm: zero when pollsters recalibrate on a result, growing over the term, and the miss
 * that averaging cannot remove.
 */
export function pollsOf(game: GameState, jurisdictionId: JurisdictionId): PublishedPoll[] {
  const intention = jurisdictionId === FEDERAL ? nationalSupport(game) : must(game.states, jurisdictionId).support;
  const factors = pollFactors(game, jurisdictionId, sortedKeys(intention));
  return getScenario(game.scenarioId).pollsters.map((firm, i) => {
    const out: Record<PartyId, number> = {};
    for (const p of sortedKeys(intention)) {
      const v = must(intention, p);
      if (v > 0) out[p] = v * (factors[i]![p] ?? 1);
    }
    return { pollsterId: firm.id, name: firm.name, shares: normalize(out) };
  });
}

/**
 * exp(house + industry + ε) for each firm and party. A pure function of (seed, turn, electoral cycle,
 * jurisdiction, parties), memoised because coalition talks read polls many times a quarter.
 */
const POLL_FACTORS = new Map<string, Array<Record<PartyId, number>>>();
function pollFactors(game: GameState, jurisdictionId: JurisdictionId, parties: readonly PartyId[]): Array<Record<PartyId, number>> {
  const cycle = lastElectionTurn(game, jurisdictionId);
  const key = `${game.seed}|${game.scenarioId}|${game.turn}|${cycle}|${jurisdictionId}|${parties.join(",")}`;
  const hit = POLL_FACTORS.get(key);
  if (hit) return hit;
  // Pollsters recalibrate on each result: the shared miss is zero at an election and grows over the term.
  const grown = Math.sqrt(Math.min(1, (game.turn - cycle) / PARAMS.states.pollMissQuarters));
  const industry = Object.fromEntries(parties.map((p) => [p, grown * streamFor(game.seed, cycle, "poll-industry", jurisdictionId, p).normal(0, PARAMS.states.pollIndustrySd)]));
  // House effects are leanings relative to the other firms: centred across firms for each party.
  const firms = getScenario(game.scenarioId).pollsters;
  const raw = firms.map((firm) => Object.fromEntries(parties.map((p) => [p, streamFor(game.seed, 0, "poll-house", firm.id, p).normal(0, PARAMS.states.pollHouseSd)])));
  const mean = Object.fromEntries(parties.map((p) => [p, sum(raw.map((r) => r[p] ?? 0)) / raw.length]));
  const factors = firms.map((firm, i) =>
    Object.fromEntries(parties.map((p) => [p, Math.exp(
      (raw[i]![p] ?? 0) - (mean[p] ?? 0) +
      (industry[p] ?? 0) +
      streamFor(game.seed, game.turn, "poll", firm.id, jurisdictionId, p).normal(0, firm.sd))])));
  if (POLL_FACTORS.size > 512) POLL_FACTORS.clear();
  POLL_FACTORS.set(key, factors);
  return factors;
}

/**
 * The poll average (geometric mean of this quarter's polls, renormalised). This, not true vote intention, is
 * what parties act on: coalition leverage, no-confidence stances, toppling, partners' mood, leadership
 * pressure. The CLI shows the same figures.
 */
export function pollAverage(game: GameState, jurisdictionId: JurisdictionId): Record<PartyId, number> {
  // A frozen snapshot (ctx.prev, which every NPC decides from) cannot change, so its averages are kept.
  const frozen = Object.isFrozen(game) && Object.isFrozen(game.states);
  const cached = frozen ? FROZEN_POLLS.get(game)?.get(jurisdictionId) : undefined;
  if (cached) return cached;
  const polls = pollsOf(game, jurisdictionId);
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(polls[0]?.shares ?? {})) out[p] = Math.exp(sum(polls.map((x) => Math.log(x.shares[p] ?? 1e-9))) / polls.length);
  const average = normalize(out);
  if (frozen) {
    let byJ = FROZEN_POLLS.get(game);
    if (!byJ) FROZEN_POLLS.set(game, (byJ = new Map()));
    byJ.set(jurisdictionId, Object.freeze(average));
  }
  return average;
}
const FROZEN_POLLS = new WeakMap<GameState, Map<JurisdictionId, Record<PartyId, number>>>();

/** A party's poll average in a jurisdiction (0 where it does not stand). */
export function pollIn(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): number {
  return pollAverage(game, jurisdictionId)[partyId] ?? 0;
}

/** Every jurisdiction's next election, soonest first. */
export function electionCalendar(game: GameState): Array<{ jurisdictionId: JurisdictionId; turn: number }> {
  return jurisdictionIds(game)
    .map((j) => ({ jurisdictionId: j, turn: nextElectionOf(game, j) }))
    .sort((a, b) => a.turn - b.turn || (a.jurisdictionId < b.jurisdictionId ? -1 : 1));
}

/** The two most recent elections in a jurisdiction (latest first). */
export function lastTwoElections(game: GameState, jurisdictionId: JurisdictionId) {
  const list = game.elections.filter((e) => e.jurisdictionId === jurisdictionId);
  return { latest: list[list.length - 1], previous: list[list.length - 2] };
}

/** State elections within `window` quarters before `turn` in which a party's vote fell by at least setbackSwing points. */
export function stateSetbacks(game: GameState, partyId: PartyId, turn = game.turn, window = PARAMS.states.setbackWindow): number {
  let n = 0;
  for (const s of statesOf(game)) {
    const list = game.elections.filter((e) => e.jurisdictionId === s.id);
    for (let i = 1; i < list.length; i++) {
      const e = list[i]!;
      if (e.turn > turn || turn - e.turn >= window || e.turn === 0) continue;
      const swing = ((e.votes[partyId] ?? 0) - (list[i - 1]!.votes[partyId] ?? 0)) * 100;
      if (swing <= -PARAMS.states.setbackSwing) n++;
    }
  }
  return n;
}

/** Jurisdictions where a party governs (leads or is a partner), opposes (seats, outside government) or supports. */
export function positionsOf(game: GameState, partyId: PartyId): Record<JurisdictionId, PartyStatus> {
  const out: Record<JurisdictionId, PartyStatus> = {};
  for (const j of jurisdictionIds(game)) out[j] = partyStatus(game, partyId, j);
  return out;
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
  | "supportParty"
  | "officialOpposition"
  | "opposition"
  | "unrepresented";

/** Largest party in the legislature that neither governs nor supports the government (ties by id). */
export function officialOpposition(legislature: Legislature, government: Government | null): PartyId | null {
  const inGov = new Set([...(government?.partyIds ?? []), ...(government?.supportPartyIds ?? [])]);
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
  if (gov?.supportPartyIds.includes(partyId)) return "supportParty";
  const leg = legislatureOf(game, jurisdictionId);
  if ((leg.seats[partyId] ?? 0) === 0) return "unrepresented";
  return officialOpposition(leg, gov) === partyId ? "officialOpposition" : "opposition";
}

export function totalSeatsHeld(game: GameState, partyId: PartyId): number {
  return sum(jurisdictionIds(game).map((j) => legislatureOf(game, j).seats[partyId] ?? 0));
}

/** Whether a party fields candidates in a given state's elections. */
/**
 * Whether a party contests a state: it has a branch there. Reach is not fixed by a party's type: a regional party
 * that opens branches elsewhere (parties/expansion.ts) contests those states too.
 */
export function contestsState(party: Party, stateId: string): boolean {
  return party.branches[stateId] !== undefined;
}

/** Where a party starts out when the world is created or the party founded: every state if national, its home state if regional. */
export function foundingState(party: Pick<Party, "scope" | "homeStateId">, stateId: string): boolean {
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
    deficitToGdp: federalDeficitToGdp(game),
    primaryDeficitToGdp: ((game.federal.budget.accounts.deficit - game.federal.budget.accounts.interest) * 4) / nationalGdp(game),
    marketConfidence: game.economy.marketConfidence,
    inequality: inequalityIndex(game, getScenario(game.scenarioId)),
    policyRate: game.economy.policyRate,
    federalApproval: game.federal.approval,
    nationalSupport: nationalSupport(game),
  };
}
