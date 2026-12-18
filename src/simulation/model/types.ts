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
  // Added in Milestone 3: income support (federal), state taxes (state), housing (shared)
  "welfare",
  "stateTaxation",
  "housing",
] as const;
export type PolicyArea = (typeof POLICY_AREAS)[number];

export type PowerLevel = "federal" | "state" | "shared";

// --- Economic vocabulary (Milestone 3) -----------------------------------------

export const SECTORS = ["agriculture", "manufacturing", "technology", "construction", "services", "energy"] as const;
export type SectorId = (typeof SECTORS)[number];

/** Public services. Each is funded by the department of the same name. */
export const SERVICES = ["health", "education", "infrastructure", "safety", "housing", "environment"] as const;
export type ServiceId = (typeof SERVICES)[number];

/** Spending departments. Which level may fund which is in config/powers.ts. */
export const DEPARTMENTS = [...SERVICES, "welfare", "defence", "industry", "administration"] as const;
export type DepartmentId = (typeof DEPARTMENTS)[number];

export const FEDERAL_TAXES = ["incomeTax", "corporateTax", "customs", "otherFederal"] as const;
export const STATE_TAXES = ["salesTax", "propertyTax", "vehicleFees", "otherState"] as const;
export type FederalTaxId = (typeof FEDERAL_TAXES)[number];
export type StateTaxId = (typeof STATE_TAXES)[number];
export type TaxId = FederalTaxId | StateTaxId;

export const POLICY_CATEGORIES = [
  "taxation", "healthcare", "education", "infrastructure", "employment",
  "business", "energy", "environment", "housing", "welfare", "security", "governance",
] as const;
export type PolicyCategory = (typeof POLICY_CATEGORIES)[number];

/** Economy-wide quantities a policy can move, in annual percentage points while in force. */
export const POLICY_TARGETS = ["productivity", "investment", "consumption", "exports", "employment", "inflation"] as const;
export type PolicyTarget = (typeof POLICY_TARGETS)[number];

// --- Events and crises (Milestone 4) ---------------------------------------------

export const EVENT_CATEGORIES = ["economic", "social", "political", "disaster", "international"] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

/** Life of a crisis: triggered in its first quarter, then active, escalating or stabilising, until resolved. */
export const CRISIS_STATUSES = ["triggered", "active", "escalating", "stabilizing", "resolved"] as const;
export type CrisisStatus = (typeof CRISIS_STATUSES)[number];

/** Government responses to a crisis (definitions in config/events.ts). */
export const RESPONSE_IDS = [
  "emergencyFunding", "publicAssistance", "emergencyLegislation", "investigation",
  "regulation", "unionTalks", "requestAssistance", "federalAssistance", "coordination",
] as const;
export type ResponseId = (typeof RESPONSE_IDS)[number];

/** What opposition parties can do about a crisis (inquiries, motions and campaigns use the existing actions). */
export const CRISIS_MOVES = ["criticise", "alternative", "support", "challengeSpending"] as const;
export type CrisisMove = (typeof CRISIS_MOVES)[number];

/** Two-axis ideology. economic: -1 left .. +1 right. social: -1 progressive .. +1 conservative. */
export interface Ideology {
  economic: number;
  social: number;
}

// ---------------------------------------------------------------------------
// Parties and politicians
// ---------------------------------------------------------------------------

export const FACTION_TYPES = ["moderate", "progressive", "conservative", "socialist", "liberal", "nationalist", "regionalist", "environmentalist"] as const;
export type FactionType = (typeof FACTION_TYPES)[number];

/**
 * An organised tendency within a party. Its influence, its support for the
 * leader and the party's unity are derived (parties/factions.ts).
 */
export interface Faction {
  id: string;
  name: string;
  type: FactionType;
  ideology: Ideology;
  /** Policies the faction presses for, most important first. */
  priorities: PolicyArea[];
  /** Share of the party's members and representatives (factions of a party sum to 1). */
  strength: number;
  /** 0..100. Falls with defeats, ignored priorities, strict whipping and compromises; rises with success and concessions. */
  satisfaction: number;
  /** Consecutive quarters spent below PARAMS.splits.unrestBelow satisfaction; a long run can end in a split (parties/splits.ts). */
  unrest: number;
}

export interface Manifesto {
  /** Ordered policy priorities; governments led by the party pursue these first. */
  priorities: PolicyArea[];
  /** -1 expansionary (spend more, tax more) .. +1 austerity (spend less, tax less). */
  fiscalStance: number;
}

/**
 * A party's organisation in one state it contests. Its leader is
 * `Party.stateLeaderIds[stateId]`; its vote intention is `State.support`.
 */
export interface PartyBranch {
  /** Members in the state. The party's national membership is their sum (`membersOf`). */
  members: number;
  /** Members' satisfaction with the party, 0..100: drives activism (volunteers) and retention. */
  memberSatisfaction: number;
  /** Branch funds, $. Pays for state campaigns before the national party does. */
  cash: number;
  /** Campaign organisation, 0..100: volunteers, offices, local candidates. Multiplies campaign effect. */
  organization: number;
  /** State manifesto: what the branch campaigns and governs on (renewed at each state election). */
  priorities: PolicyArea[];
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
  /** Where voters believe the party stands: follows `ideology` with a lag (parties/factions.ts). */
  perceived: Ideology;
  manifesto: Manifesto;
  factions: Faction[];
  leaderId: PoliticianId;
  deputyLeaderId: PoliticianId;
  /** Leader of the party's branch in each state it contests. */
  stateLeaderIds: Record<StateId, PoliticianId>;
  /** National party cash on hand in dollars (branch funds are separate). Never government money. */
  cash: number;
  /** Attitude towards other parties, -100..100. Drives coalition formation. */
  relations: Record<PartyId, number>;
  /** Public credibility, 0..100. Raised by effective scrutiny, lowered by broken promises and disunity. */
  credibility: number;
  /** Share of MPs who follow the whip even when their faction disagrees, 0..1. */
  discipline: number;
  /** Shadow ministers by jurisdiction, then portfolio. Only meaningful while in opposition. */
  shadowCabinets: Record<JurisdictionId, Record<string, PoliticianId>>;
  /** State organisations, for every state the party contests. */
  branches: Record<StateId, PartyBranch>;
  /** Senior party officials (not ministers, leader or deputy). */
  officials: Partial<Record<OfficialPost, PoliticianId>>;
  /** How hard the leadership whips: strict cuts rebellions but costs faction satisfaction. */
  whipRegime: WhipRegime;
  /** A leadership contest under way (opened last quarter, decided this one), or null. */
  contest: LeadershipContest | null;
  /** Candidates chosen for the next election in each jurisdiction, until that election. */
  slates: Record<JurisdictionId, Slate>;
  /** Organising campaigns whose effects are still arriving. */
  initiatives: Initiative[];
  /** Routine work the party does every quarter without spending action slots (parties/standing.ts). */
  standingOrders: StandingOrders;
}

