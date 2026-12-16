/**
 * Core domain model of the Veridia simulation.
 *
 * Conventions
 * - All money values are nominal US dollars. GDP is an annual figure.
 * - Ratios are fractions (0.22 = 22 %). Rates shown to players as percentages
 *   (unemployment, inflation, growth, approval) are stored as percentage points.
 * - Records keyed by id are iterated through `sortedKeys` so that results never
 *   depend on insertion order.
 * - Facts that can be derived (national population, a party's status in a
 *   jurisdiction, the official opposition) are not stored. See `selectors.ts`.
 */

export type PartyId = string;
export type StateId = string;
export type PoliticianId = string;
export type GroupId = string;

/** "federal" or a state id. State ids are validated never to equal "federal". */
export type JurisdictionId = string;
export const FEDERAL: JurisdictionId = "federal";

export const POLICY_AREAS = [
  // Federal
  "defense",
  "foreignAffairs",
  "monetaryPolicy",
  "immigration",
  "nationalTaxation",
  "interstateCommerce",
  "infrastructureStandards",
  // State
  "statePolice",
  "regionalInfrastructure",
  "agriculture",
  "localTransport",
  "urbanPlanning",
  "stateAdministration",
  // Shared
  "education",
  "healthcare",
  "environment",
  "energy",
  "laborStandards",
  "disasterManagement",
  "economicDevelopment",
] as const;
export type PolicyArea = (typeof POLICY_AREAS)[number];

export type PowerLevel = "federal" | "state" | "shared";

/** Two-axis ideology. economic: -1 left .. +1 right. social: -1 progressive .. +1 conservative. */
export interface Ideology {
  economic: number;
  social: number;
}

// ---------------------------------------------------------------------------
// Parties and politicians
// ---------------------------------------------------------------------------

export interface Faction {
  id: string;
  name: string;
  ideology: Ideology;
  /** Share of the party this faction represents (factions of a party sum to 1). */
  strength: number;
  /** 0..100. Low satisfaction is the future hook for leadership challenges. */
  satisfaction: number;
}

export interface Manifesto {
  /** Ordered policy priorities; governments led by the party pursue these first. */
  priorities: PolicyArea[];
  /** -1 expansionary (spend more, tax more) .. +1 austerity (spend less, tax less). */
  fiscalStance: number;
}

export interface Party {
  id: PartyId;
  name: string;
  shortName: string;
  scope: "national" | "regional";
  /** Home state of a regional party; null for national parties. */
  homeStateId: StateId | null;
  contestsFederalElections: boolean;
  ideology: Ideology;
  manifesto: Manifesto;
  factions: Faction[];
  leaderId: PoliticianId;
  deputyLeaderId: PoliticianId;
  /** Leader of the party's branch in each state it contests. */
  stateLeaderIds: Record<StateId, PoliticianId>;
  members: number;
  /** Cash on hand in dollars. */
  cash: number;
  /** Attitude towards other parties, -100..100. Drives coalition formation. */
  relations: Record<PartyId, number>;
}

export interface Politician {
  id: PoliticianId;
  name: string;
  partyId: PartyId;
  homeStateId: StateId;
  /** Whether this politician works in federal or state politics. */
  level: "federal" | "state";
  age: number;
  /** 0..100 */
  competence: number;
  /** 0..100 */
  charisma: number;
  /** 0..100 */
  integrity: number;
  factionId: string;
}

// ---------------------------------------------------------------------------
// Legislatures and governments (shared by federal and state level)
// ---------------------------------------------------------------------------

export interface Legislature {
  jurisdictionId: JurisdictionId;
  name: string;
  totalSeats: number;
  majority: number;
  seats: Record<PartyId, number>;
}

export interface CabinetPost {
  portfolio: string;
  politicianId: PoliticianId;
  partyId: PartyId;
}

export interface Government {
  jurisdictionId: JurisdictionId;
  /** Prime Minister (federal) or Chief Minister (state). */
  headId: PoliticianId;
  leadPartyId: PartyId;
  /** All governing parties, lead party included. */
  partyIds: PartyId[];
  kind: "majority" | "minority";
  cabinet: CabinetPost[];
  formedTurn: number;
  /** The government's current headline priority. */
  priority: PolicyArea | null;
}

// ---------------------------------------------------------------------------
// Economy, budgets and society
// ---------------------------------------------------------------------------

export interface NationalEconomy {
  /** CPI inflation, annual %, national (single currency). */
  inflation: number;
  /** Central bank policy rate, %. */
  policyRate: number;
  /** National real GDP growth of the last quarter, annualised %. */
  realGrowth: number;
}

