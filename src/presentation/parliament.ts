/**
 * Parliament as plain data for any front end: each chamber's composition, the cabinet, every bill and its
 * history, the business awaiting a decision next quarter, and the opposition's position.
 *
 * Everything is read from the engine. Expected divisions call the engine's own vote functions (`billVote`,
 * `motionVote`, `investitureVote`) with the arguments `predictAction` uses, so a forecast here is the same
 * forecast the Act screen gives. They are estimates: other parties' moves this quarter can change the result.
 */
import {
  FEDERAL,
  POWERS,
  areaPerformance,
  bestQuestionArea,
  canActOn,
  fiscalPerformance,
  billVote,
  budgetQuarterNext,
  confidenceSeats,
  formationOf,
  getScenario,
  governmentOf,
  investitureVote,
  jurisdictionIds,
  lastElectionShare,
  legislatureOf,
  motionVote,
  nextElectionOf,
  approvalOf,
  pollIn,
  policyStage,
  portfoliosFor,
  PORTFOLIO_AREAS,
  levelOf,
  type Bill,
  type BillStatus,
  type GameState,
  type JurisdictionId,
  type Motion,
  type PartyId,
  type PolicyArea,
  type VoteChoice,
  type VoteResult,
} from "../simulation/index.js";
import { date, money, person, place, short } from "./format.js";
import { AMENDMENT_LABELS, DEPARTMENT_LABELS, MOTION_LABELS, SECTOR_LABELS, SERVICE_LABELS, TAX_NAMES, areaLabel, capital, partySlot } from "./labels.js";

// --- Chamber ---------------------------------------------------------------------------------------

export type Side = "lead" | "partner" | "support" | "opposition";

export interface SeatBlock {
  partyId: PartyId;
  shortName: string;
  name: string;
  seats: number;
  /** Colour slot 1–8, fixed per party. */
  slot: number;
  side: Side;
  role: string;
  isPlayer: boolean;
}

export interface MinisterRow {
  portfolio: string;
  name: string;
  partyId: PartyId;
  party: string;
  isPlayer: boolean;
  /** Policy areas the portfolio answers for. */
  areas: string[];
  performance: number;
  popularity: number;
  experience: number;
}

export interface ChamberView {
  jurisdictionId: JurisdictionId;
  place: string;
  title: string;
  totalSeats: number;
  majority: number;
  /** Lead party first, then partners, support parties, and the rest by size. */
  blocks: SeatBlock[];
  government: {
    status: "active" | "caretaker" | "none";
    kind: "majority" | "minority" | null;
    head: string;
    headTitle: string;
    leadParty: string | null;
    /** Seats of the governing parties, and with confidence-and-supply parties. */
    governingSeats: number;
    confidenceSeats: number;
    /** Confidence seats above (positive) or below (negative) a majority. */
    margin: number;
    since: string | null;
    priority: string | null;
    approval: number;
  };
  cabinet: MinisterRow[];
  opposition: { leader: string; party: string | null; partyId: PartyId | null };
  formation: { round: number; since: string; offers: number } | null;
  nextElection: string;
  quartersToElection: number;
  playerRole: string;
}

const ROLE_WORDS: Record<Side, string> = { lead: "Leads the government", partner: "Coalition partner", support: "Confidence and supply", opposition: "Opposition" };

/** The official opposition: the largest party that neither governs nor supports the government. */
function officialOpposition(g: GameState, j: JurisdictionId): PartyId | null {
  const gov = governmentOf(g, j);
  const seats = legislatureOf(g, j).seats;
  const inside = new Set([...(gov?.partyIds ?? []), ...(gov?.supportPartyIds ?? [])]);
  return Object.keys(seats).filter((p) => !inside.has(p) && (seats[p] ?? 0) > 0)
    .sort((a, b) => (seats[b] ?? 0) - (seats[a] ?? 0) || (a < b ? -1 : 1))[0] ?? null;
}