/**
 * A party's standing orders: routine campaigning and question time, carried out every quarter until changed.
 * They become ordinary campaign and askQuestion actions (marked `standing`) that use no action slots.
 */
export interface StandingOrders {
  /** Campaign spending from national funds and, before their elections, from state branches. Null: none. */
  campaign: CampaignPlan | null;
  /** Ask questions on the government's weakest area wherever the party sits in opposition, when it is worth it. */
  questions: boolean;
}

export interface CampaignPlan {
  /** Share of national cash spent each quarter, 0..PARAMS.standing.maxShare. */
  share: number;
  /** National cash never spent by the plan, $. */
  reserve: number;
  /** States to campaign in (the most urgent each quarter), or null for every state the party contests. */
  stateIds: StateId[] | null;
  /** Whether state branches spend their own funds in the year before their state's election. */
  branches: boolean;
}

export const OFFICIAL_POSTS = ["chair", "treasurer", "campaignDirector", "organiser"] as const;
export type OfficialPost = (typeof OFFICIAL_POSTS)[number];
export type WhipRegime = "free" | "normal" | "strict";

export interface LeadershipContest {
  openedTurn: number;
  /** Why the contest was called. */
  reason: string;
  /** The leader being challenged; null when the post is vacant (an interim leader holds it). */
  incumbentId: PoliticianId | null;
  candidateIds: PoliticianId[];
  /** The candidate the party organisation endorses, if any. */
  endorsedId: PoliticianId | null;
}

export const SELECTION_APPROACHES = ["incumbents", "local", "leadership", "open"] as const;
export type SelectionApproach = (typeof SELECTION_APPROACHES)[number];

/** The outcome of a candidate selection: its quality and who got the nominations. */
export interface Slate {
  approach: SelectionApproach;
  turn: number;
  /** 0..100; 55 is an ordinary slate. */
  quality: number;
  /** Share of nominations won by each faction. */
  factionShares: Record<string, number>;
  /** Faction whose members contest the nominations publicly, if any. */
  disputedBy: string | null;
}

export const INITIATIVE_KINDS = ["recruitment", "engagement", "investment", "visit"] as const;
export type InitiativeKind = (typeof INITIATIVE_KINDS)[number];

