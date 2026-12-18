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
 * - Economy (`calibrateEconomy`): sector mixes from config; consumption and
 *   investment shares national; export shares scaled by how tradable each
 *   state's output is; government purchases from the budgets; imports close
 *   the identity C + I + G + X − M = GDP. Output starts at potential.
 * - Budgets: federal department spending and tax rates from config, with the
 *   residual "other" rate set so revenue matches the configured ratio. Each
 *   state's spending (split by the configured mix) produces its opening deficit.
 * - Services: capacity starts equal to the configured quality, and the
 *   opening funding is each state's calibration point.
 * - Vote intention: see `regionalSupport`.
 * - State assemblies: an opening election with no polling error; governments
 *   are then formed by the same coalition engine used during play.
 * - The federal parliament is seated from the configured result.
 */
import { initialWorld } from "../international/initialize.js";
import { getScenario } from "../../config/index.js";
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup, ScenarioConfig, StateConfig } from "../../config/schema.js";
import { largestRemainder, must, normalize, sortedKeys, sum } from "../../core/math.js";
import { turnToDate } from "../../core/calendar.js";
import {
  FEDERAL,
  SCHEMA_VERSION,
  SECTORS,
  SERVICES,
  type BudgetAccounts,
  type GameState,
  type SectorState,
  type ServiceState,
  type Party,
  type PartyId,
  type State,
  type StateId,
} from "../../model/types.js";
import { indicatorSnapshot, nationalSupport, partiesOf, statesOf } from "../../selectors.js";
import { ideologyDistance } from "../../core/ideology.js";
import { openingExportShare, stateConfigOf, stateInterestRate, targetPolicyRate } from "../economy/update.js";
import { federalAccounts, governmentPurchases, revenueRatio, stateAccounts } from "../economy/fiscal.js";
import { serviceFunding, settledSatisfaction } from "../services/update.js";
import { departmentsFor } from "../../config/powers.js";
import { noNoise, runStateElection } from "../elections/election.js";
import { initialBranches } from "../parties/branches.js";
import { currentPolicyShares } from "../opinion/appeal.js";
import { fillVacancies, initialiseCareers } from "../politicians/careers.js";
import { relationsBase } from "../federal-state/relations.js";
import { seatLegislature } from "../elections/applyResult.js";
import { formGovernmentNow } from "../coalition/formation.js";
import { transferShares } from "../federal-state/transfers.js";
import { buildParty, definitionFromConfig, foundParty, type NewPartyInput } from "../parties/createParty.js";
import { initialInterests } from "../interests/interests.js";
import { creditRating } from "../economy/markets.js";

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
        potentialGdp: gdp,
        unemployment,
        realGrowth: PARAMS.economy.trendGrowth,
        naturalUnemployment: (unemployment * PARAMS.economy.nairu) / c.unemployment,
        // Government and imports are calibrated in calibrateEconomy, once budgets exist.
        demand: { consumption: c.demand.consumption, investment: c.demand.investment, government: 0, exports: 0, imports: 0 },
        sectors: openingSectors(s),
      },
      budget: {
        taxRates: { ...c.stateBudget.taxRates, otherState: 0 },
        spending: {},
        debt: s.initialDebtRatio * gdp,
        accounts: emptyAccounts(),
      },
      services: openingServices(s),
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
      structuralSupport: {},
      policyAnchor: {},
      federalLean: {},
      federalRelations: 0,
    };
  }
  return states;
}

function emptyAccounts(): BudgetAccounts {
  return { revenue: {}, spending: {}, transfers: 0, abroad: 0, interest: 0, deficit: 0 };
}

/** Employment shares follow output shares divided by each sector's output per worker. */
function openingSectors(s: StateConfig): State["economy"]["sectors"] {
  const employment = normalize(Object.fromEntries(SECTORS.map((k) => [k, s.sectors[k] / PARAMS.sectors[k].relativeProductivity])));
  return Object.fromEntries(
    SECTORS.map((k): [string, SectorState] => [k, { share: s.sectors[k], employment: must(employment, k), growth: PARAMS.economy.trendGrowth }]),
  ) as State["economy"]["sectors"];
}

function openingServices(s: StateConfig): State["services"] {
  return Object.fromEntries(
    SERVICES.map((d): [string, ServiceState] => {
      const q = s.services[d];
      // baselineFunding is set by calibrateEconomy once budgets exist.
      return [d, { quality: q, capacity: q, satisfaction: settledSatisfaction(q), expectation: q, baselineFunding: 0, baselineCapacity: q }];
    }),
  ) as State["services"];
}

