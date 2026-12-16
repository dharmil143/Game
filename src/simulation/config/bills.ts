/**
 * Bill templates: the legislative options available to parties. Each template
 * is a concrete policy with an ideological position (which drives votes and
 * public reaction) and reusable policy effects (model/types.ts PolicyEffects),
 * applied by modules/policies/effects.ts:
 * - spending: pp of the legislating jurisdiction's GDP, by department;
 * - taxes: change in a tax rate, percentage points (own level's taxes only);
 * - targets: annual pp of GDP growth through a channel (consumption, investment,
 *   exports), pp of potential growth (productivity), pp off unemployment a
 *   year (employment) or pp of inflation, at full strength;
 * - sectors: extra annual growth of a sector; services: efficiency gain.
 * The level that may pass a template follows from its policy area (powers.ts).
 * `implementationLag` is the preparation time between enactment and the start.
 */
import type { Ideology, PolicyArea, PolicyEffects } from "../model/types.js";

export interface BillTemplate {
  id: string;
  title: string;
  description: string;
  area: PolicyArea;
  ideology: Ideology;
  effects: PolicyEffects;
  /** Quarters from enactment to the start of implementation; default PARAMS.parliament.implementationLag. */
  implementationLag?: number;
  benefits: string[];
  disadvantages: string[];
}

const fx = (category: PolicyEffects["category"], e: Partial<Omit<PolicyEffects, "category">>): PolicyEffects => ({
  category, spending: {}, taxes: {}, targets: {}, sectors: {}, services: {}, rampQuarters: 4, durationQuarters: null, ...e,
});

