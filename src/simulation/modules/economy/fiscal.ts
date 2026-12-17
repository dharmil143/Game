/**
 * Public finances: tax bases, revenue, department outlays and the quarterly
 * accounts of every government. Federal and state finances are separate:
 * each level levies only its own taxes (config/powers.ts) and funds only its
 * own departments.
 *
 * Tax bases (annual $, per state; federal bases are the sum over states):
 *   household income = wageShare × GDP × (1 − e_u·(u − u_nat)/100)      income tax
 *   profits          = profitShare × GDP × (1 + c_p·(g − g*)/100)       corporate tax
 *   imports          = M                                               customs
 *   consumption      = C                                               sales tax
 *   property         = propertyBase × GDP                              property tax
 *   vehicles         = vehicleBase × GDP                               vehicle and registration fees
 *   GDP                                                                other revenue
 *   revenue = rate × base
 *
 * Outlays: a department's annual spending is its ratio × planned GDP, where
 * planned GDP is last quarter's GDP grown at trend and inflation (budgets are
 * set before the quarter's output is known). Income support (welfare) rises
 * with national unemployment above the NAIRU and is paid to households, so it
 * is a transfer, not government purchases. Federal purchases are spread over
 * the states by population, welfare by need.
 *
 * Accounts (quarterly $):
 *   federal deficit = Σ spending + equalisation transfers + payments abroad + interest − Σ revenue
 * Payments abroad (humanitarian aid, dues to international organisations) are
 * transfers out of the country: an outlay, never government purchases.
 * The customs base excludes imports from trade-agreement and bloc partners
 * (in proportion to the preference).
 *   state deficit   = Σ spending + interest − Σ revenue − transfer received
 * Equalisation transfers appear once as a federal outlay and once as state
 * income; they are never counted as purchases, so consolidated spending and
 * GDP do not double-count them.
 */
import { targetedGrants } from "../federal-state/grants.js";
import { getScenario } from "../../config/index.js";
import { aidPaid, customsPreference, duesPaid } from "../international/world.js";
import { PARAMS } from "../../config/parameters.js";
import { canFund, canLevy, departmentsFor, taxesFor } from "../../config/powers.js";
import { clamp, must, sum } from "../../core/math.js";
import {
  FEDERAL,
  type BudgetAccounts,
  type DepartmentId,
  type FederalBudget,
  type GameState,
  type JurisdictionId,
  type PolicyEffects,
  type State,
  type StateBudget,
  type TaxId,
  VERIDIA,
} from "../../model/types.js";
import { levelOf, nationalUnemployment, populationWeights, statesIn, statesOf } from "../../selectors.js";

const T = PARAMS.taxes;
const E = PARAMS.economy;

// --- Tax bases ------------------------------------------------------------------

/** Annual base of a tax in one state, $. */
export function stateTaxBase(state: State, tax: TaxId): number {
  const eco = state.economy;
  const y = eco.gdp;
  switch (tax) {
    case "incomeTax":
      return T.wageShare * y * Math.max(0.5, 1 - (T.unemploymentWageElasticity * (eco.unemployment - eco.naturalUnemployment)) / 100);
    case "corporateTax":
      return T.profitShare * y * clamp(1 + (T.profitCyclicality * (eco.realGrowth - E.trendGrowth)) / 100, 0.5, 1.5);
    case "customs":
      return eco.demand.imports * y;
    case "salesTax":
      return eco.demand.consumption * y;
    case "propertyTax":
      return T.propertyBase * y;
    case "vehicleFees":
      return T.vehicleBase * y;
    case "otherFederal":
    case "otherState":
      return y;
  }
}

/** Annual base of a tax in a jurisdiction (federal bases sum over the states). */
export function taxBase(game: GameState, j: JurisdictionId, tax: TaxId): number {
  const base = sum(statesIn(game, j).map((s) => stateTaxBase(s, tax)));
  // Imports from trade-agreement and bloc partners enter duty-free (international/world.ts).
  return tax === "customs" ? base * (1 - customsPreference(game, getScenario(game.scenarioId))) : base;
}

export function budgetOf(game: GameState, j: JurisdictionId): FederalBudget | StateBudget {
  return j === FEDERAL ? game.federal.budget : must(game.states, j, "state").budget;
}

export function taxRate(budget: FederalBudget | StateBudget, tax: TaxId): number {
  return (budget.taxRates as Partial<Record<TaxId, number>>)[tax] ?? 0;
}