/**
 * Opening budgets, expenditure shares, accounts and service funding.
 * Order matters: spending → government purchases → imports (closing the
 * identity) → tax bases → calibrated residual tax rates → accounts.
 */
function calibrateEconomy(config: ScenarioConfig, game: GameState): void {
  const c = config.country;
  const fb = game.federal.budget;
  const list = statesOf(game);
  const shares = transferShares(list);
  const rate = stateInterestRate(fb.effectiveInterestRate);
  for (const state of list) {
    const sc = stateConfigOf(config, state.id);
    const gdp = state.economy.gdp;
    const transfer = fb.transferRatio * c.gdp * must(shares, state.id);
    const total = c.stateBudget.revenueRatio + transfer / gdp + sc.initialDeficitRatio - (state.budget.debt * rate) / 100 / gdp;
    for (const d of departmentsFor("state")) state.budget.spending[d] = total * (c.stateBudget.spendingMix[d] ?? 0);
  }
  for (const state of list) {
    const d = state.economy.demand;
    d.exports = openingExportShare(config, state.id);
    d.government = governmentPurchases(game, fb, state.id, state.budget) / state.economy.gdp;
    d.imports = d.consumption + d.investment + d.government + d.exports - 1;
    if (d.imports <= 0) throw new Error(`${state.id}: opening imports would be negative; check the demand configuration`);
  }
  fb.taxRates.otherFederal = c.federalBudget.revenueRatio - revenueRatio(game, FEDERAL);
  if (fb.taxRates.otherFederal < 0) throw new Error("federal tax rates raise more than the configured revenue");
  for (const state of list) {
    state.budget.taxRates.otherState = c.stateBudget.revenueRatio - revenueRatio(game, state.id);
    if (state.budget.taxRates.otherState < 0) throw new Error(`${state.id}: state tax rates raise more than the configured revenue`);
  }
  fb.accounts = federalAccounts(game, game);
  for (const state of list) {
    state.budget.accounts = stateAccounts(game, game, state.id, fb.accounts.transfers * must(shares, state.id), rate);
    for (const d of SERVICES) state.services[d].baselineFunding = serviceFunding(game, state.id, d);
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
    st.structuralSupport = { ...st.support };
    st.federalLean = Object.fromEntries(Object.keys(st.support).sort().map((p) => [p, 0]));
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
      priceLevel: 1,
      worldGrowth: PARAMS.demand.worldTrend,
      marketConfidence: PARAMS.markets.opening,
      creditRating: creditRating(PARAMS.markets.opening),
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
        taxRates: { ...c.federalBudget.taxRates, otherFederal: 0 },
        spending: { ...c.federalBudget.spending },
        transferRatio: c.federalBudget.transferRatio,
        effectiveInterestRate: c.federalBudget.effectiveInterestRate,
        debt: c.debtToGdp * c.gdp,
        accounts: emptyAccounts(),
      },
    },
    states,
    elections: [],
    bills: {},
    motions: {},
    policies: [],
    governmentHistory: [],
    crises: [],
    programmes: [],
    world: initialWorld(config),
    interests: initialInterests(parties),
    formerParties: {},
    mergerOffers: [],
    history: [],
  };
  calibrateEconomy(config, game);
  for (const party of partyList) party.branches = initialBranches(game, config, party, config.parties.find((p) => p.id === party.id)?.members ?? 0);
  // Opening policy shares: the reference every later appeal shift is measured from (needs the branches' priorities).
  for (const st of statesOf(game)) st.policyAnchor = currentPolicyShares(game, config.groups, st.id);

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
  for (const state of statesOf(game)) state.federalRelations = relationsBase(game, state.id);

  game.playerPartyId =
    options.player.kind === "existing" ? options.player.partyId : foundParty(game, options.player.party).id;
  if (!game.parties[game.playerPartyId]) throw new Error(`Unknown party: ${game.playerPartyId}`);
  // Party officials, then careers as they stand at the opening.
  for (const party of partiesOf(game)) fillVacancies(game, party);
  initialiseCareers(game);

  game.history.push({
    turn: 0,
    date: turnToDate(0, game.startYear).label,
    actions: [],
    events: [],
    indicators: indicatorSnapshot(game),
    groupResponses: {},
    partyFinances: {},
  });
  return game;
}