/** Money spent on organising in a state; it takes effect over the following quarters. */
export interface Initiative {
  kind: InitiativeKind;
  stateId: StateId;
  amount: number;
  turn: number;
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
  /** 0..100. How strongly the politician wants top office; drives coalition demands and leadership challenges. */
  ambition: number;
  factionId: string;
  /** 0..100, earned in office, in parliament and in the party. */
  experience: number;
  /** 0..100, public standing. */
  popularity: number;
  /** 0..100, weight within the party. */
  influence: number;
  /** 0..100, loyalty to the party leadership. */
  loyalty: number;
  /** 0..100, running record of how well the politician's roles went (50 = ordinary). */
  performance: number;
  /** Quarter the politician entered politics (age is age at entry plus years since). */
  enteredTurn: number;
  /** Quarter the politician retired or resigned from politics; null while active. */
  retiredTurn: number | null;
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

/** Budget direction agreed for the term, percentage points of GDP. */
export interface BudgetCommitment {
  spendingChange: number;
  taxChange: number;
}

/** The terms a formateur puts to potential partners. Everything else in an agreement is derived. */
export interface AgreementTerms {
  jurisdictionId: JurisdictionId;
  /** Party that assembled the proposal. */
  formateurId: PartyId;
  /** Party that provides the head of government (its leader in that jurisdiction). Must be governing. */
  headPartyId: PartyId;
  /** Parties in cabinet, formateur included. */
  governingPartyIds: PartyId[];
  /** Parties outside cabinet that promise confidence and supply. */
  supportPartyIds: PartyId[];
  /** Every portfolio, assigned to a governing party. */
  portfolios: Record<string, PartyId>;
  /** Common government programme: 1–4 policy areas, in order. */
  priorities: PolicyArea[];
  budget: BudgetCommitment;
  /** Policy concession granted to each support party in return for confidence and supply. */
  supportConcessions: Record<PartyId, PolicyArea>;
  /** How long the agreement runs, in quarters (at most until the next scheduled election). */
  durationQuarters: number;
}

export interface CoalitionAgreement extends AgreementTerms {
  id: string;
  signedTurn: number;
  /** Seats of every participating party when signed. */
  seats: Record<PartyId, number>;
}

export interface Government {
  id: string;
  jurisdictionId: JurisdictionId;
  /** Prime Minister (federal) or Chief Minister (state). */
  headId: PoliticianId;
  leadPartyId: PartyId;
  /** All governing parties, lead party first. */
  partyIds: PartyId[];
  /** Parties providing confidence and supply from outside cabinet. */
  supportPartyIds: PartyId[];
  /** Whether governing and support parties together hold a majority. */
  kind: "majority" | "minority";
  /** A caretaker government stays in office during formation but cannot legislate or change budgets. */
  status: "active" | "caretaker";
  cabinet: CabinetPost[];
  formedTurn: number;
  agreement: CoalitionAgreement;
  /** The government's current headline priority. */
  priority: PolicyArea | null;
  /** Satisfaction of each junior partner and support party with the arrangement, 0..100. */
  partnerSatisfaction: Record<PartyId, number>;
  /** Demands partners have raised outside renegotiation, awaiting the lead party's answer (coalition/demands.ts). */
  demands: PartnerDemand[];
}

/** What a party asks for in coalition talks or from a government it belongs to. */
export type Demand =
  | { kind: "headOfGovernment" }
  | { kind: "portfolio" }
  | { kind: "priority"; area: PolicyArea }
  | { kind: "budget"; spendingChange: number; taxChange: number }
  | { kind: "concession"; area: PolicyArea };

/** A demand a partner put to the government it belongs to, outside renegotiation. */
export interface PartnerDemand {
  id: string;
  partyId: PartyId;
  demand: Demand;
  madeTurn: number;
  /** The last quarter the lead party can answer; unanswered, it counts as refused. */
  expiresTurn: number;
}

export type GovernmentEndReason =
  | "election"
  | "noConfidence"
  | "lostConfidenceVote"
  | "budgetDefeat"
  | "replaced";

/** Permanent record of a government, kept after it ends. */
export interface GovernmentRecord {
  governmentId: string;
  jurisdictionId: JurisdictionId;
  leadPartyId: PartyId;
  partyIds: PartyId[];
  supportPartyIds: PartyId[];
  headId: PoliticianId;
  agreementId: string;
  formedTurn: number;
  /** Turn it became caretaker or was replaced; null while active. */
  endedTurn: number | null;
  endReason: GovernmentEndReason | null;
  /** Coalition changes during its life (withdrawals, renegotiations). */
  changes: Array<{ turn: number; description: string }>;
}

/** Government formation in progress after an election or a collapse. */
export interface Formation {
  startedTurn: number;
  /** Quarters spent forming so far. */
  rounds: number;
  /** Proposals waiting for a human party's answer; they lapse after one quarter. */
  pendingOffers: PendingOffer[];
  /**
   * Human parties that turned down (or left unanswered) an offer from a
   * formateur in these talks. That formateur does not court them again until the next talks.
   */
  rebuffs: Array<{ formateurId: PartyId; partyId: PartyId }>;
}

export interface PendingOffer {
  agreement: CoalitionAgreement;
  /** Human-controlled parties whose answer is awaited. */
  awaiting: PartyId[];
  madeTurn: number;
}

// --- Parliament ---------------------------------------------------------------

export type BillStatus = "draft" | "introduced" | "debate" | "amendments" | "vote" | "enacted" | "rejected" | "lapsed" | "withdrawn";

/**
 * What a policy does once implemented (see modules/policies/effects.ts).
 * Budget changes are made once, when implementation begins, and stay in the
 * budget. Every other effect phases in over `rampQuarters` and lasts
 * `durationQuarters` (null = permanent).
 */
export interface PolicyEffects {
  category: PolicyCategory;
  /** Change in department spending, pp of the legislating jurisdiction's GDP. */
  spending: Partial<Record<DepartmentId, number>>;
  /** Change in tax rates, percentage points. Only the legislating level's own taxes. */
  taxes: Partial<Record<TaxId, number>>;
  /** Economy-wide effects at full strength, annual pp (employment: pp off unemployment a year). */
  targets: Partial<Record<PolicyTarget, number>>;
  /** Extra growth of sectors at full strength, annual pp. */
  sectors: Partial<Record<SectorId, number>>;
  /** Change in service efficiency at full strength (0.1 = 10 % more service per dollar). */
  services: Partial<Record<ServiceId, number>>;
  /** Quarters from the start of implementation until full strength. */
  rampQuarters: number;
  /** Quarters the non-budget effects last after implementation begins; null = permanent. */
  durationQuarters: number | null;
}
/** Kept as an alias: a bill's effects are its policy effects. */
export type BillEffects = PolicyEffects;

export type AmendmentKind = "scaleDown" | "expand" | "delay";

export interface Amendment {
  partyId: PartyId;
  kind: AmendmentKind;
  passed: boolean | null;
}

export type VoteChoice = "yes" | "no" | "abstain";

export interface PartyVote {
  partyId: PartyId;
  whip: VoteChoice;
  yes: number;
  no: number;
  abstain: number;
}

export interface VoteResult {
  turn: number;
  yes: number;
  no: number;
  abstain: number;
  passed: boolean;
  byParty: PartyVote[];
}

export interface Bill {
  id: string;
  templateId: string;
  title: string;
  description: string;
  jurisdictionId: JurisdictionId;
  kind: "government" | "private" | "budget";
  sponsorPartyId: PartyId;
  /** Minister responsible (government bills) or the sponsoring member. */
  responsibleId: PoliticianId;
  area: PolicyArea;
  /** Policy position of the bill, used for voting and public reaction. */
  ideology: Ideology;
  effects: BillEffects;
  /** Annual fiscal impact on the budget balance, $ (positive = costs money). */
  fiscalImpact: number;
  benefits: string[];
  disadvantages: string[];
  implementationTurn: number;
  status: BillStatus;
  introducedTurn: number;
  statusHistory: Array<{ turn: number; status: BillStatus; note?: string }>;
  amendments: Amendment[];
  vote: VoteResult | null;
  /** A repeal bill: the bill id of the act it would end (its position is the act's; parties judge it inversely). */
  repeals: string | null;
  /** The appropriation bill's package for the year (null: a neutral budget, and for every other bill). */
  budgetPackage: BudgetPackage | null;
}

/**
 * The fiscal measures in a year's appropriation bill, pp of the jurisdiction's GDP. Spending goes to
 * `focus` if given, otherwise across the board; revenue is spread over the taxes by yield.
 */
export interface BudgetPackage {
  spendingChange: number;
  taxChange: number;
  focus: DepartmentId | null;
}

/** Implementation stage of an enacted policy, derived from its schedule (see `policyStage`). */
/** "repealed": ended early by a repeal bill or replaced by an opposing act (see `EnactedPolicy.endTurn`). */
export type PolicyStage = "preparation" | "phasingIn" | "inForce" | "expired" | "repealed";

/** An enacted bill whose effects are scheduled, running or finished. Kept as a record. */
export interface EnactedPolicy {
  billId: string;
  title: string;
  jurisdictionId: JurisdictionId;
  area: PolicyArea;
  effects: PolicyEffects;
  enactedTurn: number;
  /** Quarter implementation begins: budget changes are made and effects start phasing in. */
  startTurn: number;
  /** Conditions when the policy was enacted, for judging its consequences later. */
  atEnactment: { gdp: number; unemployment: number; deficitToGdp: number; serviceQuality: number | null };
  /** Net budget cost so far (spending added minus revenue raised), $. */
  cumulativeCost: number;
  /** States whose governments refuse to implement this federal policy (shared areas only). */
  resistedBy: StateId[];
  /**
   * Share of the act's intended benefits the administration delivers (0..1), fixed at enactment
   * from implementation capacity (policies/implementation.ts). Budget changes are made in full.
   */
  delivery: number;
  /** Quarter the act stops applying because it was repealed or replaced; null while it stands. */
  endTurn: number | null;
  /** The bill that repealed or replaced it. */
  endedBy: string | null;
}

/** "emergency": emergency legislation a government brings in response to a crisis. */
export type MotionKind = "noConfidence" | "confidence" | "opposition" | "inquiry" | "emergency";

export interface Motion {
  id: string;
  kind: MotionKind;
  jurisdictionId: JurisdictionId;
  partyId: PartyId;
  /** Policy area for opposition motions and inquiries. */
  area: PolicyArea | null;
  /** Government the motion concerns; it lapses if that government is gone. */
  governmentId: string;
  tabledTurn: number;
  status: "tabled" | "passed" | "defeated" | "lapsed";
  vote: VoteResult | null;
  /** For inquiries: turn the report is due. */
  reportTurn: number | null;
  /** For emergency legislation: the crisis it responds to. */
  crisisId?: string;
}

/** A government's response to a crisis. Budget changes are made once and reversed once. */
export interface CrisisResponse {
  responseId: ResponseId;
  partyId: PartyId;
  /** Government that responded: the crisis's own, or the federation helping a state. */
  jurisdictionId: JurisdictionId;
  turn: number;
  /** Quarter the response starts to work. */
  effectiveTurn: number;
  /** Emergency legislation: null until parliament votes. Other responses: true. */
  passed: boolean | null;
  /** Temporary spending added, pp of the responding jurisdiction's GDP (reversed when the crisis ends). */
  spending: Partial<Record<DepartmentId, number>>;
  /** Federal assistance: annual grant to each affected state, fraction of that state's GDP. */
  grant: number;
  /** Quarter the spending and grants stopped; null while they run. */
  endedTurn: number | null;
}

export interface CrisisOppositionMove {
  partyId: PartyId;
  move: CrisisMove;
  turn: number;
  /** Positive: damaged the government. Negative: backfired. */
  impact: number;
}

/**
 * An event that has happened and may still be running. Severity, attention
 * and the public's verdict on the government's handling evolve every quarter
 * (modules/events/crises.ts); they depend on history, so they are stored.
 */
export interface Crisis {
  id: string;
  definitionId: string;
  category: EventCategory;
  title: string;
  /** Government responsible: "federal" for national events, otherwise the state. */
  jurisdictionId: JurisdictionId;
  /** States affected (every state for a national event). */
  stateIds: StateId[];
  /** Political events: the party (and politician) concerned. */
  subjectPartyId: PartyId | null;
  politicianId: PoliticianId | null;
  /** Political events about a government: the government concerned (the crisis ends with it). */
  governmentId: string | null;
  startTurn: number;
  status: CrisisStatus;
  /** 0..1 (minor < 0.3 ≤ serious < 0.55 ≤ severe < 0.8 ≤ critical). */
  severity: number;
  peakSeverity: number;
  /** Public attention, 0..100. */
  attention: number;
  /** Public verdict on the government's handling, −1 (failing) .. 1 (well handled). */
  handling: number;
  responses: CrisisResponse[];
  opposition: CrisisOppositionMove[];
  /** Severity, status and attention each quarter. */
  trace: Array<{ turn: number; severity: number; status: CrisisStatus; attention: number }>;
  /** Estimated output lost so far, $. */
  outputLost: number;
  /** Cost of the responses so far, $. */
  responseCost: number;
  resolvedTurn: number | null;
  outcome: string | null;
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
  /** Price level, 1 at the start. Converts nominal dollars to start-of-game dollars. */
  priceLevel: number;
  /** Growth of foreign demand for Veridian exports, annualised %. */
  worldGrowth: number;
  /** Bond-market confidence in the federation, 0..100 (economy/markets.ts). Sets the panic premium and the credit rating. */
  marketConfidence: number;
  /** The agencies' rating (economy/markets.ts `nextRating`): follows confidence with a margin, so it is kept. */
  creditRating: string;
}

/** Budget flows of the last quarter, $ per quarter. */
export interface BudgetAccounts {
  revenue: Partial<Record<TaxId, number>>;
  spending: Partial<Record<DepartmentId, number>>;
  /** Federal: equalisation paid to the states. State: equalisation received. */
  transfers: number;
  /** Federal: payments abroad (humanitarian aid, dues to international organisations). Never purchases. State: 0. */
  abroad: number;
  interest: number;
  /** Positive = deficit. Federal: spending + transfers + abroad + interest − revenue. State: spending + interest − revenue − transfer. */
  deficit: number;
}

export interface FederalBudget {
  /** Tax rates (fractions; see config/parameters.ts `taxes` for each base). */
  taxRates: Record<FederalTaxId, number>;
  /** Annual programme spending by department, fraction of national GDP. Welfare is a transfer to households. */
  spending: Partial<Record<DepartmentId, number>>;
  /** Federal-to-state equalisation transfers / GDP. */
  transferRatio: number;
  /** Average interest rate paid on federal debt, %. */
  effectiveInterestRate: number;
  /** Federal debt, $. */
  debt: number;
  accounts: BudgetAccounts;
}

export interface StateBudget {
  taxRates: Record<StateTaxId, number>;
  /** Annual programme spending by department, fraction of state GDP. */
  spending: Partial<Record<DepartmentId, number>>;
  debt: number;
  accounts: BudgetAccounts;
}

/**
 * Expenditure shares of state GDP. consumption + investment + government +
 * exports − imports = 1, so GDP = C + I + G + (X − M) holds by construction.
 */
export interface DemandShares {
  consumption: number;
  investment: number;
  government: number;
  exports: number;
  imports: number;
}

export interface SectorState {
  /** Share of state GDP (sectors sum to 1). */
  share: number;
  /** Share of state employment (sectors sum to 1). */
  employment: number;
  /** Real growth of the last quarter, annualised %. */
  growth: number;
}

export interface StateEconomy {
  population: number;
  /** Nominal annual GDP, $. */
  gdp: number;
  /** Nominal annual output at normal capacity use, $. GDP above it overheats; below it is slack. */
  potentialGdp: number;
  /** % of labour force. */
  unemployment: number;
  /** Real growth of the last quarter, annualised %. */
  realGrowth: number;
  /** Structural unemployment rate the state reverts towards, %. Generated at start. */
  naturalUnemployment: number;
  demand: DemandShares;
  sectors: Record<SectorId, SectorState>;
}

/** A public service in one state. All indices 0..100. */
export interface ServiceState {
  /** Outcomes people experience. */
  quality: number;
  /** Physical and staff capacity; builds slowly towards what funding pays for. */
  capacity: number;
  /** Public satisfaction: quality against expectations. */
  satisfaction: number;
  /** What people have come to expect; adapts slowly to quality. */
  expectation: number;
  /** Funding (share of national income per resident) and capacity at the start: the calibration point. */
  baselineFunding: number;
  baselineCapacity: number;
}

export interface State {
  id: StateId;
  name: string;
  capital: string;
  /** Population share of each demographic group, summing to 1. */
  demographics: Record<GroupId, number>;
  economy: StateEconomy;
  budget: StateBudget;
  services: Record<ServiceId, ServiceState>;
  /** Approval of the state government, %. */
  approval: number;
  assembly: Legislature;
  government: Government | null;
  formation: Formation | null;
  nextElectionTurn: number;
  /** Current vote intention of every party contesting this state, summing to 1. */
  support: Record<PartyId, number>;
  /** Long-run "normal vote" that support slowly reverts towards. */
  baselineSupport: Record<PartyId, number>;
  /**
   * The state's structural political make-up (the opening normal vote; a new
   * party starts with its entry share). The baseline is pulled towards it, so
   * sustained gains shift the normal vote only partly.
   */
  structuralSupport: Record<PartyId, number>;
  /**
   * Policy shares (opinion/appeal.ts) of the opening position, or of the position when the latest
   * party was founded: the reference against which a repositioning moves the normal vote.
   */
  policyAnchor: Record<PartyId, number>;
  /**
   * How much more (log-odds) the state's voters favour each party in federal
   * elections than in state elections. Federal vote intention in the state is
   * support × exp(lean), renormalised over federal parties (selectors.ts).
   */
  federalLean: Record<PartyId, number>;
  /** Relations between the state and federal governments, −100..100. */
  federalRelations: number;
}

/** A state's part in a federal programme. */
export interface ProgrammeParticipant {
  stateId: StateId;
  /** "invited": awaiting the state's answer; "member": receives the grant while it meets the condition. */
  status: "invited" | "member" | "suspended" | "declined";
  joinedTurn: number | null;
  /** The state's own spending on the department it promised to keep, fraction of state GDP. */
  requiredSpending: number;
}

/**
 * A conditional federal grant for a shared service (a joint programme). States
 * that join add their own matching money to the department; the grant flows
 * only while they keep that spending up. It is a transfer: paid once by the
 * federation, received once by the state (federal-state/programmes.ts).
 */
export interface FederalProgramme {
  id: string;
  partyId: PartyId;
  department: DepartmentId;
  /** Annual grant, fraction of a member state's GDP. */
  grant: number;
  /** The state's own extra spending required, pp of state GDP. */
  match: number;
  proposedTurn: number;
  /** Last quarter the programme pays. */
  endTurn: number;
  participants: ProgrammeParticipant[];
  /** Turn it ended (expiry or cancellation); null while running. */
  endedTurn: number | null;
}

export interface Federal {
  parliament: Legislature;
  government: Government | null;
  formation: Formation | null;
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
  /** Change one department's spending, pp of the jurisdiction's GDP. */
  | { type: "adjustSpending"; partyId: PartyId; jurisdictionId: JurisdictionId; department: DepartmentId; change: number }
  /** Change one tax rate, percentage points. */
  | { type: "adjustTax"; partyId: PartyId; jurisdictionId: JurisdictionId; tax: TaxId; change: number }
  | { type: "campaign"; partyId: PartyId; stateId: StateId; amount: number; standing?: true; focus?: CampaignFocus }
  | { type: "fundraise"; partyId: PartyId }
  // --- Government formation and coalition management
  | { type: "proposeGovernment"; partyId: PartyId; terms: AgreementTerms }
  | { type: "respondToOffer"; partyId: PartyId; agreementId: string; accept: boolean }
  /** A junior partner leaves cabinet, or a support party ends confidence and supply. */
  | { type: "withdrawFromGovernment"; partyId: PartyId; jurisdictionId: JurisdictionId }
  /** The lead party proposes revised terms to its partners. */
  | { type: "renegotiate"; partyId: PartyId; terms: AgreementTerms }
  // --- Parliament
  | { type: "introduceBill"; partyId: PartyId; jurisdictionId: JurisdictionId; templateId: string }
  /** Introduce a bill repealing an act in force (`policyId` is the act's bill id). */
  | { type: "introduceRepeal"; partyId: PartyId; jurisdictionId: JurisdictionId; policyId: string }
  /** The sponsor withdraws a bill before its division (parliament/withdrawal.ts). */
  | { type: "withdrawBill"; partyId: PartyId; billId: string }
  /** A governing party puts one of its politicians into a portfolio it holds (government/reshuffle.ts). */
  | { type: "appointMinister"; partyId: PartyId; jurisdictionId: JurisdictionId; portfolio: string; politicianId: PoliticianId }
  /** The lead party answers a partner's demand (coalition/demands.ts). */
  | { type: "answerDemand"; partyId: PartyId; jurisdictionId: JurisdictionId; demandId: string; accept: boolean }
  /** The lead party sets the measures of the appropriation bill introduced this quarter. */
  | { type: "setBudgetPackage"; partyId: PartyId; jurisdictionId: JurisdictionId; package: BudgetPackage }
  | { type: "proposeAmendment"; partyId: PartyId; billId: string; kind: AmendmentKind }
  | { type: "setWhip"; partyId: PartyId; target: WhipTarget; choice: VoteChoice }
  | { type: "tableMotion"; partyId: PartyId; jurisdictionId: JurisdictionId; kind: MotionKind; area: PolicyArea | null }
  // --- Opposition and party leadership
  | { type: "askQuestion"; partyId: PartyId; jurisdictionId: JurisdictionId; area: PolicyArea; standing?: true }
  | { type: "scrutinizeSpending"; partyId: PartyId; jurisdictionId: JurisdictionId }
  | { type: "criticismCampaign"; partyId: PartyId; jurisdictionId: JurisdictionId; area: PolicyArea; amount: number }
  /** Appoint a shadow cabinet; null appointments means "best available for each portfolio". */
  | { type: "appointShadowCabinet"; partyId: PartyId; jurisdictionId: JurisdictionId; appointments: Record<string, PoliticianId> | null }
  // --- Party organisation and internal politics
  /** Call a leadership contest in support of a candidate. */
  | { type: "challengeLeader"; partyId: PartyId; candidateId: PoliticianId }
  /** The party organisation endorses a candidate in a running contest (the leader, to support them). */
  | { type: "endorseCandidate"; partyId: PartyId; candidateId: PoliticianId }
  /** The leader stands down; the deputy leads in the interim and a contest follows. */
  | { type: "resignLeader"; partyId: PartyId }
  /** Concede to a faction: adopt its top priority, or consult it. */
  | { type: "negotiateFaction"; partyId: PartyId; factionId: string; concession: FactionConcession }
  /** Court an organised interest: meetings, pledges, a speech to its conference (modules/interests/). */
  | { type: "courtInterest"; partyId: PartyId; interestId: string }
  | { type: "setDiscipline"; partyId: PartyId; regime: WhipRegime }
  | { type: "setStandingOrders"; partyId: PartyId; orders: StandingOrders }
  | { type: "reposition"; partyId: PartyId; axis: "economic" | "social"; direction: 1 | -1 }
  | { type: "emphasise"; partyId: PartyId; area: PolicyArea }
  /** Appoint the deputy leader or a party official. */
  | { type: "appointOfficial"; partyId: PartyId; post: OfficialPost | "deputy"; politicianId: PoliticianId }
  | { type: "selectCandidates"; partyId: PartyId; jurisdictionId: JurisdictionId; approach: SelectionApproach }
  | { type: "organize"; partyId: PartyId; stateId: StateId; kind: InitiativeKind; amount: number }
  /** Open a branch in a state the party does not yet contest (parties/expansion.ts). */
  | { type: "establishBranch"; partyId: PartyId; stateId: StateId }
  /** A regional party turns national: its leader moves to federal politics (parties/expansion.ts). */
  | { type: "goNational"; partyId: PartyId }
  /** The party's leadership takes one of its factions out to found a new party, which the founder then runs (parties/splits.ts). */
  | { type: "leadBreakaway"; partyId: PartyId; factionId: string; name: string; shortName: string }
  /** Offer another party a merger; the larger absorbs the smaller (parties/mergers.ts). Answered next quarter. */
  | { type: "proposeMerger"; partyId: PartyId; targetId: PartyId }
  /** Accept or refuse a merger another party has offered. */
  | { type: "answerMerger"; partyId: PartyId; offerId: string; accept: boolean }
  // --- Crises
  /** A government responds to a crisis it is responsible for (or the federation helps a state). */
  | { type: "respondToCrisis"; partyId: PartyId; crisisId: string; response: ResponseId }
  /** An opposition party takes a position on the government's handling of a crisis. */
  | { type: "crisisOpposition"; partyId: PartyId; crisisId: string; move: CrisisMove }
  // --- Federal-state relations
  /** The federal government offers states a conditional grant for a shared service. */
  | { type: "proposeProgramme"; partyId: PartyId; department: DepartmentId; grant: number }
  /** A state government joins or declines a programme it was invited to. */
  | { type: "answerProgramme"; partyId: PartyId; programmeId: string; stateId: StateId; accept: boolean }
  /**
   * A state government takes on the federal government: over its funding
   * (policyId null) or over a federal policy in a shared area, which it then
   * declines to implement in the state.
   */
  | { type: "challengeFederal"; partyId: PartyId; stateId: StateId; policyId: string | null }
  // Foreign affairs (Milestone 7): the federal government only.
  | { type: "proposeAgreement"; partyId: PartyId; kind: AgreementKind; counterpartId: string; depth: number }
  | { type: "answerAgreement"; partyId: PartyId; agreementId: string; accept: boolean }
  | { type: "withdrawAgreement"; partyId: PartyId; agreementId: string }
  | { type: "sanctions"; partyId: PartyId; countryId: CountryId; impose: boolean }
  | { type: "ambassador"; partyId: PartyId; countryId: CountryId; recall: boolean }
  | { type: "diplomaticTalks"; partyId: PartyId; countryId: CountryId }
  | { type: "humanitarianAid"; partyId: PartyId; countryId: CountryId; amount: number };

export type ActionType = Action["type"];

/**
 * What a campaign concentrates on: a policy area (it works better where voters care about it and the party is
 * believed on it) and a voter group (it works better where the group is numerous and close to the party).
 * Either may be null; no focus is a general campaign.
 */
export interface CampaignFocus {
  area: PolicyArea | null;
  groupId: GroupId | null;
}
export type FactionConcession = "priority" | "consult";

/** What a whip instruction applies to: a bill, a motion, or any investiture vote in a jurisdiction this quarter. */
export type WhipTarget =
  | { kind: "bill"; billId: string }
  | { kind: "motion"; motionId: string }
  | { kind: "investiture"; jurisdictionId: JurisdictionId }
  | { kind: "agreement"; agreementId: string };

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
  /** Federal elections since schema 14: each state's district (vote shares and seats won). */
  byState?: Record<StateId, { votes: Record<PartyId, number>; seats: Record<PartyId, number> }>;
}

export type GameEvent =
  | { kind: "electionHeld"; turn: number; jurisdictionId: JurisdictionId; electionId: string }
  | {
      kind: "governmentFormed";
      turn: number;
      jurisdictionId: JurisdictionId;
      leadPartyId: PartyId;
      partyIds: PartyId[];
      supportPartyIds: PartyId[];
      governmentKind: Government["kind"];
    }
  | { kind: "formationStarted"; turn: number; jurisdictionId: JurisdictionId; reason: string }
  | { kind: "offerMade"; turn: number; jurisdictionId: JurisdictionId; agreementId: string; formateurId: PartyId; awaiting: PartyId[] }
  | { kind: "offerDeclined"; turn: number; jurisdictionId: JurisdictionId; agreementId: string; partyId: PartyId; reason: string }
  | { kind: "investitureVote"; turn: number; jurisdictionId: JurisdictionId; agreementId: string; formateurId: PartyId; result: VoteResult }
  | { kind: "governmentFell"; turn: number; jurisdictionId: JurisdictionId; governmentId: string; reason: GovernmentEndReason }
  | { kind: "coalitionWithdrawal"; turn: number; jurisdictionId: JurisdictionId; partyId: PartyId; role: "partner" | "support" }
  | { kind: "renegotiation"; turn: number; jurisdictionId: JurisdictionId; partyId: PartyId; accepted: boolean; detail: string }
  | { kind: "partnerDemand"; turn: number; jurisdictionId: JurisdictionId; partyId: PartyId; demandId: string; demand: Demand }
  | { kind: "demandAnswered"; turn: number; jurisdictionId: JurisdictionId; partyId: PartyId; demandId: string; demand: Demand; outcome: "accepted" | "refused" | "lapsed" }
  | { kind: "ministerAppointed"; turn: number; jurisdictionId: JurisdictionId; partyId: PartyId; portfolio: string; politicianId: PoliticianId; replacedId: PoliticianId | null }
  | { kind: "billWithdrawn"; turn: number; billId: string; partyId: PartyId }
  | { kind: "branchEstablished"; turn: number; partyId: PartyId; stateId: StateId; support: number; members: number }
  | { kind: "wentNational"; turn: number; partyId: PartyId; homeStateId: StateId }
  /** A faction left `partyId` and founded `newPartyId`; `led` when the party's leadership took it out deliberately. */
  | { kind: "partySplit"; turn: number; partyId: PartyId; newPartyId: PartyId; factionId: string; factionName: string; name: string; shortName: string; seats: number; support: number; led: boolean }
  | { kind: "mergerProposed"; turn: number; partyId: PartyId; targetId: PartyId; offerId: string }
  | { kind: "mergerAnswered"; turn: number; partyId: PartyId; fromId: PartyId; offerId: string; outcome: "accepted" | "refused" | "lapsed" | "fellThrough"; reason: string }
  /** `absorbedId` joined `partyId` and no longer exists (its names are kept in `formerParties`). */
  | { kind: "partiesMerged"; turn: number; partyId: PartyId; absorbedId: PartyId; absorbedName: string; absorbedShortName: string }
  | { kind: "snapElectionCalled"; turn: number; jurisdictionId: JurisdictionId; electionTurn: number }
  | { kind: "billIntroduced"; turn: number; billId: string }
  | { kind: "amendmentVote"; turn: number; billId: string; partyId: PartyId; amendment: AmendmentKind; result: VoteResult }
  | { kind: "billVote"; turn: number; billId: string; result: VoteResult }
  | { kind: "motionTabled"; turn: number; motionId: string }
  | { kind: "motionVote"; turn: number; motionId: string; result: VoteResult }
  | { kind: "rebellion"; turn: number; partyId: PartyId; subject: string; rebels: number }
  | {
      kind: "parliamentaryActivity";
      turn: number;
      jurisdictionId: JurisdictionId;
      partyId: PartyId;
      activity: "question" | "scrutiny" | "criticism" | "debate" | "inquiryReport" | "motionCarried";
      area: PolicyArea | null;
      /** Positive: damaging to the government. Negative: backfired on the party. */
      impact: number;
      summary: string;
    }
  | { kind: "leaderChanged"; turn: number; partyId: PartyId; politicianId: PoliticianId }
  | { kind: "leadershipChallenge"; turn: number; partyId: PartyId; challengerId: PoliticianId | null; incumbentId: PoliticianId | null; reason: string }
  | { kind: "leadershipElection"; turn: number; partyId: PartyId; winnerId: PoliticianId; incumbentId: PoliticianId | null; shares: Record<PoliticianId, number> }
  | { kind: "leaderResigned"; turn: number; partyId: PartyId; politicianId: PoliticianId; interimId: PoliticianId; reason: string }
  | { kind: "positioning"; turn: number; partyId: PartyId; move: "reposition" | "emphasise"; detail: string; flipped: boolean }
  | { kind: "factionDeal"; turn: number; partyId: PartyId; factionId: string; concession: FactionConcession; detail: string }
  /** An organised interest was courted by a party, or endorsed one ahead of an election (modules/interests/). */
  | { kind: "interest"; turn: number; interestId: string; partyId: PartyId; move: "courted" | "endorsed"; jurisdictionId: JurisdictionId | null; detail: string }
  | { kind: "candidatesSelected"; turn: number; partyId: PartyId; jurisdictionId: JurisdictionId; approach: SelectionApproach; quality: number; disputedBy: string | null; automatic: boolean }
  | { kind: "careerChange"; turn: number; partyId: PartyId; politicianId: PoliticianId; role: string; started: boolean }
  | { kind: "politicianRetired"; turn: number; partyId: PartyId; politicianId: PoliticianId; successorId: PoliticianId; reason: string }
  | { kind: "policyMilestone"; turn: number; billId: string; stage: Exclude<PolicyStage, "preparation">; summary: string }
  | { kind: "crisisStarted"; turn: number; crisisId: string; severity: number }
  | { kind: "crisisChanged"; turn: number; crisisId: string; from: CrisisStatus; to: CrisisStatus; severity: number }
  | { kind: "crisisResolved"; turn: number; crisisId: string; outcome: string }
  | { kind: "crisisResponse"; turn: number; crisisId: string; partyId: PartyId; jurisdictionId: JurisdictionId; response: ResponseId; result: "under way" | "tabled" | "passed" | "defeated" }
  | { kind: "crisisOpposition"; turn: number; crisisId: string; partyId: PartyId; move: CrisisMove; impact: number }
  | { kind: "ministerResigned"; turn: number; jurisdictionId: JurisdictionId; politicianId: PoliticianId; partyId: PartyId; crisisId: string }
  | { kind: "programmeProposed"; turn: number; programmeId: string; partyId: PartyId }
  | { kind: "programmeAnswer"; turn: number; programmeId: string; stateId: StateId; accepted: boolean }
  | { kind: "programmeCompliance"; turn: number; programmeId: string; stateId: StateId; complying: boolean }
  | { kind: "programmeEnded"; turn: number; programmeId: string }
  | { kind: "federalChallenge"; turn: number; stateId: StateId; partyId: PartyId; policyId: string | null; credible: boolean; impact: number }
  | { kind: "stateElectionVerdict"; turn: number; stateId: StateId; partyId: PartyId; swing: number; detail: string }
  | { kind: "foreignPolitics"; turn: number; countryId: CountryId; change: ForeignChange; groupId: string; leader: string; detail: string; shares?: Record<string, number> }
  | { kind: "diplomacy"; turn: number; by: CountryId; target: CountryId; move: DiplomaticMove; detail: string }
  /** Rating agencies changed Veridia's credit rating (economy/markets.ts). */
  | { kind: "creditRating"; turn: number; from: string; to: string; confidence: number; detail: string }
  | { kind: "agreementUpdate"; turn: number; agreementId: string; status: AgreementChange; detail: string }
  | { kind: "ratificationVote"; turn: number; agreementId: string; result: VoteResult }
  | { kind: "worldDevelopment"; turn: number; change: WorldChange; countryIds: CountryId[]; refId: string; detail: string };

/** Headline figures recorded every turn, so history survives without full snapshots. */
export interface IndicatorSnapshot {
  population: number;
  gdp: number;
  gdpPerCapita: number;
  realGrowth: number;
  unemployment: number;
  inflation: number;
  debtToGdp: number;
  /** Federal deficit of the quarter, annualised, fraction of GDP. */
  deficitToGdp: number;
  /** The same before interest (economy/markets.ts). */
  primaryDeficitToGdp: number;
  /** Bond-market confidence, 0..100. */
  marketConfidence: number;
  /** Inequality index, 0..100 (demographics/inequality.ts). */
  inequality: number;
  policyRate: number;
  federalApproval: number;
  nationalSupport: Record<PartyId, number>;
}

export interface TurnRecord {
  turn: number;
  date: string;
  actions: ActionOutcome[];
  events: GameEvent[];
  indicators: IndicatorSnapshot;
  /** Federal approval points each demographic group's reaction contributed this quarter (economy and services). */
  groupResponses: Record<GroupId, number>;
  /** Each party's finances this quarter: national and branch accounts together. */
  partyFinances: Record<PartyId, PartyLedger>;
}

/** A party's income and spending in a quarter, $ (national and branches). Party money only. */
export interface PartyLedger {
  dues: number;
  /** Small donors (reach and credibility). */
  donations: number;
  /** Organised interests (modules/interests/). */
  interestDonations: number;
  fundraising: number;
  publicFunding: number;
  administration: number;
  seatCosts: number;
  campaigns: number;
  organising: number;
}

/** An organised interest's view of the parties. */
export interface InterestState {
  /** −100 (enemy) .. 100 (ally), per party. Drifts to a target set by ideology and the acts a party sponsored. */
  standing: Record<PartyId, number>;
}

export const SCHEMA_VERSION = 15;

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
  bills: Record<string, Bill>;
  motions: Record<string, Motion>;
  /** Enacted bills with scheduled or running effects. */
  policies: EnactedPolicy[];
  /** Every government since the start, including the current ones. */
  governmentHistory: GovernmentRecord[];
  /** Events and crises, running and resolved. */
  crises: Crisis[];
  /** Federal joint programmes (conditional grants to states), running and ended. */
  programmes: FederalProgramme[];
  /** Foreign countries, diplomacy and the world economy (Milestone 7). */
  world: World;
  /** Organised interests and how each sees every party (config/interests.ts, modules/interests/). */
  interests: Record<string, InterestState>;
  /** Parties that merged into another and no longer exist, kept so that past results can still name them. */
  formerParties: Record<PartyId, FormerParty>;
  /** Merger offers awaiting an answer (parties/mergers.ts). */
  mergerOffers: MergerOffer[];
  history: TurnRecord[];
}