export const BILL_TEMPLATES: readonly BillTemplate[] = [
  // --- Healthcare
  { id: "hospital-investment", title: "Public Hospitals Investment Act", area: "healthcare",
    description: "Funds new hospital capacity and staff to shorten waiting lists.",
    ideology: { economic: -0.4, social: -0.1 }, effects: fx("healthcare", { spending: { health: 0.3 } }),
    benefits: ["More hospital capacity within a few years", "Better health outcomes"], disadvantages: ["Higher public spending"] },
  { id: "health-efficiency", title: "Health Service Efficiency Act", area: "healthcare",
    description: "Contracts out services and merges health administrations.",
    ideology: { economic: 0.45, social: 0.1 }, effects: fx("healthcare", { spending: { health: -0.2 }, services: { health: 0.06 }, rampQuarters: 6 }),
    benefits: ["Lower spending", "More care per dollar once reorganised"], disadvantages: ["Pressure on services until efficiencies arrive", "Union opposition"] },
  // --- Education
  { id: "schools-skills", title: "Schools and Skills Act", area: "education",
    description: "More teachers, vocational training and free school meals.",
    ideology: { economic: -0.3, social: -0.3 }, effects: fx("education", { spending: { education: 0.3 }, targets: { productivity: 0.05 }, rampQuarters: 8 }),
    benefits: ["Better schools", "Higher long-run productivity"], disadvantages: ["Higher public spending", "Benefits take years"] },
  { id: "school-choice", title: "School Choice Act", area: "education",
    description: "Funding follows pupils; independent schools may receive public money.",
    ideology: { economic: 0.5, social: 0.3 }, effects: fx("education", { spending: { education: -0.1 }, services: { education: 0.04 }, rampQuarters: 6 }),
    benefits: ["More choice for parents", "Modest savings"], disadvantages: ["Risk of segregation between schools"] },
  // --- Taxation and business
  { id: "tax-relief", title: "Income Tax Relief Act", area: "nationalTaxation", implementationLag: 1,
    description: "Cuts income tax by one point across all brackets.",
    ideology: { economic: 0.55, social: 0.1 }, effects: fx("taxation", { taxes: { incomeTax: -1 }, targets: { employment: 0.05 }, rampQuarters: 2 }),
    benefits: ["Higher take-home pay and spending", "Slightly stronger work incentives"], disadvantages: ["Lower revenue, higher deficit"] },
  { id: "tax-fairness", title: "Tax Fairness Act", area: "nationalTaxation", implementationLag: 1,
    description: "Raises top income tax rates and closes corporate loopholes.",
    ideology: { economic: -0.55, social: -0.1 }, effects: fx("taxation", { taxes: { incomeTax: 0.5, corporateTax: 1.5 }, targets: { investment: -0.1 }, rampQuarters: 2 }),
    benefits: ["Higher revenue", "Less inequality"], disadvantages: ["Business opposition", "Weaker investment"] },
  { id: "business-competitiveness", title: "Business Competitiveness Act", area: "nationalTaxation", implementationLag: 1,
    description: "Cuts the corporate tax rate by two points.",
    ideology: { economic: 0.6, social: 0.1 }, effects: fx("business", { taxes: { corporateTax: -2 }, targets: { investment: 0.25, productivity: 0.04 } }),
    benefits: ["More business investment", "Higher productivity"], disadvantages: ["Lower revenue, higher deficit", "Seen as favouring companies"] },
  { id: "industrial-fund", title: "Industrial Investment Fund", area: "economicDevelopment",
    description: "Public co-investment in manufacturing and technology firms for four years.",
    ideology: { economic: -0.1, social: 0.1 },
    effects: fx("business", { spending: { industry: 0.25 }, targets: { investment: 0.15, productivity: 0.03 }, sectors: { manufacturing: 0.6, technology: 0.6 }, durationQuarters: 16 }),
    benefits: ["Investment and jobs in industry"], disadvantages: ["Higher spending", "Picking winners"] },
  { id: "farm-support", title: "Farm Support Act", area: "agriculture",
    description: "Income support and drought relief for farmers for three years.",
    ideology: { economic: 0.1, social: 0.5 }, effects: fx("business", { spending: { industry: 0.15 }, sectors: { agriculture: 1.0 }, rampQuarters: 2, durationQuarters: 12 }),
    benefits: ["Stable farm incomes"], disadvantages: ["Higher spending"] },
  { id: "trade-protection", title: "Trade Protection Act", area: "interstateCommerce", implementationLag: 1,
    description: "Raises customs duties by three points to shield domestic producers.",
    ideology: { economic: -0.2, social: 0.5 },
    effects: fx("business", { taxes: { customs: 3 }, sectors: { manufacturing: 0.6, agriculture: 0.3 }, targets: { exports: -0.1, productivity: -0.03 }, rampQuarters: 2 }),
    benefits: ["Protects manufacturing and farm jobs", "More customs revenue"], disadvantages: ["Higher prices", "Retaliation hurts exports"] },
  { id: "free-trade", title: "Open Trade Act", area: "interstateCommerce", implementationLag: 1,
    description: "Cuts customs duties by three points.",
    ideology: { economic: 0.5, social: -0.2 },
    effects: fx("business", { taxes: { customs: -3 }, sectors: { manufacturing: -0.4 }, targets: { exports: 0.15, productivity: 0.03 }, rampQuarters: 2 }),
    benefits: ["Cheaper imports", "More exports and productivity"], disadvantages: ["Less customs revenue", "Pressure on manufacturing"] },
  // --- Employment
  { id: "fair-wages", title: "Fair Wages Act", area: "laborStandards",
    description: "Raises the minimum wage and strengthens collective bargaining.",
    ideology: { economic: -0.6, social: 0.0 },
    effects: fx("employment", { targets: { consumption: 0.15, employment: -0.1, inflation: 0.2, investment: -0.05 }, rampQuarters: 2 }),
    benefits: ["Higher pay for low earners", "More consumer spending"], disadvantages: ["Higher labour costs for small business", "Some job losses"] },
  { id: "labour-flexibility", title: "Employment Flexibility Act", area: "laborStandards",
    description: "Eases hiring and firing rules and expands fixed-term contracts.",
    ideology: { economic: 0.6, social: 0.2 }, effects: fx("employment", { targets: { employment: 0.15, investment: 0.1, consumption: -0.05 } }),
    benefits: ["More hiring", "More investment"], disadvantages: ["Weaker job security"] },
  { id: "skilled-migration", title: "Skilled Migration Act", area: "immigration",
    description: "Fast-track visas for skilled workers in shortage sectors for four years.",
    ideology: { economic: 0.35, social: -0.4 }, effects: fx("employment", { targets: { productivity: 0.06 }, sectors: { technology: 0.5 }, durationQuarters: 16 }),
    benefits: ["Fills labour shortages", "Stronger growth"], disadvantages: ["Opposed by immigration sceptics"] },
  // --- Welfare
  { id: "social-security", title: "Social Security Expansion Act", area: "welfare", implementationLag: 1,
    description: "Raises pensions and unemployment benefits.",
    ideology: { economic: -0.5, social: 0.0 }, effects: fx("welfare", { spending: { welfare: 0.4 }, rampQuarters: 2 }),
    benefits: ["Higher household incomes for pensioners and the unemployed", "More consumer spending"], disadvantages: ["Large, lasting fiscal cost"] },
  { id: "welfare-reform", title: "Welfare Reform Act", area: "welfare",
    description: "Tightens benefit eligibility and adds work requirements.",
    ideology: { economic: 0.5, social: 0.3 }, effects: fx("welfare", { spending: { welfare: -0.3 }, targets: { employment: 0.08 } }),
    benefits: ["Lower spending", "More people in work"], disadvantages: ["Hardship for claimants", "Opposed by retirees and low earners"] },
  // --- Energy and environment
  { id: "clean-energy", title: "Clean Energy Transition Act", area: "energy",
    description: "Subsidises renewables and phases out coal plants over five years.",
    ideology: { economic: -0.2, social: -0.6 },
    effects: fx("energy", { spending: { industry: 0.25 }, sectors: { energy: 1.5, manufacturing: -0.2 }, services: { environment: 0.12 }, targets: { investment: 0.05 }, rampQuarters: 8, durationQuarters: 20 }),
    benefits: ["Lower emissions", "New green industries"], disadvantages: ["Higher spending", "Job losses in coal regions"] },
  { id: "energy-security", title: "Energy Security Act", area: "energy",
    description: "Fast-tracks domestic gas and coal production.",
    ideology: { economic: 0.4, social: 0.4 },
    effects: fx("energy", { sectors: { energy: 1.2 }, services: { environment: -0.08 }, targets: { inflation: -0.1, investment: 0.05 }, durationQuarters: 20 }),
    benefits: ["Cheaper, more reliable energy", "Energy-sector jobs"], disadvantages: ["Worse environment"] },
  { id: "nature-protection", title: "Nature Protection Act", area: "environment",
    description: "Expands protected areas and tightens pollution limits.",
    ideology: { economic: -0.3, social: -0.5 },
    effects: fx("environment", { spending: { environment: 0.1 }, sectors: { agriculture: -0.4, manufacturing: -0.1 }, services: { environment: 0.05 } }),
    benefits: ["Cleaner environment"], disadvantages: ["Restrictions on farming and industry"] },
  // --- Infrastructure and housing
  { id: "regional-infrastructure", title: "Regional Infrastructure Programme", area: "regionalInfrastructure",
    description: "A three-year programme upgrading regional roads, bridges and broadband.",
    ideology: { economic: 0.0, social: 0.2 }, effects: fx("infrastructure", { spending: { infrastructure: 0.3 }, sectors: { construction: 1.0 }, durationQuarters: 12 }),
    benefits: ["Construction jobs now", "Better connections and productivity later"], disadvantages: ["Higher spending while it runs"] },
  { id: "public-transport", title: "Public Transport Act", area: "localTransport",
    description: "New bus and rail lines with cheaper fares.",
    ideology: { economic: -0.3, social: -0.4 }, effects: fx("infrastructure", { spending: { infrastructure: 0.25 }, services: { environment: 0.04 }, rampQuarters: 6 }),
    benefits: ["Better commuting", "Lower emissions"], disadvantages: ["Higher spending"] },
  { id: "infrastructure-standards", title: "National Infrastructure Standards Act", area: "infrastructureStandards",
    description: "Common national standards for roads, grids and buildings.",
    ideology: { economic: 0.2, social: 0.0 }, effects: fx("infrastructure", { spending: { infrastructure: 0.1 }, services: { infrastructure: 0.05 }, rampQuarters: 6 }),
    benefits: ["Safer, more consistent infrastructure"], disadvantages: ["Compliance costs"] },
  { id: "housing-planning", title: "Housing and Planning Act", area: "urbanPlanning",
    description: "Faster planning approvals and affordable housing quotas.",
    ideology: { economic: -0.1, social: -0.2 },
    effects: fx("housing", { spending: { housing: 0.1 }, sectors: { construction: 0.8 }, services: { housing: 0.06 } }),
    benefits: ["More affordable housing"], disadvantages: ["Local opposition to development"] },
  { id: "affordable-housing", title: "Affordable Housing Act", area: "housing",
    description: "Builds social and affordable homes.",
    ideology: { economic: -0.35, social: -0.2 }, effects: fx("housing", { spending: { housing: 0.25 }, sectors: { construction: 1.0 }, rampQuarters: 6 }),
    benefits: ["More homes for young and low-income families", "Construction jobs"], disadvantages: ["Higher spending", "Slow to deliver"] },
  // --- Security
  { id: "community-safety", title: "Community Safety Act", area: "statePolice",
    description: "More police officers and tougher sentencing guidelines.",
    ideology: { economic: 0.3, social: 0.6 }, effects: fx("security", { spending: { safety: 0.2 }, rampQuarters: 2 }),
    benefits: ["Lower crime"], disadvantages: ["Higher spending", "Civil liberties concerns"] },
  { id: "border-security", title: "Border Security Act", area: "immigration",
    description: "Tightens visas and expands border enforcement.",
    ideology: { economic: 0.2, social: 0.8 }, effects: fx("security", { spending: { safety: 0.1 }, targets: { productivity: -0.03 }, rampQuarters: 2 }),
    benefits: ["Stricter immigration control"], disadvantages: ["Labour shortages", "Higher spending"] },
  { id: "defence-modernisation", title: "Defence Modernisation Act", area: "defense",
    description: "Replaces ageing equipment over four years.",
    ideology: { economic: 0.4, social: 0.6 }, effects: fx("security", { spending: { defence: 0.2 }, sectors: { manufacturing: 0.4 }, durationQuarters: 16 }),
    benefits: ["Stronger national defence", "Orders for manufacturers"], disadvantages: ["Higher spending"] },
  { id: "disaster-resilience", title: "Disaster Resilience Act", area: "disasterManagement",
    description: "Flood defences and emergency services funding.",
    ideology: { economic: 0.0, social: 0.1 }, effects: fx("security", { spending: { safety: 0.1 } }),
    benefits: ["Better protection from disasters"], disadvantages: ["Higher spending"] },
  // --- State finances and administration
  { id: "administration-reform", title: "Public Administration Reform Act", area: "stateAdministration",
    description: "Merges agencies and cuts administrative staff.",
    ideology: { economic: 0.4, social: 0.0 }, effects: fx("governance", { spending: { administration: -0.2 }, rampQuarters: 2 }),
    benefits: ["Lower spending"], disadvantages: ["Public-sector job losses"] },
  { id: "state-revenue", title: "State Revenue Act", area: "stateTaxation", implementationLag: 1,
    description: "Raises the state sales tax by one point.",
    ideology: { economic: -0.15, social: 0.0 }, effects: fx("taxation", { taxes: { salesTax: 1 }, rampQuarters: 0 }),
    benefits: ["Higher state revenue"], disadvantages: ["Higher prices for consumers"] },
  { id: "property-tax-relief", title: "Property Tax Relief Act", area: "stateTaxation", implementationLag: 1,
    description: "Cuts the state property tax rate.",
    ideology: { economic: 0.45, social: 0.2 }, effects: fx("taxation", { taxes: { propertyTax: -0.2 }, rampQuarters: 0 }),
    benefits: ["Lower bills for home owners and farmers"], disadvantages: ["Lower state revenue"] },
];

export const BUDGET_TEMPLATE_ID = "appropriation";
/** Template id of repeal bills (the act repealed is `Bill.repeals`). */
export const REPEAL_TEMPLATE_ID = "repeal";

/**
 * Acts that undo each other: enacting one replaces the other if it is in force in the same
 * jurisdiction (the older act ends when the new one starts, and its budget changes are reversed).
 */
export const OPPOSING_ACTS: ReadonlyArray<readonly [string, string]> = [
  ["hospital-investment", "health-efficiency"],
  ["schools-skills", "school-choice"],
  ["tax-relief", "tax-fairness"],
  ["business-competitiveness", "tax-fairness"],
  ["trade-protection", "free-trade"],
  ["fair-wages", "labour-flexibility"],
  ["social-security", "welfare-reform"],
  ["clean-energy", "energy-security"],
  ["skilled-migration", "border-security"],
  ["state-revenue", "property-tax-relief"],
];

/** The templates an act from this template replaces. */
export function opposedTemplates(id: string): string[] {
  return OPPOSING_ACTS.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : [])).sort();
}

export function billTemplate(id: string): BillTemplate | undefined {
  return BILL_TEMPLATES.find((t) => t.id === id);
}
