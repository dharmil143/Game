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
