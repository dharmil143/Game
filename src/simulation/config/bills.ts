/**
 * Bill templates: the legislative options available to parties. Each template
 * is a concrete policy with an ideological position (which drives votes and
 * public reaction) and explicit effects that start at implementation.
 * Fiscal figures are pp of the legislating jurisdiction's GDP; the level that
 * may pass a template follows from its policy area (see powers.ts).
 */
import type { BillEffects, Ideology, PolicyArea } from "../model/types.js";

export interface BillTemplate {
  id: string;
  title: string;
  description: string;
  area: PolicyArea;
  ideology: Ideology;
  effects: BillEffects;
  benefits: string[];
  disadvantages: string[];
}

const fx = (e: Partial<BillEffects>): BillEffects => ({
  spendingChange: 0, revenueChange: 0, indicator: null, indicatorGain: 0, growthEffect: 0, durationQuarters: 8, ...e,
});

export const BILL_TEMPLATES: readonly BillTemplate[] = [
  { id: "hospital-investment", title: "Public Hospitals Investment Act", area: "healthcare",
    description: "Funds new hospital capacity and shorter waiting lists.",
    ideology: { economic: -0.4, social: -0.1 }, effects: fx({ spendingChange: 0.3, indicator: "health", indicatorGain: 0.6 }),
    benefits: ["Shorter waiting lists", "Better health outcomes"], disadvantages: ["Higher public spending"] },
  { id: "health-efficiency", title: "Health Service Efficiency Act", area: "healthcare",
    description: "Contracts out services and merges health administrations.",
    ideology: { economic: 0.45, social: 0.1 }, effects: fx({ spendingChange: -0.2, indicator: "health", indicatorGain: -0.2, growthEffect: 0.05 }),
    benefits: ["Lower spending", "Leaner administration"], disadvantages: ["Pressure on services", "Union opposition"] },
  { id: "schools-skills", title: "Schools and Skills Act", area: "education",
    description: "More teachers, vocational training and free school meals.",
    ideology: { economic: -0.3, social: -0.3 }, effects: fx({ spendingChange: 0.3, indicator: "education", indicatorGain: 0.6, growthEffect: 0.05 }),
    benefits: ["Better schools", "Higher long-run productivity"], disadvantages: ["Higher public spending"] },
  { id: "school-choice", title: "School Choice Act", area: "education",
    description: "Funding follows pupils; independent schools may receive public money.",
    ideology: { economic: 0.5, social: 0.3 }, effects: fx({ spendingChange: -0.1, indicator: "education", indicatorGain: 0.1 }),
    benefits: ["More choice for parents", "Modest savings"], disadvantages: ["Risk of segregation between schools"] },
  { id: "tax-relief", title: "Income Tax Relief Act", area: "nationalTaxation",
    description: "Cuts income tax rates across all brackets.",
    ideology: { economic: 0.55, social: 0.1 }, effects: fx({ revenueChange: -0.4, growthEffect: 0.15 }),
    benefits: ["Higher take-home pay", "Stronger growth"], disadvantages: ["Lower revenue, higher deficit"] },
  { id: "tax-fairness", title: "Tax Fairness Act", area: "nationalTaxation",
    description: "Raises top rates and closes corporate loopholes.",
    ideology: { economic: -0.55, social: -0.1 }, effects: fx({ revenueChange: 0.4, growthEffect: -0.05 }),
    benefits: ["Higher revenue", "Less inequality"], disadvantages: ["Business opposition", "Slightly weaker growth"] },
  { id: "fair-wages", title: "Fair Wages Act", area: "laborStandards",
    description: "Raises the minimum wage and strengthens collective bargaining.",
    ideology: { economic: -0.6, social: 0.0 }, effects: fx({ growthEffect: -0.05 }),
    benefits: ["Higher pay for low earners"], disadvantages: ["Higher labour costs for small business"] },
  { id: "labour-flexibility", title: "Employment Flexibility Act", area: "laborStandards",
    description: "Eases hiring and firing rules and expands fixed-term contracts.",
    ideology: { economic: 0.6, social: 0.2 }, effects: fx({ growthEffect: 0.1 }),
    benefits: ["More hiring", "Stronger growth"], disadvantages: ["Weaker job security"] },
  { id: "clean-energy", title: "Clean Energy Transition Act", area: "energy",
    description: "Subsidises renewables and phases out coal plants.",
    ideology: { economic: -0.2, social: -0.6 }, effects: fx({ spendingChange: 0.25, growthEffect: 0.05, durationQuarters: 12 }),
    benefits: ["Lower emissions", "New green industries"], disadvantages: ["Higher spending", "Job losses in coal regions"] },
  { id: "nature-protection", title: "Nature Protection Act", area: "environment",
    description: "Expands protected areas and tightens pollution limits.",
    ideology: { economic: -0.3, social: -0.5 }, effects: fx({ spendingChange: 0.1, growthEffect: -0.03 }),
    benefits: ["Cleaner environment"], disadvantages: ["Restrictions on farming and industry"] },
  { id: "community-safety", title: "Community Safety Act", area: "statePolice",
    description: "More police officers and tougher sentencing guidelines.",
    ideology: { economic: 0.3, social: 0.6 }, effects: fx({ spendingChange: 0.2, indicator: "safety", indicatorGain: 0.6 }),
    benefits: ["Lower crime"], disadvantages: ["Higher spending", "Civil liberties concerns"] },
  { id: "border-security", title: "Border Security Act", area: "immigration",
    description: "Tightens visas and expands border enforcement.",
    ideology: { economic: 0.2, social: 0.8 }, effects: fx({ spendingChange: 0.1, growthEffect: -0.03 }),
    benefits: ["Stricter immigration control"], disadvantages: ["Labour shortages", "Higher spending"] },
  { id: "skilled-migration", title: "Skilled Migration Act", area: "immigration",
    description: "Fast-track visas for skilled workers in shortage sectors.",
    ideology: { economic: 0.35, social: -0.4 }, effects: fx({ growthEffect: 0.1, durationQuarters: 12 }),
    benefits: ["Fills labour shortages", "Stronger growth"], disadvantages: ["Opposed by immigration sceptics"] },
  { id: "regional-infrastructure", title: "Regional Infrastructure Programme", area: "regionalInfrastructure",
    description: "Upgrades regional roads, bridges and broadband.",
    ideology: { economic: 0.0, social: 0.2 }, effects: fx({ spendingChange: 0.3, indicator: "infrastructure", indicatorGain: 0.6, growthEffect: 0.05 }),
    benefits: ["Better regional connections"], disadvantages: ["Higher spending"] },
  { id: "public-transport", title: "Public Transport Act", area: "localTransport",
    description: "New bus and rail lines with cheaper fares.",
    ideology: { economic: -0.3, social: -0.4 }, effects: fx({ spendingChange: 0.25, indicator: "infrastructure", indicatorGain: 0.5 }),
    benefits: ["Better commuting", "Lower emissions"], disadvantages: ["Higher spending"] },
  { id: "farm-support", title: "Farm Support Act", area: "agriculture",
    description: "Income support and drought relief for farmers.",
    ideology: { economic: 0.1, social: 0.5 }, effects: fx({ spendingChange: 0.15, growthEffect: 0.03 }),
    benefits: ["Stable farm incomes"], disadvantages: ["Higher spending"] },
  { id: "industrial-fund", title: "Industrial Investment Fund", area: "economicDevelopment",
    description: "Public co-investment in manufacturing and technology firms.",
    ideology: { economic: -0.1, social: 0.1 }, effects: fx({ spendingChange: 0.25, growthEffect: 0.1 }),
    benefits: ["Investment and jobs"], disadvantages: ["Higher spending", "Picking winners"] },
  { id: "defence-modernisation", title: "Defence Modernisation Act", area: "defense",
    description: "Replaces ageing equipment and raises defence spending.",
    ideology: { economic: 0.4, social: 0.6 }, effects: fx({ spendingChange: 0.2 }),
    benefits: ["Stronger national defence"], disadvantages: ["Higher spending"] },
  { id: "infrastructure-standards", title: "National Infrastructure Standards Act", area: "infrastructureStandards",
    description: "Common national standards for roads, grids and buildings.",
    ideology: { economic: 0.2, social: 0.0 }, effects: fx({ spendingChange: 0.1, indicator: "infrastructure", indicatorGain: 0.3 }),
    benefits: ["Safer, more consistent infrastructure"], disadvantages: ["Compliance costs"] },
  { id: "housing-planning", title: "Housing and Planning Act", area: "urbanPlanning",
    description: "Faster planning approvals and affordable housing quotas.",
    ideology: { economic: -0.1, social: -0.2 }, effects: fx({ spendingChange: 0.1, indicator: "infrastructure", indicatorGain: 0.3, growthEffect: 0.05 }),
    benefits: ["More affordable housing"], disadvantages: ["Local opposition to development"] },
  { id: "disaster-resilience", title: "Disaster Resilience Act", area: "disasterManagement",
    description: "Flood defences and emergency services funding.",
    ideology: { economic: 0.0, social: 0.1 }, effects: fx({ spendingChange: 0.1, indicator: "safety", indicatorGain: 0.3 }),
    benefits: ["Better protection from disasters"], disadvantages: ["Higher spending"] },
  { id: "administration-reform", title: "Public Administration Reform Act", area: "stateAdministration",
    description: "Merges agencies and cuts administrative staff.",
    ideology: { economic: 0.4, social: 0.0 }, effects: fx({ spendingChange: -0.2 }),
    benefits: ["Lower spending"], disadvantages: ["Public-sector job losses"] },
];

export const BUDGET_TEMPLATE_ID = "appropriation";

export function billTemplate(id: string): BillTemplate | undefined {
  return BILL_TEMPLATES.find((t) => t.id === id);
}
