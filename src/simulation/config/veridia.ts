/**
 * The Republic of Veridia opening scenario: static configuration only.
 * No logic lives here. Derived values (state GDP in dollars, regional party
 * support, initial state governments) are produced by `initializeWorld`.
 */
import type { ScenarioConfig } from "./schema.js";
import { WORLD } from "./world.js";

const groups: ScenarioConfig["groups"] = [
  {
    id: "urban-professionals",
    name: "Urban professionals",
    ideology: { economic: 0.15, social: -0.5 },
    economicSensitivity: 0.8,
    priorities: { economicDevelopment: 2, education: 2, environment: 1.5, healthcare: 1.5, urbanPlanning: 1, nationalTaxation: 2 },
    concerns: { jobs: 0.6, growth: 1.2, prices: 0.8, taxes: 1.2, business: 0.5, welfare: 0, services: { education: 1, health: 0.8, environment: 1, housing: 1, infrastructure: 0.6 }, sectors: { technology: 1 } },
  },
  {
    id: "industrial-workers",
    name: "Industrial workers",
    ideology: { economic: -0.45, social: 0.15 },
    economicSensitivity: 1.3,
    priorities: { laborStandards: 3, economicDevelopment: 2.5, healthcare: 2, energy: 1, education: 1.5 },
    concerns: { jobs: 1.6, growth: 0.8, prices: 1, taxes: 0.6, business: 0, welfare: 0.5, services: { health: 1, education: 0.5, safety: 0.5 }, sectors: { manufacturing: 1.5, energy: 0.5 } },
  },
  {
    id: "rural-farmers",
    name: "Farmers and rural households",
    ideology: { economic: 0.2, social: 0.45 },
    economicSensitivity: 1.0,
    priorities: { agriculture: 3.5, regionalInfrastructure: 2.5, localTransport: 1, healthcare: 1.5, nationalTaxation: 1.5 },
    concerns: { jobs: 0.6, growth: 0.6, prices: 1, taxes: 1, business: 0.3, welfare: 0.3, services: { infrastructure: 1.2, health: 0.8 }, sectors: { agriculture: 2 } },
  },
  {
    id: "public-sector",
    name: "Public-sector employees",
    ideology: { economic: -0.35, social: -0.25 },
    economicSensitivity: 0.7,
    priorities: { education: 3, healthcare: 3, laborStandards: 2, stateAdministration: 2 },
    concerns: { jobs: 0.6, growth: 0.5, prices: 1, taxes: 0.6, business: 0, welfare: 0.5, services: { health: 1.2, education: 1.5, safety: 0.5 }, sectors: {} },
  },
  {
    id: "retirees",
    name: "Retirees",
    ideology: { economic: 0.1, social: 0.4 },
    economicSensitivity: 0.6,
    priorities: { healthcare: 4.5, statePolice: 2, defense: 1.5, nationalTaxation: 1, disasterManagement: 1, welfare: 2 },
    concerns: { jobs: 0.2, growth: 0.4, prices: 1.8, taxes: 0.5, business: 0, welfare: 1.5, services: { health: 2, safety: 1 }, sectors: {} },
  },
  {
    id: "young-adults",
    name: "Students and young adults",
    ideology: { economic: -0.3, social: -0.6 },
    economicSensitivity: 1.1,
    priorities: { education: 3, environment: 3, urbanPlanning: 2, laborStandards: 2, housing: 2 },
    concerns: { jobs: 1.5, growth: 0.8, prices: 1, taxes: 0.4, business: 0, welfare: 0.3, services: { education: 1.5, housing: 1.5, environment: 1.2 }, sectors: { technology: 0.5 } },
  },
  {
    id: "small-business",
    name: "Small-business owners",
    ideology: { economic: 0.5, social: 0.2 },
    economicSensitivity: 1.2,
    priorities: { nationalTaxation: 3.5, economicDevelopment: 3, regionalInfrastructure: 1.5, localTransport: 1, statePolice: 1 },
    concerns: { jobs: 0.5, growth: 1.2, prices: 0.8, taxes: 1.2, business: 2, welfare: 0, services: { infrastructure: 0.6 }, sectors: { services: 0.8, construction: 0.5 } },
  },
  {
    id: "service-workers",
    name: "Service and low-income workers",
    ideology: { economic: -0.5, social: 0.25 },
    economicSensitivity: 1.4,
    priorities: { healthcare: 3, laborStandards: 3, statePolice: 1.5, education: 1.5, immigration: 1, welfare: 1.5 },
    concerns: { jobs: 1.6, growth: 0.6, prices: 1.4, taxes: 0.6, business: 0, welfare: 1.2, services: { health: 1, housing: 1, safety: 0.5 }, sectors: { services: 1 } },
  },
];

