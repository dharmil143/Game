/**
 * Coalition talks for the browser: draft terms, read how the other parties take them, and concede a party's
 * stated demand. Everything is the engine's: `draftTerms` and the catalogue's own suggestion to start from,
 * `applyDemand` to concede, `validateTerms` and `readAssessment` (through presentation's `negotiationView`) to
 * judge. Terms from the browser are untrusted: they must parse as the terms of a `proposeGovernment` or
 * `renegotiate` action in the player's name, and the proposal itself is only ever made by queueing that action,
 * which the validator checks again when the quarter is played.
 */
import {
  ActionSchema,
  MAX_BUDGET_COMMITMENT,
  MAX_DURATION,
  POWERS,
  applyDemand,
  availableActions,
  canActOn,
  draftTerms,
  formationOf,
  governmentOf,
  legislatureOf,
  levelOf,
  quartersUntilElection,
  readAssessment,
  type AgreementTerms,
  type GameState,
  type JurisdictionId,
  type PolicyArea,
} from "../simulation/index.js";
import { negotiationView, tableOptions, type NegotiationView, type TableOptions } from "../presentation/index.js";

export type Mode = "formation" | "renegotiation";

export type NegotiationRequest =
  | { op: "open"; jurisdictionId: string; mode: Mode }
  | { op: "draft"; jurisdictionId: string; partners: string[]; support: string[] }
  | { op: "assess"; mode: Mode; terms: unknown }
  | { op: "concede"; mode: Mode; terms: unknown; partyId: string; index: number };

export interface NegotiationResult {
  terms: AgreementTerms | null;
  view: NegotiationView | null;
  options: TableOptions | null;
  error: string | null;
}

const fail = (error: string): NegotiationResult => ({ terms: null, view: null, options: null, error });

function isJurisdiction(game: GameState, j: string): j is JurisdictionId {
  return j === "federal" || !!game.states[j];
}

/** Where the player may negotiate in this mode, or why not. */
function canNegotiate(game: GameState, j: JurisdictionId, mode: Mode): string | null {
  const me = game.playerPartyId;
  if ((legislatureOf(game, j).seats[me] ?? 0) === 0) return "Your party has no seats in this legislature.";
  if (mode === "formation") return formationOf(game, j) ? null : "No government is being formed here.";
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active" || gov.leadPartyId !== me) return "Only the party leading an active government can renegotiate its agreement.";
  if (gov.partyIds.length < 2 && gov.supportPartyIds.length === 0) return "This government has no partners to renegotiate with.";
  return null;
}

function parseTerms(game: GameState, mode: Mode, raw: unknown): AgreementTerms | string {
  const parsed = ActionSchema.safeParse({ type: mode === "formation" ? "proposeGovernment" : "renegotiate", partyId: game.playerPartyId, terms: raw });
  if (!parsed.success) return "These terms are not in a form the engine accepts.";
  const terms = (parsed.data as { terms: AgreementTerms }).terms;
  if (terms.formateurId !== game.playerPartyId) return "You can only negotiate terms your party puts forward.";
  if (!isJurisdiction(game, terms.jurisdictionId)) return "Unknown legislature.";
  return terms;
}

function areasFor(j: JurisdictionId): PolicyArea[] {
  return (Object.keys(POWERS) as PolicyArea[]).filter((a) => canActOn(levelOf(j), a));
}

function answer(game: GameState, terms: AgreementTerms, mode: Mode): NegotiationResult {
  const j = terms.jurisdictionId;
  const options = tableOptions(game, j, MAX_BUDGET_COMMITMENT, Math.min(MAX_DURATION, quartersUntilElection(game, j)), areasFor(j));
  return { terms, view: negotiationView(game, game.playerPartyId, terms, mode), options, error: null };
}

/** The engine's own starting point: the catalogue's suggested proposal (formation) or the agreement in force. */
function opening(game: GameState, j: JurisdictionId, mode: Mode): AgreementTerms | null {
  const type = mode === "formation" ? "proposeGovernment" : "renegotiate";
  const option = availableActions(game, game.playerPartyId).find((o) => o.action.type === type && (o.action as { terms: AgreementTerms }).terms.jurisdictionId === j);
  return option ? (option.action as { terms: AgreementTerms }).terms : null;
}

export function negotiate(game: GameState, raw: unknown): NegotiationResult {
  // Untrusted input: read every field defensively.
  const req = raw as { op?: unknown; jurisdictionId?: unknown; mode?: unknown; partners?: unknown; support?: unknown; terms?: unknown; partyId?: unknown; index?: unknown } | null;
  if (!req || typeof req !== "object" || typeof req.op !== "string") return fail("Not a negotiation request.");
  const me = game.playerPartyId;

  if (req.op === "open" || req.op === "draft") {
    const j = String(req.jurisdictionId ?? "");
    if (!isJurisdiction(game, j)) return fail("Unknown legislature.");
    const mode: Mode = req.op === "draft" ? "formation" : req.mode === "renegotiation" ? "renegotiation" : "formation";
    const problem = canNegotiate(game, j, mode);
    if (problem) return fail(problem);
    if (req.op === "open") {
      const terms = opening(game, j, mode);
      return terms ? answer(game, terms, mode) : fail("The engine offers no proposal to start from here.");
    }
    const seats = legislatureOf(game, j).seats;
    const pick = (list: unknown) => [...new Set(Array.isArray(list) ? list.map(String) : [])].filter((p) => p !== me && (seats[p] ?? 0) > 0);
    const partners = pick(req.partners);
    const support = pick(req.support).filter((p) => !partners.includes(p));
    return answer(game, draftTerms(game, j, me, partners, support), "formation");
  }

  if (req.op === "assess" || req.op === "concede") {
    const mode: Mode = req.mode === "renegotiation" ? "renegotiation" : "formation";
    const terms = parseTerms(game, mode, req.terms);
    if (typeof terms === "string") return fail(terms);
    const problem = canNegotiate(game, terms.jurisdictionId, mode);
    if (problem) return fail(problem);
    if (req.op === "assess") return answer(game, terms, mode);
    const partyId = String(req.partyId ?? "");
    if (!terms.governingPartyIds.includes(partyId) && !terms.supportPartyIds.includes(partyId)) return fail("That party is not at the table.");
    // The demands a party states at the table (the same list the reading shows).
    const demand = readAssessment(game, me, terms, partyId).demands[Number(req.index)];
    if (!demand) return fail("That demand is no longer on the table.");
    return answer(game, applyDemand(game, terms, partyId, demand), mode);
  }
  return fail("Not a negotiation request.");
}
