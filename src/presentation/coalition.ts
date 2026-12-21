/**
 * Coalitions as plain data: the agreement a government runs on, how its partners feel, government formation,
 * and how the parties at the table read a proposal.
 *
 * What a player is told about other parties is what a party would know. Verdicts on proposed terms are the
 * player's own *reading* of each party (`readAssessment`): it is noisy, sharper between parties that get on and
 * after failed rounds of talks, and can be wrong; a party decides with its true assessment when the proposal is
 * put. Partners' satisfaction is shown as a mood, not a number. Stated reasons and demands are what a party says
 * at the table. No value, reservation or exact margin is shown.
 */
import {
  FEDERAL,
  MAX_AGREEMENT_PRIORITIES,
  PARAMS,
  allowedPriorities,
  formationOf,
  governmentOf,
  headIdFor,
  investitureVote,
  legislatureOf,
  mutualRelation,
  portfolioCount,
  portfoliosFor,
  readAssessment,
  advisersAnswer,
  validateTerms,
  levelOf,
  type AgreementTerms,
  type Demand,
  type GameState,
  type JurisdictionId,
  type PartyId,
} from "../simulation/index.js";
import { date, person, place, short } from "./format.js";
import { DEPARTMENT_LABELS, areaLabel, capital, partySlot, readableReason } from "./labels.js";
import { divisionView, satisfactionWord, type DivisionView } from "./parliament.js";

const signed = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}`;

export const relationWordParty = (r: number): string => (r >= 50 ? "Close allies" : r >= 15 ? "Friendly" : r > -15 ? "Cool" : r > -50 ? "Hostile" : "Will not work together");

// --- Terms -----------------------------------------------------------------------------------------

export interface TermsView {
  jurisdictionId: JurisdictionId;
  place: string;
  formateur: string;
  head: string;
  headParty: string;
  governing: Array<{ partyId: PartyId; party: string; seats: number; slot: number; portfolios: string[]; isPlayer: boolean }>;
  support: Array<{ partyId: PartyId; party: string; seats: number; slot: number; concession: string | null; isPlayer: boolean }>;
  priorities: string[];
  budget: string;
  duration: string;
  seats: { governing: number; confidence: number; majority: number; total: number };
}

export function budgetCommitmentText(b: AgreementTerms["budget"]): string {
  if (b.spendingChange === 0 && b.taxChange === 0) return "Hold spending and revenue steady";
  return `Spending ${signed(b.spendingChange)} and revenue ${signed(b.taxChange)} points of GDP over the term`;
}

export function termsView(g: GameState, t: AgreementTerms): TermsView {
  const seats = legislatureOf(g, t.jurisdictionId).seats;
  const order = portfoliosFor(levelOf(t.jurisdictionId));
  const headId = headIdFor(g, t.headPartyId, t.jurisdictionId);
  const governing = t.governingPartyIds.map((p) => ({
    partyId: p, party: short(g, p), seats: seats[p] ?? 0, slot: partySlot(g, p), isPlayer: p === g.playerPartyId,
    portfolios: order.filter((x) => t.portfolios[x] === p),
  }));
  const support = t.supportPartyIds.map((p) => ({
    partyId: p, party: short(g, p), seats: seats[p] ?? 0, slot: partySlot(g, p), isPlayer: p === g.playerPartyId,
    concession: t.supportConcessions[p] ? capital(areaLabel(t.supportConcessions[p]!)) : null,
  }));
  const gSeats = governing.reduce((s, x) => s + x.seats, 0);
  const leg = legislatureOf(g, t.jurisdictionId);
  return {
    jurisdictionId: t.jurisdictionId,
    place: place(g, t.jurisdictionId),
    formateur: short(g, t.formateurId),
    head: headId ? person(g, headId) : "—",
    headParty: short(g, t.headPartyId),
    governing,
    support,
    priorities: t.priorities.map((a) => capital(areaLabel(a))),
    budget: budgetCommitmentText(t.budget),
    duration: `${t.durationQuarters} ${t.durationQuarters === 1 ? "quarter" : "quarters"}, to ${date(g, g.turn + t.durationQuarters)}`,
    seats: { governing: gSeats, confidence: gSeats + support.reduce((s, x) => s + x.seats, 0), majority: leg.majority, total: leg.totalSeats },
  };
}

// --- A party's reading of terms ---------------------------------------------------------------------

export function demandText(g: GameState, d: Demand): string {
  switch (d.kind) {
    case "headOfGovernment": return "Wants its leader to head the government";
    case "portfolio": return "Wants another cabinet post";
    case "priority": return `Wants ${areaLabel(d.area)} in the government's programme`;
    case "budget": return `Wants the budget commitment changed: spending ${signed(d.spendingChange)}, revenue ${signed(d.taxChange)} points of GDP`;
    case "concession": return `Wants a policy commitment on ${areaLabel(d.area)}`;
  }
}

