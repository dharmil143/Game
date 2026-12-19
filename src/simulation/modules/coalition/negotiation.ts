/**
 * Coalition negotiation.
 *
 * `assessTerms` is the single rule by which a party values a proposed
 * agreement. NPC parties accept or refuse with it; NPC formateurs search over
 * proposals with it; the CLI shows its verdicts to the player while they
 * negotiate. Because it reads only the game state and the terms, what the
 * player is told during negotiation is exactly what happens when the
 * proposal is put to the parties.
 *
 * Value of joining as a governing party p:
 *   office       officeWeight × min(1.5, (p's share of portfolios) / (p's share of governing seats))
 *              + headOfGovernmentBonus if p provides the head of government
 *              − subordinationCost × ambition(p's leader) × min(1, 2·(seats_p − seats_head)/seats_head)
 *                + disproportionCost × disproportion(p)
 *                  when p is larger than the head party, where disproportion(p) =
 *                  clamp((seats_p / seats of the other governing parties − disproportionFrom) / disproportionSpan, 0, 1)
 *              − juniorCost if p does not lead
 *   policy       priorityWeight × (programme areas that are p's manifesto priorities)
 *              − ideologyWeight × distance(p, seat-weighted centre of the governing parties)
 *              − budgetWeight × (|Δspending| + |Δtax| versus p's own preference)
 *   relations    relationWeight × (worst relation with another member) / 100
 * Value of confidence and supply for support party s:
 *     supportBase + concessionValue × (1 if the concession is a manifesto priority, else 0.4)
 *   − 0.8 × ideologyWeight × distance(s, centre) + relations as above
 *   − the same subordination cost when s is larger than the head party (propping up a smaller party's government)
 * A party accepts when value ≥ reservation, where the reservation is the value
 * of opposition (oppositionValue or supportReservation) plus an electoral term:
 * parties polling above their last election result find opposition more
 * attractive (2 × gain, capped at ±0.2), and formation pressure lowers it by
 * formationPressure for every round of talks that has already failed. Any pair
 * of members at or below the veto relation makes the agreement unacceptable to both.
 */
import { PARAMS } from "../../config/parameters.js";
import { canActOn, portfoliosFor } from "../../config/powers.js";
import { clamp, must, round } from "../../core/math.js";
import { streamFor } from "../../core/rng.js";
import type { AgreementTerms, GameState, JurisdictionId, PartyId, PolicyArea } from "../../model/types.js";
import {
  formationOf,
  ideologicalCentre,
  lastElectionShare,
  legislatureOf,
  levelOf,
  mutualRelation,
  prioritiesIn,
  pollIn,
} from "../../selectors.js";
import { ideologyDistance } from "../../core/ideology.js";
import { factionInfluence } from "../parties/factions.js";
import { allowedPriorities, ministerPool, MAX_PRIORITIES, portfolioCount, preferredBudget } from "./agreement.js";

const N = PARAMS.negotiation;

export type { Demand } from "../../model/types.js";
import type { Demand } from "../../model/types.js";

export interface Assessment {
  partyId: PartyId;
  role: "formateur" | "partner" | "support" | "outside";
  value: number;
  reservation: number;
  accepts: boolean;
  /** Human-readable reasons, most important first. */
  reasons: string[];
  /** What would make the party more willing, most valuable first. */
  demands: Demand[];
}

/** Reservation discount from failed rounds of talks in this jurisdiction. */
export function formationPressure(game: GameState, terms: AgreementTerms): number {
  return N.formationPressure * (formationOf(game, terms.jurisdictionId)?.rounds ?? 0);
}

function electoralTerm(game: GameState, terms: AgreementTerms, partyId: PartyId): number {
  const gain = pollIn(game, partyId, terms.jurisdictionId) - lastElectionShare(game, partyId, terms.jurisdictionId);
  return clamp(2 * gain, -0.2, 0.2);
}