export function chamberView(g: GameState, j: JurisdictionId): ChamberView {
  const leg = legislatureOf(g, j);
  const gov = governmentOf(g, j);
  const side = (p: PartyId): Side => gov?.leadPartyId === p ? "lead" : gov?.partyIds.includes(p) ? "partner" : gov?.supportPartyIds.includes(p) ? "support" : "opposition";
  const order: Record<Side, number> = { lead: 0, partner: 1, support: 2, opposition: 3 };
  const blocks = Object.keys(leg.seats).filter((p) => (leg.seats[p] ?? 0) > 0).map((p): SeatBlock => ({
    partyId: p, shortName: short(g, p), name: g.parties[p]?.name ?? p, seats: leg.seats[p] ?? 0, slot: partySlot(g, p), side: side(p),
    role: gov?.status === "caretaker" && side(p) !== "opposition" ? `${ROLE_WORDS[side(p)]} (caretaker)` : ROLE_WORDS[side(p)], isPlayer: p === g.playerPartyId,
  })).sort((a, b) => order[a.side] - order[b.side] || b.seats - a.seats || (a.partyId < b.partyId ? -1 : 1));
  const governingSeats = (gov?.partyIds ?? []).reduce((s, p) => s + (leg.seats[p] ?? 0), 0);
  const conf = confidenceSeats(g, j);
  const opp = officialOpposition(g, j);
  const forming = formationOf(g, j);
  const portfolios = portfoliosFor(levelOf(j));
  const cabinet = (gov?.cabinet ?? []).slice().sort((a, b) => portfolios.indexOf(a.portfolio) - portfolios.indexOf(b.portfolio)).map((c): MinisterRow => {
    const pol = g.politicians[c.politicianId];
    return {
      portfolio: c.portfolio, name: pol?.name ?? "Vacant", partyId: c.partyId, party: short(g, c.partyId), isPlayer: c.partyId === g.playerPartyId,
      areas: (PORTFOLIO_AREAS[c.portfolio] ?? []).map((a) => capital(areaLabel(a))),
      performance: Math.round(pol?.performance ?? 0), popularity: Math.round(pol?.popularity ?? 0), experience: Math.round(pol?.experience ?? 0),
    };
  });
  const me = g.playerPartyId;
  return {
    jurisdictionId: j,
    place: place(g, j),
    title: j === FEDERAL ? "Federal Parliament" : `${place(g, j)} Assembly`,
    totalSeats: leg.totalSeats,
    majority: leg.majority,
    blocks,
    government: {
      status: gov ? gov.status : "none",
      kind: gov?.kind ?? null,
      head: gov ? person(g, gov.headId) : "None",
      headTitle: j === FEDERAL ? "Prime Minister" : "Chief Minister",
      leadParty: gov ? short(g, gov.leadPartyId) : null,
      governingSeats,
      confidenceSeats: conf,
      margin: conf - leg.majority,
      since: gov ? date(g, gov.formedTurn) : null,
      priority: gov?.priority ? capital(areaLabel(gov.priority)) : null,
      approval: approvalOf(g, j),
    },
    cabinet,
    opposition: { leader: opp ? person(g, g.parties[opp]!.leaderId) : "None", party: opp ? short(g, opp) : null, partyId: opp },
    formation: forming ? { round: forming.rounds + 1, since: date(g, forming.startedTurn), offers: forming.pendingOffers.length } : null,
    nextElection: date(g, nextElectionOf(g, j)),
    quartersToElection: Math.max(0, nextElectionOf(g, j) - g.turn),
    playerRole: (leg.seats[me] ?? 0) === 0 ? "No seats" : gov?.status === "caretaker" && side(me) !== "opposition" ? `${ROLE_WORDS[side(me)]} (caretaker)` : side(me) === "opposition" && opp === me ? "Official opposition" : ROLE_WORDS[side(me)],
  };
}

/** Legislatures in the order a player cares about: federal, then those the player sits in, then the rest. */
export function chamberOrder(g: GameState): JurisdictionId[] {
  const seated = (j: JurisdictionId) => (legislatureOf(g, j).seats[g.playerPartyId] ?? 0) > 0;
  return jurisdictionIds(g).slice().sort((a, b) => (a === FEDERAL ? -1 : b === FEDERAL ? 1 : Number(seated(b)) - Number(seated(a)) || (a < b ? -1 : 1)));
}

// --- Votes -----------------------------------------------------------------------------------------

