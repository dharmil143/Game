/**
 * Constitutional division of powers between the federation and the states.
 * Every policy area belongs to exactly one level; "shared" areas may be acted
 * on by both. The type forces this table to cover every PolicyArea.
 */
import { DEPARTMENTS, FEDERAL_TAXES, STATE_TAXES, type DepartmentId, type PolicyArea, type PowerLevel, type TaxId } from "../model/types.js";

export const POWERS: Readonly<Record<PolicyArea, PowerLevel>> = {
  defense: "federal",
  foreignAffairs: "federal",
  monetaryPolicy: "federal",
  immigration: "federal",
  nationalTaxation: "federal",
  interstateCommerce: "federal",
  infrastructureStandards: "federal",
  welfare: "federal",

  statePolice: "state",
  regionalInfrastructure: "state",
  agriculture: "state",
  localTransport: "state",
  urbanPlanning: "state",
  stateAdministration: "state",
  stateTaxation: "state",

  education: "shared",
  healthcare: "shared",
  environment: "shared",
  energy: "shared",
  laborStandards: "shared",
  disasterManagement: "shared",
  economicDevelopment: "shared",
  housing: "shared",
};

/** Monetary policy is constitutionally delegated to the independent central bank. */
export const INDEPENDENT_AREAS: ReadonlySet<PolicyArea> = new Set(["monetaryPolicy"]);

export function canActOn(level: "federal" | "state", area: PolicyArea): boolean {
  if (INDEPENDENT_AREAS.has(area)) return false;
  const power = POWERS[area];
  return power === "shared" || power === level;
}

/** Cabinet portfolios. The first entry is the head of government. */
export const FEDERAL_PORTFOLIOS = [
  "Prime Minister",
  "Finance",
  "Foreign Affairs",
  "Defence",
  "Home Affairs & Immigration",
  "Health",
  "Education",
  "Environment & Energy",
  "Labour & Industry",
  "Infrastructure & Trade",
  "Agriculture & Regions",
  "Justice",
] as const;

export const STATE_PORTFOLIOS = [
  "Chief Minister",
  "State Treasury",
  "Police",
  "Health",
  "Education",
  "Transport & Infrastructure",
  "Agriculture & Land",
  "Planning",
] as const;

/**
 * Policy areas each portfolio is responsible for. A bill or question in an area
 * goes to the minister holding the matching portfolio, or to the head of
 * government when no portfolio covers it. This also defines each coalition
 * party's responsibilities under an agreement.
 */
export const PORTFOLIO_AREAS: Readonly<Record<string, readonly PolicyArea[]>> = {
  "Prime Minister": ["foreignAffairs"],
  Finance: ["nationalTaxation", "welfare"],
  "Foreign Affairs": ["foreignAffairs"],
  Defence: ["defense"],
  "Home Affairs & Immigration": ["immigration", "disasterManagement"],
  Health: ["healthcare"],
  Education: ["education"],
  "Environment & Energy": ["environment", "energy"],
  "Labour & Industry": ["laborStandards", "economicDevelopment"],
  "Infrastructure & Trade": ["infrastructureStandards", "interstateCommerce", "housing"],
  "Agriculture & Regions": [],
  Justice: [],

  "Chief Minister": ["stateAdministration", "laborStandards"],
  "State Treasury": ["economicDevelopment", "stateTaxation"],
  Police: ["statePolice", "disasterManagement"],
  "Transport & Infrastructure": ["regionalInfrastructure", "localTransport"],
  "Agriculture & Land": ["agriculture", "environment"],
  Planning: ["urbanPlanning", "energy", "housing"],
};

export function portfoliosFor(level: "federal" | "state"): readonly string[] {
  return level === "federal" ? FEDERAL_PORTFOLIOS : STATE_PORTFOLIOS;
}

/** The portfolio responsible for an area at a level, or the head-of-government post. */
export function portfolioForArea(level: "federal" | "state", area: PolicyArea): string {
  const list = portfoliosFor(level);
  return list.slice(1).find((p) => PORTFOLIO_AREAS[p]?.includes(area)) ?? (list[0] as string);
}

// --- Fiscal powers (Milestone 3) -------------------------------------------------

/**
 * Departments each level may fund. Defence and income support (welfare) are
 * federal; policing is mostly state but the federation funds border and
 * emergency services from "safety" too.
 */
const STATE_DEPARTMENTS: ReadonlySet<DepartmentId> = new Set(
  DEPARTMENTS.filter((d) => d !== "welfare" && d !== "defence"),
);

export function departmentsFor(level: "federal" | "state"): readonly DepartmentId[] {
  return level === "federal" ? DEPARTMENTS : DEPARTMENTS.filter((d) => STATE_DEPARTMENTS.has(d));
}

export function canFund(level: "federal" | "state", department: DepartmentId): boolean {
  return level === "federal" || STATE_DEPARTMENTS.has(department);
}

/** Taxes each level may levy. Federal and state tax bases never overlap. */
export function taxesFor(level: "federal" | "state"): readonly TaxId[] {
  return level === "federal" ? FEDERAL_TAXES : STATE_TAXES;
}

export function canLevy(level: "federal" | "state", tax: TaxId): boolean {
  return (taxesFor(level) as readonly string[]).includes(tax);
}
