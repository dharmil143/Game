/**
 * The state of the country at a glance, as plain data for any front end: national indicators (with last quarter's
 * value), the parties, the legislatures, the states and the player's own position. The CLI lays it out as text
 * tables, the web as HTML; both read the same rows. Derived from the game state; nothing is stored.
 */
import {
  confidenceSeats,
  federalDebtToGdp,
  formationOf,
  gdpPerCapita,
  governmentOf,
  jurisdictionIds,
  legislatureOf,
  membersOf,
  nationalGdp,
  nationalOutputGap,
  nationalPopulation,
  nationalUnemployment,
  nextElectionOf,
  officialOpposition,
  partiesOf,
  partyStatus,
  pollAverage,
  pollIn,
  pollsOf,
  statesOf,
  temperamentLabel,
  temperamentOf,
  type GameState,
  type IndicatorSnapshot,
  type JurisdictionId,
  type PartyId,
  type PartyStatus,
} from "../simulation/index.js";
import { date, money, partyList, pct, person, place, short, statusLabel } from "./format.js";
import { areaLabel } from "./labels.js";

export const millions = (v: number) => `${(v / 1e6).toFixed(2)}M`;

export interface IndicatorRow {
  label: string;
  /** Formatted value now. */
  value: string;
  /** Formatted value a quarter earlier, when there is one to compare with. */
  before: string | null;
}

export interface PartyRow {
  id: PartyId;
  name: string;
  shortName: string;
  isPlayer: boolean;
  /** Poll average and the firms' range, in percent; null for a party not polled federally. */
  poll: { average: number; low: number; high: number } | null;
  federalSeats: number;
  federalStatus: PartyStatus;
  federalStatusLabel: string;
  statesLed: number;
  credibility: number;
  cash: string;
  style: string;
}

export interface SeatRow {
  partyId: PartyId;
  name: string;
  seats: number;
  isPlayer: boolean;
  role: "Government (lead)" | "Government" | "Confidence & supply" | "Official Opposition" | "Opposition";
}

export interface LegislatureView {
  jurisdictionId: JurisdictionId;
  title: string;
  totalSeats: number;
  majority: number;
  seats: SeatRow[];
  government: string;
  headTitle: string;
  head: string;
  leaderOfOpposition: string;
  priority: string | null;
  /** The priority in words (the CLI prints `priority` as the engine names it). */
  priorityLabel: string | null;
  /** Coalition talks under way: the round and when they began. */
  formation: { round: number; since: string } | null;
  nextElection: string;
}

export interface StateRow {
  id: JurisdictionId;
  name: string;
  population: string;
  gdp: string;
  unemployment: string;
  growth: string;
  debtToGdp: string;
  government: string;
  chiefMinister: string;
  approval: string;
  nextElection: string;
}

export interface PositionRow {
  jurisdictionId: JurisdictionId;
  place: string;
  status: string;
  seats: string;
  /** The party's poll there, or null where it does not stand. */
  poll: string | null;
}

export interface PlayerView {
  id: PartyId;
  name: string;
  shortName: string;
  leader: string;
  deputy: string;
  cash: string;
  members: string;
  credibility: number;
  discipline: number;
  factions: Array<{ name: string; strength: number; mood: number }>;
  priorities: string[];
  position: PositionRow[];
}

/** Last quarter's indicators, for comparison; null at the opening. */
export function previousIndicators(g: GameState): IndicatorSnapshot | undefined {
  return g.turn > 0 ? g.history[g.turn - 1]?.indicators : undefined;
}

/** The national economy and the federal government's standing. */
export function indicatorRows(g: GameState, before: IndicatorSnapshot | undefined = previousIndicators(g)): IndicatorRow[] {
  const fb = g.federal.budget;
  const gdp = nationalGdp(g);
  const row = (label: string, now: number, then: number | undefined, fmt: (v: number) => string): IndicatorRow =>
    ({ label, value: fmt(now), before: then === undefined ? null : fmt(then) });
  return [
    row("Population", nationalPopulation(g), before?.population, millions),
    row("GDP (annual)", gdp, before?.gdp, money),
    row("GDP per capita", gdpPerCapita(g), before?.gdpPerCapita, (v) => `$${Math.round(v).toLocaleString("en-US")}`),
    row("Real growth (annualised)", g.economy.realGrowth, before?.realGrowth, (v) => pct(v, 2)),
    row("Unemployment", nationalUnemployment(g), before?.unemployment, (v) => pct(v, 2)),
    row("Inflation", g.economy.inflation, before?.inflation, (v) => pct(v, 2)),
    row("Central bank rate", g.economy.policyRate, before?.policyRate, (v) => pct(v, 2)),
    { label: "Output gap (GDP vs potential)", value: pct(nationalOutputGap(g) * 100, 2), before: null },
    row("Federal debt / GDP", federalDebtToGdp(g) * 100, before ? before.debtToGdp * 100 : undefined, pct),
    { label: "Federal deficit (last quarter)", value: `${money(fb.accounts.deficit)} (${pct((fb.accounts.deficit * 4 * 100) / gdp)} of GDP, annualised)`, before: null },
    row("Federal government approval", g.federal.approval, before?.federalApproval, pct),
  ];
}