function worstRelation(game: GameState, terms: AgreementTerms, partyId: PartyId): { value: number; with: PartyId | null } {
  let worst = { value: 100, with: null as PartyId | null };
  for (const q of [...terms.governingPartyIds, ...terms.supportPartyIds]) {
    if (q === partyId) continue;
    const r = mutualRelation(game, partyId, q);
    if (r < worst.value) worst = { value: r, with: q };
  }
  return worst.with === null ? { value: 0, with: null } : worst;
}

function governingValue(game: GameState, terms: AgreementTerms, partyId: PartyId, reasons: string[], demands: Demand[]): number {
  const j = terms.jurisdictionId;
  const seats = legislatureOf(game, j).seats;
  const party = must(game.parties, partyId);
  const govSeats = terms.governingPartyIds.reduce((s, p) => s + (seats[p] ?? 0), 0);
  const total = Object.keys(terms.portfolios).length;

  const fairShare = (seats[partyId] ?? 0) / Math.max(govSeats, 1);
  const share = portfolioCount(terms, partyId) / Math.max(total, 1);
  const officeRatio = Math.min(1.5, share / Math.max(fairShare, 1e-9));
  let value = N.officeWeight * officeRatio;
  if (officeRatio < 0.9) {
    reasons.push(`wants more cabinet posts (${portfolioCount(terms, partyId)} of ${total})`);
    if (portfolioCount(terms, partyId) < ministerPool(game, partyId, j).length) demands.push({ kind: "portfolio" });
  }

  if (terms.headPartyId === partyId) value += N.headOfGovernmentBonus;
  else value -= N.juniorCost + subordination(game, terms, partyId, reasons, demands);

  const ownPriorities = allowedPriorities(game, partyId, j);
  const matched = terms.priorities.filter((a) => prioritiesIn(game, partyId, j).includes(a)).length;
  value += N.priorityWeight * matched;
  const missing = ownPriorities.find((a) => !terms.priorities.includes(a));
  if (missing && matched < 2) {
    reasons.push(`wants ${missing} in the programme`);
    demands.push({ kind: "priority", area: missing });
  }

  const distance = ideologyDistance(party.ideology, ideologicalCentre(game, j, terms.governingPartyIds));
  value -= N.ideologyWeight * distance;
  if (distance > 0.45) reasons.push(`the government would sit far from its positions (distance ${distance.toFixed(2)})`);

  const pref = preferredBudget(party.manifesto.fiscalStance);
  const gap = Math.abs(terms.budget.spendingChange - pref.spendingChange) + Math.abs(terms.budget.taxChange - pref.taxChange);
  value -= N.budgetWeight * gap;
  if (gap > 0.3) {
    reasons.push(`disagrees with the budget commitments`);
    demands.push({
      kind: "budget",
      spendingChange: round((terms.budget.spendingChange + pref.spendingChange) / 2, 2),
      taxChange: round((terms.budget.taxChange + pref.taxChange) / 2, 2),
    });
  }
  return value;
}

/**
 * How far a party outsizes the government it would join, support or vote in, from 0 to 1:
 *   clamp((seats_p / seats_g − disproportionFrom) / disproportionSpan, 0, 1)
 * where seats_g are the governing parties' seats other than p's own. A government a fraction of a party's size is
 * one it would rather lead than put in office. Used by the negotiation (assessTerms) and by outside parties'
 * investiture and budget votes (formation.ts investitureStance), so formateurs predict it with the same function.
 */
export function disproportion(game: GameState, jurisdictionId: JurisdictionId, governingPartyIds: readonly PartyId[], partyId: PartyId): number {
  const seats = legislatureOf(game, jurisdictionId).seats;
  const own = seats[partyId] ?? 0;
  const government = governingPartyIds.filter((p) => p !== partyId).reduce((n, p) => n + (seats[p] ?? 0), 0);
  if (own === 0) return 0;
  // A party's own single-party government cannot outsize it; a government without seats is outsized by anyone.
  if (government === 0) return governingPartyIds.includes(partyId) ? 0 : 1;
  return clamp((own / government - N.disproportionFrom) / N.disproportionSpan, 0, 1);
}

