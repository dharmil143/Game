/**
 * Constitutional division of powers between the federation and the states.
 * Every policy area belongs to exactly one level; "shared" areas may be acted
 * on by both. The type forces this table to cover every PolicyArea.
 */
import type { PolicyArea, PowerLevel } from "../model/types.js";

export const POWERS: Readonly<Record<PolicyArea, PowerLevel>> = {
  defense: "federal",
  foreignAffairs: "federal",
  monetaryPolicy: "federal",
  immigration: "federal",
  nationalTaxation: "federal",
  interstateCommerce: "federal",
  infrastructureStandards: "federal",

  statePolice: "state",
  regionalInfrastructure: "state",
  agriculture: "state",
  localTransport: "state",
  urbanPlanning: "state",
  stateAdministration: "state",

  education: "shared",
  healthcare: "shared",
  environment: "shared",
  energy: "shared",
  laborStandards: "shared",
  disasterManagement: "shared",
  economicDevelopment: "shared",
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
  Finance: ["nationalTaxation"],
  "Foreign Affairs": ["foreignAffairs"],
  Defence: ["defense"],
  "Home Affairs & Immigration": ["immigration", "disasterManagement"],
  Health: ["healthcare"],
  Education: ["education"],
  "Environment & Energy": ["environment", "energy"],
  "Labour & Industry": ["laborStandards", "economicDevelopment"],
  "Infrastructure & Trade": ["infrastructureStandards", "interstateCommerce"],
  "Agriculture & Regions": [],
  Justice: [],

  "Chief Minister": ["stateAdministration", "laborStandards"],
  "State Treasury": ["economicDevelopment"],
  Police: ["statePolice", "disasterManagement"],
  "Transport & Infrastructure": ["regionalInfrastructure", "localTransport"],
  "Agriculture & Land": ["agriculture", "environment"],
  Planning: ["urbanPlanning", "energy"],
};

export function portfoliosFor(level: "federal" | "state"): readonly string[] {
  return level === "federal" ? FEDERAL_PORTFOLIOS : STATE_PORTFOLIOS;
}

/** The portfolio responsible for an area at a level, or the head-of-government post. */
export function portfolioForArea(level: "federal" | "state", area: PolicyArea): string {
  const list = portfoliosFor(level);
  return list.slice(1).find((p) => PORTFOLIO_AREAS[p]?.includes(area)) ?? (list[0] as string);
}
