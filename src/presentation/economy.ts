/**
 * The economy, budgets, public services and enacted policies as plain data for any front end, with the
 * history the engine records each quarter. Every figure is read from the engine (selectors, budgets, the turn
 * records); sums here only add up what the engine stores per state or per quarter, as the CLI's screens do.
 */
import {
  AREA_TO_SERVICE,
  POWERS,
  canActOn,
  SECTORS,
  SERVICES,
  budgetOf,
  confidenceTarget,
  consolidatedSpending,
  demandOf,
  departmentsFor,
  employedOf,
  federalDebtToGdp,
  federalMarketRate,
  fiscalImpact,
  gdpOf,
  getScenario,
  inequalityIndex,
  levelOf,
  nationalDemand,
  nationalGdp,
  nationalOutputGap,
  nationalSectorGdp,
  nationalService,
  nationalUnemployment,
  netMigration,
  outputGap,
  policyImpulse,
  policyStage,
  policyStrength,
  primaryDeficitToGdp,
  revenueByTax,
  revenueRatio,
  sectorGdp,
  sectorInvestment,
  sectorProductivity,
  serviceDisparity,
  serviceEfficiency,
  serviceFunding,
  statesOf,
  taxBase,
  taxRate,
  taxesFor,
  total,
  totalSpendingRatio,
  type GameState,
  type IndicatorSnapshot,
  type JurisdictionId,
  type PartyId,
  type PolicyArea,
  type PolicyStage,
  type State,
  type TaxId,
} from "../simulation/index.js";
import { date, pct, place } from "./format.js";
import { DEPARTMENT_LABELS, SECTOR_LABELS, SERVICE_LABELS, TAX_LABELS, areaLabel, capital } from "./labels.js";

// --- History -------------------------------------------------------------------------------------

export interface Point {
  turn: number;
  date: string;
  value: number;
}

export interface Series {
  key: string;
  label: string;
  /** How to read the values: percent, dollars, or an index. */
  unit: "%" | "$" | "index" | "people";
  points: Point[];
}

type Pick = (i: IndicatorSnapshot) => number;
const SERIES: Array<[string, string, Series["unit"], Pick]> = [
  ["gdp", "GDP (annual)", "$", (i) => i.gdp],
  ["gdpPerCapita", "GDP per person", "$", (i) => i.gdpPerCapita],
  ["realGrowth", "Real growth (annualised)", "%", (i) => i.realGrowth],
  ["unemployment", "Unemployment", "%", (i) => i.unemployment],
  ["inflation", "Inflation", "%", (i) => i.inflation],
  ["policyRate", "Central bank rate", "%", (i) => i.policyRate],
  ["debtToGdp", "Federal debt / GDP", "%", (i) => i.debtToGdp * 100],
  ["deficitToGdp", "Federal deficit / GDP", "%", (i) => i.deficitToGdp * 100],
  ["marketConfidence", "Bond-market confidence", "index", (i) => i.marketConfidence],
  ["inequality", "Inequality index", "index", (i) => i.inequality],
  ["federalApproval", "Federal government approval", "%", (i) => i.federalApproval],
  ["population", "Population", "people", (i) => i.population],
];

/** National indicators every quarter so far (turn records), by key. */
export function indicatorHistory(g: GameState): Record<string, Series> {
  const out: Record<string, Series> = {};
  for (const [key, label, unit, pick] of SERIES) {
    out[key] = { key, label, unit, points: g.history.map((r) => ({ turn: r.turn, date: r.date, value: pick(r.indicators) })) };
  }
  return out;
}

/** Each party's national vote intention every quarter, in percent. */
export function supportHistory(g: GameState): Array<{ partyId: PartyId; shortName: string; points: Point[] }> {
  return Object.values(g.parties)
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((p) => ({
      partyId: p.id,
      shortName: p.shortName,
      points: g.history.map((r) => ({ turn: r.turn, date: r.date, value: (r.indicators.nationalSupport[p.id] ?? 0) * 100 })),
    }))
    .filter((s) => s.points.some((x) => x.value > 0));
}

export interface Change {
  key: string;
  label: string;
  now: number;
  /** The quarter before, or null at the opening. */
  before: number | null;
  /** Now minus before, in the series' own unit (null at the opening). */
  change: number | null;
  /** Whether the move is good news, bad news, or neither (for colour only; the words say it too). */
  verdict: "better" | "worse" | "flat" | null;
  unit: Series["unit"];
}

