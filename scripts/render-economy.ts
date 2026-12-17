/** Plain-text views of the economy, budgets, public services and policies. Read-outs only: no simulation logic. */
import {
  budgetOf,
  confidenceTarget,
  consolidatedSpending,
  demandOf,
  departmentsFor,
  employedOf,
  federalDebtToGdp,
  fiscalImpact,
  getScenario,
  gdpOf,
  federalMarketRate,
  inequalityIndex,
  netMigration,
  primaryDeficitToGdp,
  levelOf,
  nationalDemand,
  nationalGdp,
  nationalOutputGap,
  nationalSectorGdp,
  nationalService,
  nationalUnemployment,
  outputGap,
  policyImpulse,
  policyStage,
  policyStrength,
  revenueByTax,
  revenueRatio,
  sectorGdp,
  sectorInvestment,
  sectorProductivity,
  serviceDisparity,
  serviceEfficiency,
  serviceQualityIn,
  serviceFunding,
  statesIn,
  statesOf,
  taxBase,
  taxRate,
  taxesFor,
  total,
  totalSpendingRatio,
  turnToDate,
  AREA_TO_SERVICE,
  SECTORS,
  SERVICES,
  type EnactedPolicy,
  type GameState,
  type JurisdictionId,
  type PolicyStage,
  type State,
  type TaxId,
} from "../src/simulation/index.js";
import { money, pct, place, section, table } from "./render.js";