/** Demographic composition helper, in the fixed group order above. */
function mix(
  up: number, iw: number, rf: number, ps: number, ret: number, ya: number, sb: number, sw: number,
): Record<string, number> {
  return {
    "urban-professionals": up,
    "industrial-workers": iw,
    "rural-farmers": rf,
    "public-sector": ps,
    retirees: ret,
    "young-adults": ya,
    "small-business": sb,
    "service-workers": sw,
  };
}

/** Sector composition helper: agriculture, manufacturing, technology, construction, services, energy. */
function sectors(agr: number, man: number, tech: number, con: number, ser: number, en: number) {
  return { agriculture: agr, manufacturing: man, technology: tech, construction: con, services: ser, energy: en };
}

const states: ScenarioConfig["states"] = [
  {
    id: "northland", name: "Northland", capital: "Port Kessel",
    populationWeight: 3.4, productivityIndex: 0.92, unemploymentIndex: 1.19, structuralGrowth: -0.3,
    initialDebtRatio: 0.16, initialDeficitRatio: 0.012, approval: 44,
    assemblySeats: 61, termQuarters: 16, nextElectionTurn: 3,
    services: { education: 52, health: 50, infrastructure: 47, safety: 55, housing: 54, environment: 44 },
    sectors: sectors(0.04, 0.24, 0.05, 0.07, 0.5, 0.1),
    hazards: { flood: 1.0, drought: 0.6, storm: 1.3 },
    demographics: mix(0.08, 0.26, 0.10, 0.10, 0.17, 0.08, 0.09, 0.12),
    neighbours: ["highlands", "westland", "eastland", "centralia"],
  },
  {
    id: "eastland", name: "Eastland", capital: "Amberley",
    populationWeight: 5.1, productivityIndex: 1.05, unemploymentIndex: 0.97, structuralGrowth: 0.1,
    initialDebtRatio: 0.12, initialDeficitRatio: 0.008, approval: 49,
    assemblySeats: 81, termQuarters: 16, nextElectionTurn: 6,
    services: { education: 58, health: 57, infrastructure: 60, safety: 54, housing: 50, environment: 52 },
    sectors: sectors(0.03, 0.2, 0.1, 0.07, 0.55, 0.05),
    hazards: { flood: 0.8, drought: 0.6, storm: 1.0 },
    demographics: mix(0.14, 0.22, 0.05, 0.11, 0.15, 0.11, 0.09, 0.13),
    neighbours: ["northland", "centralia", "coastland"],
  },
  {
    id: "southland", name: "Southland", capital: "Mirela",
    populationWeight: 4.3, productivityIndex: 0.74, unemploymentIndex: 1.17, structuralGrowth: -0.2,
    initialDebtRatio: 0.19, initialDeficitRatio: 0.010, approval: 46,
    assemblySeats: 71, termQuarters: 16, nextElectionTurn: 9,
    services: { education: 47, health: 48, infrastructure: 44, safety: 58, housing: 56, environment: 57 },
    sectors: sectors(0.14, 0.1, 0.03, 0.07, 0.56, 0.1),
    hazards: { flood: 0.6, drought: 1.8, storm: 0.8 },
    demographics: mix(0.07, 0.10, 0.25, 0.10, 0.18, 0.08, 0.12, 0.10),
    neighbours: ["westland", "centralia", "riverland"],
  },
  {
    id: "westland", name: "Westland", capital: "Calder",
    populationWeight: 4.6, productivityIndex: 0.95, unemploymentIndex: 1.03, structuralGrowth: 0.0,
    initialDebtRatio: 0.14, initialDeficitRatio: 0.006, approval: 51,
    assemblySeats: 75, termQuarters: 16, nextElectionTurn: 4,
    services: { education: 55, health: 54, infrastructure: 56, safety: 57, housing: 53, environment: 49 },
    sectors: sectors(0.06, 0.22, 0.06, 0.07, 0.52, 0.07),
    hazards: { flood: 1.0, drought: 1.0, storm: 1.0 },
    demographics: mix(0.11, 0.24, 0.09, 0.10, 0.15, 0.10, 0.10, 0.11),
    neighbours: ["highlands", "northland", "centralia", "southland"],
  },
  {
    id: "centralia", name: "Centralia", capital: "Veridia City",
    populationWeight: 6.2, productivityIndex: 1.32, unemploymentIndex: 0.75, structuralGrowth: 0.5,
    initialDebtRatio: 0.09, initialDeficitRatio: 0.004, approval: 52,
    assemblySeats: 91, termQuarters: 16, nextElectionTurn: 11,
    services: { education: 66, health: 63, infrastructure: 68, safety: 52, housing: 41, environment: 55 },
    sectors: sectors(0.01, 0.08, 0.2, 0.08, 0.61, 0.02),
    hazards: { flood: 0.7, drought: 0.5, storm: 0.7 },
    demographics: mix(0.26, 0.08, 0.03, 0.18, 0.13, 0.14, 0.08, 0.10),
    neighbours: ["northland", "highlands", "westland", "eastland", "southland", "riverland"],
  },
  {
    id: "highlands", name: "Highlands", capital: "Tor Aven",
    populationWeight: 1.9, productivityIndex: 0.72, unemploymentIndex: 1.25, structuralGrowth: -0.4,
    initialDebtRatio: 0.21, initialDeficitRatio: 0.014, approval: 43,
    assemblySeats: 41, termQuarters: 20, nextElectionTurn: 2,
    services: { education: 49, health: 45, infrastructure: 39, safety: 63, housing: 58, environment: 62 },
    sectors: sectors(0.15, 0.08, 0.02, 0.06, 0.51, 0.18),
    hazards: { flood: 0.8, drought: 1.4, storm: 1.6 },
    demographics: mix(0.06, 0.08, 0.24, 0.11, 0.22, 0.07, 0.13, 0.09),
    neighbours: ["northland", "westland", "centralia"],
  },
  {
    id: "coastland", name: "Coastland", capital: "Bellhaven",
    populationWeight: 4.0, productivityIndex: 1.11, unemploymentIndex: 0.86, structuralGrowth: 0.4,
    initialDebtRatio: 0.11, initialDeficitRatio: 0.005, approval: 50,
    assemblySeats: 71, termQuarters: 16, nextElectionTurn: 7,
    services: { education: 60, health: 59, infrastructure: 62, safety: 53, housing: 45, environment: 58 },
    sectors: sectors(0.03, 0.12, 0.16, 0.08, 0.58, 0.03),
    hazards: { flood: 1.7, drought: 0.4, storm: 1.5 },
    demographics: mix(0.20, 0.12, 0.04, 0.12, 0.14, 0.13, 0.12, 0.13),
    neighbours: ["eastland", "riverland"],
  },
  {
    id: "riverland", name: "Riverland", capital: "Ostford",
    populationWeight: 3.0, productivityIndex: 0.80, unemploymentIndex: 1.11, structuralGrowth: -0.1,
    initialDebtRatio: 0.15, initialDeficitRatio: 0.009, approval: 47,
    assemblySeats: 61, termQuarters: 16, nextElectionTurn: 14,
    services: { education: 51, health: 52, infrastructure: 50, safety: 59, housing: 55, environment: 53 },
    sectors: sectors(0.09, 0.16, 0.04, 0.07, 0.56, 0.08),
    hazards: { flood: 1.9, drought: 1.0, storm: 0.8 },
    demographics: mix(0.08, 0.14, 0.20, 0.11, 0.17, 0.08, 0.11, 0.11),
    neighbours: ["centralia", "coastland", "southland"],
  },
];