/** Which way is good for each indicator (null: no judgement). */
const GOOD_WHEN: Record<string, "up" | "down" | null> = {
  gdp: "up", gdpPerCapita: "up", realGrowth: "up", unemployment: "down", inflation: null, policyRate: null, debtToGdp: "down",
  deficitToGdp: "down", marketConfidence: "up", inequality: "down", federalApproval: null, population: null,
};

/** The last quarter's change in each national indicator, from the turn records. */
export function indicatorChanges(g: GameState): Record<string, Change> {
  const out: Record<string, Change> = {};
  for (const s of Object.values(indicatorHistory(g))) {
    const pts = s.points;
    const now = pts[pts.length - 1]?.value ?? 0;
    const before = pts.length > 1 ? pts[pts.length - 2]!.value : null;
    const change = before === null ? null : now - before;
    const good = GOOD_WHEN[s.key] ?? null;
    const flat = change !== null && Math.abs(change) < Math.max(1e-9, Math.abs(before ?? 0) * 0.0005);
    const verdict = change === null ? null : flat ? "flat" : good === null ? null : (change > 0) === (good === "up") ? "better" : "worse";
    out[s.key] = { key: s.key, label: s.label, now, before, change, verdict, unit: s.unit };
  }
  return out;
}

// --- National economy ----------------------------------------------------------------------------

export interface Row {
  label: string;
  value: string;
  /** A short gloss for an unfamiliar term, or null. */
  note: string | null;
}

export interface DemandPart {
  code: "C" | "I" | "G" | "X" | "M";
  label: string;
  /** Annual dollars (imports positive; they subtract). */
  amount: number;
  share: number;
}

export interface SectorRow {
  id: string;
  label: string;
  output: number;
  share: number;
  workers: number;
  /** Output per worker, $ a year. */
  productivity: number;
  growth: number;
}

export interface MarketsView {
  confidence: number;
  target: number;
  rating: string;
  borrowingRate: number;
  spread: number;
  /** What pulls confidence down, in points (only the ones that matter). */
  drags: Array<{ label: string; points: number }>;
  /** Credit markets give for cutting the deficit, in points. */
  consolidation: number;
  nervous: boolean;
}

export interface EconomyView {
  gdp: number;
  /** People in work, and output per worker ($ a year). */
  workers: number;
  productivity: number;
  demand: DemandPart[];
  /** Exports minus imports: the trade balance, $ a year and share of GDP. */
  tradeBalance: { amount: number; share: number };
  macro: Row[];
  markets: MarketsView;
  sectors: SectorRow[];
  electorate: { groups: Array<{ id: string; name: string; opening: number; now: number }>; migration: number; inequality: number; inequalityOpening: number | null };
  /** How each demographic group moved federal approval last quarter (economy and services), and the net. */
  approvalDrivers: { date: string | null; groups: Array<{ name: string; points: number }>; net: number };
}

