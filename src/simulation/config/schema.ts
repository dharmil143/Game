/**
 * Zod schemas for static scenario configuration.
 *
 * A scenario is pure data. `validateScenario` checks both its shape and the
 * cross-field rules (seat totals, shares summing to 1, ids that exist), so a
 * broken configuration fails at start-up instead of producing a wrong world.
 */
import { z } from "zod";
import { DEPARTMENTS, FACTION_TYPES, GOVERNMENT_TYPES, ORGANIZATION_KINDS, POLICY_AREAS, SECTORS, SERVICES, STRATEGIC_INTERESTS } from "../model/types.js";
import { sum } from "../core/math.js";

const unit = z.number().min(-1).max(1);
const fraction = z.number().min(0).max(1);
const id = z.string().regex(/^[a-z][a-z0-9-]*$/, "ids are lower-case slugs");

export const PolicyAreaSchema = z.enum(POLICY_AREAS);
export const SectorSchema = z.enum(SECTORS);
export const ServiceSchema = z.enum(SERVICES);
export const DepartmentSchema = z.enum(DEPARTMENTS);
export const IdeologySchema = z.object({ economic: unit, social: unit });

const weight = z.number().nonnegative();

/**
 * What a demographic group reacts to, as weights (1 = the average reaction).
 * See modules/opinion/groups.ts for the response each weight scales.
 */
export const ConcernsSchema = z.object({
  /** Rising unemployment. */
  jobs: weight.default(1),
  /** Growth above or below trend. */
  growth: weight.default(1),
  /** Inflation above the tolerance (purchasing power). */
  prices: weight.default(1),
  /** Taxes paid by households (income, sales, property, vehicle). */
  taxes: weight.default(1),
  /** Business conditions: corporate tax and investment. */
  business: weight.default(0),
  /** Income support and pensions. */
  welfare: weight.default(0),
  /** Satisfaction with particular public services. */
  services: z.partialRecord(ServiceSchema, weight).default({}),
  /** Fortunes of particular sectors (the group's livelihood). */
  sectors: z.partialRecord(SectorSchema, weight).default({}),
});

export const DemographicGroupSchema = z.object({
  id,
  name: z.string(),
  ideology: IdeologySchema,
  /** How strongly the group reacts to economic conditions (1 = average). */
  economicSensitivity: z.number().positive(),
  /** Relative importance of policy areas to the group; normalised when used. */
  priorities: z.partialRecord(PolicyAreaSchema, z.number().nonnegative()),
  concerns: ConcernsSchema.default(ConcernsSchema.parse({})),
});

export const FactionConfigSchema = z.object({
  id,
  name: z.string(),
  type: z.enum(FACTION_TYPES),
  priorities: z.array(PolicyAreaSchema).min(1).max(4),
  ideology: IdeologySchema,
  strength: fraction,
});

export const PartyConfigSchema = z.object({
  id,
  name: z.string().min(1),
  shortName: z.string().min(1).max(8),
  scope: z.enum(["national", "regional"]),
  homeStateId: id.nullable(),
  contestsFederalElections: z.boolean(),
  ideology: IdeologySchema,
  manifesto: z.object({
    priorities: z.array(PolicyAreaSchema).min(1),
    fiscalStance: unit,
  }),
  factions: z.array(FactionConfigSchema).min(1),
  /** Share of MPs who follow the whip when their faction disagrees (0..1). */
  discipline: fraction,
  initialFederalSeats: z.number().int().nonnegative(),
  /** National vote intention at game start, as a share of the national parties' vote (national parties sum to 1). */
  initialNationalSupport: fraction,
  /** Vote intention in the home state, for regional parties. */
  initialHomeStateSupport: fraction,
  members: z.number().int().nonnegative(),
  cash: z.number().nonnegative(),
});

export const StateConfigSchema = z.object({
  id,
  name: z.string(),
  capital: z.string(),
  /** Relative population; scaled so states sum to the national population. */
  populationWeight: z.number().positive(),
  /** GDP per capita relative to the national average (before normalisation). */
  productivityIndex: z.number().positive(),
  /** Unemployment relative to the national rate (before calibration). */
  unemploymentIndex: z.number().positive(),
  /** Permanent growth differential vs. the nation, annual percentage points. */
  structuralGrowth: z.number(),
  initialDebtRatio: fraction,
  /** Initial state deficit, fraction of state GDP. */
  initialDeficitRatio: z.number().min(-0.05).max(0.05),
  approval: z.number().min(0).max(100),
  assemblySeats: z.number().int().min(11),
  /** The state's own electoral threshold for its assembly; the country's when absent. */
  assemblyThreshold: fraction.optional(),
  termQuarters: z.number().int().min(4),
  nextElectionTurn: z.number().int().min(1),
  /** Opening quality of each public service, 0..100. */
  services: z.record(ServiceSchema, z.number().min(0).max(100)),
  /** Share of state GDP produced by each sector (sums to 1). */
  sectors: z.record(SectorSchema, fraction),
  /** Exposure to natural hazards (1 = average); drives floods, droughts and storms. */
  hazards: z.object({ flood: weight, drought: weight, storm: weight }).default({ flood: 1, drought: 1, storm: 1 }),
  demographics: z.record(id, fraction),
  /** States sharing a border. Used for party expansion (parties/expansion.ts); must be symmetric. */
  neighbours: z.array(id).default([]),
});