/** Annual revenue a jurisdiction's tax rates raise on the current bases, $ by tax. */
export function revenueByTax(game: GameState, j: JurisdictionId, budget = budgetOf(game, j)): Partial<Record<TaxId, number>> {
  const out: Partial<Record<TaxId, number>> = {};
  for (const tax of taxesFor(levelOf(j))) out[tax] = taxRate(budget, tax) * taxBase(game, j, tax);
  return out;
}

/** Own-source revenue as a fraction of the jurisdiction's GDP, at current bases. */
export function revenueRatio(game: GameState, j: JurisdictionId, budget = budgetOf(game, j)): number {
  const gdp = sum(statesIn(game, j).map((s) => s.economy.gdp));
  return sum(Object.values(revenueByTax(game, j, budget)).map((v) => v ?? 0)) / gdp;
}

export function totalSpendingRatio(budget: FederalBudget | StateBudget): number {
  return sum(Object.values(budget.spending).map((v) => v ?? 0));
}

// --- Planned GDP and outlays ---------------------------------------------------------

/** GDP a state's budget plans on for the coming quarter (annual $). */
export function plannedGdp(state: State, inflation: number): number {
  return state.economy.gdp * (1 + (E.trendGrowth + inflation) / 400);
}

export function plannedNationalGdp(game: GameState): number {
  return sum(statesOf(game).map((s) => plannedGdp(s, game.economy.inflation)));
}

/** Multiplier on welfare spending from unemployment above the NAIRU (automatic stabiliser). */
export function welfareCycle(game: GameState): number {
  return Math.max(0.5, 1 + PARAMS.welfareCyclicality * (nationalUnemployment(game) - E.nairu));
}

/**
 * Annual federal outlay of each department, $, budgeted on `base` (the snapshot
 * the quarter starts from). Welfare follows unemployment.
 */
export function federalOutlays(base: GameState, budget: FederalBudget): Partial<Record<DepartmentId, number>> {
  const planned = plannedNationalGdp(base);
  const out: Partial<Record<DepartmentId, number>> = {};
  for (const d of departmentsFor("federal")) {
    const ratio = budget.spending[d] ?? 0;
    out[d] = ratio * planned * (d === "welfare" ? welfareCycle(base) : 1);
  }
  return out;
}

export function stateOutlays(baseState: State, inflation: number, budget: StateBudget): Partial<Record<DepartmentId, number>> {
  const planned = plannedGdp(baseState, inflation);
  const out: Partial<Record<DepartmentId, number>> = {};
  for (const d of departmentsFor("state")) out[d] = (budget.spending[d] ?? 0) * planned;
  return out;
}

/** Each state's share of federal income support: population weighted by relative unemployment. */
export function welfareShares(game: GameState): Record<string, number> {
  const u = nationalUnemployment(game);
  const w: Record<string, number> = {};
  for (const s of statesOf(game)) w[s.id] = s.economy.population * (0.7 + (0.3 * s.economy.unemployment) / u);
  const total = sum(Object.values(w));
  for (const k of Object.keys(w)) w[k] = must(w, k) / total;
  return w;
}

/**
 * Government purchases in a state (annual $): state department spending plus
 * the state's population share of federal purchases. Welfare (a household
 * transfer), interest and equalisation transfers are excluded.
 */
export function governmentPurchases(base: GameState, federal: FederalBudget, stateId: string, stateBudget: StateBudget): number {
  const baseState = must(base.states, stateId, "state");
  const fed = federalOutlays(base, federal);
  const federalPurchases = sum(Object.entries(fed).filter(([d]) => d !== "welfare").map(([, v]) => v ?? 0));
  const own = sum(Object.values(stateOutlays(baseState, base.economy.inflation, stateBudget)).map((v) => v ?? 0));
  return own + federalPurchases * must(populationWeights(base), stateId);
}

/** Income support paid to households in a state (annual $). */
export function welfareReceived(base: GameState, federal: FederalBudget, stateId: string): number {
  return (federalOutlays(base, federal).welfare ?? 0) * must(welfareShares(base), stateId);
}