/**
 * The cost to a party of serving under (or propping up) a smaller party's government: its leader's ambition,
 * subordinationCost × ambition × min(1, 2·(seats_p − seats_head)/seats_head), plus disproportionCost × disproportion
 * when the government is a fraction of the party's size, which no leader can sell to the party.
 */
function subordination(game: GameState, terms: AgreementTerms, partyId: PartyId, reasons: string[], demands: Demand[]): number {
  const seats = legislatureOf(game, terms.jurisdictionId).seats;
  const headSeats = seats[terms.headPartyId] ?? 1;
  const larger = (seats[partyId] ?? 0) - headSeats;
  if (larger <= 0) return 0;
  const leader = game.politicians[must(game.parties, partyId).leaderId];
  const ambition = (leader?.ambition ?? 50) / 100;
  const outsized = disproportion(game, terms.jurisdictionId, terms.governingPartyIds, partyId);
  const cost = N.subordinationCost * ambition * Math.min(1, (2 * larger) / headSeats) + N.disproportionCost * outsized;
  if (cost > 0.1) {
    const governing = terms.governingPartyIds.includes(partyId);
    reasons.unshift(outsized > 0 ? `will not put a government a fraction of its size in office`
      : governing ? `will not serve under a smaller party's leader` : `will not prop up a smaller party's government`);
    // A support party cannot take the head post without joining; it can only ask for more.
    if (governing) demands.unshift({ kind: "headOfGovernment" });
  }
  return cost;
}

function supportValue(game: GameState, terms: AgreementTerms, partyId: PartyId, reasons: string[], demands: Demand[]): number {
  const party = must(game.parties, partyId);
  const concession = terms.supportConcessions[partyId];
  let value = N.supportBase - subordination(game, terms, partyId, reasons, demands);
  if (concession) value += N.concessionValue * (prioritiesIn(game, partyId, terms.jurisdictionId).includes(concession) ? 1 : 0.4);
  const wanted = allowedPriorities(game, partyId, terms.jurisdictionId)[0];
  if (wanted && concession !== wanted) {
    reasons.push(`wants a commitment on ${wanted}`);
    demands.push({ kind: "concession", area: wanted });
  }
  const distance = ideologyDistance(party.ideology, ideologicalCentre(game, terms.jurisdictionId, terms.governingPartyIds));
  value -= 0.8 * N.ideologyWeight * distance;
  if (distance > 0.45) reasons.push(`the government would sit far from its positions (distance ${distance.toFixed(2)})`);
  return value;
}

/**
 * Factions that sit far from the other parties of an agreement make it costlier for their party:
 *   cost = factionCoalition × Σ influence_f × max(0, distance(f, partners' centre) − 0.6)
 */
export function factionResistance(game: GameState, terms: AgreementTerms, partyId: PartyId): { cost: number; name: string } {
  const party = must(game.parties, partyId);
  const partners = [...terms.governingPartyIds, ...terms.supportPartyIds].filter((p) => p !== partyId);
  if (partners.length === 0) return { cost: 0, name: "" };
  const centre = ideologicalCentre(game, terms.jurisdictionId, partners);
  const influence = factionInfluence(game, party);
  let cost = 0;
  let worst = { name: "", c: 0 };
  for (const f of party.factions) {
    const c = (influence[f.id] ?? 0) * Math.max(0, ideologyDistance(f.ideology, centre) - 0.6);
    cost += c;
    if (c > worst.c) worst = { name: f.name, c };
  }
  return { cost: PARAMS.internal.factionCoalition * cost, name: worst.name };
}

