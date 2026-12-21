/**
 * Government formation.
 *
 * After an election or a collapse a jurisdiction is "in formation" and the
 * outgoing government stays on as caretaker. Each quarter:
 *  1. Any party with seats may propose a government (`proposeGovernment`).
 *     Offers made to human-controlled parties last quarter come back with
 *     their answers (`respondToOffer`); unanswered offers lapse.
 *  2. Proposals are taken in order of the formateur's seats, then the seats
 *     they command, then id. The largest party gets the first chance — it does
 *     not get the government.
 *  3. Every partner must accept. NPC parties decide with `assessTerms`
 *     against the previous-quarter snapshot; a human party's answer is
 *     awaited for one quarter, and lower-ranked proposals wait with it.
 *     Every partner that refuses is recorded (an offerDeclined event each; opinion/challengers.ts reads them).
 *     A human party that does not answer is answered for by its advisers: `assessTerms`, the rule an NPC (and the
 *     party on autopilot) uses, so a player who misses a round of talks does not stall them into a snap election.
 *     A human party that declines (or whose advisers decline for it) is recorded as having
 *     rebuffed that formateur, which then does not court it again in the same
 *     talks. (NPC refusals need no record: NPCs predict them exactly.) Each formation round also lowers every party's
 *     reservation value (formation pressure, see negotiation.ts) and widens
 *     the formateur's search, so talks converge instead of stalling.
 *  4. An accepted proposal faces an investiture vote: it needs more yes than
 *     no votes, so a minority government can be installed if enough parties
 *     abstain. Members and support parties vote yes. Others judge the
 *     proposed government's acceptability:
 *        A = 0.6 − distance(party, government centre) + relation(party, government) / 200
 *            − investitureDisproportion × disproportion(party)
 *     where relation(party, government) is the seat-weighted mean of its relations with the governing parties:
 *     a government is judged by who makes it up, so a small party fronting a large one's government gains it
 *     no goodwill the large party lacks. disproportion (negotiation.ts) is how far the party outsizes the
 *     government: a party twice the government's size or more would rather lead it than vote it in.
 *     Yes when A > 0.35, abstain when A > 0, no otherwise.
 *  5. If no government is formed for `maxFormationRounds` quarters, a snap
 *     election is called — unless a regular election is due anyway. The same
 *     happens at once when a second government in one parliament loses a
 *     no-confidence vote (parliament/motions.ts).
 */
import { PARAMS } from "../../config/parameters.js";
import { sortedKeys, sum } from "../../core/math.js";
import type { AgreementTerms, GameEvent, GameState, JurisdictionId, Party, PartyId, VoteChoice, VoteResult } from "../../model/types.js";
import {
  formationOf,
  governmentOf,
  ideologicalCentre,
  jurisdictionIds,
  legislatureOf,
  mutualRelation,
  nextElectionOf,
  seatsOf,
} from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { whipsOf } from "../../turn/context.js";
import { installGovernment, signAgreement } from "../government/formGovernment.js";
import { honeymoon } from "../elections/applyResult.js";
import { conductVote, type StanceFn } from "../parliament/voting.js";
import { agreementId, draftTerms, validateTerms } from "./agreement.js";
import { ideologyDistance } from "../../core/ideology.js";
import { assessTerms, counterProposal, disproportion, readAssessment } from "./negotiation.js";

const C = PARAMS.confidence;
const MAX_PARTNERS = 3;

export function investitureStance(game: GameState, terms: AgreementTerms): StanceFn {
  const members = new Set([...terms.governingPartyIds, ...terms.supportPartyIds]);
  const centre = ideologicalCentre(game, terms.jurisdictionId, terms.governingPartyIds);
  const mid = (C.investitureYesAbove + C.investitureAbstainAbove) / 2;
  const seats = legislatureOf(game, terms.jurisdictionId).seats;
  const weights = terms.governingPartyIds.map((p) => Math.max(seats[p] ?? 0, 1));
  const total = sum(weights);
  return (party: Party, ideology) => {
    if (members.has(party.id)) return 1;
    const relation = terms.governingPartyIds.reduce((r, p, i) => r + weights[i]! * mutualRelation(game, party.id, p), 0) / total;
    // A party does not vote in (or keep in supply) a government a fraction of its size: it would rather lead.
    const outsized = C.investitureDisproportion * disproportion(game, terms.jurisdictionId, terms.governingPartyIds, party.id);
    const a = 0.6 - ideologyDistance(ideology, centre) + relation / 200 - outsized;
    return a - mid;
  };
}

/**
 * Tolerance of the *current* government, used for budget (supply) votes: the
 * investiture rule applied to the sitting government. Members back it unless
 * their satisfaction has fallen below the walk-out threshold.
 */
