/**
 * Event and crisis definitions, and the responses governments can make.
 * Pure data: the engine (modules/events/) evaluates triggers, runs the
 * lifecycle and applies impacts.
 *
 * A trigger names a measured condition (see `Metric`) and turns it into a
 * pressure p ∈ [0, 1]:
 *   p = clamp((metric − threshold) / (full − threshold), 0, 1)
 * (so `full < threshold` means "the lower the metric, the worse"). When p > 0
 * the event happens in a quarter with probability chance[0] + (chance[1] − chance[0]) × p,
 * drawn from a stream keyed by the event and its place. With p = 0 it cannot
 * happen at all. Exogenous events (disasters, international shocks) use the
 * state's hazard exposure or a constant as their metric.
 *
 * Events triggered by an economic condition (a recession, rising unemployment,
 * a world slowdown) do not re-apply that condition: their impacts are the
 * extra loss of confidence and the political fallout only.
 *
 * Impacts are at severity 1, scaled by severity × (1 − mitigation by responses):
 * consumption, investment, exports: annual pp of GDP growth through that channel;
 * employment: annual pp off unemployment (negative = job losses); inflation: pp;
 * sectors: extra sector growth, annual pp; services: pressure on quality, points.
 * Blame (0..1) is how much the public holds the responsible government to
 * account for the event itself; negative blame is credit (good news).
 */
import type {
  DepartmentId,
  EventCategory,
  PolicyArea,
  PolicyTarget,
  ResponseId,
  SectorId,
  ServiceId,
} from "../model/types.js";

export type Metric =
  // National
  | "inflation4" // mean inflation over the last four quarters, %
  | "unemploymentRise4" // national unemployment now minus a year ago, pp
  | "growth2" // mean national growth over the last two quarters, %
  | "debt" // federal debt, % of GDP
  | "marketStress" // 50 − bond-market confidence (economy/markets.ts)
  | "financialStress" // policy rate above 6 + debt above 90 % (per 10pp) + contraction
  | "worldGrowth" // growth of foreign demand, %
  | "energyStress" // national energy sector contraction, pp
  | "external" // constant 1: external shocks
  // International (Milestone 7, modules/international/)
  | "energyPrice" // world energy price index above 100, points
  | "tradeRestriction" // export-weighted market access lost (×100) + 10 per sanction imposed on Veridia this quarter
  | "regionalConflict" // strongest conflict involving Veridia, a neighbour or a major trading partner (0..1)
  | "worldHealth" // severity of an international health emergency (0..1)
  | "refugeePressure" // worst neighbour: war intensity + max(0, 35 − stability)/35
  | "diplomaticTension" // hostile acts against Veridia this quarter (sanctions 1, recalled ambassador 0.6, abandoned agreement 0.5, escalated dispute 1)
  // State
  | "strikeRisk" // unemployment above natural / 2 + inflation above 4 / 2
  | "serviceQuality" // quality of `service`
  | "sectorGrowth" // growth of `sector` (only where it is at least 10 % of output)
  | "investmentBoom" // investment share above the opening national share, pp
  | "hazard" // the state's exposure to `hazard`
  // Political
  | "lowIntegrity" // 60 − lowest integrity among cabinet ministers
  | "partnerDiscontent" // 45 − lowest partner satisfaction
  | "rebellion" // MPs of governing parties who rebelled this quarter + 10 per government bill defeated
  | "inquiryFindings" // impact of an inquiry report against the government this quarter
  | "pollSlump" // last election share − current support, pp (the party's own legislature)
  // Organised interests (modules/interests/)
  | "interestGrievance"; // −standing of `interest` towards the federal lead party (0 if it is friendly)

export interface Trigger {
  metric: Metric;
  service?: ServiceId;
  sector?: SectorId;
  hazard?: "flood" | "drought" | "storm";
  /** For "interestGrievance": the organised interest (config/interests.ts). */
  interest?: string;
  threshold: number;
  full: number;
  chance: readonly [number, number];
}

export type EventScope = "national" | "state" | "government" | "party";

export interface EventDefinition {
  id: string;
  category: EventCategory;
  title: string;
  description: string;
  scope: EventScope;
  /** Policy area the public judges it under (null: judged on its own, e.g. a scandal). */
  area: PolicyArea | null;
  /** Null: never triggered on its own (it follows from another event). */
  trigger: Trigger | null;
  severity: { base: number; perPressure: number };
  /** Severity added per quarter per unit of pressure while the trigger conditions persist. */
  escalation: number;
  /** Severity lost per quarter without a response. */
  decay: number;
  /** Quarters before the same event can recur in the same place. */
  cooldown: number;
  /** After this many quarters a crisis leaves the headlines, resolved or not. */
  maxQuarters: number;
  /** How strongly the story draws the media (1 = average). */
  newsworthiness: number;
  blame: number;
  impacts: {
    targets?: Partial<Record<PolicyTarget, number>>;
    sectors?: Partial<Record<SectorId, number>>;
    services?: Partial<Record<ServiceId, number>>;
  };
  /** Department emergency funding goes to. */
  department: DepartmentId | null;
  /** Responses that make sense, with how well each fits (0..1). */
  responses: Partial<Record<ResponseId, number>>;
  /** A national emergency that dominates the news: considered first, and may exceed the crisis caps by one. */
  major?: boolean;
  /** Plain-language political implications and resolution condition (shown to players). */
  implications: string;
  resolution: string;
}