export interface FormerParty {
  id: PartyId;
  name: string;
  shortName: string;
  endedTurn: number;
  mergedInto: PartyId;
}

export interface MergerOffer {
  id: string;
  fromId: PartyId;
  toId: PartyId;
  turn: number;
  /** Last quarter the offer can be answered in; unanswered, it lapses. */
  expiresTurn: number;
  /** Quarter it was accepted, when it waits for coalition talks involving the parties to end; null until then. */
  agreedTurn: number | null;
}

// --- International relations (Milestone 7) ------------------------------------------

export const VERIDIA = "veridia";
export type CountryId = string;

export const GOVERNMENT_TYPES = [
  "parliamentaryDemocracy", "presidentialRepublic", "constitutionalMonarchy",
  "absoluteMonarchy", "authoritarianRepublic", "oneParty",
] as const;
export type GovernmentType = (typeof GOVERNMENT_TYPES)[number];

export const STRATEGIC_INTERESTS = [
  "openTrade", "protectedIndustry", "energyExports", "energySecurity", "regionalSecurity",
  "regionalInfluence", "globalInfluence", "humanRights", "territory",
] as const;
export type StrategicInterest = (typeof STRATEGIC_INTERESTS)[number];

export const ORGANIZATION_KINDS = ["tradeBloc", "global", "security"] as const;
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];