export interface PartyReading {
  partyId: PartyId;
  party: string;
  slot: number;
  role: "partner" | "support";
  /** The player's reading of the party's answer. */
  verdict: "accept" | "refuse" | "veto";
  verdictText: string;
  /** How well the player can read the party: its signals are clear, mixed or hard to read. */
  clarity: string;
  relation: string;
  reasons: string[];
  /** Stated demands, most important first; `index` identifies one to concede. */
  demands: Array<{ index: number; text: string }>;
}

export interface NegotiationView {
  mode: "formation" | "renegotiation";
  terms: TermsView;
  /** Why the engine would not accept these terms as a proposal at all, or null. */
  problem: string | null;
  readings: PartyReading[];
  /** Formation only: the engine's forecast of the investiture vote. */
  investiture: DivisionView | null;
  /** Rounds of failed talks so far (each makes parties less demanding and easier to read). */
  rounds: number;
}

export function negotiationView(g: GameState, viewer: PartyId, terms: AgreementTerms, mode: "formation" | "renegotiation"): NegotiationView {
  const problem = validateTerms(g, terms, mode);
  const readings = [...terms.governingPartyIds.filter((p) => p !== viewer), ...terms.supportPartyIds.filter((p) => p !== viewer)].map((p): PartyReading => {
    const r = readAssessment(g, viewer, terms, p);
    const veto = r.reasons[0]?.startsWith("refuses to work with") ?? false;
    const sd = PARAMS.negotiation.readSd;
    return {
      partyId: p, party: short(g, p), slot: partySlot(g, p), role: terms.supportPartyIds.includes(p) ? "support" : "partner",
      verdict: veto ? "veto" : r.accepts ? "accept" : "refuse",
      verdictText: veto ? "Will not join these partners" : r.accepts ? "Signals it would accept" : "Signals it would refuse",
      clarity: r.spread <= sd * 0.5 ? "Clear signals" : r.spread <= sd ? "Mixed signals" : "Hard to read",
      relation: relationWordParty(mutualRelation(g, viewer, p)),
      reasons: r.reasons.map((x) => readableReason(g, x)),
      demands: r.demands.map((d, index) => ({ index, text: demandText(g, d) })),
    };
  });
  return {
    mode,
    terms: termsView(g, terms),
    problem: problem ? readableReason(g, problem) : null,
    readings,
    investiture: mode === "formation" && !problem ? divisionView(g, investitureVote(g, terms, g.turn + 1)) : null,
    rounds: formationOf(g, terms.jurisdictionId)?.rounds ?? 0,
  };
}

// --- The table: who could join, and what can be put on it ------------------------------------------

export interface TableOptions {
  jurisdictionId: JurisdictionId;
  parties: Array<{ partyId: PartyId; party: string; name: string; seats: number; slot: number; relation: string; hasLeader: boolean; priorities: string[]; isPlayer: boolean }>;
  portfolios: string[];
  /** Policy areas this level may act on, with whose manifesto lists each. */
  areas: Array<{ id: string; label: string; wantedBy: string[] }>;
  budgetLimit: number;
  maxDuration: number;
  maxPriorities: number;
  majority: number;
}