export function toleranceStance(game: GameState, j: JurisdictionId): StanceFn | null {
  const gov = governmentOf(game, j);
  if (!gov) return null;
  const { id: _id, signedTurn: _s, seats: _seats, ...terms } = gov.agreement;
  const base = investitureStance(game, { ...terms, governingPartyIds: gov.partyIds, supportPartyIds: gov.supportPartyIds, headPartyId: gov.leadPartyId });
  return (party, ideology) => {
    const sat = gov.partnerSatisfaction[party.id];
    if (sat !== undefined) {
      const limit = gov.partyIds.includes(party.id) ? PARAMS.stability.partnerWithdrawal : PARAMS.stability.supportWithdrawal;
      if (sat < limit) return -1;
    }
    return base(party, ideology);
  };
}

export function investitureThreshold(): number {
  return (C.investitureYesAbove - C.investitureAbstainAbove) / 2;
}

export function investitureVote(
  game: GameState,
  terms: AgreementTerms,
  turn: number,
  whips: Readonly<Record<PartyId, VoteChoice>> = {},
): VoteResult {
  return conductVote(game, terms.jurisdictionId, investitureStance(game, terms), {
    turn, rule: "relative", whips, dissent: false, threshold: investitureThreshold(),
  });
}

function subsets<T>(items: readonly T[], maxSize: number): T[][] {
  const out: T[][] = [[]];
  for (const item of items) {
    const n = out.length;
    for (let i = 0; i < n; i++) {
      const s = out[i] as T[];
      if (s.length < maxSize) out.push([...s, item]);
    }
  }
  return out;
}

/** Whether the formateur expects a partner to accept: its reading of the partner (readAssessment), or the truth when exact. */
function predictAccepts(game: GameState, terms: AgreementTerms, partyId: PartyId, exact: boolean): boolean {
  return exact ? assessTerms(game, terms, partyId).accepts : readAssessment(game, terms.formateurId, terms, partyId).accepts;
}

/** Make every partner's demands part of the terms, if that brings them on board. */
function accommodate(game: GameState, terms: AgreementTerms, exact: boolean): AgreementTerms {
  let current = terms;
  for (let round = 0; round < 2; round++) {
    for (const p of [...current.governingPartyIds.slice(1), ...current.supportPartyIds]) {
      if (predictAccepts(game, current, p, exact)) continue;
      const counter = counterProposal(game, current, p);
      if (counter) current = counter;
    }
  }
  return current;
}

/**
 * The best government a formateur can propose: every partner predicted to
 * accept, the investiture predicted to pass, and worth more to the formateur
 * than opposition. Considers coalitions of up to three partners, plus one
 * optional support party for minority arrangements, leaving out parties that
 * have already rebuffed this formateur in the current talks (so a party that
 * declines, or a human who does not answer, is not courted with the same
 * offer round after round). Partners' answers are predicted from the formateur's reading of them
 * (readAssessment), so a proposal can be refused; `exact` (the opening government only) uses the truth.
 * Null if none exists.
 */
export function bestProposal(game: GameState, j: JurisdictionId, formateurId: PartyId, exact = false): AgreementTerms | null {
  const leg = legislatureOf(game, j);
  const formateur = game.parties[formateurId];
  if (!formateur || (leg.seats[formateurId] ?? 0) === 0) return null;
  const formation = formationOf(game, j);
  const failedRounds = formation?.rounds ?? 0;
  const rebuffed = new Set(formation?.rebuffs.filter((r) => r.formateurId === formateurId).map((r) => r.partyId) ?? []);
  const searchRadius = PARAMS.coalition.maxPartnerDistance + PARAMS.negotiation.searchWidening * failedRounds;
  const near = sortedKeys(leg.seats).filter((p) => {
    const other = game.parties[p];
    return p !== formateurId && (leg.seats[p] ?? 0) > 0 && other && !rebuffed.has(p) &&
      ideologyDistance(formateur.ideology, other.ideology) <= searchRadius;
  });

  let best: { terms: AgreementTerms; score: number; key: string } | null = null;
  for (const partners of subsets(near, MAX_PARTNERS)) {
    const govSeats = seatsOf(game, j, [formateurId, ...partners]);
    const minimal = partners.every((p) => govSeats - (leg.seats[p] ?? 0) < leg.majority);
    if (govSeats >= leg.majority && !minimal) continue;
    const supportOptions: PartyId[][] = govSeats >= leg.majority ? [[]] : [[], ...near.filter((p) => !partners.includes(p)).map((p) => [p])];
    for (const support of supportOptions) {
      const terms = accommodate(game, draftTerms(game, j, formateurId, partners, support), exact);
      if (validateTerms(game, terms, "draft")) continue;
      const own = assessTerms(game, terms, formateurId);
      if (!own.accepts) continue;
      if (![...terms.governingPartyIds.slice(1), ...terms.supportPartyIds].every((p) => predictAccepts(game, terms, p, exact))) continue;
      if (!investitureVote(game, terms, game.turn).passed) continue;
      const score = own.value;
      const key = [...terms.governingPartyIds, "|", ...terms.supportPartyIds].join(",");
      if (!best || score > best.score + 1e-9 || (Math.abs(score - best.score) <= 1e-9 && key < best.key)) {
        best = { terms, score, key };
      }
    }
  }
  return best?.terms ?? null;
}