export function assessTerms(game: GameState, terms: AgreementTerms, partyId: PartyId): Assessment {
  const role: Assessment["role"] =
    partyId === terms.formateurId ? "formateur"
      : terms.governingPartyIds.includes(partyId) ? "partner"
      : terms.supportPartyIds.includes(partyId) ? "support"
      : "outside";
  const reasons: string[] = [];
  const demands: Demand[] = [];
  if (role === "outside") return { partyId, role, value: 0, reservation: 0, accepts: false, reasons: ["not part of the agreement"], demands };

  let value = role === "support" ? supportValue(game, terms, partyId, reasons, demands) : governingValue(game, terms, partyId, reasons, demands);
  const factions = factionResistance(game, terms, partyId);
  if (factions.cost > 0) {
    value -= factions.cost;
    if (factions.cost > 0.05) reasons.push(`the ${factions.name} resist governing with these partners`);
  }
  const relation = worstRelation(game, terms, partyId);
  value += (N.relationWeight * relation.value) / 100;
  const reservation =
    (role === "support" ? N.supportReservation : N.oppositionValue) + electoralTerm(game, terms, partyId) - formationPressure(game, terms);
  if (electoralTerm(game, terms, partyId) > 0.05) reasons.push("is rising in the polls and can afford opposition");

  const vetoed = relation.with !== null && relation.value <= PARAMS.coalition.vetoRelation;
  if (vetoed) reasons.unshift(`refuses to work with ${relation.with}`);
  const accepts = !vetoed && value >= reservation;
  return { partyId, role, value: round(value, 4), reservation: round(reservation, 4), accepts, reasons, demands };
}

export interface Reading extends Assessment {
  /** Standard deviation of the viewer's estimate of value − reservation (0 when reading itself). */
  spread: number;
}

/**
 * How one party reads another's verdict on terms (C1): the true margin plus a misreading that is fixed for
 * the talks,
 *   estimate = value + ε,  ε ~ N(0, σ),  σ = readSd × clamp(1 − relation/150, 0.4, 1.5) / (1 + readLearning × rounds)
 * keyed by (talks, viewer, party), so parties that get on read each other better and every failed round of
 * talks teaches them more. A party reads itself exactly. Formateurs (NPC search in formation.ts) and the CLI
 * predict with this reading; the party itself decides with `assessTerms`, so an offer can still be refused.
 */
export function readAssessment(game: GameState, viewerId: PartyId, terms: AgreementTerms, partyId: PartyId): Reading {
  const a = assessTerms(game, terms, partyId);
  if (viewerId === partyId || a.role === "outside") return { ...a, spread: 0 };
  const formation = formationOf(game, terms.jurisdictionId);
  const rounds = formation?.rounds ?? 0;
  const spread = N.readSd * clamp(1 - mutualRelation(game, viewerId, partyId) / 150, 0.4, 1.5) / (1 + N.readLearning * rounds);
  const talks = formation?.startedTurn ?? game.turn;
  const value = a.value + streamFor(game.seed, talks, "read", terms.jurisdictionId, viewerId, partyId).normal(0, spread);
  const vetoed = a.reasons[0]?.startsWith("refuses to work with") ?? false;
  return { ...a, value: round(value, 4), accepts: !vetoed && value >= a.reservation, spread: round(spread, 4) };
}

/** Assess every party in an agreement except the formateur. */
export function assessAll(game: GameState, terms: AgreementTerms): Assessment[] {
  return [...terms.governingPartyIds.slice(1), ...terms.supportPartyIds].map((p) => assessTerms(game, terms, p));
}

function giveOnePortfolio(game: GameState, terms: AgreementTerms, to: PartyId): AgreementTerms {
  const seats = legislatureOf(game, terms.jurisdictionId).seats;
  const portfolios = portfoliosFor(levelOf(terms.jurisdictionId));
  const ratio = (p: PartyId) => portfolioCount(terms, p) / Math.max(seats[p] ?? 0, 1);
  const donor = terms.governingPartyIds
    .filter((p) => p !== to && portfolioCount(terms, p) > 1)
    .sort((a, b) => ratio(b) - ratio(a) || (a < b ? -1 : 1))[0];
  if (!donor) return terms;
  // The donor gives up its least important portfolio (never the head post).
  const post = [...portfolios].reverse().find((p) => p !== portfolios[0] && terms.portfolios[p] === donor);
  if (!post) return terms;
  return { ...terms, portfolios: { ...terms.portfolios, [post]: to } };
}

