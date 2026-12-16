/**
 * Derived views of the world (Milestone 7). Nothing here is stored.
 *
 * Every country, Veridia included, is described by the same `CountryProfile`,
 * so diplomatic and NPC rules never treat Veridia differently. Veridia's
 * profile comes from its own state: its foreign-policy outlook is that of the
 * party leading the federal government,
 *   openness    = clamp(0.3 + 0.5·economic − 0.4·max(0, social), −1, 1)
 *   hawkishness = clamp(0.4 + 0.4·social, 0, 1)
 * its stability follows federal approval and its military strength its
 * defence spending against the opening level.
 *
 * Relationship dimensions (derived):
 *   strategic alignment  = clamp(1 − ideology distance of the ruling groups, −1, 1)
 *                          ± regime affinity (both democratic, or both not)
 *   economic cooperation = 0..1 from trade intensity and agreements
 *   disagreement         = ideology distance (0..2.8)
 * Veridia's bilateral trade: exports to c = national exports × exportWeight_c
 * (and the same for imports), so bilateral flows always add up to the
 * national totals in GDP and are never counted twice.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ForeignCountryConfig, ScenarioConfig } from "../../config/schema.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import {
  FEDERAL,
  VERIDIA,
  type AgreementKind,
  type BilateralRelation,
  type CountryId,
  type GameState,
  type GovernmentType,
  type Ideology,
  type InternationalAgreement,
  type StrategicInterest,
} from "../../model/types.js";
import { approvalOf, governmentOf, ideologicalCentre, nationalGdp, statesOf } from "../../selectors.js";

const W = PARAMS.world;

export const pairKey = (a: CountryId, b: CountryId): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function relationOf(game: GameState, a: CountryId, b: CountryId): BilateralRelation {
  return game.world.relations[pairKey(a, b)] ?? { relations: 0, trust: 50 };
}

/** Foreign countries, sorted. */
export function foreignIds(game: GameState): CountryId[] {
  return sortedKeys(game.world.countries);
}

/** Every country, Veridia included, sorted. */
export function allCountryIds(game: GameState): CountryId[] {
  return [...foreignIds(game), VERIDIA].sort();
}

export function countryConfig(config: ScenarioConfig, id: CountryId): ForeignCountryConfig {
  const c = config.world.countries.find((x) => x.id === id);
  if (!c) throw new Error(`No configuration for country ${id}`);
  return c;
}

export function countryName(config: ScenarioConfig, id: CountryId): string {
  return id === VERIDIA ? "Veridia" : countryConfig(config, id).name;
}

export const isDemocratic = (t: GovernmentType) => t === "parliamentaryDemocracy" || t === "presidentialRepublic" || t === "constitutionalMonarchy";

export interface CountryProfile {
  id: CountryId;
  gdp: number;
  population: number;
  democratic: boolean;
  ideology: Ideology;
  openness: number;
  hawkishness: number;
  military: number;
  stability: number;
  region: string;
  neighbour: boolean;
  energyBalance: number;
  interests: readonly StrategicInterest[];
}

/** The ideology of Veridia's federal government (its coalition's centre), or of the opening government's lead party. */
function veridiaIdeology(game: GameState): Ideology {
  const gov = governmentOf(game, FEDERAL);
  if (gov) return ideologicalCentre(game, FEDERAL, gov.partyIds);
  return { economic: 0, social: 0 };
}

const profiles = new WeakMap<GameState, Map<CountryId, CountryProfile>>();

/** A country's profile. Cached per snapshot: call it on frozen snapshots (`ctx.prev`), not on `ctx.next` mid-turn. */
export function profileOf(game: GameState, config: ScenarioConfig, id: CountryId): CountryProfile {
  let cache = profiles.get(game);
  if (!cache) profiles.set(game, (cache = new Map()));
  const hit = cache.get(id);
  if (hit) return hit;
  const out = computeProfile(game, config, id);
  cache.set(id, out);
  return out;
}