interface Candidate {
  terms: AgreementTerms;
  /** Set when this is a returning offer awaiting human answers. */
  awaiting: PartyId[] | null;
  offerId: string;
}

function candidateOrder(game: GameState, j: JurisdictionId) {
  const seats = legislatureOf(game, j).seats;
  const commanded = (t: AgreementTerms) => seatsOf(game, j, [...t.governingPartyIds, ...t.supportPartyIds]);
  return (a: Candidate, b: Candidate) =>
    (seats[b.terms.formateurId] ?? 0) - (seats[a.terms.formateurId] ?? 0) ||
    commanded(b.terms) - commanded(a.terms) ||
    (a.offerId < b.offerId ? -1 : 1);
}

function investitureWhips(ctx: TurnContext, j: JurisdictionId): Record<PartyId, VoteChoice> {
  const out: Record<PartyId, VoteChoice> = {};
  for (const w of whipsOf(ctx)) if (w.target.kind === "investiture" && w.target.jurisdictionId === j) out[w.partyId] = w.choice;
  return out;
}

interface Refusal {
  partyId: PartyId;
  reason: string;
}

/** Every partner that refuses is recorded (one offerDeclined each, in list order), so the record does not depend on party order. */
type PartnerVerdict = { status: "accepted" } | { status: "declined"; refusals: Refusal[] } | { status: "awaiting"; partyIds: PartyId[] };

function partnerVerdict(ctx: TurnContext, c: Candidate, answers: ReadonlyMap<string, boolean>): PartnerVerdict {
  const awaiting: PartyId[] = [];
  const refusals: Refusal[] = [];
  for (const p of [...c.terms.governingPartyIds.slice(1), ...c.terms.supportPartyIds]) {
    if (ctx.humanPartyIds.has(p)) {
      if (c.awaiting?.includes(p)) {
        const answer = answers.get(`${p}|${c.offerId}`);
        if (answer === false) refusals.push({ partyId: p, reason: "declined the offer" });
        else if (answer === undefined) {
          const a = advisersAnswer(ctx.prev, c.terms, p);
          if (!a.accepts) refusals.push({ partyId: p, reason: `did not respond, and its advisers turned the terms down: ${a.reason}` });
        }
      } else awaiting.push(p);
      continue;
    }
    const a = assessTerms(ctx.prev, c.terms, p);
    if (!a.accepts) refusals.push({ partyId: p, reason: a.reasons[0] ?? "the terms are not good enough" });
  }
  if (refusals.length) return { status: "declined", refusals };
  return awaiting.length ? { status: "awaiting", partyIds: awaiting } : { status: "accepted" };
}

/**
 * The answer a party's advisers give for it when it leaves an offer unanswered: its own `assessTerms` verdict, as an
 * NPC (or the party on autopilot) would answer. Shown to that party only, before the deadline.
 */
export function advisersAnswer(game: GameState, terms: AgreementTerms, partyId: PartyId): { accepts: boolean; reason: string } {
  const a = assessTerms(game, terms, partyId);
  return { accepts: a.accepts, reason: a.reasons[0] ?? "the terms are not good enough" };
}

function rebuffedBy(formation: { rebuffs: Array<{ formateurId: PartyId; partyId: PartyId }> }, formateurId: PartyId, partyId: PartyId): boolean {
  return formation.rebuffs.some((r) => r.formateurId === formateurId && r.partyId === partyId);
}