export function tableOptions(g: GameState, j: JurisdictionId, maxBudget: number, maxDuration: number, areas: readonly string[], maxPriorities = MAX_AGREEMENT_PRIORITIES): TableOptions {
  const leg = legislatureOf(g, j);
  const viewer = g.playerPartyId;
  const parties = Object.keys(leg.seats).filter((p) => (leg.seats[p] ?? 0) > 0).sort((a, b) => (leg.seats[b] ?? 0) - (leg.seats[a] ?? 0) || (a < b ? -1 : 1));
  return {
    jurisdictionId: j,
    parties: parties.map((p) => ({
      partyId: p, party: short(g, p), name: g.parties[p]!.name, seats: leg.seats[p] ?? 0, slot: partySlot(g, p),
      relation: p === viewer ? "You" : relationWordParty(mutualRelation(g, viewer, p)), hasLeader: !!headIdFor(g, p, j),
      priorities: allowedPriorities(g, p, j).map((a) => capital(areaLabel(a))), isPlayer: p === viewer,
    })),
    portfolios: [...portfoliosFor(levelOf(j))],
    areas: areas.map((a) => ({ id: a, label: capital(areaLabel(a as never)), wantedBy: parties.filter((p) => allowedPriorities(g, p, j).includes(a as never)).map((p) => short(g, p)) })),
    budgetLimit: maxBudget,
    maxDuration,
    maxPriorities,
    majority: leg.majority,
  };
}

// --- A sitting coalition -----------------------------------------------------------------------------

export interface CoalitionView {
  jurisdictionId: JurisdictionId;
  place: string;
  status: "active" | "caretaker";
  kind: string;
  lead: string;
  playerRole: "lead" | "partner" | "support" | "outside";
  signed: string;
  terms: TermsView;
  partners: Array<{
    partyId: PartyId; party: string; slot: number; role: "partner" | "support"; seats: number; mood: string; tone: "good" | "neutral" | "warn" | "bad";
    /** Seats the government would keep with confidence if this party left, against the majority. */
    without: number; stillMajority: boolean;
    portfolios: number; isPlayer: boolean;
  }>;
  /** Divisions in the last two years where a partner voted against the government. */
  disagreements: Array<{ date: string; party: string; title: string; how: string }>;
  /** Changes recorded in the government's life: walk-outs, renegotiations, partners' demands and their answers. */
  changes: Array<{ date: string; text: string }>;
  /** Demands partners have raised outside renegotiation, awaiting the lead party's answer. */
  demands: Array<{ id: string; party: string; what: string; made: string; quartersLeft: number; awaitingYou: boolean }>;
}

export function coalitionView(g: GameState, j: JurisdictionId): CoalitionView | null {
  const gov = governmentOf(g, j);
  if (!gov) return null;
  const me = g.playerPartyId;
  const leg = legislatureOf(g, j);
  const t = gov.agreement;
  const all = [...gov.partyIds, ...gov.supportPartyIds];
  const confidence = all.reduce((s, p) => s + (leg.seats[p] ?? 0), 0);
  const record = g.governmentHistory.find((r) => r.governmentId === gov.id);
  const since = g.turn - 8;
  const lead = gov.leadPartyId;
  const disagreements: CoalitionView["disagreements"] = [];
  for (const b of Object.values(g.bills)) {
    if (b.jurisdictionId !== j || !b.vote || b.vote.turn < Math.max(since, gov.formedTurn) || (b.kind !== "government" && b.kind !== "budget")) continue;
    const leadWhip = b.vote.byParty.find((v) => v.partyId === lead)?.whip;
    for (const v of b.vote.byParty) {
      if (v.partyId === lead || !all.includes(v.partyId) || !leadWhip || v.whip === leadWhip) continue;
      disagreements.push({ date: date(g, b.vote.turn), party: short(g, v.partyId), title: b.title, how: v.whip === "no" ? "voted against" : "abstained" });
    }
  }
  disagreements.sort((a, b) => (a.date < b.date ? 1 : -1));
  return {
    jurisdictionId: j,
    place: place(g, j),
    status: gov.status,
    kind: gov.status === "caretaker" ? "Caretaker government" : gov.kind === "majority" ? (gov.partyIds.length > 1 ? "Majority coalition" : "Majority government") : gov.partyIds.length > 1 ? "Minority coalition" : "Minority government",
    lead: short(g, lead),
    playerRole: lead === me ? "lead" : gov.partyIds.includes(me) ? "partner" : gov.supportPartyIds.includes(me) ? "support" : "outside",
    signed: date(g, t.signedTurn),
    terms: termsView(g, t),
    partners: [...gov.partyIds.slice(1), ...gov.supportPartyIds].map((p) => {
      const support = gov.supportPartyIds.includes(p);
      const mood = satisfactionWord(gov.partnerSatisfaction[p] ?? 55, support);
      const without = confidence - (leg.seats[p] ?? 0);
      return {
        partyId: p, party: short(g, p), slot: partySlot(g, p), role: support ? "support" : "partner", seats: leg.seats[p] ?? 0,
        mood: mood.word, tone: mood.tone, without, stillMajority: without >= leg.majority, portfolios: portfolioCount(t, p), isPlayer: p === me,
      };
    }),
    disagreements: disagreements.slice(0, 12),
    changes: (record?.changes ?? []).slice().reverse().map((c) => ({ date: date(g, c.turn), text: readableReason(g, c.description) })),
    demands: gov.demands.map((d) => ({
      id: d.id, party: short(g, d.partyId), what: demandText(g, d.demand), made: date(g, d.madeTurn),
      quartersLeft: Math.max(0, d.expiresTurn - g.turn), awaitingYou: lead === me,
    })),
  };
}