export interface DivisionView {
  yes: number;
  no: number;
  abstain: number;
  passed: boolean;
  /** Each party's whip and how its members actually voted. */
  parties: Array<{ partyId: PartyId; party: string; slot: number; whip: VoteChoice; yes: number; no: number; abstain: number; rebels: number; isPlayer: boolean }>;
}

export function divisionView(g: GameState, r: VoteResult): DivisionView {
  return {
    yes: r.yes, no: r.no, abstain: r.abstain, passed: r.passed,
    parties: r.byParty.map((v) => ({
      partyId: v.partyId, party: short(g, v.partyId), slot: partySlot(g, v.partyId), whip: v.whip, yes: v.yes, no: v.no, abstain: v.abstain,
      rebels: v.yes + v.no + v.abstain - v[v.whip], isPlayer: v.partyId === g.playerPartyId,
    })).sort((a, b) => (a.whip === b.whip ? b.yes + b.no + b.abstain - (a.yes + a.no + a.abstain) : ["yes", "abstain", "no"].indexOf(a.whip) - ["yes", "abstain", "no"].indexOf(b.whip))),
  };
}

// --- Bills -----------------------------------------------------------------------------------------

export const BILL_STATUS_LABELS: Record<BillStatus, string> = {
  draft: "Drafted", introduced: "Before parliament", debate: "In debate", amendments: "Amendments", vote: "Division", enacted: "Passed", rejected: "Defeated", lapsed: "Lapsed", withdrawn: "Withdrawn",
};
const KIND_LABELS: Record<Bill["kind"], string> = { government: "Government bill", private: "Private member's bill", budget: "Budget (appropriation) bill" };
const TARGET_LABELS: Record<string, string> = {
  productivity: "productivity growth", investment: "investment growth", consumption: "consumer spending growth", exports: "export growth",
  employment: "employment (points off unemployment)", inflation: "inflation",
};

export type StageState = "done" | "current" | "next" | "failed" | "pending";
export interface Stage {
  label: string;
  state: StageState;
  date: string | null;
  note: string | null;
}

export interface BillRow {
  id: string;
  title: string;
  kind: string;
  sponsor: string;
  sponsorId: PartyId;
  isPlayerSponsor: boolean;
  place: string;
  jurisdictionId: JurisdictionId;
  area: string;
  introduced: string;
  status: BillStatus;
  statusLabel: string;
  /** Pending: the quarter it is decided. Decided: the result. */
  outcome: string;
  pending: boolean;
  fiscal: string;
}

export interface BillView extends BillRow {
  description: string;
  repeals: string | null;
  responsible: string;
  benefits: string[];
  disadvantages: string[];
  /** What the act would change, in words. */
  effects: string[];
  implementation: string;
  stages: Stage[];
  amendments: Array<{ party: string; kind: string; status: string }>;
  division: DivisionView | null;
  /** Pending bills: the engine's forecast of the division if every party votes its own view. */
  expected: DivisionView | null;
  /** Passed bills: how the act is doing. */
  act: { stage: string; delivery: number; costSoFar: number } | null;
}

function fiscalText(b: Bill): string {
  return b.fiscalImpact === 0 ? "Fiscally neutral" : b.fiscalImpact > 0 ? `Costs ${money(b.fiscalImpact)} a year` : `Saves ${money(-b.fiscalImpact)} a year`;
}