function processJurisdiction(ctx: TurnContext, j: JurisdictionId): void {
  const formation = formationOf(ctx.next, j);
  // Once an election is due, parliament is dissolved: no government can be formed until after it.
  if (!formation || nextElectionOf(ctx.next, j) <= ctx.turn) return;
  formation.rounds += 1;

  const answers = new Map<string, boolean>();
  for (const a of ctx.accepted) if (a.type === "respondToOffer") answers.set(`${a.partyId}|${a.agreementId}`, a.accept);

  const candidates: Candidate[] = [
    ...formation.pendingOffers.map((o) => ({ terms: o.agreement as AgreementTerms, awaiting: o.awaiting, offerId: o.agreement.id })),
    ...ctx.accepted.flatMap((a) =>
      a.type === "proposeGovernment" && a.terms.jurisdictionId === j
        ? [{ terms: a.terms, awaiting: null, offerId: agreementId(a.terms, ctx.turn) }]
        : [],
    ),
  ].sort(candidateOrder(ctx.next, j));
  formation.pendingOffers = [];

  for (const c of candidates) {
    const invalid = validateTerms(ctx.next, c.terms, "formation");
    if (invalid) {
      ctx.events.push({ kind: "offerDeclined", turn: ctx.turn, jurisdictionId: j, agreementId: c.offerId, partyId: c.terms.formateurId, reason: invalid });
      continue;
    }
    const verdict = partnerVerdict(ctx, c, answers);
    if (verdict.status === "awaiting" && verdict.partyIds.some((p) => rebuffedBy(formation, c.terms.formateurId, p))) {
      continue; // this formateur has already been turned down by that party in these talks
    }
    if (verdict.status === "declined") {
      for (const r of verdict.refusals) {
        if (ctx.humanPartyIds.has(r.partyId)) formation.rebuffs.push({ formateurId: c.terms.formateurId, partyId: r.partyId });
        ctx.events.push({ kind: "offerDeclined", turn: ctx.turn, jurisdictionId: j, agreementId: c.offerId, partyId: r.partyId, reason: r.reason });
      }
      continue;
    }
    if (verdict.status === "awaiting") {
      const agreement = { ...signAgreement(ctx.next, c.terms, ctx.turn), id: c.offerId };
      formation.pendingOffers.push({ agreement, awaiting: verdict.partyIds, madeTurn: ctx.turn });
      ctx.events.push({ kind: "offerMade", turn: ctx.turn, jurisdictionId: j, agreementId: c.offerId, formateurId: c.terms.formateurId, awaiting: verdict.partyIds });
      return; // lower-ranked proposals wait for the answer
    }
    const result = investitureVote(ctx.next, c.terms, ctx.turn, investitureWhips(ctx, j));
    ctx.events.push({ kind: "investitureVote", turn: ctx.turn, jurisdictionId: j, agreementId: c.offerId, formateurId: c.terms.formateurId, result });
    if (result.passed) {
      ctx.events.push(installGovernment(ctx.next, c.terms, ctx.turn).event);
      if (j === "federal") ctx.next.federal.approval = honeymoon(ctx.next.federal.approval);
      else {
        const state = ctx.next.states[j];
        if (state) state.approval = honeymoon(state.approval);
      }
      return;
    }
  }

  if (formation.rounds >= C.maxFormationRounds) callSnapElection(ctx, j);
}

/** Dissolve the legislature for an election next quarter, unless a regular election is close anyway. */
export function callSnapElection(ctx: TurnContext, j: JurisdictionId): void {
  if (nextElectionOf(ctx.next, j) - ctx.turn <= C.snapElectionMinGap) return;
  const electionTurn = ctx.turn + 1;
  if (j === "federal") ctx.next.federal.nextElectionTurn = electionTurn;
  else {
    const state = ctx.next.states[j];
    if (state) state.nextElectionTurn = electionTurn;
  }
  ctx.events.push({ kind: "snapElectionCalled", turn: ctx.turn, jurisdictionId: j, electionTurn });
}

/** Formation phase: every jurisdiction that is forming a government. */
export function processFormation(ctx: TurnContext): void {
  for (const j of jurisdictionIds(ctx.next)) processJurisdiction(ctx, j);
}

/**
 * Form a government immediately using NPC rules for every party. Used for the
 * opening position, which predates the player's arrival. Falls back to a
 * minority government of the largest party if no proposal passes.
 */
export function formGovernmentNow(game: GameState, j: JurisdictionId, turn: number): GameEvent {
  const leg = legislatureOf(game, j);
  const order = sortedKeys(leg.seats).filter((p) => (leg.seats[p] ?? 0) > 0)
    .sort((a, b) => (leg.seats[b] ?? 0) - (leg.seats[a] ?? 0) || (a < b ? -1 : 1));
  for (const formateur of order) {
    const terms = bestProposal(game, j, formateur, true);
    if (terms && investitureVote(game, terms, turn).passed) return installGovernment(game, terms, turn).event;
  }
  const largest = order[0];
  if (!largest) throw new Error(`No parties in the ${j} legislature`);
  return installGovernment(game, draftTerms(game, j, largest, []), turn).event;
}

/** Seats held by the parties of the current government and its support parties. */
export function confidenceSeats(game: GameState, j: JurisdictionId): number {
  const gov = governmentOf(game, j);
  return gov ? sum([...gov.partyIds, ...gov.supportPartyIds].map((p) => legislatureOf(game, j).seats[p] ?? 0)) : 0;
}