export interface FederalBudget {
  /** Federal revenue as a fraction of national GDP. */
  taxRatio: number;
  /** Federal programme spending (excluding interest and state transfers) / GDP. */
  spendingRatio: number;
  /** Federal-to-state equalisation transfers / GDP. */
  transferRatio: number;
  /** Average interest rate paid on federal debt, %. */
  effectiveInterestRate: number;
  /** Federal debt, $. */
  debt: number;
  /** Deficit of the last quarter, $ (positive = deficit). */
  lastDeficit: number;
}

export interface StateBudget {
  /** State own-source revenue / state GDP. */
  revenueRatio: number;
  /** State programme spending (excluding interest) / state GDP. */
  spendingRatio: number;
  debt: number;
  /** Spending ratio at game start; public-service indicators respond to deviations from it. */
  baselineSpendingRatio: number;
  /** Federal transfer received in the last quarter, $. */
  lastTransfer: number;
  lastDeficit: number;
}

export interface StateEconomy {
  population: number;
  /** Nominal annual GDP, $. */
  gdp: number;
  /** % of labour force. */
  unemployment: number;
  /** Real growth of the last quarter, annualised %. */
  realGrowth: number;
  /** Structural unemployment rate the state reverts towards, %. Generated at start. */
  naturalUnemployment: number;
}

/** Public-service outcome indices, 0..100. */
export interface SocialIndicators {
  education: number;
  health: number;
  infrastructure: number;
  safety: number;
}

export interface State {
  id: StateId;
  name: string;
  capital: string;
  /** Population share of each demographic group, summing to 1. */
  demographics: Record<GroupId, number>;
  economy: StateEconomy;
  budget: StateBudget;
  indicators: SocialIndicators;
  /** Approval of the state government, %. */
  approval: number;
  assembly: Legislature;
  government: Government | null;
  nextElectionTurn: number;
  /** Current vote intention of every party contesting this state, summing to 1. */
  support: Record<PartyId, number>;
  /** Long-run "normal vote" that support slowly reverts towards. */
  baselineSupport: Record<PartyId, number>;
}

export interface Federal {
  parliament: Legislature;
  government: Government | null;
  /** Approval of the federal government, %. */
  approval: number;
  nextElectionTurn: number;
  budget: FederalBudget;
}

// ---------------------------------------------------------------------------
// Actions, events and history
// ---------------------------------------------------------------------------

export type Action =
  | { type: "setPriority"; partyId: PartyId; jurisdictionId: JurisdictionId; area: PolicyArea }
  | {
      type: "adjustBudget";
      partyId: PartyId;
      jurisdictionId: JurisdictionId;
      /** Change in the spending ratio, percentage points of GDP. */
      spendingChange: number;
      /** Change in the revenue ratio, percentage points of GDP. */
      taxChange: number;
    }
  | { type: "campaign"; partyId: PartyId; stateId: StateId; amount: number }
  | { type: "fundraise"; partyId: PartyId };

export type ActionOutcome =
  | { status: "applied"; action: Action }
  | { status: "rejected"; action: Action; reason: string };

export interface ElectionResult {
  id: string;
  turn: number;
  jurisdictionId: JurisdictionId;
  /** Vote shares, summing to 1. */
  votes: Record<PartyId, number>;
  seats: Record<PartyId, number>;
  totalSeats: number;
}

export type GameEvent =
  | { kind: "electionHeld"; turn: number; jurisdictionId: JurisdictionId; electionId: string }
  | {
      kind: "governmentFormed";
      turn: number;
      jurisdictionId: JurisdictionId;
      leadPartyId: PartyId;
      partyIds: PartyId[];
      governmentKind: Government["kind"];
    };

/** Headline figures recorded every turn, so history survives without full snapshots. */
export interface IndicatorSnapshot {
  population: number;
  gdp: number;
  gdpPerCapita: number;
  realGrowth: number;
  unemployment: number;
  inflation: number;
  debtToGdp: number;
  federalApproval: number;
  nationalSupport: Record<PartyId, number>;
}

export interface TurnRecord {
  turn: number;
  date: string;
  actions: ActionOutcome[];
  events: GameEvent[];
  indicators: IndicatorSnapshot;
}

export const SCHEMA_VERSION = 1;

export interface GameState {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Static scenario this game was created from (see config/index.ts). */
  scenarioId: string;
  seed: string;
  turn: number;
  startYear: number;
  /** Which party the human controls. Nothing else in the engine treats it specially. */
  playerPartyId: PartyId;
  parties: Record<PartyId, Party>;
  politicians: Record<PoliticianId, Politician>;
  economy: NationalEconomy;
  federal: Federal;
  states: Record<StateId, State>;
  elections: ElectionResult[];
  history: TurnRecord[];
}