const parties: ScenarioConfig["parties"] = [
  {
    id: "sdp", name: "Social Democratic Party", shortName: "SDP", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: -0.35, social: -0.2 },
    manifesto: { priorities: ["healthcare", "education", "laborStandards"], fiscalStance: -0.3 },
    factions: [
      { id: "sdp-unions", name: "Trade Union Wing", type: "socialist", priorities: ["laborStandards", "welfare", "healthcare"], ideology: { economic: -0.55, social: 0.0 }, strength: 0.4 },
      { id: "sdp-modernisers", name: "Modernisers", type: "moderate", priorities: ["education", "economicDevelopment", "healthcare"], ideology: { economic: -0.15, social: -0.3 }, strength: 0.45 },
      { id: "sdp-left", name: "Social Left", type: "progressive", priorities: ["welfare", "housing", "environment"], ideology: { economic: -0.6, social: -0.5 }, strength: 0.15 },
    ],
    discipline: 0.88,
    initialFederalSeats: 65, initialNationalSupport: 0.31, initialHomeStateSupport: 0,
    members: 145_000, cash: 14_000_000,
  },
  {
    id: "lib", name: "Liberal Party", shortName: "LIB", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: 0.4, social: -0.35 },
    manifesto: { priorities: ["economicDevelopment", "nationalTaxation", "education"], fiscalStance: 0.4 },
    factions: [
      { id: "lib-market", name: "Free Market Liberals", type: "liberal", priorities: ["nationalTaxation", "economicDevelopment", "interstateCommerce"], ideology: { economic: 0.6, social: -0.2 }, strength: 0.55 },
      { id: "lib-social", name: "Social Liberals", type: "progressive", priorities: ["education", "immigration", "healthcare"], ideology: { economic: 0.15, social: -0.55 }, strength: 0.45 },
    ],
    discipline: 0.85,
    initialFederalSeats: 42, initialNationalSupport: 0.205, initialHomeStateSupport: 0,
    members: 62_000, cash: 11_000_000,
  },
  {
    id: "cu", name: "Conservative Union", shortName: "CU", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: 0.55, social: 0.45 },
    manifesto: { priorities: ["statePolice", "nationalTaxation", "defense"], fiscalStance: 0.6 },
    factions: [
      { id: "cu-traditionalists", name: "Traditionalists", type: "conservative", priorities: ["statePolice", "defense", "education"], ideology: { economic: 0.45, social: 0.7 }, strength: 0.4 },
      { id: "cu-business", name: "Business Conservatives", type: "liberal", priorities: ["nationalTaxation", "economicDevelopment", "infrastructureStandards"], ideology: { economic: 0.7, social: 0.25 }, strength: 0.45 },
      { id: "cu-rural", name: "Rural Caucus", type: "conservative", priorities: ["agriculture", "regionalInfrastructure", "statePolice"], ideology: { economic: 0.3, social: 0.55 }, strength: 0.15 },
    ],
    discipline: 0.9,
    initialFederalSeats: 38, initialNationalSupport: 0.195, initialHomeStateSupport: 0,
    members: 98_000, cash: 13_000_000,
  },
  {
    id: "green", name: "Green Alliance", shortName: "GRN", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: -0.4, social: -0.65 },
    manifesto: { priorities: ["environment", "energy", "localTransport"], fiscalStance: -0.4 },
    factions: [
      { id: "green-realos", name: "Pragmatists", type: "environmentalist", priorities: ["environment", "energy", "localTransport"], ideology: { economic: -0.2, social: -0.55 }, strength: 0.6 },
      { id: "green-fundis", name: "Radicals", type: "environmentalist", priorities: ["environment", "welfare", "housing"], ideology: { economic: -0.65, social: -0.8 }, strength: 0.4 },
    ],
    discipline: 0.8,
    initialFederalSeats: 22, initialNationalSupport: 0.115, initialHomeStateSupport: 0,
    members: 41_000, cash: 4_500_000,
  },
  {
    id: "wp", name: "Workers' Party", shortName: "WP", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: -0.75, social: 0.0 },
    manifesto: { priorities: ["laborStandards", "healthcare", "economicDevelopment"], fiscalStance: -0.8 },
    factions: [
      { id: "wp-socialists", name: "Socialist Platform", type: "socialist", priorities: ["laborStandards", "welfare", "housing"], ideology: { economic: -0.85, social: -0.2 }, strength: 0.55 },
      { id: "wp-labourists", name: "Labourists", type: "socialist", priorities: ["laborStandards", "economicDevelopment", "healthcare"], ideology: { economic: -0.6, social: 0.25 }, strength: 0.45 },
    ],
    discipline: 0.86,
    initialFederalSeats: 18, initialNationalSupport: 0.095, initialHomeStateSupport: 0,
    members: 37_000, cash: 3_200_000,
  },
  {
    id: "nrp", name: "National Reform Party", shortName: "NRP", scope: "national",
    homeStateId: null, contestsFederalElections: true,
    ideology: { economic: 0.25, social: 0.75 },
    manifesto: { priorities: ["immigration", "statePolice", "nationalTaxation"], fiscalStance: 0.2 },
    factions: [
      { id: "nrp-nationalists", name: "Nationalists", type: "nationalist", priorities: ["immigration", "defense", "statePolice"], ideology: { economic: 0.1, social: 0.85 }, strength: 0.6 },
      { id: "nrp-reformers", name: "Anti-Establishment Reformers", type: "conservative", priorities: ["nationalTaxation", "stateAdministration", "immigration"], ideology: { economic: 0.45, social: 0.6 }, strength: 0.4 },
    ],
    discipline: 0.92,
    initialFederalSeats: 15, initialNationalSupport: 0.08, initialHomeStateSupport: 0,
    members: 29_000, cash: 3_800_000,
  },
  {
    id: "hrl", name: "Highlands Regional League", shortName: "HRL", scope: "regional",
    homeStateId: "highlands", contestsFederalElections: true,
    ideology: { economic: 0.15, social: 0.35 },
    manifesto: { priorities: ["regionalInfrastructure", "agriculture", "healthcare"], fiscalStance: -0.1 },
    factions: [
      { id: "hrl-autonomists", name: "Autonomists", type: "regionalist", priorities: ["regionalInfrastructure", "stateAdministration", "economicDevelopment"], ideology: { economic: 0.1, social: 0.3 }, strength: 0.6 },
      { id: "hrl-farmers", name: "Farmers' Wing", type: "regionalist", priorities: ["agriculture", "regionalInfrastructure", "environment"], ideology: { economic: 0.25, social: 0.45 }, strength: 0.4 },
    ],
    discipline: 0.82,
    initialFederalSeats: 0, initialNationalSupport: 0, initialHomeStateSupport: 0.22,
    members: 9_000, cash: 900_000,
  },
  {
    id: "cpa", name: "Coastland People's Alliance", shortName: "CPA", scope: "regional",
    homeStateId: "coastland", contestsFederalElections: true,
    ideology: { economic: -0.15, social: -0.15 },
    manifesto: { priorities: ["economicDevelopment", "localTransport", "environment"], fiscalStance: -0.2 },
    factions: [
      { id: "cpa-civic", name: "Civic Regionalists", type: "regionalist", priorities: ["regionalInfrastructure", "education", "urbanPlanning"], ideology: { economic: -0.1, social: -0.2 }, strength: 0.7 },
      { id: "cpa-port", name: "Port Workers", type: "moderate", priorities: ["laborStandards", "interstateCommerce", "regionalInfrastructure"], ideology: { economic: -0.4, social: 0.05 }, strength: 0.3 },
    ],
    discipline: 0.84,
    initialFederalSeats: 0, initialNationalSupport: 0, initialHomeStateSupport: 0.14,
    members: 12_000, cash: 1_100_000,
  },
];