/** Every party, in party order. */
export function partyRows(g: GameState): PartyRow[] {
  const support = pollAverage(g, "federal");
  const polls = pollsOf(g, "federal");
  return partiesOf(g).map((p) => {
    const share = support[p.id];
    const range = polls.map((x) => (x.shares[p.id] ?? 0) * 100);
    return {
      id: p.id,
      name: p.name,
      shortName: p.shortName,
      isPlayer: p.id === g.playerPartyId,
      poll: share === undefined ? null : { average: share * 100, low: Math.min(...range), high: Math.max(...range) },
      federalSeats: g.federal.parliament.seats[p.id] ?? 0,
      federalStatus: partyStatus(g, p.id, "federal"),
      federalStatusLabel: statusLabel(g, p.id, "federal"),
      statesLed: jurisdictionIds(g).filter((j) => j !== "federal" && partyStatus(g, p.id, j) === "governing").length,
      credibility: Math.round(p.credibility),
      cash: money(p.cash),
      style: temperamentLabel(temperamentOf(g, p)),
    };
  });
}

/** One-line description of who governs a jurisdiction. */
export function governmentLine(g: GameState, j: JurisdictionId): string {
  const gov = governmentOf(g, j);
  if (!gov) return "no government";
  const support = gov.supportPartyIds.length ? ` with confidence and supply from ${partyList(g, gov.supportPartyIds)}` : "";
  const status = gov.status === "caretaker" ? " — CARETAKER while a new government is formed" : "";
  return `${partyList(g, gov.partyIds)} (${gov.kind}${support}), ${confidenceSeats(g, j)}/${legislatureOf(g, j).totalSeats} seats${status}`;
}

/** A legislature: seats by party (largest first), the government, the opposition and the calendar. */
export function legislatureView(g: GameState, j: JurisdictionId): LegislatureView {
  const gov = governmentOf(g, j);
  const leg = legislatureOf(g, j);
  const opp = officialOpposition(leg, gov);
  const formation = formationOf(g, j);
  const seats: SeatRow[] = partiesOf(g)
    .filter((p) => (leg.seats[p.id] ?? 0) > 0)
    .sort((a, b) => (leg.seats[b.id] ?? 0) - (leg.seats[a.id] ?? 0))
    .map((p) => ({
      partyId: p.id,
      name: p.name,
      seats: leg.seats[p.id] ?? 0,
      isPlayer: p.id === g.playerPartyId,
      role: gov?.leadPartyId === p.id ? "Government (lead)"
        : gov?.partyIds.includes(p.id) ? "Government"
        : gov?.supportPartyIds.includes(p.id) ? "Confidence & supply"
        : p.id === opp ? "Official Opposition" : "Opposition",
    }));
  return {
    jurisdictionId: j,
    title: j === "federal" ? "Federal Parliament" : `${place(g, j)} Assembly`,
    totalSeats: leg.totalSeats,
    majority: leg.majority,
    seats,
    government: governmentLine(g, j),
    headTitle: j === "federal" ? "Prime Minister" : "Chief Minister",
    head: gov ? `${person(g, gov.headId)} (${short(g, gov.leadPartyId)})` : "—",
    leaderOfOpposition: opp ? `${person(g, g.parties[opp]!.leaderId)} (${short(g, opp)})` : "—",
    priority: gov?.priority ?? null,
    priorityLabel: gov?.priority ? areaLabel(gov.priority) : null,
    formation: formation ? { round: formation.rounds + 1, since: date(g, formation.startedTurn) } : null,
    nextElection: date(g, nextElectionOf(g, j)),
  };
}

/** Every legislature, federal first. */
export const jurisdictionViews = (g: GameState): LegislatureView[] => jurisdictionIds(g).map((j) => legislatureView(g, j));

/** Every state, in state order. */
export function stateRows(g: GameState): StateRow[] {
  return statesOf(g).map((s) => {
    const gov = s.government;
    return {
      id: s.id,
      name: s.name,
      population: millions(s.economy.population),
      gdp: money(s.economy.gdp),
      unemployment: pct(s.economy.unemployment),
      growth: pct(s.economy.realGrowth),
      debtToGdp: pct((s.budget.debt / s.economy.gdp) * 100),
      government: gov
        ? `${partyList(g, gov.partyIds)}${gov.supportPartyIds.length ? ` (cs: ${partyList(g, gov.supportPartyIds)})` : ""}${gov.status === "caretaker" ? " [caretaker]" : ""}`
        : "—",
      chiefMinister: gov ? person(g, gov.headId) : "—",
      approval: pct(s.approval, 0),
      nextElection: date(g, s.nextElectionTurn),
    };
  });
}

/** The player's party: leadership, money, factions, and its standing in every jurisdiction. */
export function playerView(g: GameState, partyId: PartyId = g.playerPartyId): PlayerView {
  const p = g.parties[partyId]!;
  return {
    id: p.id,
    name: p.name,
    shortName: p.shortName,
    leader: person(g, p.leaderId),
    deputy: person(g, p.deputyLeaderId),
    cash: money(p.cash),
    members: membersOf(p).toLocaleString("en-US"),
    credibility: Math.round(p.credibility),
    discipline: Math.round(p.discipline * 100),
    factions: p.factions.map((f) => ({ name: f.name, strength: Math.round(f.strength * 100), mood: Math.round(f.satisfaction) })),
    priorities: [...p.manifesto.priorities],
    position: jurisdictionIds(g).map((j) => {
      const leg = legislatureOf(g, j);
      const contested = j === "federal" ? p.contestsFederalElections : p.scope === "national" || p.homeStateId === j;
      return { jurisdictionId: j, place: place(g, j), status: statusLabel(g, p.id, j), seats: `${leg.seats[p.id] ?? 0}/${leg.totalSeats}`, poll: contested ? pct(pollIn(g, p.id, j) * 100) : null };
    }),
  };
}