export const CountryConfigSchema = z.object({
  name: z.string(),
  startYear: z.number().int(),
  population: z.number().int().positive(),
  gdp: z.number().positive(),
  unemployment: z.number().positive(),
  inflation: z.number(),
  debtToGdp: z.number().nonnegative(),
  federalApproval: z.number().min(0).max(100),
  parliamentSeats: z.number().int().positive(),
  federalTermQuarters: z.number().int().min(4),
  nextFederalElectionTurn: z.number().int().min(1),
  /** Expenditure shares of GDP at the start. Government spending comes from the budgets, imports balance the identity. */
  demand: z.object({ consumption: fraction, investment: fraction, exports: fraction }),
  federalBudget: z.object({
    /** Federal revenue / GDP at the start. The residual "other federal revenue" rate is calibrated to hit it. */
    revenueRatio: fraction,
    taxRates: z.object({ incomeTax: fraction, corporateTax: fraction, customs: fraction }),
    /** Programme spending by department, fraction of GDP. */
    spending: z.partialRecord(DepartmentSchema, fraction),
    transferRatio: fraction,
    effectiveInterestRate: z.number().nonnegative(),
  }),
  stateBudget: z.object({
    /** Own-source revenue / state GDP at the start; "other state revenue" is calibrated to hit it. */
    revenueRatio: fraction,
    taxRates: z.object({ salesTax: fraction, propertyTax: fraction, vehicleFees: fraction }),
    /** How each state divides its spending among departments (sums to 1). The total is calibrated to the opening deficit. */
    spendingMix: z.partialRecord(DepartmentSchema, fraction),
  }),
  /** Minimum statewide vote share to win seats in a state assembly. */
  stateAssemblyThreshold: fraction,
  /** Minimum statewide vote share to win federal seats in that state. */
  federalThreshold: fraction,
});

export const RelationSchema = z.object({ a: id, b: id, value: z.number().min(-100).max(100) });

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

const PoliticalGroupSchema = z.object({
  id, name: z.string(), ideology: IdeologySchema, openness: unit, hawkishness: fraction, share: fraction,
});

export const ForeignCountryConfigSchema = z.object({
  id, name: z.string(), region: z.string(), neighbour: z.boolean(),
  population: z.number().positive(), gdp: z.number().positive(),
  potentialGrowth: z.number(), growth: z.number(), inflation: z.number(), inflationTarget: z.number(),
  unemployment: z.number().min(0), naturalUnemployment: z.number().min(0),
  governmentType: z.enum(GOVERNMENT_TYPES),
  /** Quarters between elections (or party congresses); null: none. */
  termQuarters: z.number().int().positive().nullable(),
  nextElectionTurn: z.number().int().positive().nullable(),
  stability: z.number().min(0).max(100), military: z.number().min(0).max(100),
  tariff: fraction, energyBalance: z.number().min(-1).max(1),
  groups: z.array(PoliticalGroupSchema).min(1),
  rulingGroupIds: z.array(id).min(1),
  leader: z.string(),
  sectors: z.array(SectorSchema).min(1),
  interests: z.array(z.enum(STRATEGIC_INTERESTS)).min(1),
  trade: z.object({ exportShare: fraction, importShare: fraction }),
  names: z.object({ given: z.array(z.string()).min(1), family: z.array(z.string()).min(1) }),
});

export const WorldConfigSchema = z
  .object({
    veridia: z.object({ military: z.number().min(0).max(100), region: z.string() }),
    countries: z.array(ForeignCountryConfigSchema).min(1),
    relations: z.array(z.object({ a: id, b: id, relations: z.number().min(-100).max(100), trust: z.number().min(0).max(100) })),
    organizations: z.array(z.object({
      id, name: z.string(), kind: z.enum(ORGANIZATION_KINDS), members: z.array(id), duesShareOfGdp: fraction, description: z.string(),
    })),
    disputes: z.array(z.object({ countries: z.tuple([id, id]), issue: z.string(), intensity: fraction })),
  })
  .superRefine((w, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const ids = new Set(["veridia", ...w.countries.map((c) => c.id)]);
    if (ids.size !== w.countries.length + 1) issue("country ids must be unique and not 'veridia'");
    const exportShare = sum(w.countries.map((c) => c.trade.exportShare));
    const importShare = sum(w.countries.map((c) => c.trade.importShare));
    if (exportShare >= 1 || importShare >= 1) issue("trade shares must leave room for the rest of the world");
    for (const c of w.countries) {
      if (!near(sum(c.groups.map((g) => g.share)), 1)) issue(`${c.id}: group shares must sum to 1`);
      const groups = new Set(c.groups.map((g) => g.id));
      for (const g of c.rulingGroupIds) if (!groups.has(g)) issue(`${c.id}: unknown ruling group ${g}`);
      if ((c.termQuarters === null) !== (c.nextElectionTurn === null)) issue(`${c.id}: term and next election go together`);
    }
    const pairs = new Set<string>();
    for (const r of w.relations) {
      if (!ids.has(r.a) || !ids.has(r.b) || r.a === r.b) issue(`relation ${r.a}/${r.b} is invalid`);
      const key = [r.a, r.b].sort().join("|");
      if (pairs.has(key)) issue(`relation ${key} given twice`);
      pairs.add(key);
    }
    for (const o of w.organizations) for (const m of o.members) if (!ids.has(m)) issue(`${o.id}: unknown member ${m}`);
    for (const d of w.disputes) for (const c of d.countries) if (!ids.has(c)) issue(`dispute: unknown country ${c}`);
  });