/** Symmetric party relations; unspecified pairs default to 0. */
const relations: ScenarioConfig["relations"] = [
  { a: "sdp", b: "green", value: 40 },
  { a: "sdp", b: "wp", value: 20 },
  { a: "sdp", b: "lib", value: 5 },
  { a: "sdp", b: "cu", value: -15 },
  { a: "sdp", b: "nrp", value: -70 },
  { a: "lib", b: "cu", value: 30 },
  { a: "lib", b: "wp", value: -45 },
  { a: "lib", b: "nrp", value: -55 },
  { a: "cu", b: "nrp", value: -10 },
  { a: "cu", b: "wp", value: -60 },
  { a: "cu", b: "green", value: -30 },
  { a: "green", b: "wp", value: 25 },
  { a: "green", b: "nrp", value: -80 },
  { a: "wp", b: "nrp", value: -60 },
  { a: "hrl", b: "cu", value: 20 },
  { a: "cpa", b: "sdp", value: 25 },
  { a: "cpa", b: "green", value: 15 },
  { a: "cpa", b: "lib", value: 10 },
];

export const VERIDIA: ScenarioConfig = {
  pollsters: [
    { id: "meridian", name: "Meridian Research", sd: 0.035 },
    { id: "civic-pulse", name: "Civic Pulse", sd: 0.06 },
    { id: "northgate", name: "Northgate Polling", sd: 0.045 },
  ],
  country: {
    name: "Republic of Veridia",
    startYear: 2027,
    population: 32_500_000,
    gdp: 285_000_000_000,
    unemployment: 7.2,
    inflation: 4.1,
    debtToGdp: 0.62,
    federalApproval: 48,
    parliamentSeats: 200,
    federalTermQuarters: 16,
    nextFederalElectionTurn: 12,
    demand: { consumption: 0.58, investment: 0.2, exports: 0.32 },
    federalBudget: {
      revenueRatio: 0.215,
      taxRates: { incomeTax: 0.2, corporateTax: 0.24, customs: 0.06 },
      // 18.5 % of GDP in programme spending, as at the start of Milestone 1.
      spending: {
        welfare: 0.07, health: 0.035, education: 0.012, infrastructure: 0.012, safety: 0.006,
        housing: 0.004, environment: 0.004, defence: 0.016, industry: 0.008, administration: 0.018,
      },
      transferRatio: 0.035,
      effectiveInterestRate: 3.6,
    },
    stateBudget: {
      revenueRatio: 0.07,
      taxRates: { salesTax: 0.05, propertyTax: 0.009, vehicleFees: 0.025 },
      spendingMix: {
        health: 0.28, education: 0.3, infrastructure: 0.14, safety: 0.12,
        housing: 0.04, environment: 0.03, industry: 0.03, administration: 0.06,
      },
    },
    stateAssemblyThreshold: 0.05,
    federalThreshold: 0.03,
  },
  groups,
  states,
  parties,
  relations,
  world: WORLD,
  breakawayNames: {
    moderate: [{ name: "Centre Alliance", shortName: "CA" }, { name: "Civic Centre", shortName: "CIV" }],
    progressive: [{ name: "Progressive Alliance", shortName: "PA" }, { name: "New Progressives", shortName: "NPR" }],
    conservative: [{ name: "Heritage Party", shortName: "HER" }, { name: "True Conservatives", shortName: "TC" }],
    socialist: [{ name: "Left Alternative", shortName: "LA" }, { name: "Labour Front", shortName: "LF" }],
    liberal: [{ name: "Free Democrats", shortName: "FD" }, { name: "Liberal Reform", shortName: "LR" }],
    nationalist: [{ name: "Veridia First", shortName: "VF" }, { name: "Patriotic Movement", shortName: "PM" }],
    regionalist: [{ name: "Provincial League", shortName: "PL" }, { name: "Home Rule Party", shortName: "HRP" }],
    environmentalist: [{ name: "Ecology Party", shortName: "ECO" }, { name: "Green Left", shortName: "GL" }],
  },
};