export const COMMODITIES = ["energy", "food", "metals"] as const;
export type CommodityId = (typeof COMMODITIES)[number];

/** trade: tariff cuts both ways; partnership: strategic partnership; treaty: settles a dispute (permanent) or general cooperation; membership: joins an organisation. */
export const AGREEMENT_KINDS = ["trade", "partnership", "treaty", "membership"] as const;
export type AgreementKind = (typeof AGREEMENT_KINDS)[number];

export type ForeignChange = "election" | "leader" | "coup" | "revolution" | "coalitionCollapse" | "unrest" | "congress";
export type DiplomaticMove = "sanctions" | "liftSanctions" | "recall" | "restore" | "aid" | "talks" | "tariff";
export type AgreementChange = "proposed" | "offered" | "signed" | "rejected" | "ratificationFailed" | "renewed" | "expired" | "withdrawn" | "lapsed";
export type WorldChange =
  | "disputeStarted" | "disputeEscalated" | "disputeResolved"
  | "conflictStarted" | "conflictEnded"
  | "healthEmergency" | "healthEmergencyOver"
  | "commoditySpike" | "commoditySlump";

export interface ForeignEconomy {
  population: number;
  /** Nominal GDP, $ per year. */
  gdp: number;
  /** Real growth of the last quarter, annualised %. */
  growth: number;
  inflation: number;
  unemployment: number;
}