export const PollsterSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Sampling error, log-odds. */
  sd: z.number().nonnegative(),
});

export const ScenarioSchema = z
  .object({
    country: CountryConfigSchema,
    /** Polling firms. Each has a house effect drawn once per game (selectors.ts pollsOf). */
    pollsters: z.array(PollsterSchema).min(1).default([{ id: "poll", name: "Opinion poll", sd: 0.05 }]),
    groups: z.array(DemographicGroupSchema).min(1),
    states: z.array(StateConfigSchema).min(1),
    parties: z.array(PartyConfigSchema).min(2),
    relations: z.array(RelationSchema),
    world: WorldConfigSchema,
    /** Names a faction of each type takes when it walks out to found a party (parties/splits.ts), tried in order. */
    breakawayNames: z.record(z.enum(FACTION_TYPES), z.array(z.object({ name: z.string().min(3).max(60), shortName: z.string().min(2).max(8) })).min(1)),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    const stateIds = new Set(s.states.map((st) => st.id));
    const groupIds = new Set(s.groups.map((g) => g.id));
    const partyIds = new Set(s.parties.map((p) => p.id));

    if (stateIds.size !== s.states.length) issue("state ids must be unique");
    if (partyIds.size !== s.parties.length) issue("party ids must be unique");
    if (stateIds.has("federal")) issue('"federal" is reserved and cannot be a state id');
    for (const st of s.states) {
      for (const n of st.neighbours) {
        if (!stateIds.has(n) || n === st.id) issue(`${st.id}: unknown neighbour ${n}`);
        else if (!s.states.find((x) => x.id === n)!.neighbours.includes(st.id)) issue(`${st.id} borders ${n} but not the other way round`);
      }
    }

    const seats = sum(s.parties.map((p) => p.initialFederalSeats));
    if (seats !== s.country.parliamentSeats) {
      issue(`initial federal seats total ${seats}, expected ${s.country.parliamentSeats}`);
    }
    const nationalSupport = sum(s.parties.filter((p) => p.scope === "national").map((p) => p.initialNationalSupport));
    if (!near(nationalSupport, 1)) issue(`national support of national parties sums to ${nationalSupport}`);

    if (!near(sum(Object.values(s.country.stateBudget.spendingMix)), 1)) issue("state spending mix must sum to 1");
    for (const d of ["welfare", "defence"] as const) {
      if (s.country.stateBudget.spendingMix[d]) issue(`states cannot fund ${d}`);
    }
    for (const st of s.states) {
      if (!near(sum(Object.values(st.demographics)), 1)) issue(`${st.id}: demographics must sum to 1`);
      if (!near(sum(Object.values(st.sectors)), 1)) issue(`${st.id}: sector shares must sum to 1`);
      for (const g of Object.keys(st.demographics)) {
        if (!groupIds.has(g)) issue(`${st.id}: unknown demographic group ${g}`);
      }
    }
    for (const p of s.parties) {
      if (!near(sum(p.factions.map((f) => f.strength)), 1)) issue(`${p.id}: faction strengths must sum to 1`);
      if (p.scope === "regional" && (p.homeStateId === null || !stateIds.has(p.homeStateId))) {
        issue(`${p.id}: regional party needs a valid home state`);
      }
      if (p.scope === "national" && p.homeStateId !== null) issue(`${p.id}: national party has a home state`);
      if (p.scope === "regional" && p.initialNationalSupport !== 0) issue(`${p.id}: regional parties use initialHomeStateSupport`);
      if (p.initialFederalSeats > 0 && !p.contestsFederalElections) {
        issue(`${p.id}: holds federal seats but does not contest federal elections`);
      }
    }
    for (const r of s.relations) {
      if (!partyIds.has(r.a) || !partyIds.has(r.b)) issue(`relation references unknown party ${r.a}/${r.b}`);
    }
  });

export type ScenarioConfig = z.infer<typeof ScenarioSchema>;
export type PartyConfig = z.infer<typeof PartyConfigSchema>;
export type StateConfig = z.infer<typeof StateConfigSchema>;
export type DemographicGroup = z.infer<typeof DemographicGroupSchema>;
export type WorldConfig = z.infer<typeof WorldConfigSchema>;
export type ForeignCountryConfig = z.infer<typeof ForeignCountryConfigSchema>;

export function validateScenario(input: unknown): ScenarioConfig {
  return ScenarioSchema.parse(input);
}