export function economyView(g: GameState): EconomyView {
  const y = nationalGdp(g);
  const d = nationalDemand(g);
  const demand: DemandPart[] = [
    { code: "C", label: "Consumer spending", amount: d.consumption, share: d.consumption / y },
    { code: "I", label: "Business investment", amount: d.investment, share: d.investment / y },
    { code: "G", label: "Government purchases", amount: d.government, share: d.government / y },
    { code: "X", label: "Exports", amount: d.exports, share: d.exports / y },
    { code: "M", label: "Imports", amount: d.imports, share: d.imports / y },
  ];
  const t = confidenceTarget(g);
  const spread = federalMarketRate(g.economy.policyRate, federalDebtToGdp(g), g.economy.marketConfidence) - g.economy.policyRate;
  const drags = ([["Debt", t.debt], ["Deficit", t.deficit], ["Inflation", t.inflation], ["Recession", t.recession], ["Caretaker government", t.caretaker]] as const)
    .filter(([, v]) => v > 0.05).map(([label, v]) => ({ label, points: v }));
  const sectors = SECTORS.map((k): SectorRow => {
    const out = nationalSectorGdp(g, k);
    const workers = statesOf(g).reduce((s, st) => s + st.economy.sectors[k].employment * employedOf(st), 0);
    const growth = statesOf(g).reduce((s, st) => s + sectorGdp(st, k) * st.economy.sectors[k].growth, 0) / out;
    return { id: k, label: SECTOR_LABELS[k], output: out, share: out / y, workers, productivity: out / workers, growth };
  });
  const config = getScenario(g.scenarioId);
  const pop = statesOf(g).reduce((a, s) => a + s.economy.population, 0);
  const weighted = (pick: (s: State) => Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const s of statesOf(g)) for (const [k, v] of Object.entries(pick(s))) out[k] = (out[k] ?? 0) + (v * s.economy.population) / pop;
    return out;
  };
  const now = weighted((s) => s.demographics);
  const opening = weighted((s) => config.states.find((c) => c.id === s.id)?.demographics ?? {});
  const record = g.turn > 0 ? g.history[g.history.length - 1] : undefined;
  const responses = record?.groupResponses ?? {};
  const workers = sectors.reduce((a, r) => a + r.workers, 0);
  return {
    gdp: y,
    workers,
    productivity: y / workers,
    demand,
    tradeBalance: { amount: d.exports - d.imports, share: (d.exports - d.imports) / y },
    macro: [
      { label: "Real growth (annualised)", value: pct(g.economy.realGrowth, 2), note: "How fast the economy grew last quarter, at an annual rate, after inflation." },
      { label: "Output gap", value: pct(nationalOutputGap(g) * 100, 2), note: "GDP against what the economy can produce without overheating. Negative: slack and joblessness." },
      { label: "Unemployment", value: pct(nationalUnemployment(g), 2), note: null },
      { label: "Inflation", value: pct(g.economy.inflation, 2), note: "The central bank aims for 3%." },
      { label: "Price level", value: (g.economy.priceLevel * 100).toFixed(1), note: "Prices against the start of the game (100)." },
      { label: "Central bank rate", value: pct(g.economy.policyRate, 2), note: `The independent central bank sets it to steer inflation. After inflation: ${pct(g.economy.policyRate - g.economy.inflation, 2)}.` },
      { label: "World demand growth", value: pct(g.economy.worldGrowth, 2), note: "How fast Veridia's export markets are growing." },
      { label: "Federal debt / GDP", value: pct(federalDebtToGdp(g) * 100), note: null },
      { label: "Primary deficit / GDP", value: pct(primaryDeficitToGdp(g) * 100, 2), note: "The federal deficit before interest payments." },
    ],
    markets: {
      confidence: g.economy.marketConfidence, target: t.target, rating: g.economy.creditRating,
      borrowingRate: g.economy.policyRate + spread, spread, drags, consolidation: t.consolidation, nervous: g.economy.marketConfidence < 50,
    },
    sectors,
    electorate: {
      groups: Object.keys(now).sort().map((k) => ({ id: k, name: config.groups.find((x) => x.id === k)?.name ?? capital(k), opening: opening[k] ?? 0, now: now[k] ?? 0 })),
      migration: netMigration(g, g.turn),
      inequality: inequalityIndex(g, config),
      inequalityOpening: g.history[0]?.indicators.inequality ?? null,
    },
    approvalDrivers: {
      date: record?.date ?? null,
      groups: config.groups.map((grp) => ({ name: grp.name, points: responses[grp.id] ?? 0 })),
      net: Object.values(responses).reduce((s, v) => s + v, 0),
    },
  };
}

// --- Budgets -------------------------------------------------------------------------------------

export interface TaxRow {
  id: TaxId;
  label: string;
  rate: number;
  /** Annual tax base and yield, $. */
  base: number;
  revenue: number;
  shareOfGdp: number;
}

export interface DepartmentRow {
  id: string;
  label: string;
  /** Spending as a share of the government's GDP, and $ a year. */
  ofGdp: number;
  annual: number;
}

export interface BudgetView {
  jurisdictionId: JurisdictionId;
  place: string;
  level: "federal" | "state";
  gdp: number;
  revenueRatio: number;
  spendingRatio: number;
  taxes: TaxRow[];
  departments: DepartmentRow[];
  /** The last quarter's accounts, $ a quarter (the engine books budgets quarterly). */
  quarter: {
    label: string;
    revenue: number;
    programmeSpending: number;
    /** Federal: paid to the states. State: received from the federation. */
    transfers: number;
    transfersLabel: string;
    /** Federal only: aid and dues paid abroad (never purchases). */
    abroad: number;
    interest: number;
    deficit: number;
    deficitToGdp: number;
  };
  debt: number;
  debtToGdp: number;
  /** Federal only: federal plus state spending a quarter, transfers counted once. */
  consolidatedSpending: number | null;
}