function giveHeadOfGovernment(game: GameState, terms: AgreementTerms, to: PartyId): AgreementTerms {
  const portfolios = portfoliosFor(levelOf(terms.jurisdictionId));
  const head = portfolios[0] as string;
  const previous = terms.headPartyId;
  const swap = [...portfolios].slice(1).find((p) => terms.portfolios[p] === to);
  const next = { ...terms.portfolios, [head]: to };
  if (swap) next[swap] = previous;
  return { ...terms, headPartyId: to, portfolios: next };
}

/** Apply one demand of `partyId` to the terms. */
export function applyDemand(game: GameState, terms: AgreementTerms, partyId: PartyId, demand: Demand): AgreementTerms {
  switch (demand.kind) {
    case "portfolio":
      return giveOnePortfolio(game, terms, partyId);
    case "headOfGovernment":
      return giveHeadOfGovernment(game, terms, partyId);
    case "priority": {
      if (terms.priorities.includes(demand.area)) return terms;
      const priorities = terms.priorities.length < MAX_PRIORITIES
        ? [...terms.priorities, demand.area]
        : [...terms.priorities.slice(0, MAX_PRIORITIES - 1), demand.area];
      return { ...terms, priorities };
    }
    case "budget":
      return { ...terms, budget: { spendingChange: demand.spendingChange, taxChange: demand.taxChange } };
    case "concession":
      if (!canActOn(levelOf(terms.jurisdictionId), demand.area)) return terms;
      return { ...terms, supportConcessions: { ...terms.supportConcessions, [partyId]: demand.area } };
  }
}

/**
 * The counter-proposal a party would make: its demands applied one at a time
 * until it would accept (at most three). Null if even that is not enough.
 */
export function counterProposal(game: GameState, terms: AgreementTerms, partyId: PartyId): AgreementTerms | null {
  let current = terms;
  for (let i = 0; i < 3; i++) {
    const a = assessTerms(game, current, partyId);
    if (a.accepts) return current;
    const demand = a.demands[0];
    if (!demand) return null;
    const next = applyDemand(game, current, partyId, demand);
    if (JSON.stringify(next) === JSON.stringify(current)) return null;
    current = next;
  }
  return assessTerms(game, current, partyId).accepts ? current : null;
}

// --- Negotiation sessions (used by the CLI; pure data) ----------------------

export interface NegotiationSession {
  terms: AgreementTerms;
  /** Log of what happened in the session, for display. */
  log: string[];
  status: "open" | "ended";
}

export function startNegotiation(terms: AgreementTerms): NegotiationSession {
  return { terms, log: [`Negotiations opened by ${terms.formateurId}`], status: "open" };
}

/** The parties' replies to the terms on the table, as `viewerId` reads them (exact when no viewer is given). */
export function responses(game: GameState, session: NegotiationSession, viewerId?: PartyId): Reading[] {
  return assessAll(game, session.terms).map((a) => (viewerId ? readAssessment(game, viewerId, session.terms, a.partyId) : { ...a, spread: 0 }));
}

/** Accept a party's counter-proposal, if it has one. */
export function acceptCounter(game: GameState, session: NegotiationSession, partyId: PartyId): NegotiationSession {
  const counter = counterProposal(game, session.terms, partyId);
  if (!counter) return { ...session, log: [...session.log, `${partyId} has no acceptable counter-proposal`] };
  return { ...session, terms: counter, log: [...session.log, `Accepted ${partyId}'s demands`] };
}

export function endNegotiation(session: NegotiationSession): NegotiationSession {
  return { ...session, status: "ended", log: [...session.log, "Negotiations ended"] };
}