const t = (metric: Metric, threshold: number, full: number, chance: readonly [number, number], extra: Partial<Trigger> = {}): Trigger =>
  ({ metric, threshold, full, chance, ...extra });

export const EVENT_DEFINITIONS: readonly EventDefinition[] = [
  // --- Economic ----------------------------------------------------------------------
  {
    id: "recession", category: "economic", title: "Recession", scope: "national", area: "economicDevelopment",
    description: "The economy has stopped growing. Businesses hold back investment and households worry about their jobs.",
    trigger: t("growth2", 0, -3, [0.6, 0.95]), severity: { base: 0.35, perPressure: 0.4 }, escalation: 0.08, decay: 0.06,
    cooldown: 12, maxQuarters: 12, newsworthiness: 1.1, blame: 0.5,
    impacts: { targets: { investment: -1.0, consumption: -0.3 } }, department: "infrastructure",
    responses: { emergencyFunding: 0.7, publicAssistance: 0.6, regulation: 0.1 },
    implications: "Voters judge the government on whether it acts to protect jobs. Doing nothing is punished; stimulus costs money.",
    resolution: "Growth returns.",
  },
  {
    id: "debt-crisis", category: "economic", title: "Sovereign debt crisis", scope: "national", area: "nationalTaxation",
    description: "Investors dump federal bonds. Borrowing costs soar and the country's credit is in question.",
    // From confidence 50 (junk territory, a BB rating) rather than 40: at 40 a century-long run never saw one.
    trigger: t("marketStress", 0, 25, [0.15, 0.9]), severity: { base: 0.4, perPressure: 0.4 }, escalation: 0.1, decay: 0.05,
    cooldown: 12, maxQuarters: 12, newsworthiness: 1.3, blame: 0.8, major: true,
    impacts: { targets: { investment: -1.0, consumption: -0.4 } }, department: null,
    responses: { emergencyLegislation: 0.6, regulation: 0.2 },
    implications: "Everyone blames the government. Markets want a credible plan to cut the deficit; spending more makes it worse.",
    resolution: "Market confidence recovers above 55.",
  },
  {
    id: "inflation-spike", category: "economic", title: "Inflation spike", scope: "national", area: "welfare",
    description: "Prices are rising fast and wages are not keeping up.",
    trigger: t("inflation4", 5, 8, [0.4, 0.8]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.1, decay: 0.05,
    cooldown: 12, maxQuarters: 12, newsworthiness: 1.0, blame: 0.5,
    impacts: { targets: { consumption: -0.4 } }, department: null,
    responses: { publicAssistance: 0.7, regulation: 0.3 },
    implications: "Retirees and low-income workers feel it most. The central bank sets rates; the government can cushion households.",
    resolution: "Inflation falls back towards target.",
  },
  {
    id: "manufacturing-downturn", category: "economic", title: "Manufacturing downturn", scope: "state", area: "economicDevelopment",
    description: "Factories are cutting shifts and laying off workers.",
    trigger: t("sectorGrowth", -2, -8, [0.3, 0.7], { sector: "manufacturing" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.08, decay: 0.06,
    cooldown: 12, maxQuarters: 10, newsworthiness: 0.9, blame: 0.4,
    impacts: { sectors: { manufacturing: -1.5 }, targets: { employment: -0.3 } }, department: "industry",
    responses: { emergencyFunding: 0.6, unionTalks: 0.3, requestAssistance: 0.4, federalAssistance: 0.5, regulation: 0.2 },
    implications: "Industrial workers and manufacturing regions turn on governments seen to abandon them.",
    resolution: "Manufacturing output stabilises.",
  },
  {
    id: "major-investment", category: "economic", title: "Major business investment", scope: "state", area: "economicDevelopment",
    description: "A large company announces a major new plant and hundreds of jobs.",
    trigger: t("investmentBoom", 0.5, 4, [0.04, 0.12]), severity: { base: 0.3, perPressure: 0.3 }, escalation: 0, decay: 0.07,
    cooldown: 16, maxQuarters: 8, newsworthiness: 0.7, blame: -0.6,
    impacts: { targets: { investment: 1.2, employment: 0.2 }, sectors: { technology: 0.8, construction: 0.6 } }, department: null,
    responses: { regulation: 0.3, coordination: 0.4 },
    implications: "Good news the government can claim credit for.",
    resolution: "The investment is completed.",
  },
  {
    id: "unemployment-rise", category: "economic", title: "Unemployment rising", scope: "national", area: "laborStandards",
    description: "Unemployment has risen sharply over the past year.",
    trigger: t("unemploymentRise4", 0.8, 3, [0.5, 0.9]), severity: { base: 0.3, perPressure: 0.45 }, escalation: 0.1, decay: 0.06,
    cooldown: 12, maxQuarters: 12, newsworthiness: 1.0, blame: 0.6,
    impacts: { targets: { consumption: -0.3 } }, department: "infrastructure",
    responses: { publicAssistance: 0.7, emergencyFunding: 0.5, unionTalks: 0.2 },
    implications: "Workers and young adults judge the government on jobs.",
    resolution: "Unemployment stops rising.",
  },
  {
    id: "financial-instability", category: "economic", title: "Financial instability", scope: "national", area: "nationalTaxation",
    description: "Banks tighten lending and markets lose confidence.",
    trigger: t("financialStress", 1, 4, [0.15, 0.5]), severity: { base: 0.35, perPressure: 0.4 }, escalation: 0.1, decay: 0.07,
    cooldown: 16, maxQuarters: 10, newsworthiness: 1.1, blame: 0.4,
    impacts: { targets: { investment: -2.0, consumption: -0.5 } }, department: null,
    responses: { regulation: 0.8, emergencyLegislation: 0.6, emergencyFunding: 0.2 },
    implications: "Business owners want stability; voters punish a government that lets a crisis spread.",
    resolution: "Lending and markets calm down.",
  },
  {
    id: "fiscal-pressure", category: "economic", title: "Fiscal pressure", scope: "national", area: "nationalTaxation",
    description: "Public debt is high enough that lenders and ratings agencies are asking questions.",
    trigger: t("debt", 90, 120, [0.3, 0.7]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.08, decay: 0.05,
    cooldown: 16, maxQuarters: 12, newsworthiness: 0.8, blame: 0.7,
    impacts: { targets: { investment: -0.3 } }, department: null,
    responses: { emergencyLegislation: 0.4, regulation: 0.4 },
    implications: "Small-business owners and fiscally minded voters reward restraint.",
    resolution: "Debt stabilises below 90 % of GDP.",
  },
  // --- Social --------------------------------------------------------------------------
  {
    id: "labour-strike", category: "social", title: "Labour strikes", scope: "state", area: "laborStandards",
    description: "Unions call strikes over jobs and pay that is falling behind prices.",
    trigger: t("strikeRisk", 0.6, 3, [0.1, 0.4]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.08, decay: 0.08,
    cooldown: 8, maxQuarters: 8, newsworthiness: 0.9, blame: 0.5,
    impacts: { sectors: { manufacturing: -2, services: -0.5 }, targets: { consumption: -0.3 } }, department: "industry",
    responses: { unionTalks: 0.9, emergencyLegislation: 0.4, regulation: 0.2 },
    implications: "Workers back negotiation; business owners want the disruption ended.",
    resolution: "A settlement is reached or the dispute runs out of steam.",
  },
  {
    id: "cost-of-living-protests", category: "social", title: "Cost-of-living protests", scope: "national", area: "welfare",
    description: "Large crowds protest against rising prices.",
    trigger: t("inflation4", 5.5, 9, [0.25, 0.7]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.1, decay: 0.07,
    cooldown: 12, maxQuarters: 8, newsworthiness: 1.1, blame: 0.7,
    impacts: { targets: { consumption: -0.2 } }, department: null,
    responses: { publicAssistance: 0.8, emergencyLegislation: 0.3, unionTalks: 0.2 },
    implications: "Low-income workers and retirees want help with bills.",
    resolution: "Inflation eases or households get help.",
  },
  {
    id: "housing-crisis", category: "social", title: "Housing crisis", scope: "state", area: "housing",
    description: "Rents and house prices have outrun incomes; homelessness is rising.",
    trigger: t("serviceQuality", 42, 25, [0.1, 0.4], { service: "housing" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.06, decay: 0.04,
    cooldown: 12, maxQuarters: 16, newsworthiness: 0.9, blame: 0.7,
    impacts: { services: { housing: -4 } }, department: "housing",
    responses: { emergencyFunding: 0.7, regulation: 0.5, requestAssistance: 0.3, federalAssistance: 0.4 },
    implications: "Young adults and low-income workers hold the state government responsible.",
    resolution: "Housing quality recovers above 45.",
  },
  // --- Organised interests (config/interests.ts): campaigns against a federal government they resent.
  // Pressure eases as the government wins the interest back (courting, or votes and acts it wants).
  {
    id: "industrial-action", category: "social", title: "Union industrial action", scope: "national", area: "laborStandards",
    description: "The Trade Union Congress calls coordinated strikes against the government's record on pay, jobs and services.",
    trigger: t("interestGrievance", 30, 75, [0.08, 0.35], { interest: "unions" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.06, decay: 0.1,
    cooldown: 10, maxQuarters: 6, newsworthiness: 1.0, blame: 0.6,
    impacts: { sectors: { manufacturing: -1.5, services: -0.4 }, targets: { consumption: -0.2 } }, department: "industry",
    responses: { unionTalks: 0.9, emergencyLegislation: 0.4, regulation: 0.2 },
    implications: "Workers side with the unions; business owners want the disruption ended. Winning the unions back ends it.",
    resolution: "A settlement is reached, or the unions are won back.",
  },
  {
    id: "investment-strike", category: "economic", title: "Business investment freeze", scope: "national", area: "economicDevelopment",
    description: "The Business Council warns that firms are shelving investment until the government changes course.",
    trigger: t("interestGrievance", 30, 75, [0.08, 0.3], { interest: "business" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.05, decay: 0.08,
    cooldown: 12, maxQuarters: 8, newsworthiness: 0.9, blame: 0.5,
    impacts: { targets: { investment: -0.6 } }, department: null,
    responses: { regulation: 0.7, emergencyLegislation: 0.3 },
    implications: "Small business owners and professionals worry about jobs and growth; the left calls it blackmail.",
    resolution: "Business confidence returns, or the government wins business back.",
  },
  {
    id: "farm-blockades", category: "social", title: "Farm blockades", scope: "national", area: "agriculture",
    description: "Farmers block roads and ports with tractors in protest at government policy.",
    trigger: t("interestGrievance", 30, 75, [0.1, 0.35], { interest: "farmers" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.06, decay: 0.1,
    cooldown: 10, maxQuarters: 6, newsworthiness: 1.1, blame: 0.6,
    impacts: { sectors: { agriculture: -1.5 }, targets: { exports: -0.1 } }, department: "industry",
    responses: { emergencyFunding: 0.6, regulation: 0.5 },
    implications: "Rural voters back the farmers; city voters tire of the disruption.",
    resolution: "The farmers win concessions, or the protests run out of steam.",
  },
  {
    id: "climate-protests", category: "social", title: "Climate protests", scope: "national", area: "environment",
    description: "Mass climate marches and sit-ins accuse the government of betraying the environment.",
    trigger: t("interestGrievance", 30, 75, [0.1, 0.35], { interest: "climate" }), severity: { base: 0.25, perPressure: 0.4 }, escalation: 0.06, decay: 0.1,
    cooldown: 10, maxQuarters: 6, newsworthiness: 1.0, blame: 0.6,
    impacts: {}, department: "environment",
    responses: { regulation: 0.7, emergencyFunding: 0.4 },
    implications: "Young adults and professionals side with the protesters; others are unmoved.",
    resolution: "The government moves on climate, or the movement's attention turns elsewhere.",
  },
  {
    id: "energy-warnings", category: "economic", title: "Energy industry warnings", scope: "national", area: "energy",
    description: "Energy producers halt projects and warn of supply shortfalls and higher bills.",
    trigger: t("interestGrievance", 30, 75, [0.08, 0.3], { interest: "energy" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.05, decay: 0.08,
    cooldown: 12, maxQuarters: 8, newsworthiness: 0.9, blame: 0.4,
    impacts: { sectors: { energy: -1.5 }, targets: { investment: -0.2, inflation: 0.2 } }, department: "industry",
    responses: { regulation: 0.7, emergencyFunding: 0.3 },
    implications: "Households fear higher bills; environmentalists call it scaremongering.",
    resolution: "Producers resume investment, or the government gives ground.",
  },
  {
    id: "pensioner-protests", category: "social", title: "Pensioner protests", scope: "national", area: "welfare",
    description: "The Seniors' Association rallies retirees against cuts to pensions and care.",
    trigger: t("interestGrievance", 30, 75, [0.1, 0.35], { interest: "seniors" }), severity: { base: 0.25, perPressure: 0.4 }, escalation: 0.05, decay: 0.1,
    cooldown: 10, maxQuarters: 6, newsworthiness: 1.0, blame: 0.7,
    impacts: {}, department: "welfare",
    responses: { publicAssistance: 0.8, emergencyFunding: 0.5 },
    implications: "Retirees vote, and they are angry. Others sympathise.",
    resolution: "Pensions and care are protected, or the government wins the seniors back.",
  },
  {
    id: "healthcare-shortage", category: "social", title: "Healthcare shortages", scope: "state", area: "healthcare",
    description: "Waiting lists lengthen and hospitals run short of staff.",
    trigger: t("serviceQuality", 42, 25, [0.15, 0.5], { service: "health" }), severity: { base: 0.3, perPressure: 0.45 }, escalation: 0.08, decay: 0.05,
    cooldown: 12, maxQuarters: 12, newsworthiness: 1.1, blame: 0.8,
    impacts: { services: { health: -5 } }, department: "health",
    responses: { emergencyFunding: 0.8, unionTalks: 0.4, requestAssistance: 0.3, federalAssistance: 0.4 },
    implications: "Retirees and public-sector workers care most about health.",
    resolution: "Health quality recovers above 45.",
  },
  {
    id: "education-dispute", category: "social", title: "Education dispute", scope: "state", area: "education",
    description: "Teachers walk out over pay and class sizes.",
    trigger: t("serviceQuality", 45, 28, [0.1, 0.4], { service: "education" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.06, decay: 0.08,
    cooldown: 10, maxQuarters: 8, newsworthiness: 0.8, blame: 0.7,
    impacts: { services: { education: -4 } }, department: "education",
    responses: { unionTalks: 0.8, emergencyFunding: 0.6 },
    implications: "Parents, students and public-sector workers take sides.",
    resolution: "A settlement with the teachers.",
  },
  {
    id: "public-safety", category: "social", title: "Public safety concerns", scope: "state", area: "statePolice",
    description: "A rise in crime dominates local news.",
    trigger: t("serviceQuality", 45, 30, [0.1, 0.4], { service: "safety" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.06, decay: 0.06,
    cooldown: 10, maxQuarters: 10, newsworthiness: 1.0, blame: 0.7,
    impacts: { services: { safety: -4 }, targets: { investment: -0.3 } }, department: "safety",
    responses: { emergencyFunding: 0.7, emergencyLegislation: 0.4, regulation: 0.3 },
    implications: "Retirees and small-business owners want visible action.",
    resolution: "Safety quality recovers above 48.",
  },
  // --- Political -----------------------------------------------------------------------
  {
    id: "corruption-scandal", category: "political", title: "Corruption scandal", scope: "government", area: null,
    description: "Reports allege that a minister traded favours for donations.",
    trigger: t("lowIntegrity", 25, 45, [0.01, 0.04]), severity: { base: 0.35, perPressure: 0.35 }, escalation: 0.12, decay: 0.07,
    cooldown: 8, maxQuarters: 10, newsworthiness: 1.3, blame: 1,
    impacts: {}, department: null,
    responses: { investigation: 0.9, emergencyLegislation: 0.3 },
    implications: "Hurts the minister's party most. An independent investigation shows the government has nothing to hide; stonewalling lets the story grow.",
    resolution: "Investigated, or the minister resigns.",
  },
  {
    id: "minister-resignation", category: "political", title: "Minister resigns", scope: "government", area: null,
    description: "A minister resigns from the cabinet.",
    trigger: null, severity: { base: 0.3, perPressure: 0 }, escalation: 0, decay: 0.12,
    cooldown: 0, maxQuarters: 4, newsworthiness: 1.0, blame: 0.6,
    impacts: {}, department: null, responses: {},
    implications: "A short, sharp embarrassment; it can draw a line under a scandal.",
    resolution: "The story fades.",
  },
  {
    id: "coalition-dispute", category: "political", title: "Coalition disagreement", scope: "government", area: null,
    description: "A coalition partner publicly attacks the government's direction.",
    trigger: t("partnerDiscontent", 0, 25, [0.3, 0.7]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.08, decay: 0.08,
    cooldown: 6, maxQuarters: 8, newsworthiness: 0.9, blame: 0.6,
    impacts: {}, department: null, responses: {},
    implications: "Unity matters to voters. The lead party can renegotiate the agreement; the partner can walk out.",
    resolution: "The partner is satisfied again, or leaves.",
  },
  {
    id: "leadership-crisis", category: "political", title: "Party leadership crisis", scope: "party", area: null,
    description: "MPs openly question their leader after a slump in the polls.",
    trigger: t("pollSlump", 3, 10, [0.1, 0.4]), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.08, decay: 0.07,
    cooldown: 8, maxQuarters: 8, newsworthiness: 0.9, blame: 0.4,
    impacts: {}, department: null, responses: {},
    implications: "A divided party loses support and discipline. Changing the leader ends it.",
    resolution: "The leader is replaced or the polls recover.",
  },
  {
    id: "parliamentary-controversy", category: "political", title: "Parliamentary controversy", scope: "government", area: null,
    description: "Government MPs defy their whips and the government loses control of the house.",
    trigger: t("rebellion", 6, 25, [0.4, 0.9]), severity: { base: 0.25, perPressure: 0.35 }, escalation: 0.05, decay: 0.12,
    cooldown: 4, maxQuarters: 4, newsworthiness: 0.8, blame: 0.7,
    impacts: {}, department: null, responses: {},
    implications: "Looks like a government losing its grip.",
    resolution: "The story moves on.",
  },
  {
    id: "government-misconduct", category: "political", title: "Government misconduct", scope: "government", area: null,
    description: "A parliamentary inquiry finds serious failings in how the government acted.",
    trigger: t("inquiryFindings", 0.2, 1, [0.3, 0.7]), severity: { base: 0.35, perPressure: 0.4 }, escalation: 0, decay: 0.08,
    cooldown: 4, maxQuarters: 8, newsworthiness: 1.1, blame: 1,
    impacts: {}, department: null,
    responses: { investigation: 0.8, emergencyLegislation: 0.3 },
    implications: "The opposition that ran the inquiry gains credibility; the government must answer the findings.",
    resolution: "The government answers the findings, or the story fades.",
  },
  // --- Infrastructure and environment ----------------------------------------------------
  {
    id: "flood", category: "disaster", title: "Floods", scope: "state", area: "disasterManagement",
    description: "Heavy rain has flooded towns and farmland; homes and roads are damaged.",
    trigger: t("hazard", 0, 2, [0.002, 0.012], { hazard: "flood" }), severity: { base: 0.4, perPressure: 0.25 }, escalation: 0, decay: 0.1,
    cooldown: 6, maxQuarters: 8, newsworthiness: 1.2, blame: 0.15,
    impacts: { services: { infrastructure: -6, housing: -3 }, sectors: { agriculture: -3, construction: 2 }, targets: { consumption: -0.4 } }, department: "safety",
    responses: { emergencyFunding: 0.8, requestAssistance: 0.6, federalAssistance: 0.8, coordination: 0.5 },
    implications: "Nobody blames a government for rain, but everyone judges how it responds. State emergency services lead; the federation can help pay.",
    resolution: "Recovery and rebuilding are complete.",
  },
  {
    id: "drought", category: "disaster", title: "Drought", scope: "state", area: "agriculture",
    description: "A long dry spell is ruining harvests and draining reservoirs.",
    trigger: t("hazard", 0, 2, [0.002, 0.01], { hazard: "drought" }), severity: { base: 0.35, perPressure: 0.25 }, escalation: 0, decay: 0.08,
    cooldown: 8, maxQuarters: 8, newsworthiness: 0.9, blame: 0.2,
    impacts: { sectors: { agriculture: -6, energy: -1 }, targets: { inflation: 0.3 }, services: { environment: -2 } }, department: "industry",
    responses: { emergencyFunding: 0.6, regulation: 0.3, requestAssistance: 0.5, federalAssistance: 0.7 },
    implications: "Farmers and rural regions look for help.",
    resolution: "The rains return and farms recover.",
  },
  {
    id: "extreme-weather", category: "disaster", title: "Extreme weather", scope: "state", area: "disasterManagement",
    description: "Severe storms cut power and damage infrastructure.",
    trigger: t("hazard", 0, 2, [0.002, 0.012], { hazard: "storm" }), severity: { base: 0.35, perPressure: 0.2 }, escalation: 0, decay: 0.12,
    cooldown: 6, maxQuarters: 6, newsworthiness: 1.0, blame: 0.15,
    impacts: { services: { infrastructure: -4 }, sectors: { energy: -2 }, targets: { consumption: -0.2 } }, department: "infrastructure",
    responses: { emergencyFunding: 0.8, requestAssistance: 0.5, federalAssistance: 0.7, coordination: 0.5 },
    implications: "Judged on the speed of the clean-up.",
    resolution: "Power and roads are restored.",
  },
  {
    id: "energy-shortage", category: "disaster", title: "Energy shortage", scope: "national", area: "energy",
    description: "Power supply is failing to meet demand; prices spike and rationing looms.",
    trigger: t("energyStress", 2, 8, [0.2, 0.6]), severity: { base: 0.35, perPressure: 0.4 }, escalation: 0.08, decay: 0.07,
    cooldown: 12, maxQuarters: 10, newsworthiness: 1.1, blame: 0.5,
    impacts: { targets: { inflation: 0.8, consumption: -0.3 }, sectors: { manufacturing: -1.5 } }, department: "industry",
    responses: { regulation: 0.5, emergencyFunding: 0.5, emergencyLegislation: 0.4 },
    implications: "Industry and households both suffer; energy policy becomes the issue.",
    resolution: "Supply recovers.",
  },
  {
    id: "infrastructure-failure", category: "disaster", title: "Infrastructure failure", scope: "state", area: "regionalInfrastructure",
    description: "A bridge closure and failing water mains expose years of underinvestment.",
    trigger: t("serviceQuality", 45, 30, [0.02, 0.08], { service: "infrastructure" }), severity: { base: 0.3, perPressure: 0.4 }, escalation: 0.05, decay: 0.08,
    cooldown: 16, maxQuarters: 8, newsworthiness: 1.0, blame: 0.8,
    impacts: { services: { infrastructure: -5 }, targets: { investment: -0.3 } }, department: "infrastructure",
    responses: { emergencyFunding: 0.8, regulation: 0.3, requestAssistance: 0.4, federalAssistance: 0.5 },
    implications: "Blamed on whoever let maintenance slide.",
    resolution: "Repairs are complete and infrastructure quality recovers.",
  },
  {
    id: "environmental-incident", category: "disaster", title: "Environmental incident", scope: "state", area: "environment",
    description: "A chemical spill pollutes a river; fishing and tourism stop.",
    trigger: t("serviceQuality", 48, 30, [0.03, 0.15], { service: "environment" }), severity: { base: 0.3, perPressure: 0.35 }, escalation: 0.04, decay: 0.09,
    cooldown: 10, maxQuarters: 8, newsworthiness: 1.0, blame: 0.7,
    impacts: { services: { environment: -5 }, sectors: { energy: -1, manufacturing: -0.5 } }, department: "environment",
    responses: { regulation: 0.8, investigation: 0.5, emergencyFunding: 0.5 },
    implications: "Young adults and urban professionals want regulators to act.",
    resolution: "The clean-up is complete.",
  },
  // --- International -------------------------------------------------------------------
  {
    id: "global-recession", category: "international", title: "Global recession", scope: "national", area: "interstateCommerce",
    description: "Veridia's trading partners are in recession and orders are drying up.",
    trigger: t("worldGrowth", 1, -2, [0.5, 0.9]), severity: { base: 0.35, perPressure: 0.4 }, escalation: 0.08, decay: 0.07,
    cooldown: 12, maxQuarters: 10, newsworthiness: 1.0, blame: 0.1,
    impacts: { targets: { investment: -0.8 } }, department: "industry",
    responses: { emergencyFunding: 0.5, publicAssistance: 0.4 },
    implications: "Not the government's fault, but it is judged on how it shelters the economy.",
    resolution: "World demand recovers.",
  },
  {
    id: "commodity-shock", category: "international", title: "Commodity price shock", scope: "national", area: "energy",
    description: "World energy prices have jumped.",
    // Prices themselves feed inflation and sectors through the world economy; this is the confidence and political fallout.
    trigger: t("energyPrice", 25, 70, [0.5, 0.9]), severity: { base: 0.3, perPressure: 0.3 }, escalation: 0.04, decay: 0.08,
    cooldown: 12, maxQuarters: 8, newsworthiness: 0.9, blame: 0.2,
    impacts: { targets: { consumption: -0.2 }, sectors: { manufacturing: -0.5 } }, department: null,
    responses: { publicAssistance: 0.5, regulation: 0.4 },
    implications: "Energy regions gain; consumers and manufacturers lose.",
    resolution: "Prices settle.",
  },
  {
    id: "trade-disruption", category: "international", title: "Trade disruption", scope: "national", area: "interstateCommerce",
    description: "Trading partners have restricted imports from Veridia.",
    // Lost market access already cuts exports (international/economy.ts); this is the confidence effect.
    trigger: t("tradeRestriction", 3, 15, [0.5, 0.9]), severity: { base: 0.3, perPressure: 0.3 }, escalation: 0.04, decay: 0.08,
    cooldown: 12, maxQuarters: 8, newsworthiness: 0.9, blame: 0.3,
    impacts: { targets: { investment: -0.4 }, sectors: { manufacturing: -0.5, agriculture: -0.5 } }, department: "industry",
    responses: { emergencyFunding: 0.4, regulation: 0.3, emergencyLegislation: 0.2 },
    implications: "Exporting regions and their workers want support.",
    resolution: "Trade flows recover.",
  },
  {
    id: "regional-conflict", category: "international", title: "Regional conflict", scope: "national", area: "defense",
    description: "Fighting has broken out nearby, disrupting trade routes and unsettling markets.",
    trigger: t("regionalConflict", 0.1, 0.8, [0.6, 0.95]), severity: { base: 0.35, perPressure: 0.3 }, escalation: 0.05, decay: 0.06,
    cooldown: 16, maxQuarters: 10, newsworthiness: 1.1, blame: 0.1,
    impacts: { targets: { inflation: 0.2, investment: -0.5 } }, department: "defence",
    responses: { emergencyFunding: 0.6, coordination: 0.2 },
    implications: "Security dominates the agenda; a steady hand is rewarded.",
    resolution: "The conflict de-escalates.",
  },
  {
    id: "health-emergency", category: "international", title: "International health emergency", scope: "national", area: "healthcare",
    description: "A new infectious disease is spreading across borders.",
    trigger: t("worldHealth", 0.1, 0.8, [0.5, 0.95]), severity: { base: 0.4, perPressure: 0.3 }, escalation: 0, decay: 0.07,
    cooldown: 20, maxQuarters: 10, newsworthiness: 1.3, blame: 0.3,
    impacts: { services: { health: -6 }, targets: { consumption: -1.5 }, sectors: { services: -2 } }, department: "health",
    responses: { emergencyFunding: 0.8, emergencyLegislation: 0.6, coordination: 0.6, regulation: 0.4 },
    implications: "Everyone is affected; retirees most. Federal and state governments must act together.",
    resolution: "The outbreak is contained.",
  },
  {
    id: "refugee-influx", category: "international", title: "Refugee arrivals", scope: "national", area: "immigration",
    description: "People fleeing turmoil in a neighbouring country are arriving at the border.",
    trigger: t("refugeePressure", 0.3, 1.2, [0.4, 0.85]), severity: { base: 0.3, perPressure: 0.3 }, escalation: 0.05, decay: 0.07,
    cooldown: 12, maxQuarters: 8, newsworthiness: 1.0, blame: 0.3,
    impacts: { services: { housing: -4, health: -2 } }, department: "housing",
    responses: { emergencyFunding: 0.6, publicAssistance: 0.4, coordination: 0.5 },
    implications: "Humanitarian duty against pressure on housing and services; nationalist voters want the border closed.",
    resolution: "Arrivals slow as the neighbour stabilises.",
  },
  {
    id: "diplomatic-incident", category: "international", title: "Diplomatic incident", scope: "national", area: "foreignAffairs",
    description: "A foreign government has turned on Veridia: sanctions, a recalled ambassador or an abandoned agreement.",
    trigger: t("diplomaticTension", 0.5, 2, [0.7, 0.95]), severity: { base: 0.3, perPressure: 0.3 }, escalation: 0, decay: 0.1,
    cooldown: 6, maxQuarters: 6, newsworthiness: 0.9, blame: 0.4,
    impacts: { targets: { investment: -0.2 } }, department: null,
    responses: {},
    implications: "The government is judged on its handling of foreign affairs; the opposition will ask who lost the relationship.",
    resolution: "The row fades from the headlines.",
  },
];

export function eventDefinition(id: string): EventDefinition | undefined {
  return EVENT_DEFINITIONS.find((d) => d.id === id);
}

export interface ResponseDefinition {
  id: ResponseId;
  title: string;
  description: string;
  /** Who may make it: the crisis's own government; a state about its own crisis; the federation about a state's. */
  by: "responsible" | "state" | "federalForState" | "partner";
  /** Temporary spending on the crisis's department (or `department`), pp of the responding jurisdiction's GDP, by level. */
  spending: { federal: number; state: number } | null;
  /** Department spent on, overriding the crisis's own (public assistance is income support). */
  department?: DepartmentId;
  /** Federal assistance: annual grant to each affected state, fraction of its GDP. */
  grant: number;
  /** Share of the crisis it can neutralise, × the definition's fit. */
  mitigation: number;
  /** Quarters before it starts to work. Emergency legislation waits for its vote instead. */
  delay: number;
}

export const RESPONSES: Readonly<Record<ResponseId, ResponseDefinition>> = {
  emergencyFunding: {
    id: "emergencyFunding", title: "Emergency funding", by: "responsible",
    description: "Extra money for the department dealing with the crisis until it is over.",
    spending: { federal: 0.15, state: 0.3 }, grant: 0, mitigation: 0.45, delay: 1,
  },
  publicAssistance: {
    id: "publicAssistance", title: "Public assistance", by: "responsible",
    description: "Temporary income support for affected households (a federal power).",
    spending: { federal: 0.2, state: 0 }, department: "welfare", grant: 0, mitigation: 0.4, delay: 1,
  },
  emergencyLegislation: {
    id: "emergencyLegislation", title: "Emergency legislation", by: "responsible",
    description: "Special powers voted by parliament next quarter. Strong if it passes; embarrassing if it fails.",
    spending: null, grant: 0, mitigation: 0.5, delay: 0,
  },
  investigation: {
    id: "investigation", title: "Independent investigation", by: "responsible",
    description: "An independent inquiry. Reports next quarter; a guilty minister will have to go.",
    spending: null, grant: 0, mitigation: 0.5, delay: 1,
  },
  regulation: {
    id: "regulation", title: "Change regulations", by: "responsible",
    description: "New rules. Costs nothing but takes two quarters to bite.",
    spending: null, grant: 0, mitigation: 0.35, delay: 2,
  },
  unionTalks: {
    id: "unionTalks", title: "Negotiate with unions", by: "responsible",
    description: "Talks and a modest pay offer. Quick, if the dispute is about pay and jobs.",
    spending: { federal: 0.02, state: 0.05 }, grant: 0, mitigation: 0.55, delay: 0,
  },
  requestAssistance: {
    id: "requestAssistance", title: "Request federal assistance", by: "state",
    description: "Ask the federal government for help. Ignoring the request will cost it.",
    spending: null, grant: 0, mitigation: 0, delay: 0,
  },
  federalAssistance: {
    id: "federalAssistance", title: "Federal assistance", by: "federalForState",
    description: "A federal grant to the affected states while the crisis lasts (needs their request, or a severe crisis).",
    spending: null, grant: 0.006, mitigation: 0.45, delay: 0,
  },
  coordination: {
    id: "coordination", title: "Coordinate federal and state action", by: "partner",
    description: "Joint planning between the federation and the states where their powers overlap.",
    spending: null, grant: 0, mitigation: 0.2, delay: 0,
  },
};