/** Spending on a service's department reaching a state (annual $): its own plus its population share of the federal department. */
export function departmentSpendingIn(game: GameState, stateId: string, d: DepartmentId): number {
  const state = must(game.states, stateId, "state");
  const own = (state.budget.spending[d] ?? 0) * state.economy.gdp;
  const federal = (game.federal.budget.spending[d] ?? 0) * sum(statesOf(game).map((s) => s.economy.gdp)) * must(populationWeights(game), stateId);
  return own + federal;
}

// --- Household and business tax burdens --------------------------------------------

/** Taxes paid by households in a state at the given rates, fraction of its GDP. Bases from `state`. */
export function householdTaxBurden(state: State, federal: FederalBudget, own: StateBudget, levels: { federal: boolean; state: boolean } = { federal: true, state: true }): number {
  let paid = 0;
  if (levels.federal) paid += federal.taxRates.incomeTax * stateTaxBase(state, "incomeTax");
  if (levels.state) {
    paid += own.taxRates.salesTax * stateTaxBase(state, "salesTax");
    paid += own.taxRates.propertyTax * stateTaxBase(state, "propertyTax");
    paid += own.taxRates.vehicleFees * stateTaxBase(state, "vehicleFees");
  }
  return paid / state.economy.gdp;
}

export function corporateTaxBurden(state: State, federal: FederalBudget): number {
  return (federal.taxRates.corporateTax * stateTaxBase(state, "corporateTax")) / state.economy.gdp;
}

/**
 * Changes in fiscal policy between two quarters as they hit one state, fraction
 * of its GDP, measured on the earlier quarter's bases so only decisions count.
 */
export interface FiscalChange {
  household: number;
  householdFederal: number;
  householdState: number;
  corporate: number;
  /** Change in income support received, fraction of GDP (policy changes only). */
  welfare: number;
  /** Change in the customs rate, fraction. */
  customs: number;
}

export function fiscalChange(prev: GameState, next: GameState, stateId: string): FiscalChange {
  const before = must(prev.states, stateId, "state");
  const pf = prev.federal.budget;
  const nf = next.federal.budget;
  const ps = before.budget;
  const ns = must(next.states, stateId, "state").budget;
  const fed = { federal: true, state: false };
  const st = { federal: false, state: true };
  const householdFederal = householdTaxBurden(before, nf, ps, fed) - householdTaxBurden(before, pf, ps, fed);
  const householdState = householdTaxBurden(before, nf, ns, st) - householdTaxBurden(before, nf, ps, st);
  return {
    household: householdFederal + householdState,
    householdFederal,
    householdState,
    corporate: corporateTaxBurden(before, nf) - corporateTaxBurden(before, pf),
    welfare: (welfareReceived(prev, nf, stateId) - welfareReceived(prev, pf, stateId)) / before.economy.gdp,
    customs: nf.taxRates.customs - pf.taxRates.customs,
  };
}

// --- Accounts -------------------------------------------------------------------

/** Federal accounts for the quarter: outlays budgeted on `base`, revenue on `game`'s economy. */
export function federalAccounts(base: GameState, game: GameState): BudgetAccounts {
  const fb = game.federal.budget;
  const spending = quarterly(federalOutlays(base, fb));
  const revenue = quarterly(revenueByTax(game, FEDERAL));
  // Equalisation plus targeted grants (emergency assistance, programme grants).
  const transfers = (fb.transferRatio * sum(statesOf(game).map((s) => s.economy.gdp)) + sum(Object.values(targetedGrants(game)))) / 4;
  const interest = (fb.debt * fb.effectiveInterestRate) / 400;
  // Aid and dues paid abroad: outlays of the federation, never purchases (not in G).
  const abroad = aidPaid(game, VERIDIA) + duesPaid(game, getScenario(game.scenarioId));
  return { revenue, spending, transfers, abroad, interest, deficit: total(spending) + transfers + abroad + interest - total(revenue) };
}

export function stateAccounts(base: GameState, game: GameState, stateId: string, transfer: number, interestRate: number): BudgetAccounts {
  const state = must(game.states, stateId, "state");
  const spending = quarterly(stateOutlays(must(base.states, stateId, "state"), base.economy.inflation, state.budget));
  const revenue = quarterly(revenueByTax(game, stateId));
  const interest = (state.budget.debt * interestRate) / 400;
  return { revenue, spending, transfers: transfer, abroad: 0, interest, deficit: total(spending) + interest - total(revenue) - transfer };
}

function quarterly<K extends string>(annual: Partial<Record<K, number>>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const [k, v] of Object.entries(annual) as Array<[K, number | undefined]>) out[k] = (v ?? 0) / 4;
  return out;
}