const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;
const signed = (v: number, d = 1) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}`;

const TAX_LABELS: Record<TaxId, string> = {
  incomeTax: "Personal income tax (on wages)",
  corporateTax: "Corporate tax (on profits)",
  customs: "Customs duties (on imports)",
  otherFederal: "Other federal revenue (on GDP)",
  salesTax: "Sales tax (on consumption)",
  propertyTax: "Property and land tax (on property value)",
  vehicleFees: "Vehicle and registration fees (on vehicle value)",
  otherState: "Other state revenue (on GDP)",
};

/** GDP by expenditure and the national macro picture. */
export function renderNationalEconomy(g: GameState): string {
  const y = nationalGdp(g);
  const d = nationalDemand(g);
  const share = (v: number) => pct((v / y) * 100);
  const rows: string[][] = [
    ["Consumer spending (C)", money(d.consumption), share(d.consumption)],
    ["Business investment (I)", money(d.investment), share(d.investment)],
    ["Government purchases (G)", money(d.government), share(d.government)],
    ["Exports (X)", money(d.exports), share(d.exports)],
    ["Imports (M)", `−${money(d.imports)}`, `−${share(d.imports)}`],
    ["GDP = C + I + G + X − M", money(d.consumption + d.investment + d.government + d.exports - d.imports), pct(100)],
  ];
  const macro: string[][] = [
    ["Real growth (annualised)", pct(g.economy.realGrowth, 2)],
    ["Output gap", pct(nationalOutputGap(g) * 100, 2)],
    ["Unemployment", pct(nationalUnemployment(g), 2)],
    ["Inflation (target 3%)", pct(g.economy.inflation, 2)],
    ["Price level (start = 100)", (g.economy.priceLevel * 100).toFixed(1)],
    ["Central bank rate / real rate", `${pct(g.economy.policyRate, 2)} / ${pct(g.economy.policyRate - g.economy.inflation, 2)}`],
    ["World demand growth", pct(g.economy.worldGrowth, 2)],
    ["Federal debt / GDP", pct(federalDebtToGdp(g) * 100)],
    ["Primary deficit / GDP (before interest)", pct(primaryDeficitToGdp(g) * 100, 2)],
  ];
  const t = confidenceTarget(g);
  const spread = federalMarketRate(g.economy.policyRate, federalDebtToGdp(g), g.economy.marketConfidence) - g.economy.policyRate;
  const drag = (v: number) => (v > 0.05 ? `−${v.toFixed(1)}` : "—");
  const markets = [
    `Bond markets: confidence ${g.economy.marketConfidence.toFixed(0)}/100 (heading for ${t.target.toFixed(0)}) · credit rating ${g.economy.creditRating} · federal borrowing at ${pct(g.economy.policyRate + spread, 2)} (spread ${signed(spread, 2)}pp)`,
    `  What weighs on it: debt ${drag(t.debt)} · deficit ${drag(t.deficit)} · inflation ${drag(t.inflation)} · recession ${drag(t.recession)} · caretaker ${drag(t.caretaker)}${t.consolidation > 0.05 ? ` · credit for cutting the deficit +${t.consolidation.toFixed(1)}` : ""}`,
    g.economy.marketConfidence < 50 ? "  ⚠ Markets are nervous: below 50 the rate on new debt climbs steeply and a sovereign debt crisis can break out." : "",
  ].filter(Boolean).join("\n");
  const sectors = SECTORS.map((k) => {
    const out = nationalSectorGdp(g, k);
    const employed = statesOf(g).reduce((s, st) => s + st.economy.sectors[k].employment * employedOf(st), 0);
    const growth = statesOf(g).reduce((s, st) => s + sectorGdp(st, k) * st.economy.sectors[k].growth, 0) / out;
    return [k, money(out), pct((out / y) * 100), `${(employed / 1e6).toFixed(2)}M`, `$${Math.round(out / employed).toLocaleString("en-US")}`, pct(growth)];
  });
  return section("National economy: GDP by expenditure") + "\n" + table(["Component", "Annual", "Share"], rows) +
    "\n\n" + table(["Indicator", "Value"], macro) + "\n\n" + markets + "\n\n" + renderElectorate(g) +
    "\n\n" + table(["Sector", "Output", "Share", "Workers", "Output/worker", "Growth"], sectors);
}

/** The changing electorate: who lives in Veridia now against the opening, immigration and inequality. */
export function renderElectorate(g: GameState): string {
  const config = getScenario(g.scenarioId);
  const weights = (pick: (s: State) => Record<string, number>) => {
    const pop = statesOf(g).reduce((a, s) => a + s.economy.population, 0);
    const out: Record<string, number> = {};
    for (const s of statesOf(g)) for (const [k, v] of Object.entries(pick(s))) out[k] = (out[k] ?? 0) + (v * s.economy.population) / pop;
    return out;
  };
  const now = weights((s) => s.demographics);
  const opening = weights((s) => config.states.find((c) => c.id === s.id)?.demographics ?? {});
  const rows = Object.keys(now).sort().map((k) => [k, pct((opening[k] ?? 0) * 100), pct((now[k] ?? 0) * 100), `${signed(((now[k] ?? 0) - (opening[k] ?? 0)) * 100, 1)}pp`]);
  const first = g.history[0]?.indicators.inequality;
  const ineq = inequalityIndex(g, config);
  return `The electorate · net immigration ${pct(netMigration(g, g.turn), 2)} of the population a year · inequality index ${ineq.toFixed(1)}${first !== undefined ? ` (opening ${first.toFixed(1)})` : ""}\n` +
    table(["Group", "Opening", "Now", "Change"], rows);
}

/** One state's economy: demand, sectors, budget headline and services. */
export function renderStateEconomy(g: GameState, stateId: string): string {
  const s = g.states[stateId];
  if (!s) return `Unknown state ${stateId}`;
  const d = demandOf(s);
  const y = s.economy.gdp;
  const impulse = policyImpulse(g, s.id, g.turn);
  const head = [
    `GDP ${money(y)} (${money(y / s.economy.population)} per resident) · growth ${pct(s.economy.realGrowth)} · output gap ${pct(outputGap(s) * 100)}`,
    `Unemployment ${pct(s.economy.unemployment)} (natural ${pct(s.economy.naturalUnemployment)}) · debt ${pct((s.budget.debt / y) * 100)} of GDP · deficit ${pct((s.budget.accounts.deficit * 400) / y)}`,
    `C ${pct((d.consumption / y) * 100)} · I ${pct((d.investment / y) * 100)} · G ${pct((d.government / y) * 100)} · X ${pct((d.exports / y) * 100)} · M ${pct((d.imports / y) * 100)}`,
  ].join("\n");
  const sectors = SECTORS.map((k) => {
    const sec = s.economy.sectors[k];
    return [
      k, money(sectorGdp(s, k)), pct(sec.share * 100), pct(sec.employment * 100),
      `$${Math.round(sectorProductivity(s, k)).toLocaleString("en-US")}`, pct(sec.growth), money(sectorInvestment(s, k)),
      impulse.sectors[k] === 0 ? "—" : `${signed(impulse.sectors[k], 2)}pp`,
    ];
  });
  return section(`${s.name} economy`) + "\n" + head + "\n\n" +
    table(["Sector", "Output", "GDP share", "Jobs share", "Output/worker", "Growth", "Investment", "Policy effect"], sectors) +
    "\n\n" + renderStateServices(g, s);
}

function renderStateServices(g: GameState, s: State): string {
  const rows = SERVICES.map((k) => {
    const v = s.services[k];
    return [
      k, v.quality.toFixed(1), v.capacity.toFixed(1), v.satisfaction.toFixed(1),
      pct(serviceFunding(g, s.id, k) * 100, 2), serviceEfficiency(g, s.id, k).toFixed(2),
    ];
  });
  return table(["Service", "Quality", "Capacity", "Satisfaction", "Funding (% of income)", "Efficiency"], rows);
}

/** All states side by side. */
export function renderStateEconomies(g: GameState): string {
  const rows = statesOf(g).map((s) => {
    const top = [...SECTORS].sort((a, b) => s.economy.sectors[b].share - s.economy.sectors[a].share).filter((k) => k !== "services")[0]!;
    return [
      s.name, money(s.economy.gdp), money(s.economy.gdp / s.economy.population), pct(s.economy.realGrowth), pct(s.economy.unemployment),
      pct((s.budget.accounts.deficit * 400) / s.economy.gdp), pct((s.budget.debt / s.economy.gdp) * 100),
      `${top} ${pct(s.economy.sectors[top].share * 100, 0)}`,
    ];
  });
  return section("State economies") + "\n" +
    table(["State", "GDP", "Per resident", "Growth", "Unemp.", "Deficit", "Debt", "Largest goods sector"], rows) +
    "\n  (Choose a single state for its sectors and services.)";
}

/** A government's budget: tax rates and yields, spending by department, the balance and the debt. */
export function renderBudget(g: GameState, j: JurisdictionId): string {
  const budget = budgetOf(g, j);
  const gdp = gdpOf(g, j);
  const acc = budget.accounts;
  const revenue = revenueByTax(g, j);
  const taxes = taxesFor(levelOf(j)).map((t) => [
    TAX_LABELS[t], pct(taxRate(budget, t) * 100, 2), money(taxBase(g, j, t)), money((revenue[t] ?? 0)), pct(((revenue[t] ?? 0) / gdp) * 100, 2),
  ]);
  const spending = departmentsFor(levelOf(j)).map((d) => [
    d, pct((budget.spending[d] ?? 0) * 100, 2), money((acc.spending[d] ?? 0) * 4),
  ]);
  const quarter = [
    ["Revenue", money(total(acc.revenue))],
    ["Programme spending", money(total(acc.spending))],
    [j === "federal" ? "Transfers paid to states (equalisation and grants)" : "Transfers received (equalisation and grants)", money(acc.transfers)],
    ["Interest", money(acc.interest)],
    ["Deficit (+) / surplus (−)", `${money(acc.deficit)} (${pct((acc.deficit * 400) / gdp)} of GDP annualised)`],
    ["Debt", `${money(budget.debt)} (${pct((budget.debt / gdp) * 100)} of GDP)`],
  ];
  const consolidated = j === "federal"
    ? `\n  Consolidated government spending (federal + states, transfers counted once): ${money(consolidatedSpending(g))} a quarter`
    : "";
  return section(`${place(g, j)} budget`) + "\n" +
    table(["Tax", "Rate", "Base (annual)", "Yield (annual)", "% of GDP"], taxes) +
    `\n  Revenue ${pct(revenueRatio(g, j) * 100)} of GDP · spending ${pct(totalSpendingRatio(budget) * 100)} of GDP` +
    "\n\n" + table(["Department", "% of GDP", "Annual"], spending) +
    `\n\n${g.turn === 0 ? "Opening quarter" : "Last quarter"}:\n` + table(["Account", "Amount"], quarter) + consolidated;
}

/** Public services nationally, with regional disparity. */
export function renderServices(g: GameState): string {
  const rows = SERVICES.map((k) => {
    const funding = statesOf(g).reduce((s, st) => s + serviceFunding(g, st.id, k) * st.economy.population, 0) / statesOf(g).reduce((s, st) => s + st.economy.population, 0);
    const eff = statesOf(g).reduce((s, st) => s + serviceEfficiency(g, st.id, k), 0) / statesOf(g).length;
    return [
      k, nationalService(g, k, "quality").toFixed(1), nationalService(g, k, "capacity").toFixed(1), nationalService(g, k, "satisfaction").toFixed(1),
      pct(funding * 100, 2), eff.toFixed(2), serviceDisparity(g, k).toFixed(1),
    ];
  });
  return section("Public services (national, population-weighted)") + "\n" +
    table(["Service", "Quality", "Capacity", "Satisfaction", "Funding (% of income)", "Efficiency", "Gap between states"], rows) +
    "\n  Funding builds capacity over years; quality follows capacity; satisfaction compares quality with what people expect.";
}

const STAGE_LABELS: Record<PolicyStage, string> = {
  preparation: "preparing",
  phasingIn: "phasing in",
  inForce: "in force",
  expired: "ended",
  repealed: "repealed",
};

function policyLine(g: GameState, p: EnactedPolicy): string[] {
  const stage = policyStage(p, g.turn);
  const strength = policyStrength(p, g.turn);
  const ended = p.endedBy ? ` (${g.bills[p.endedBy]?.repeals ? "repealed" : `replaced by ${g.bills[p.endedBy]?.title ?? p.endedBy}`})` : "";
  const timeline = stage === "preparation" ? `starts ${date(g, p.startTurn)}${p.endTurn !== null ? `, ends ${date(g, p.endTurn)}` : ""}`
    : stage === "repealed" ? `${STAGE_LABELS[stage]} ${date(g, p.endTurn ?? g.turn)}${ended}`
    : `${STAGE_LABELS[stage]} ${Math.round(strength * 100)}%${p.endTurn !== null ? `, ends ${date(g, p.endTurn)}` : ""}`;
  return [
    p.title, place(g, p.jurisdictionId), p.effects.category, date(g, p.enactedTurn), timeline, `${Math.round(p.delivery * 100)}%`,
    money(fiscalImpact(g, p.jurisdictionId, p.effects)), money(p.cumulativeCost),
  ];
}

/** Consequences of a policy so far: the economy and its service, now against when it was enacted. */
function consequences(g: GameState, p: EnactedPolicy): string {
  const gdpNow = gdpOf(g, p.jurisdictionId);
  const real = (gdpNow / p.atEnactment.gdp / (g.economy.priceLevel / priceAt(g, p.enactedTurn)) - 1) * 100;
  const states = statesIn(g, p.jurisdictionId);
  const u = p.jurisdictionId === "federal" ? nationalUnemployment(g) : states[0]!.economy.unemployment;
  const service = AREA_TO_SERVICE[p.area];
  const quality = serviceQualityIn(g, p.jurisdictionId, service ?? null);
  const deficit = (budgetOf(g, p.jurisdictionId).accounts.deficit * 400) / gdpNow;
  const parts = [
    `real GDP ${signed(real)}%`,
    `unemployment ${p.atEnactment.unemployment.toFixed(1)}% → ${u.toFixed(1)}%`,
    `deficit ${(p.atEnactment.deficitToGdp * 100).toFixed(1)}% → ${deficit.toFixed(1)}% of GDP`,
  ];
  if (service && quality !== null && p.atEnactment.serviceQuality !== null) parts.push(`${service} quality ${p.atEnactment.serviceQuality.toFixed(1)} → ${quality.toFixed(1)}`);
  return `    since enactment: ${parts.join(" · ")}`;
}

/** Price level at a past turn, rebuilt from recorded inflation (history keeps no snapshots). */
function priceAt(g: GameState, turn: number): number {
  let level = g.economy.priceLevel;
  for (let t = g.turn; t > turn; t--) level /= 1 + (g.history[t - 1]?.indicators.inflation ?? 0) / 400;
  return level;
}

/** Enacted policies, their implementation progress and their consequences. */
export function renderPolicies(g: GameState, j?: JurisdictionId): string {
  const list = g.policies.filter((p) => !j || p.jurisdictionId === j).sort((a, b) => b.enactedTurn - a.enactedTurn);
  if (!list.length) return section("Enacted policies") + "\n  None yet.";
  const rows = list.map((p) => policyLine(g, p));
  const detail = list.slice(0, 8).map((p) => `  ${p.title} (${place(g, p.jurisdictionId)})\n${consequences(g, p)}`);
  return section("Enacted policies") + "\n" +
    table(["Policy", "Where", "Category", "Enacted", "Progress", "Delivery", "Net cost/yr", "Cost so far"], rows) +
    "\n\n" + detail.join("\n");
}

/** How each demographic group reacted to the last quarter (federal approval points). */
export function renderGroupResponses(g: GameState): string {
  const record = g.history[g.history.length - 1];
  const responses = record?.groupResponses ?? {};
  const groups = getScenario(g.scenarioId).groups;
  const rows = groups.map((grp) => [grp.name, signed(responses[grp.id] ?? 0, 2)]);
  const totalResponse = Object.values(responses).reduce((s, v) => s + v, 0);
  return section(`How groups reacted in ${record?.date ?? "the last quarter"}`) + "\n" +
    table(["Group", "Federal approval points"], rows) +
    `\n  Net economic and service effect on federal approval: ${signed(totalResponse, 2)} points` +
    "\n  (Workers weigh jobs, retirees prices, health and pensions, business owners taxes and investment, farmers agriculture.)";
}