// --- Formation -----------------------------------------------------------------------------------

export interface FormationView {
  jurisdictionId: JurisdictionId;
  place: string;
  since: string;
  round: number;
  /** Talks end in a snap election after this many failed rounds (unless an election is due soon). */
  roundsBeforeElection: number;
  caretaker: string | null;
  /** `ifUnanswered`: what your advisers answer for you if you let the offer lapse (your own party's verdict only). */
  offers: Array<{ id: string; from: string; awaitingYou: boolean; awaiting: string[]; terms: TermsView; made: string; ifUnanswered: string | null }>;
}

const unansweredText = (g: GameState, a: { accepts: boolean; reason: string }) =>
  a.accepts ? "If you don't answer this quarter, your advisers will accept it for you." : `If you don't answer this quarter, your advisers will decline it for you. Their reason: ${readableReason(g, a.reason)}.`;

export function formationView(g: GameState, j: JurisdictionId): FormationView | null {
  const f = formationOf(g, j);
  if (!f) return null;
  const gov = governmentOf(g, j);
  return {
    jurisdictionId: j,
    place: place(g, j),
    since: date(g, f.startedTurn),
    round: f.rounds + 1,
    roundsBeforeElection: Math.max(0, PARAMS.confidence.maxFormationRounds - f.rounds),
    caretaker: gov ? `${short(g, gov.leadPartyId)} caretaker government under ${person(g, gov.headId)}` : null,
    offers: f.pendingOffers.map((o) => ({
      id: o.agreement.id, from: short(g, o.agreement.formateurId), awaitingYou: o.awaiting.includes(g.playerPartyId),
      awaiting: o.awaiting.map((p) => short(g, p)), terms: termsView(g, o.agreement), made: date(g, o.madeTurn),
      ifUnanswered: o.awaiting.includes(g.playerPartyId) ? unansweredText(g, advisersAnswer(g, o.agreement, g.playerPartyId)) : null,
    })),
  };
}

/** Jurisdictions where the player is forming, sitting in or supporting a government, or being courted. */
export function coalitionPlaces(g: GameState): JurisdictionId[] {
  const me = g.playerPartyId;
  return [FEDERAL, ...Object.keys(g.states).sort()].filter((j) => {
    if ((legislatureOf(g, j).seats[me] ?? 0) === 0) return false;
    const gov = governmentOf(g, j);
    return !!formationOf(g, j) || (!!gov && (gov.partyIds.includes(me) || gov.supportPartyIds.includes(me)));
  });
}

export const departmentName = (d: keyof typeof DEPARTMENT_LABELS) => capital(DEPARTMENT_LABELS[d]);
