/**
 * World initialisation: static configuration → generated initial data → a
 * complete, internally consistent GameState at turn 0.
 *
 * Calibration rules (national figures are the source of truth):
 * - Population: national total split across states by `populationWeight`,
 *   using largest remainder so the integers sum exactly.
 * - GDP: national GDP split in proportion to population × productivityIndex.
 * - Unemployment: unemploymentIndex scaled so the population-weighted mean
 *   equals the national rate. Each state's natural rate is its opening rate
 *   scaled by NAIRU / national rate.
 * - Vote intention: see `regionalSupport`.
 * - State assemblies: an opening election with no polling error; governments
 *   are then formed by the same coalition engine used during play.
 * - The federal parliament is seated from the configured result.
 */
import { getScenario } from "../../config/index.js";
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup, ScenarioConfig, StateConfig } from "../../config/schema.js";
import { largestRemainder, must, normalize, sortedKeys, sum } from "../../core/math.js";
import { turnToDate } from "../../core/calendar.js";
import {
  FEDERAL,
  SCHEMA_VERSION,
  type GameState,
  type Party,
  type PartyId,
  type State,
  type StateId,
} from "../../model/types.js";
import { indicatorSnapshot, nationalSupport, statesOf } from "../../selectors.js";
import { ideologyDistance } from "../coalition/formCoalition.js";
import { calibrateStateSpendingRatio, stateInterestRate, targetPolicyRate } from "../economy/update.js";
import { noNoise, runStateElection } from "../elections/election.js";
import { seatLegislature } from "../elections/applyResult.js";
import { formGovernmentNow } from "../coalition/formation.js";
import { transferShares } from "../federal-state/transfers.js";
import { buildParty, definitionFromConfig, foundParty, type NewPartyInput } from "../parties/createParty.js";

export type PlayerChoice = { kind: "existing"; partyId: PartyId } | { kind: "new"; party: NewPartyInput };

export interface InitOptions {
  scenarioId?: string;
  seed: string;
  player: PlayerChoice;
}

/** How strongly demographic affinity shifts a party's support between states. */
const REGIONAL_AFFINITY_STRENGTH = 5;
const RAKING_ITERATIONS = 50;

function majorityOf(seats: number): number {
  return Math.floor(seats / 2) + 1;
}

function emptySeats(parties: readonly Party[]): Record<PartyId, number> {
  return Object.fromEntries(parties.map((p) => [p.id, 0]));
}

function buildStates(config: ScenarioConfig, parties: readonly Party[]): Record<StateId, State> {
  const c = config.country;
  const popWeights: Record<string, number> = {};
  const gdpWeights: Record<string, number> = {};
  const unempWeights: Record<string, number> = {};
  for (const s of config.states) popWeights[s.id] = s.populationWeight;
  const population = largestRemainder(popWeights, c.population);
  for (const s of config.states) {
    gdpWeights[s.id] = must(population, s.id) * s.productivityIndex;
    unempWeights[s.id] = must(population, s.id) * s.unemploymentIndex;
  }
  const gdpShares = normalize(gdpWeights);
  const unemploymentScale = (c.unemployment * c.population) / sum(Object.values(unempWeights));

  const states: Record<StateId, State> = {};
  for (const s of config.states) {
    const gdp = c.gdp * must(gdpShares, s.id);
    const unemployment = s.unemploymentIndex * unemploymentScale;
    states[s.id] = {
      id: s.id,
      name: s.name,
      capital: s.capital,
      demographics: { ...s.demographics },
      economy: {
        population: must(population, s.id),
        gdp,
        unemployment,
        realGrowth: PARAMS.economy.trendGrowth,
        naturalUnemployment: (unemployment * PARAMS.economy.nairu) / c.unemployment,
      },
      budget: {
        revenueRatio: c.stateRevenueRatio,
        spendingRatio: 0, // calibrated below, once transfers are known
        baselineSpendingRatio: 0,
        debt: s.initialDebtRatio * gdp,
        lastTransfer: 0,
        lastDeficit: 0,
      },
      indicators: { ...s.indicators },
      approval: s.approval,
      assembly: {
        jurisdictionId: s.id,
        name: `${s.name} State Assembly`,
        totalSeats: s.assemblySeats,
        majority: majorityOf(s.assemblySeats),
        seats: emptySeats(parties),
      },
      government: null,
      formation: null,
      nextElectionTurn: s.nextElectionTurn,
      support: {},
      baselineSupport: {},
    };
  }
  return states;
}

function stateConfig(config: ScenarioConfig, id: StateId): StateConfig {
  const c = config.states.find((s) => s.id === id);
  if (!c) throw new Error(`No configuration for state ${id}`);
  return c;
}

function calibrateStateBudgets(config: ScenarioConfig, states: Record<StateId, State>): void {
  const list = sortedKeys(states).map((id) => must(states, id));
  const shares = transferShares(list);
  const fb = config.country.federalBudget;
  const rate = stateInterestRate(fb.effectiveInterestRate);
  for (const state of list) {
    const sc = stateConfig(config, state.id);
    const annualTransfer = fb.transferRatio * config.country.gdp * must(shares, state.id);
    const ratio = calibrateStateSpendingRatio(state, annualTransfer, sc.initialDeficitRatio, rate);
    state.budget.spendingRatio = ratio;
    state.budget.baselineSpendingRatio = ratio;
    state.budget.lastTransfer = annualTransfer / 4;
  }
}

/** Mean closeness (negative ideological distance) of a population to a party. */
function affinity(demographics: Readonly<Record<string, number>>, groups: readonly DemographicGroup[], party: Party): number {
  return sum(groups.map((g) => (demographics[g.id] ?? 0) * -ideologyDistance(g.ideology, party.ideology)));
}