export function total(record: Partial<Record<string, number>>): number {
  return sum(Object.values(record).map((v) => v ?? 0));
}

/**
 * Consolidated government spending in a quarter, $: federal and state outlays
 * with equalisation transfers netted out (they are spent once, by the states).
 */
export function consolidatedSpending(game: GameState): number {
  const fed = game.federal.budget.accounts;
  const states = statesOf(game).map((s) => total(s.budget.accounts.spending) + s.budget.accounts.interest);
  return total(fed.spending) + fed.interest + fed.transfers + fed.abroad + sum(states) - sum(statesOf(game).map((s) => s.budget.accounts.transfers));
}

// --- Policy fiscal effects ------------------------------------------------------------

/** Annual cost of a policy's budget changes, $ (positive = worsens the balance), on current bases. */
export function fiscalImpact(game: GameState, j: JurisdictionId, effects: Pick<PolicyEffects, "spending" | "taxes">): number {
  const gdp = sum(statesIn(game, j).map((s) => s.economy.gdp));
  const spending = (total(effects.spending) / 100) * gdp;
  const revenue = sum(Object.entries(effects.taxes).map(([tax, change]) => ((change ?? 0) / 100) * taxBase(game, j, tax as TaxId)));
  return spending - revenue;
}

/** Spending change of a policy, pp of GDP. */
export function spendingChangePp(effects: PolicyEffects): number {
  return total(effects.spending);
}

/** Revenue change of a policy, pp of the jurisdiction's GDP. */
export function revenueChangePp(game: GameState, j: JurisdictionId, effects: PolicyEffects): number {
  const gdp = sum(statesIn(game, j).map((s) => s.economy.gdp));
  return (100 * sum(Object.entries(effects.taxes).map(([tax, change]) => ((change ?? 0) / 100) * taxBase(game, j, tax as TaxId)))) / gdp;
}

/** Whether a policy's budget changes stay within the legislating level's powers. */
export function withinFiscalPowers(j: JurisdictionId, effects: PolicyEffects): boolean {
  const level = levelOf(j);
  return Object.keys(effects.spending).every((d) => canFund(level, d as DepartmentId)) &&
    Object.keys(effects.taxes).every((t) => canLevy(level, t as TaxId));
}

/** Apply budget changes to a jurisdiction's budget (spending pp of GDP, taxes in rate points). */
export function applyBudgetChanges(budget: FederalBudget | StateBudget, spending: Partial<Record<DepartmentId, number>>, taxes: Partial<Record<TaxId, number>>): void {
  for (const [d, change] of Object.entries(spending) as Array<[DepartmentId, number | undefined]>) {
    budget.spending[d] = Math.max(0, (budget.spending[d] ?? 0) + (change ?? 0) / 100);
  }
  const rates = budget.taxRates as Partial<Record<TaxId, number>>;
  for (const [t, change] of Object.entries(taxes) as Array<[TaxId, number | undefined]>) {
    rates[t] = clamp((rates[t] ?? 0) + (change ?? 0) / 100, 0, T.maxRates[t]);
  }
}

/**
 * Spread an across-the-board change (pp of GDP) over every department in
 * proportion to its size, and over every tax in proportion to its yield.
 */
export function proportionalChanges(game: GameState, j: JurisdictionId, spendingPp: number, revenuePp: number): { spending: Partial<Record<DepartmentId, number>>; taxes: Partial<Record<TaxId, number>> } {
  const budget = budgetOf(game, j);
  const spending: Partial<Record<DepartmentId, number>> = {};
  const totalSpending = totalSpendingRatio(budget);
  for (const d of departmentsFor(levelOf(j))) {
    const share = totalSpending > 0 ? (budget.spending[d] ?? 0) / totalSpending : 0;
    if (share > 0 && spendingPp !== 0) spending[d] = spendingPp * share;
  }
  const taxes: Partial<Record<TaxId, number>> = {};
  const ratio = revenueRatio(game, j, budget);
  if (revenuePp !== 0 && ratio > 0) {
    // Scaling every rate by (1 + Δ/R) raises Δ pp of GDP on current bases.
    for (const t of taxesFor(levelOf(j))) taxes[t] = 100 * taxRate(budget, t) * (revenuePp / 100 / ratio);
  }
  return { spending, taxes };
}