export function budgetView(g: GameState, j: JurisdictionId): BudgetView {
  const budget = budgetOf(g, j);
  const gdp = gdpOf(g, j);
  const acc = budget.accounts;
  const revenue = revenueByTax(g, j);
  const level = levelOf(j) === "federal" ? "federal" : "state";
  return {
    jurisdictionId: j,
    place: place(g, j),
    level,
    gdp,
    revenueRatio: revenueRatio(g, j),
    spendingRatio: totalSpendingRatio(budget),
    taxes: taxesFor(levelOf(j)).map((t) => ({ id: t, label: TAX_LABELS[t], rate: taxRate(budget, t), base: taxBase(g, j, t), revenue: revenue[t] ?? 0, shareOfGdp: (revenue[t] ?? 0) / gdp })),
    departments: departmentsFor(levelOf(j)).map((d) => ({ id: d, label: capital(DEPARTMENT_LABELS[d]), ofGdp: budget.spending[d] ?? 0, annual: (acc.spending[d] ?? 0) * 4 })),
    quarter: {
      label: g.turn === 0 ? "Opening quarter" : `Last quarter (${date(g, g.turn)})`,
      revenue: total(acc.revenue),
      programmeSpending: total(acc.spending),
      transfers: acc.transfers,
      transfersLabel: level === "federal" ? "Transfers paid to the states (equalisation and grants)" : "Transfers received from the federation (equalisation and grants)",
      abroad: acc.abroad,
      interest: acc.interest,
      deficit: acc.deficit,
      deficitToGdp: (acc.deficit * 4) / gdp,
    },
    debt: budget.debt,
    debtToGdp: budget.debt / gdp,
    consolidatedSpending: level === "federal" ? consolidatedSpending(g) : null,
  };
}

// --- States and services -------------------------------------------------------------------------

export interface ServiceRow {
  id: string;
  label: string;
  quality: number;
  capacity: number;
  satisfaction: number;
  /** Spending on the service as a share of income (GDP). */
  funding: number;
  efficiency: number;
  /** National only: how far apart the states are. */
  disparity: number | null;
}

export interface StateEconomyView {
  id: string;
  name: string;
  gdp: number;
  perResident: number;
  growth: number;
  outputGap: number;
  unemployment: number;
  naturalUnemployment: number;
  demand: DemandPart[];
  sectors: Array<SectorRow & { investment: number; policyEffect: number }>;
  services: ServiceRow[];
  budget: BudgetView;
  federalRelations: number;
}

export function stateEconomyView(g: GameState, stateId: string): StateEconomyView | null {
  const s = g.states[stateId];
  if (!s) return null;
  const d = demandOf(s);
  const y = s.economy.gdp;
  const impulse = policyImpulse(g, s.id, g.turn);
  return {
    id: s.id,
    name: s.name,
    gdp: y,
    perResident: y / s.economy.population,
    growth: s.economy.realGrowth,
    outputGap: outputGap(s),
    unemployment: s.economy.unemployment,
    naturalUnemployment: s.economy.naturalUnemployment,
    demand: [
      { code: "C", label: "Consumer spending", amount: d.consumption, share: d.consumption / y },
      { code: "I", label: "Business investment", amount: d.investment, share: d.investment / y },
      { code: "G", label: "Government purchases", amount: d.government, share: d.government / y },
      { code: "X", label: "Exports", amount: d.exports, share: d.exports / y },
      { code: "M", label: "Imports", amount: d.imports, share: d.imports / y },
    ],
    sectors: SECTORS.map((k) => {
      const sec = s.economy.sectors[k];
      return {
        id: k, label: SECTOR_LABELS[k], output: sectorGdp(s, k), share: sec.share, workers: sec.employment * employedOf(s),
        productivity: sectorProductivity(s, k), growth: sec.growth, investment: sectorInvestment(s, k), policyEffect: impulse.sectors[k],
      };
    }),
    services: SERVICES.map((k) => {
      const v = s.services[k];
      return { id: k, label: SERVICE_LABELS[k], quality: v.quality, capacity: v.capacity, satisfaction: v.satisfaction, funding: serviceFunding(g, s.id, k), efficiency: serviceEfficiency(g, s.id, k), disparity: null };
    }),
    budget: budgetView(g, s.id),
    federalRelations: s.federalRelations,
  };
}