export interface ForeignCountry {
  id: CountryId;
  governmentType: GovernmentType;
  /** Groups in government, the leading one first. */
  rulingGroupIds: string[];
  leader: string;
  leaderSince: number;
  /** Next election (democracies, presidential and managed votes) or party congress; null: none. */
  nextElectionTurn: number | null;
  /** Standing of each political group with the public (sums to 1). */
  groupShares: Record<string, number>;
  /** Political stability, 0–100. */
  stability: number;
  /** Abstract military strength, 0–100. */
  military: number;
  /** General tariff on imports, fraction. */
  tariff: number;
  economy: ForeignEconomy;
}

export interface BilateralRelation {
  /** −100 (hostile) .. 100 (close). */
  relations: number;
  /** 0–100: confidence the other keeps its word. */
  trust: number;
}

/** Veridia's trade with one partner (or the rest of the world). Flows are derived from national exports and imports. */
export interface TradeLink {
  /** Share of Veridian exports bought by the partner (all links sum to 1). */
  exportWeight: number;
  importWeight: number;
  /** Market access for Veridian goods in the partner, and for the partner's goods in Veridia (1 = normal). Adjust gradually. */
  exportAccess: number;
  importAccess: number;
}

export interface AgreementTermsIntl {
  /** Trade: share of tariffs removed on both sides (0..1). */
  tariffCut: number;
  /** Null: permanent (a dispute settlement). */
  durationQuarters: number | null;
  renewable: boolean;
  /** Treaty: the dispute it settles. */
  disputeId: string | null;
}