function effectLines(b: Bill): string[] {
  const e = b.effects;
  const sign = (v: number, d = 2) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}`;
  const out: string[] = [];
  for (const [d, v] of Object.entries(e.spending)) if (v) out.push(`${capital(DEPARTMENT_LABELS[d as keyof typeof DEPARTMENT_LABELS] ?? d)} spending ${sign(v)} points of GDP`);
  for (const [t, v] of Object.entries(e.taxes)) if (v) out.push(`${capital(TAX_NAMES[t as keyof typeof TAX_NAMES] ?? t)} ${sign(v)} rate points`);
  for (const [t, v] of Object.entries(e.targets)) if (v) out.push(`${capital(TARGET_LABELS[t] ?? t)} ${sign(v)} points a year at full strength`);
  for (const [s, v] of Object.entries(e.sectors)) if (v) out.push(`${SECTOR_LABELS[s as keyof typeof SECTOR_LABELS] ?? s} growth ${sign(v)} points a year at full strength`);
  for (const [s, v] of Object.entries(e.services)) if (v) out.push(`${SERVICE_LABELS[s as keyof typeof SERVICE_LABELS] ?? s}: ${sign(v * 100, 0)}% more service per dollar at full strength`);
  if (b.kind !== "budget" && (Object.keys(e.targets).length || Object.keys(e.sectors).length || Object.keys(e.services).length)) {
    out.push(`Phases in over ${e.rampQuarters} ${e.rampQuarters === 1 ? "quarter" : "quarters"}; ${e.durationQuarters === null ? "permanent" : `lasts ${e.durationQuarters} quarters`}`);
  }
  if (b.budgetPackage) {
    const p = b.budgetPackage;
    out.push(`Budget package: spending ${sign(p.spendingChange)} and revenue ${sign(p.taxChange)} points of GDP${p.focus ? `, focused on ${DEPARTMENT_LABELS[p.focus]}` : ""}`);
  }
  return out;
}

function billRow(g: GameState, b: Bill): BillRow {
  const pending = b.status === "introduced";
  return {
    id: b.id, title: b.title, kind: KIND_LABELS[b.kind], sponsor: short(g, b.sponsorPartyId), sponsorId: b.sponsorPartyId, isPlayerSponsor: b.sponsorPartyId === g.playerPartyId,
    place: place(g, b.jurisdictionId), jurisdictionId: b.jurisdictionId, area: capital(areaLabel(b.area)), introduced: date(g, b.introducedTurn),
    status: b.status, statusLabel: BILL_STATUS_LABELS[b.status],
    outcome: pending ? `Decided ${date(g, b.introducedTurn + 1)}`
      : b.vote ? `${b.vote.passed ? "Passed" : "Defeated"} ${b.vote.yes}–${b.vote.no}${b.vote.abstain ? `, ${b.vote.abstain} abstained` : ""}`
      : capital(b.statusHistory[b.statusHistory.length - 1]?.note ?? BILL_STATUS_LABELS[b.status]),
    pending, fiscal: fiscalText(b),
  };
}

/** The legislative stages as the engine runs them, with dates from the bill's own history. */
function stagesOf(g: GameState, b: Bill): Stage[] {
  const at = (s: BillStatus) => b.statusHistory.find((h) => h.status === s);
  const when = (s: BillStatus) => { const h = at(s); return h ? date(g, h.turn) : null; };
  const decided = date(g, b.introducedTurn + 1);
  const lapsed = at("lapsed");
  if (lapsed) {
    const wasIntroduced = b.statusHistory.some((h) => h.status === "introduced") || b.introducedTurn < lapsed.turn;
    return [
      { label: "Introduced", state: wasIntroduced ? "done" : "failed", date: date(g, b.introducedTurn), note: wasIntroduced ? null : "Never reached the floor" },
      { label: "Lapsed", state: "failed", date: date(g, lapsed.turn), note: lapsed.note ? capital(lapsed.note) : null },
    ];
  }
  const withdrawn = at("withdrawn");
  if (withdrawn) {
    return [
      { label: "Introduced", state: "done", date: date(g, b.introducedTurn), note: `By the ${short(g, b.sponsorPartyId)}` },
      { label: "Withdrawn", state: "failed", date: date(g, withdrawn.turn), note: "Withdrawn by its sponsor before the vote" },
    ];
  }
  const pending = b.status === "introduced";
  const policy = g.policies.find((p) => p.billId === b.id);
  const amendNote = b.amendments.length === 0 ? "None tabled" : `${b.amendments.length} tabled, ${b.amendments.filter((a) => a.passed).length} carried`;
  const stages: Stage[] = [
    { label: "Introduced", state: "done", date: date(g, b.introducedTurn), note: `By the ${short(g, b.sponsorPartyId)}` },
    { label: "Debate", state: pending ? "next" : "done", date: when("debate") ?? decided, note: pending ? "Next quarter" : null },
    { label: "Amendments", state: pending ? "pending" : "done", date: when("amendments") ?? decided, note: pending ? (b.amendments.length ? `${b.amendments.length} tabled so far` : "Any party may table one this quarter") : amendNote },
    { label: "Division", state: pending ? "pending" : b.vote?.passed ? "done" : "failed", date: when("vote") ?? decided, note: b.vote ? `${b.vote.yes}–${b.vote.no}` : null },
  ];
  if (b.status === "rejected") stages.push({ label: "Defeated", state: "failed", date: when("rejected"), note: b.kind === "budget" ? "Loss of supply: the government fell" : null });
  else if (b.kind === "budget") stages.push({ label: "Supply granted", state: b.status === "enacted" ? "done" : "pending", date: when("enacted"), note: null });
  else {
    const stage = policy ? policyStage(policy, g.turn) : null;
    stages.push({ label: "Enacted", state: b.status === "enacted" ? "done" : "pending", date: when("enacted"), note: b.status === "enacted" ? "Now law" : null });
    stages.push({
      label: "In force",
      state: !policy ? "pending" : stage === "inForce" ? "done" : stage === "phasingIn" ? "current" : stage === "preparation" ? "next" : "failed",
      date: date(g, policy?.startTurn ?? b.implementationTurn),
      note: !policy ? `From ${date(g, b.implementationTurn)} if passed` : stage === "preparation" ? "Being prepared" : stage === "phasingIn" ? "Phasing in" : stage === "inForce" ? "Fully in force" : stage === "repealed" ? "Repealed or replaced" : "Expired",
    });
  }
  return stages;
}

export function billView(g: GameState, id: string): BillView | null {
  const b = g.bills[id];
  if (!b) return null;
  const config = getScenario(g.scenarioId);
  const pending = b.status === "introduced";
  const policy = g.policies.find((p) => p.billId === b.id);
  const repealed = b.repeals ? g.policies.find((p) => p.billId === b.repeals) : undefined;
  return {
    ...billRow(g, b),
    description: b.description,
    repeals: repealed ? repealed.title : null,
    responsible: person(g, b.responsibleId),
    benefits: b.benefits,
    disadvantages: b.disadvantages,
    effects: effectLines(b),
    implementation: b.kind === "budget" ? "On passage" : date(g, b.implementationTurn),
    stages: stagesOf(g, b),
    amendments: b.amendments.map((a) => ({ party: short(g, a.partyId), kind: capital(AMENDMENT_LABELS[a.kind]), status: a.passed === null ? "To be voted" : a.passed ? "Carried" : "Defeated" })),
    division: b.vote ? divisionView(g, b.vote) : null,
    expected: pending ? divisionView(g, billVote(g, config, b, g.turn + 1)) : null,
    act: policy ? { stage: capital(policyStage(policy, g.turn) === "inForce" ? "in force" : policyStage(policy, g.turn) === "phasingIn" ? "phasing in" : policyStage(policy, g.turn) === "preparation" ? "being prepared" : policyStage(policy, g.turn)), delivery: policy.delivery, costSoFar: policy.cumulativeCost } : null,
  };
}

/** Every bill, newest first; optionally one legislature's. */
export function billRows(g: GameState, j?: JurisdictionId): BillRow[] {
  return Object.values(g.bills)
    .filter((b) => !j || b.jurisdictionId === j)
    .filter((b) => !(b.status === "lapsed" && b.statusHistory.length <= 2 && b.statusHistory[0]?.status === "draft"))
    .sort((a, b) => b.introducedTurn - a.introducedTurn || (a.id < b.id ? -1 : 1))
    .map((b) => billRow(g, b));
}

// --- Business awaiting a decision ------------------------------------------------------------------

export interface BusinessItem {
  kind: "bill" | "budget" | "motion" | "investiture" | "election";
  jurisdictionId: JurisdictionId;
  place: string;
  title: string;
  detail: string;
  decided: string;
  expected: DivisionView | null;
  billId: string | null;
  motionId: string | null;
  /** The player's party sits in this legislature (it can whip on the item). */
  playerVotes: boolean;
  /** How much it matters: a government can fall on it. */
  critical: boolean;
}

function motionTitle(g: GameState, m: Motion): string {
  return `${capital(MOTION_LABELS[m.kind])}${m.area ? ` on ${areaLabel(m.area)}` : ""}`;
}

/** What parliament decides next quarter, most consequential first. */
export function orderPaper(g: GameState, only?: JurisdictionId): BusinessItem[] {
  const out: BusinessItem[] = [];
  const config = getScenario(g.scenarioId);
  const next = g.turn + 1;
  const sits = (j: JurisdictionId) => (legislatureOf(g, j).seats[g.playerPartyId] ?? 0) > 0;
  for (const j of jurisdictionIds(g)) {
    if (only && j !== only) continue;
    for (const m of Object.values(g.motions).filter((x) => x.jurisdictionId === j && x.status === "tabled")) {
      const critical = m.kind === "noConfidence" || m.kind === "confidence";
      out.push({
        kind: "motion", jurisdictionId: j, place: place(g, j), title: motionTitle(g, m),
        detail: `Tabled by the ${short(g, m.partyId)}.${m.kind === "noConfidence" ? " Carried by an absolute majority, it brings the government down." : m.kind === "confidence" ? " If the government loses it, it falls." : ""}`,
        decided: date(g, next), expected: divisionView(g, motionVote(g, g, m, next)), billId: null, motionId: m.id, playerVotes: sits(j), critical,
      });
    }
    for (const b of Object.values(g.bills).filter((x) => x.jurisdictionId === j && x.status === "introduced")) {
      out.push({
        kind: b.kind === "budget" ? "budget" : "bill", jurisdictionId: j, place: place(g, j), title: b.title,
        detail: b.kind === "budget" ? "The year's budget. If it is defeated, the government loses supply and falls." : `${KIND_LABELS[b.kind]} from the ${short(g, b.sponsorPartyId)}: ${areaLabel(b.area)}. ${fiscalText(b)}.`,
        decided: date(g, next), expected: divisionView(g, billVote(g, config, b, next)), billId: b.id, motionId: null, playerVotes: sits(j), critical: b.kind === "budget",
      });
    }
    const forming = formationOf(g, j);
    for (const o of forming?.pendingOffers ?? []) {
      out.push({
        kind: "investiture", jurisdictionId: j, place: place(g, j), title: `Investiture of a ${o.agreement.governingPartyIds.map((p) => short(g, p)).join("–")} government`,
        detail: `Proposed by the ${short(g, o.agreement.formateurId)}; waiting on ${o.awaiting.map((p) => short(g, p)).join(", ")}.`,
        decided: date(g, next), expected: divisionView(g, investitureVote(g, o.agreement, next)), billId: null, motionId: null, playerVotes: sits(j), critical: true,
      });
    }
    if (budgetQuarterNext(g) && governmentOf(g, j)?.status === "active") {
      out.push({
        kind: "budget", jurisdictionId: j, place: place(g, j), title: "The annual budget is introduced",
        detail: "The governing party presents the year's budget next quarter; it is voted the quarter after. The lead party may attach a budget package now.",
        decided: date(g, next), expected: null, billId: null, motionId: null, playerVotes: sits(j), critical: false,
      });
    }
    if (nextElectionOf(g, j) === next) {
      out.push({ kind: "election", jurisdictionId: j, place: place(g, j), title: `${place(g, j)} election`, detail: "Voters elect a new legislature; talks on a government follow.", decided: date(g, next), expected: null, billId: null, motionId: null, playerVotes: sits(j), critical: true });
    }
  }
  const weight = (i: BusinessItem) => (i.critical ? 0 : 1) + (i.playerVotes ? 0 : 2) + (i.jurisdictionId === FEDERAL ? 0 : 0.5);
  return out.sort((a, b) => weight(a) - weight(b) || (a.title < b.title ? -1 : 1));
}

// --- Opposition ------------------------------------------------------------------------------------

export interface OppositionView {
  jurisdictionId: JurisdictionId;
  place: string;
  /** The player is in opposition here. */
  inOpposition: boolean;
  official: boolean;
  shadow: Array<{ portfolio: string; name: string; against: string; performance: number; ministerPerformance: number | null }>;
  /** Polling against the last election, in this legislature (percent of the vote). */
  poll: number;
  lastResult: number;
  government: { approval: number; kind: string | null; margin: number; partners: Array<{ party: string; mood: string }> };
  /** Motions the player tabled, newest first. */
  motions: Array<{ date: string; title: string; status: string; result: string | null }>;
  /**
   * Where the government is doing worst, from the public record the engine scores questions on (service quality
   * and its trend, growth and unemployment, the deficit). Words, not scores.
   */
  weaknesses: Array<{ area: string; word: string; tone: "bad" | "warn" }>;
  /** The line of questioning the engine rates most damaging for the government now (NPC parties use the same). */
  bestQuestion: string | null;
}

function performanceWord(v: number): { word: string; tone: "bad" | "warn" } | null {
  return v <= -0.5 ? { word: "Failing", tone: "bad" } : v <= -0.15 ? { word: "Struggling", tone: "warn" } : null;
}

/** How a partner or support party feels about its government, in words (thresholds from the engine's stability rules). */
export function satisfactionWord(v: number, support: boolean): { word: string; tone: "good" | "neutral" | "warn" | "bad" } {
  const walk = support ? 20 : 25;
  if (v < walk) return { word: "Ready to walk out", tone: "bad" };
  if (v < 38) return { word: "Unhappy", tone: "warn" };
  if (v < 55) return { word: "Uneasy", tone: "neutral" };
  return { word: "Content", tone: "good" };
}

export function oppositionView(g: GameState, j: JurisdictionId): OppositionView {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const gov = governmentOf(g, j);
  const c = chamberView(g, j);
  const inside = !!gov && (gov.partyIds.includes(me) || gov.supportPartyIds.includes(me));
  const shadow = Object.entries(party.shadowCabinets[j] ?? {}).map(([portfolio, pid]) => {
    const minister = gov?.cabinet.find((x) => x.portfolio === portfolio);
    return {
      portfolio, name: person(g, pid), against: minister ? `${person(g, minister.politicianId)} (${short(g, minister.partyId)})` : "—",
      performance: Math.round(g.politicians[pid]?.performance ?? 0), ministerPerformance: minister ? Math.round(g.politicians[minister.politicianId]?.performance ?? 0) : null,
    };
  });
  const portfolios = portfoliosFor(levelOf(j));
  shadow.sort((a, b) => portfolios.indexOf(a.portfolio) - portfolios.indexOf(b.portfolio));
  const areas = (Object.keys(POWERS) as PolicyArea[]).filter((a) => canActOn(levelOf(j), a));
  const scored = gov ? areas.map((a) => ({ a, v: areaPerformance(g, g, j, a) })) : [];
  if (gov) scored.push({ a: "publicFinances" as PolicyArea, v: fiscalPerformance(g, j) });
  const weaknesses = scored.sort((x, y) => x.v - y.v || (x.a < y.a ? -1 : 1)).flatMap(({ a, v }) => {
    const w = performanceWord(v);
    return w ? [{ area: a === ("publicFinances" as PolicyArea) ? "The public finances (deficit)" : capital(areaLabel(a)), ...w }] : [];
  }).slice(0, 6);
  const best = gov && !inside ? bestQuestionArea(g, getScenario(g.scenarioId), me, j) : null;
  return {
    jurisdictionId: j,
    place: place(g, j),
    inOpposition: !inside && (legislatureOf(g, j).seats[me] ?? 0) > 0,
    official: c.opposition.partyId === me,
    shadow,
    poll: pollIn(g, me, j) * 100,
    lastResult: lastElectionShare(g, me, j) * 100,
    government: {
      approval: approvalOf(g, j),
      kind: gov ? (gov.status === "caretaker" ? "Caretaker" : capital(gov.kind)) : null,
      margin: c.government.margin,
      partners: gov ? [...gov.partyIds.slice(1), ...gov.supportPartyIds].map((p) => ({ party: short(g, p), mood: satisfactionWord(gov.partnerSatisfaction[p] ?? 55, gov.supportPartyIds.includes(p)).word })) : [],
    },
    motions: Object.values(g.motions).filter((m) => m.jurisdictionId === j && m.partyId === me).sort((a, b) => b.tabledTurn - a.tabledTurn).map((m) => ({
      date: date(g, m.tabledTurn), title: motionTitle(g, m), status: capital(m.status === "tabled" ? "awaiting the vote" : m.status), result: m.vote ? `${m.vote.yes}–${m.vote.no}` : null,
    })),
    weaknesses,
    bestQuestion: best ? capital(areaLabel(best.area)) : null,
  };
}

/** Bills decided (passed, defeated, lapsed or withdrawn) in the quarter just played, newest legislature business first. */
export function recentlyDecided(g: GameState): BillRow[] {
  const last = g.turn - 1;
  return Object.values(g.bills)
    .filter((b) => (b.status === "enacted" || b.status === "rejected" || b.status === "lapsed" || b.status === "withdrawn") && b.statusHistory.at(-1)?.turn === last)
    .filter((b) => !(b.status === "lapsed" && b.statusHistory[0]?.status === "draft" && b.statusHistory.length <= 2))
    .sort((a, b) => (a.jurisdictionId === FEDERAL ? -1 : 0) - (b.jurisdictionId === FEDERAL ? -1 : 0) || (a.id < b.id ? -1 : 1))
    .map((b) => billRow(g, b));
}

export interface ParliamentAlert {
  tone: "bad" | "warn" | "neutral";
  jurisdictionId: JurisdictionId;
  /** Where the player should go: a screen of the parliament group. */
  view: "coalition" | "parliament" | "bills" | "opposition";
  text: string;
}

/**
 * Parliamentary matters that need the player this quarter: offers awaiting an answer, open talks, motions that
 * could bring down a government the player is in, the budget, and partners close to walking out.
 */
export function parliamentAlerts(g: GameState): ParliamentAlert[] {
  const me = g.playerPartyId;
  const out: ParliamentAlert[] = [];
  for (const j of jurisdictionIds(g)) {
    if ((legislatureOf(g, j).seats[me] ?? 0) === 0) continue;
    const where = place(g, j);
    const gov = governmentOf(g, j);
    const inGov = !!gov && (gov.partyIds.includes(me) || gov.supportPartyIds.includes(me));
    const forming = formationOf(g, j);
    if (forming) {
      const mine = forming.pendingOffers.filter((o) => o.awaiting.includes(me));
      out.push(mine.length
        ? { tone: "bad", jurisdictionId: j, view: "coalition", text: `${mine.length === 1 ? "An offer" : `${mine.length} offers`} to join a government in ${where} ${mine.length === 1 ? "awaits" : "await"} your answer.` }
        : { tone: "warn", jurisdictionId: j, view: "coalition", text: `Coalition talks are open in ${where} (round ${forming.rounds + 1}).` });
    }
    for (const m of Object.values(g.motions).filter((x) => x.jurisdictionId === j && x.status === "tabled" && x.kind === "noConfidence")) {
      out.push({ tone: inGov ? "bad" : "warn", jurisdictionId: j, view: "parliament", text: `The ${short(g, m.partyId)} has tabled a motion of no confidence in the ${where} government; it is voted next quarter.` });
    }
    for (const b of Object.values(g.bills).filter((x) => x.jurisdictionId === j && x.status === "introduced" && x.kind === "budget")) {
      out.push({ tone: inGov ? "warn" : "neutral", jurisdictionId: j, view: "bills", text: `The ${where} budget (${b.title}) is voted next quarter. If it fails, the government loses supply.` });
    }
    if (gov && gov.status === "active" && inGov) {
      for (const p of [...gov.partyIds.slice(1), ...gov.supportPartyIds]) {
        if (p === me) continue;
        const mood = satisfactionWord(gov.partnerSatisfaction[p] ?? 55, gov.supportPartyIds.includes(p));
        if (mood.tone === "bad" || mood.tone === "warn") {
          out.push({ tone: mood.tone === "bad" ? "bad" : "warn", jurisdictionId: j, view: "coalition", text: `The ${short(g, p)} ${mood.tone === "bad" ? "is ready to walk out of" : "is unhappy in"} the ${where} government.` });
        }
      }
      const c = confidenceSeats(g, j);
      if (c < legislatureOf(g, j).majority) out.push({ tone: "neutral", jurisdictionId: j, view: "parliament", text: `The ${where} government is ${legislatureOf(g, j).majority - c} seats short of a majority and must win votes case by case.` });
    }
  }
  const rank = { bad: 0, warn: 1, neutral: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}