/** Public services nationally (population-weighted), with the gap between states. */
export function nationalServices(g: GameState): ServiceRow[] {
  const states = statesOf(g);
  const pop = states.reduce((s, st) => s + st.economy.population, 0);
  return SERVICES.map((k) => ({
    id: k,
    label: SERVICE_LABELS[k],
    quality: nationalService(g, k, "quality"),
    capacity: nationalService(g, k, "capacity"),
    satisfaction: nationalService(g, k, "satisfaction"),
    funding: states.reduce((s, st) => s + serviceFunding(g, st.id, k) * st.economy.population, 0) / pop,
    efficiency: states.reduce((s, st) => s + serviceEfficiency(g, st.id, k), 0) / states.length,
    disparity: serviceDisparity(g, k),
  }));
}

// --- Policies ------------------------------------------------------------------------------------

const STAGE_LABELS: Record<PolicyStage, string> = {
  preparation: "Being prepared", phasingIn: "Phasing in", inForce: "In force", expired: "Ended", repealed: "Repealed",
};

export interface PolicyRow {
  id: string;
  title: string;
  place: string;
  area: string;
  service: string | null;
  enacted: string;
  stage: PolicyStage;
  stageLabel: string;
  /** 0..1: how far it has phased in. */
  strength: number;
  /** 0..1: how much of it the government can deliver. */
  delivery: number;
  /** Net annual cost now ($; negative: it raises money), and the cost so far. */
  netCost: number;
  costSoFar: number;
  timeline: string;
}

/** Enacted policies, newest first. */
export function policyRows(g: GameState, j?: JurisdictionId): PolicyRow[] {
  return g.policies
    .filter((p) => !j || p.jurisdictionId === j)
    .sort((a, b) => b.enactedTurn - a.enactedTurn)
    .map((p) => {
      const stage = policyStage(p, g.turn);
      const service = AREA_TO_SERVICE[p.area];
      return {
        id: p.billId,
        title: p.title,
        place: place(g, p.jurisdictionId),
        area: capital(areaLabel(p.area)),
        service: service ? SERVICE_LABELS[service] : null,
        enacted: date(g, p.enactedTurn),
        stage,
        stageLabel: STAGE_LABELS[stage],
        strength: policyStrength(p, g.turn),
        delivery: p.delivery,
        netCost: fiscalImpact(g, p.jurisdictionId, p.effects),
        costSoFar: p.cumulativeCost,
        timeline: stage === "preparation" ? `Starts ${date(g, p.startTurn)}` : p.endTurn !== null ? `${stage === "repealed" || stage === "expired" ? "Ended" : "Ends"} ${date(g, p.endTurn)}` : "No end date",
      };
    });
}

// --- Who does what -------------------------------------------------------------------------------

export interface Responsibilities {
  /** Policy areas by the level that may legislate on them (the constitution's table). */
  areas: Array<{ level: "Federal only" | "States only" | "Both levels"; areas: string[] }>;
  /** Areas neither level controls (delegated to an independent body). */
  independent: string[];
  departments: Array<{ label: string; federal: boolean; state: boolean }>;
  taxes: Array<{ level: "Federal" | "State"; taxes: string[] }>;
}

/** The constitutional division of powers, departments and taxes between the federation and the states. */
export function responsibilities(): Responsibilities {
  const areas = Object.keys(POWERS) as PolicyArea[];
  const independent = areas.filter((a) => !canActOn("federal", a) && !canActOn("state", a));
  const group = (lvl: string) => areas.filter((a) => POWERS[a] === lvl && !independent.includes(a)).map((a) => capital(areaLabel(a)));
  const fed = new Set(departmentsFor("federal"));
  const st = new Set(departmentsFor("state"));
  return {
    areas: [
      { level: "Federal only", areas: group("federal") },
      { level: "States only", areas: group("state") },
      { level: "Both levels", areas: group("shared") },
    ],
    independent: independent.map((a) => capital(areaLabel(a))),
    departments: [...fed].map((d) => ({ label: capital(DEPARTMENT_LABELS[d]), federal: true, state: st.has(d) })),
    taxes: [
      { level: "Federal", taxes: taxesFor("federal").map((t) => TAX_LABELS[t]) },
      { level: "State", taxes: taxesFor("state").map((t) => TAX_LABELS[t]) },
    ],
  };
}