export interface InternationalAgreement {
  id: string;
  kind: AgreementKind;
  /** Participating countries; for a membership, the applicant. */
  parties: CountryId[];
  organizationId: string | null;
  proposer: CountryId;
  proposedTurn: number;
  status: "proposed" | "offered" | "active" | "rejected" | "expired" | "withdrawn";
  startTurn: number | null;
  /** Last quarter in force; null while proposed or if permanent. */
  endTurn: number | null;
  endedTurn: number | null;
  terms: AgreementTermsIntl;
  detail: string;
}

export interface Sanction {
  by: CountryId;
  target: CountryId;
  startTurn: number;
  endTurn: number | null;
}

export interface AmbassadorRecall {
  by: CountryId;
  target: CountryId;
  turn: number;
  endTurn: number | null;
}

export interface AidPledge {
  donor: CountryId;
  recipient: CountryId;
  /** $ per year while it runs. */
  annual: number;
  startTurn: number;
  /** Last quarter paid. */
  endTurn: number;
}

export interface Dispute {
  id: string;
  countryIds: [CountryId, CountryId];
  issue: string;
  startTurn: number;
  /** 0..1. */
  intensity: number;
  resolvedTurn: number | null;
}

export interface Conflict {
  id: string;
  countryIds: [CountryId, CountryId];
  disputeId: string | null;
  startTurn: number;
  /** 0..1. */
  intensity: number;
  endedTurn: number | null;
}

export interface World {
  countries: Record<CountryId, ForeignCountry>;
  /** Keyed by the two country ids, sorted, joined by "|" (Veridia included). */
  relations: Record<string, BilateralRelation>;
  /** Veridia's trade links by partner, plus "rest". */
  trade: Record<string, TradeLink>;
  /** Real commodity price indices, 100 at the start. */
  commodities: Record<CommodityId, number>;
  /** Global business cycle: deviation of world growth from trend, pp. */
  cycle: number;
  /** Import demand growth of the rest of the world, annual %. */
  restGrowth: number;
  /** Members of each international organisation. */
  organizations: Record<string, CountryId[]>;
  agreements: InternationalAgreement[];
  sanctions: Sanction[];
  recalls: AmbassadorRecall[];
  aid: AidPledge[];
  disputes: Dispute[];
  conflicts: Conflict[];
  healthEmergency: { startTurn: number; severity: number; endedTurn: number | null } | null;
  /** Quarters of diplomatic talks still to bear fruit: "a|b" → remaining gain in relations. */
  talks: Record<string, number>;
}
