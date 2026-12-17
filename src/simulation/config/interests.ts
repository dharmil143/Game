/**
 * Organised interests: national blocs that fund, endorse and pressure parties
 * (modules/interests/). Pure data.
 *
 * - ideology: where the interest stands; parties close to it start in favour;
 * - stakes: how much it cares about each bill template, −1 (fights it) .. +1
 *   (wants it); a repeal counts the repealed act's stake inversely;
 * - trade: its stake per unit of tariff cut in a trade agreement or trade-bloc
 *   membership Veridia signs (protected sectors lose, exporters gain);
 * - sanctions: its stake when Veridia imposes sanctions (lifting them counts inversely);
 * - base: the demographic groups that follow its endorsements, with weights;
 * - factions: the faction types tied to it, which share its verdicts on a party;
 * - funds: what it can give to parties per quarter, $;
 * - event: the crisis it starts against a government it resents (config/events.ts).
 */
import type { FactionType } from "../model/types.js";

export interface InterestDefinition {
  id: string;
  name: string;
  shortName: string;
  description: string;
  ideology: { economic: number; social: number };
  stakes: Readonly<Record<string, number>>;
  trade: number;
  sanctions: number;
  base: Readonly<Record<string, number>>;
  factions: readonly FactionType[];
  funds: number;
  event: string;
}

export const INTERESTS: readonly InterestDefinition[] = [
  {
    id: "unions", name: "Trade Union Congress", shortName: "Unions",
    description: "The federation of trade unions: wages, job security, public services and protection from imports.",
    ideology: { economic: -0.55, social: 0.05 },
    stakes: {
      "fair-wages": 1, "labour-flexibility": -1, "social-security": 0.6, "welfare-reform": -0.6, "hospital-investment": 0.4,
      "health-efficiency": -0.7, "trade-protection": 0.5, "free-trade": -0.5, "tax-fairness": 0.4, "industrial-fund": 0.5,
      "administration-reform": -0.6, "schools-skills": 0.3, "school-choice": -0.3,
    },
    trade: -0.5, sanctions: 0,
    base: { "industrial-workers": 0.7, "service-workers": 0.4, "public-sector": 0.4 },
    factions: ["socialist"], funds: 450_000, event: "industrial-action",
  },
  {
    id: "business", name: "Business Council", shortName: "Business",
    description: "Employers and corporate Veridia: lower taxes, flexible labour markets and open trade.",
    ideology: { economic: 0.6, social: 0.05 },
    stakes: {
      "business-competitiveness": 1, "tax-fairness": -1, "labour-flexibility": 0.8, "fair-wages": -0.7, "free-trade": 0.7,
      "trade-protection": -0.4, "tax-relief": 0.4, "skilled-migration": 0.5, "border-security": -0.3, "health-efficiency": 0.3,
      "infrastructure-standards": 0.2, "regional-infrastructure": 0.2,
    },
    trade: 0.8, sanctions: -0.5,
    base: { "small-business": 1, "urban-professionals": 0.3 },
    factions: ["liberal"], funds: 800_000, event: "investment-strike",
  },
  {
    id: "farmers", name: "Farmers' Federation", shortName: "Farmers",
    description: "Farm owners and rural co-operatives: farm support, rural roads and protection from cheap imports.",
    ideology: { economic: 0.15, social: 0.45 },
    stakes: {
      "farm-support": 1, "nature-protection": -0.7, "trade-protection": 0.6, "free-trade": -0.8, "regional-infrastructure": 0.5,
      "clean-energy": -0.3, "disaster-resilience": 0.4, "property-tax-relief": 0.4,
    },
    trade: -0.8, sanctions: -0.4,
    base: { "rural-farmers": 1 },
    factions: ["regionalist"], funds: 300_000, event: "farm-blockades",
  },
  {
    id: "climate", name: "Climate Coalition", shortName: "Climate",
    description: "Environmental groups and climate campaigners: clean energy, nature and public transport.",
    ideology: { economic: -0.3, social: -0.6 },
    stakes: {
      "clean-energy": 1, "energy-security": -0.9, "nature-protection": 1, "public-transport": 0.6, "affordable-housing": 0.2,
      "free-trade": -0.1,
    },
    trade: -0.1, sanctions: 0,
    base: { "young-adults": 0.8, "urban-professionals": 0.4 },
    factions: ["environmentalist"], funds: 200_000, event: "climate-protests",
  },
  {
    id: "energy", name: "Energy and Resources Council", shortName: "Energy",
    description: "Gas, coal and mining companies: domestic production, cheap power and few environmental limits.",
    ideology: { economic: 0.45, social: 0.35 },
    stakes: { "energy-security": 1, "clean-energy": -1, "nature-protection": -0.6, "free-trade": 0.2, "business-competitiveness": 0.4 },
    trade: 0.3, sanctions: -0.3,
    base: { "industrial-workers": 0.2, "rural-farmers": 0.2 },
    factions: ["nationalist"], funds: 500_000, event: "energy-warnings",
  },
  {
    id: "seniors", name: "Seniors' Association", shortName: "Seniors",
    description: "Retirees' organisations: pensions, hospitals and safe communities.",
    ideology: { economic: -0.05, social: 0.4 },
    stakes: {
      "social-security": 0.9, "welfare-reform": -0.6, "hospital-investment": 0.8, "health-efficiency": -0.4, "community-safety": 0.4,
      "property-tax-relief": 0.3,
    },
    trade: 0, sanctions: 0,
    base: { retirees: 1 },
    factions: ["conservative"], funds: 150_000, event: "pensioner-protests",
  },
];

export const INTEREST_IDS = INTERESTS.map((i) => i.id);

export function interestDefinition(id: string): InterestDefinition {
  const def = INTERESTS.find((i) => i.id === id);
  if (!def) throw new Error(`Unknown interest ${id}`);
  return def;
}