/**
 * Regional vote intention.
 * 1. National parties: support_s,p ∝ nationalTarget_p × exp(k × affinity_s,p),
 *    where affinity is how close the state's demographic groups sit to the party.
 * 2. Raking: alternately normalise each state to 1 and rescale each party so its
 *    population-weighted national share hits its configured target.
 * 3. Regional parties take their configured share in their home state, the
 *    others being scaled down proportionally.
 */
function regionalSupport(config: ScenarioConfig, parties: readonly Party[], states: Record<StateId, State>): void {
  const national = parties.filter((p) => p.scope === "national");
  const targets = Object.fromEntries(config.parties.map((p) => [p.id, p.initialNationalSupport]));
  const homeShares = Object.fromEntries(config.parties.map((p) => [p.id, p.initialHomeStateSupport]));
  const popTotal = sum(Object.values(states).map((s) => s.economy.population));
  const stateIds = sortedKeys(states);

  const factor: Record<StateId, Record<PartyId, number>> = {};
  for (const id of stateIds) {
    const st = must(states, id);
    factor[id] = Object.fromEntries(
      national.map((p) => [p.id, must(targets, p.id) * Math.exp(REGIONAL_AFFINITY_STRENGTH * affinity(st.demographics, config.groups, p))]),
    );
  }

  let shares: Record<StateId, Record<PartyId, number>> = {};
  for (let iter = 0; iter < RAKING_ITERATIONS; iter++) {
    shares = Object.fromEntries(stateIds.map((id) => [id, normalize(must(factor, id))]));
    for (const p of national) {
      const achieved = sum(stateIds.map((id) => must(must(shares, id), p.id) * must(states, id).economy.population)) / popTotal;
      for (const id of stateIds) must(factor, id)[p.id] = must(must(factor, id), p.id) * (must(targets, p.id) / achieved);
    }
  }

  for (const id of stateIds) {
    const st = must(states, id);
    let s = { ...must(shares, id) };
    for (const p of parties.filter((x) => x.scope === "regional" && x.homeStateId === id)) {
      const homeShare = must(homeShares, p.id);
      s = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v * (1 - homeShare)]));
      s[p.id] = homeShare;
    }
    st.support = normalize(s);
    st.baselineSupport = { ...st.support };
  }
}

function applyRelations(config: ScenarioConfig, parties: Record<PartyId, Party>): void {
  const ids = sortedKeys(parties);
  for (const a of ids) for (const b of ids) if (a !== b) must(parties, a).relations[b] = 0;
  for (const r of config.relations) {
    must(parties, r.a).relations[r.b] = r.value;
    must(parties, r.b).relations[r.a] = r.value;
  }
}

export function initializeWorld(options: InitOptions): GameState {
  const scenarioId = options.scenarioId ?? "veridia";
  const config = getScenario(scenarioId);
  const c = config.country;
  const stateIds = config.states.map((s) => s.id).sort();

  const parties: Record<PartyId, Party> = {};
  const politicians: GameState["politicians"] = {};
  for (const pc of config.parties) {
    const built = buildParty(options.seed, definitionFromConfig(pc), stateIds);
    parties[pc.id] = built.party;
    for (const pol of built.politicians) politicians[pol.id] = pol;
  }
  applyRelations(config, parties);
  const partyList = sortedKeys(parties).map((id) => must(parties, id));

  const states = buildStates(config, partyList);
  calibrateStateBudgets(config, states);
  regionalSupport(config, partyList, states);

  const federalSeats = emptySeats(partyList);
  for (const pc of config.parties) federalSeats[pc.id] = pc.initialFederalSeats;

  const game: GameState = {
    schemaVersion: SCHEMA_VERSION,
    scenarioId,
    seed: options.seed,
    turn: 0,
    startYear: c.startYear,
    playerPartyId: "",
    parties,
    politicians,
    economy: {
      inflation: c.inflation,
      policyRate: targetPolicyRate(c.inflation, c.unemployment),
      realGrowth: PARAMS.economy.trendGrowth,
    },
    federal: {
      parliament: {
        jurisdictionId: FEDERAL,
        name: "Federal Parliament",
        totalSeats: c.parliamentSeats,
        majority: majorityOf(c.parliamentSeats),
        seats: federalSeats,
      },
      government: null,
      formation: null,
      approval: c.federalApproval,
      nextElectionTurn: c.nextFederalElectionTurn,
      budget: {
        ...c.federalBudget,
        debt: c.debtToGdp * c.gdp,
        lastDeficit: 0,
      },
    },
    states,
    elections: [],
    bills: {},
    motions: {},
    policies: [],
    governmentHistory: [],
    history: [],
  };

  // The opening federal result is the configured seat table; record it as an election so
  // parties' "last election share" is defined. State assemblies come from an opening election.
  game.elections.push({
    id: `${FEDERAL}-0`, turn: 0, jurisdictionId: FEDERAL,
    votes: nationalSupport(game), seats: { ...federalSeats }, totalSeats: c.parliamentSeats,
  });
  for (const state of statesOf(game)) {
    const opening = runStateElection(game, state, config, noNoise);
    seatLegislature(game, opening);
    game.elections.push(opening);
  }
  // Opening governments predate the player, so every party negotiates by NPC rules.
  formGovernmentNow(game, FEDERAL, 0);
  for (const state of statesOf(game)) formGovernmentNow(game, state.id, 0);

  game.playerPartyId =
    options.player.kind === "existing" ? options.player.partyId : foundParty(game, options.player.party).id;
  if (!game.parties[game.playerPartyId]) throw new Error(`Unknown party: ${game.playerPartyId}`);

  game.history.push({
    turn: 0,
    date: turnToDate(0, game.startYear).label,
    actions: [],
    events: [],
    indicators: indicatorSnapshot(game),
  });
  return game;
}