function computeProfile(game: GameState, config: ScenarioConfig, id: CountryId): CountryProfile {
  if (id === VERIDIA) {
    const ideology = veridiaIdeology(game);
    const defence = (game.federal.budget.spending.defence ?? 0) / Math.max(1e-6, config.country.federalBudget.spending.defence ?? 0.016);
    return {
      id, ideology, democratic: true,
      gdp: nationalGdp(game),
      population: sum(statesOf(game).map((s) => s.economy.population)),
      openness: clamp(0.3 + 0.5 * ideology.economic - 0.4 * Math.max(0, ideology.social), -1, 1),
      hawkishness: clamp(0.4 + 0.4 * ideology.social, 0, 1),
      military: clamp(config.world.veridia.military * Math.sqrt(defence), 0, 100),
      stability: clamp(55 + (approvalOf(game, FEDERAL) - 45) / 2, 0, 100),
      region: config.world.veridia.region, neighbour: true, energyBalance: -0.02,
      interests: ["openTrade", "regionalSecurity"],
    };
  }
  const c = must(game.world.countries, id, "country");
  const cfg = countryConfig(config, id);
  const groups = Object.fromEntries(cfg.groups.map((g) => [g.id, g]));
  const ruling = c.rulingGroupIds.map((g) => must(groups, g, "group"));
  const mean = (f: (g: (typeof ruling)[number]) => number) => sum(ruling.map(f)) / ruling.length;
  return {
    id, gdp: c.economy.gdp, population: c.economy.population,
    democratic: isDemocratic(c.governmentType),
    ideology: { economic: mean((g) => g.ideology.economic), social: mean((g) => g.ideology.social) },
    openness: mean((g) => g.openness), hawkishness: mean((g) => g.hawkishness),
    military: c.military, stability: c.stability,
    region: cfg.region, neighbour: cfg.neighbour, energyBalance: cfg.energyBalance, interests: cfg.interests,
  };
}

function distance(a: Ideology, b: Ideology): number {
  return Math.hypot(a.economic - b.economic, a.social - b.social);
}

export function strategicAlignment(a: CountryProfile, b: CountryProfile): number {
  return clamp(1 - distance(a.ideology, b.ideology), -1, 1) + (a.democratic === b.democratic ? 0.2 : -0.2);
}

export function disagreement(a: CountryProfile, b: CountryProfile): number {
  return distance(a.ideology, b.ideology);
}

/** Whether two countries are close enough for regional rivalry: same region, or a neighbour of Veridia's region and Veridia. */
export function sameNeighbourhood(a: CountryProfile, b: CountryProfile): boolean {
  return a.region === b.region || (a.id === VERIDIA && b.neighbour) || (b.id === VERIDIA && a.neighbour);
}

/** 0..1: how much two economies matter to each other. Veridia's trade uses its actual weights; foreign pairs a gravity proxy. */
export function tradeIntensity(game: GameState, a: CountryProfile, b: CountryProfile): number {
  if (a.id === VERIDIA || b.id === VERIDIA) {
    const other = a.id === VERIDIA ? b.id : a.id;
    const link = game.world.trade[other];
    return link ? clamp(2 * (link.exportWeight + link.importWeight), 0, 1) : 0;
  }
  const small = Math.min(a.gdp, b.gdp);
  const large = Math.max(a.gdp, b.gdp);
  return clamp((sameNeighbourhood(a, b) ? 0.5 : 0.15) * Math.sqrt(small / large) + (large > 5e12 ? 0.2 : 0), 0, 1);
}

// --- Agreements, sanctions, recalls --------------------------------------------------

export function activeAgreements(game: GameState, kind?: AgreementKind): InternationalAgreement[] {
  return game.world.agreements.filter((a) => a.status === "active" && (!kind || a.kind === kind));
}

export function agreementBetween(game: GameState, a: CountryId, b: CountryId, kind: AgreementKind): InternationalAgreement | undefined {
  return game.world.agreements.find((x) => x.status === "active" && x.kind === kind && x.parties.includes(a) && x.parties.includes(b));
}

export function pendingBetween(game: GameState, a: CountryId, b: CountryId, kind: AgreementKind): InternationalAgreement | undefined {
  return game.world.agreements.find((x) => (x.status === "proposed" || x.status === "offered") && x.kind === kind && x.parties.includes(a) && x.parties.includes(b));
}

export function sanctioning(game: GameState, by: CountryId, target: CountryId): boolean {
  return game.world.sanctions.some((s) => s.endTurn === null && s.by === by && s.target === target);
}

export function sanctionsBetween(game: GameState, a: CountryId, b: CountryId): number {
  return (sanctioning(game, a, b) ? 1 : 0) + (sanctioning(game, b, a) ? 1 : 0);
}

export function recalled(game: GameState, by: CountryId, target: CountryId): boolean {
  return game.world.recalls.some((r) => r.endTurn === null && r.by === by && r.target === target);
}

export function membersOf(game: GameState, orgId: string): CountryId[] {
  return game.world.organizations[orgId] ?? [];
}

export function isMember(game: GameState, orgId: string, id: CountryId): boolean {
  return membersOf(game, orgId).includes(id);
}

/** Organisations of a kind both countries belong to. */
export function sharedOrganisations(game: GameState, config: ScenarioConfig, a: CountryId, b: CountryId, kinds: readonly string[] = ["tradeBloc", "security"]): number {
  return config.world.organizations.filter((o) => kinds.includes(o.kind) && isMember(game, o.id, a) && isMember(game, o.id, b)).length;
}

/** Whether a trade bloc makes trade between two countries tariff-free. */
export function inTradeBloc(game: GameState, config: ScenarioConfig, a: CountryId, b: CountryId): boolean {
  return sharedOrganisations(game, config, a, b, ["tradeBloc"]) > 0;
}

export function activeDispute(game: GameState, a: CountryId, b: CountryId) {
  return game.world.disputes.find((d) => d.resolvedTurn === null && d.countryIds.includes(a) && d.countryIds.includes(b));
}

export function activeConflict(game: GameState, a: CountryId, b: CountryId) {
  return game.world.conflicts.find((c) => c.endedTurn === null && c.countryIds.includes(a) && c.countryIds.includes(b));
}

/** Intensity of any conflict a country is fighting (0 if none). */
export function atWar(game: GameState, id: CountryId): number {
  return Math.max(0, ...game.world.conflicts.filter((c) => c.endedTurn === null && c.countryIds.includes(id)).map((c) => c.intensity));
}

// --- Veridia's trade -------------------------------------------------------------------

export function nationalExports(game: GameState): number {
  return sum(statesOf(game).map((s) => s.economy.demand.exports * s.economy.gdp));
}

export function nationalImports(game: GameState): number {
  return sum(statesOf(game).map((s) => s.economy.demand.imports * s.economy.gdp));
}

export interface TradeFlow {
  partnerId: string;
  exports: number;
  imports: number;
  balance: number;
}

/** Veridia's annual trade with each partner (and "rest"), largest first. */
export function tradeFlows(game: GameState): TradeFlow[] {
  const x = nationalExports(game);
  const m = nationalImports(game);
  return sortedKeys(game.world.trade)
    .map((id) => {
      const l = must(game.world.trade, id);
      return { partnerId: id, exports: x * l.exportWeight, imports: m * l.importWeight, balance: x * l.exportWeight - m * l.importWeight };
    })
    .sort((a, b) => b.exports + b.imports - (a.exports + a.imports) || (a.partnerId < b.partnerId ? -1 : 1));
}

/** Share of Veridia's customs base that enters tariff-free (trade agreements and bloc membership). */
export function customsPreference(game: GameState, config: ScenarioConfig): number {
  let out = 0;
  for (const id of foreignIds(game)) {
    const w = game.world.trade[id]?.importWeight ?? 0;
    const bloc = inTradeBloc(game, config, VERIDIA, id) ? 1 : 0;
    const cut = agreementBetween(game, VERIDIA, id, "trade")?.terms.tariffCut ?? 0;
    out += w * Math.max(bloc, cut);
  }
  return clamp(out, 0, 1);
}

// --- Veridia's payments abroad -----------------------------------------------------------

/** Aid paid by a donor this quarter, $. */
export function aidPaid(game: GameState, donor: CountryId, turn = game.turn): number {
  return sum(game.world.aid.filter((a) => a.donor === donor && a.startTurn <= turn && turn <= a.endTurn).map((a) => a.annual / 4));
}

/** Veridia's dues to international organisations this quarter, $. */
export function duesPaid(game: GameState, config: ScenarioConfig): number {
  return sum(config.world.organizations.filter((o) => isMember(game, o.id, VERIDIA)).map((o) => (o.duesShareOfGdp * nationalGdp(game)) / 4));
}

// --- Foreign affairs record (for scrutiny) -----------------------------------------------

/**
 * How well Veridia's foreign policy is going, −1..1: trade-weighted relations
 * with partners, less sanctions and recalled ambassadors against it and
 * running disputes or conflicts.
 */
export function foreignAffairsPerformance(game: GameState): number {
  let relations = 0;
  let weight = 0;
  for (const id of foreignIds(game)) {
    const w = 0.05 + (game.world.trade[id]?.exportWeight ?? 0) + (game.world.trade[id]?.importWeight ?? 0);
    relations += w * relationOf(game, VERIDIA, id).relations;
    weight += w;
  }
  const hostile = foreignIds(game).filter((id) => sanctioning(game, id, VERIDIA)).length + 0.5 * foreignIds(game).filter((id) => recalled(game, id, VERIDIA)).length;
  const tension = sum(game.world.disputes.filter((d) => d.resolvedTurn === null && d.countryIds.includes(VERIDIA)).map((d) => d.intensity)) + 2 * atWar(game, VERIDIA);
  return clamp((relations / weight - 20) / 40 - 0.3 * hostile - 0.4 * tension, -1, 1);
}

/** Annual aid Veridia may still pledge: total pledges are capped at a share of GDP. */
export function aidRoom(game: GameState, donor: CountryId, gdp: number): number {
  const pledged = sum(game.world.aid.filter((a) => a.donor === donor && a.endTurn >= game.turn).map((a) => a.annual));
  return Math.max(0, W.aidMaxShareOfGdp * gdp - pledged);
}
