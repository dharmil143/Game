/**
 * Coalition agreements: drafting default terms, validating terms, and the
 * derived facts of an agreement (responsibilities, ideological centre).
 *
 * Drafting rules (what a formateur offers by default):
 * - Head of government: the formateur's own leader.
 * - Portfolios: the head post to the head party; the rest one by one, in order
 *   of importance, to the governing party with the highest D'Hondt quotient
 *   seats / (posts held + 1), so posts track seats (Gamson's law).
 * - Programme: the formateur's top two allowed manifesto priorities, then each
 *   partner's top allowed priority not already included (at most four).
 * - Budget: from the seat-weighted fiscal stance s̄ of the governing parties:
 *   spending change −0.6·s̄ pp, revenue change −0.3·s̄ pp over the term.
 * - Support parties receive their top allowed manifesto priority as a concession.
 */
import { PARAMS } from "../../config/parameters.js";
import { canActOn, PORTFOLIO_AREAS, portfoliosFor } from "../../config/powers.js";
import { must, round, sortedKeys } from "../../core/math.js";
import {
  FEDERAL,
  type AgreementTerms,
  type BudgetCommitment,
  type GameState,
  type JurisdictionId,
  type PartyId,
  type PolicyArea,
  type Politician,
} from "../../model/types.js";
import { defeatedGovernment, formationOf, governmentOf, legislatureOf, levelOf, nextElectionOf, prioritiesIn } from "../../selectors.js";
import { standing } from "../politicians/generate.js";

export const MAX_PRIORITIES = 4;
export const MAX_BUDGET_COMMITMENT = 2;
export const MAX_DURATION = 20;

/** The politician a party would make head of government in a jurisdiction. */
export function headIdFor(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): string | undefined {
  const party = game.parties[partyId];
  if (!party) return undefined;
  return jurisdictionId === FEDERAL ? party.leaderId : party.stateLeaderIds[jurisdictionId];
}

const poolCache = new WeakMap<object, Map<string, Politician[]>>();

/** Politicians a party can appoint to a cabinet in a jurisdiction, best first. Memoised per politicians record. */
export function ministerPool(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): Politician[] {
  let cache = poolCache.get(game.politicians);
  if (!cache) {
    cache = new Map();
    poolCache.set(game.politicians, cache);
  }
  // Officials are part of the key: appointing one changes the pool without replacing the politicians record.
  const officials = Object.values(game.parties[partyId]?.officials ?? {}).filter(Boolean).sort().join(",");
  const key = `${partyId}|${jurisdictionId}|${officials}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pool = computePool(game, partyId, jurisdictionId);
  cache.set(key, pool);
  return pool;
}

function computePool(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): Politician[] {
  // Party officials (chair, treasurer, ...) cannot also be ministers (invariants: roles).
  const officials = new Set(Object.values(game.parties[partyId]?.officials ?? {}).filter((id): id is string => !!id));
  return sortedKeys(game.politicians)
    .map((id) => must(game.politicians, id))
    .filter((p) =>
      p.partyId === partyId && p.retiredTurn === null && !officials.has(p.id) &&
      (jurisdictionId === FEDERAL ? p.level === "federal" : p.level === "state" && p.homeStateId === jurisdictionId),
    )
    .sort((a, b) => standing(b) - standing(a) || (a.id < b.id ? -1 : 1));
}

function quotientOrder(seats: Readonly<Record<PartyId, number>>, held: Map<PartyId, number>) {
  const q = (p: PartyId) => (seats[p] ?? 0) / ((held.get(p) ?? 0) + 1);
  return (a: PartyId, b: PartyId) => q(b) - q(a) || (a < b ? -1 : 1);
}

/** Gamson-style allocation of every portfolio among the governing parties. */
export function allocatePortfolios(
  game: GameState,
  jurisdictionId: JurisdictionId,
  governingPartyIds: readonly PartyId[],
  headPartyId: PartyId,
): Record<string, PartyId> {
  const seats = legislatureOf(game, jurisdictionId).seats;
  const portfolios = portfoliosFor(levelOf(jurisdictionId));
  const capacity = new Map(governingPartyIds.map((p) => [p, ministerPool(game, p, jurisdictionId).length]));
  const held = new Map<PartyId, number>(governingPartyIds.map((p) => [p, p === headPartyId ? 1 : 0]));
  const out: Record<string, PartyId> = { [portfolios[0] as string]: headPartyId };
  for (const portfolio of portfolios.slice(1)) {
    const winner = governingPartyIds
      .filter((p) => (held.get(p) ?? 0) < (capacity.get(p) ?? 0))
      .sort(quotientOrder(seats, held))[0];
    if (winner === undefined) continue;
    held.set(winner, (held.get(winner) ?? 0) + 1);
    out[portfolio] = winner;
  }
  return out;
}

/** A party's priorities in a jurisdiction (its state manifesto in a state) that the level may act on. */
export function allowedPriorities(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): PolicyArea[] {
  const level = levelOf(jurisdictionId);
  return prioritiesIn(game, partyId, jurisdictionId).filter((a) => canActOn(level, a));
}

/** The budget direction a party would choose on its own. */
export function preferredBudget(fiscalStance: number): BudgetCommitment {
  return { spendingChange: round(-0.6 * fiscalStance, 2), taxChange: round(-0.3 * fiscalStance, 2) };
}

function seatWeightedStance(game: GameState, jurisdictionId: JurisdictionId, partyIds: readonly PartyId[]): number {
  const seats = legislatureOf(game, jurisdictionId).seats;
  let total = 0;
  let weighted = 0;
  for (const p of partyIds) {
    const w = Math.max(seats[p] ?? 0, 1);
    total += w;
    weighted += w * must(game.parties, p).manifesto.fiscalStance;
  }
  return total > 0 ? weighted / total : 0;
}

export function quartersUntilElection(game: GameState, jurisdictionId: JurisdictionId): number {
  return Math.max(1, nextElectionOf(game, jurisdictionId) - game.turn);
}

export function draftTerms(
  game: GameState,
  jurisdictionId: JurisdictionId,
  formateurId: PartyId,
  partnerIds: readonly PartyId[],
  supportPartyIds: readonly PartyId[] = [],
): AgreementTerms {
  const seats = legislatureOf(game, jurisdictionId).seats;
  const partners = [...partnerIds].filter((p) => p !== formateurId).sort((a, b) => (seats[b] ?? 0) - (seats[a] ?? 0) || (a < b ? -1 : 1));
  const governing = [formateurId, ...partners];

  const priorities: PolicyArea[] = [];
  const add = (a: PolicyArea | undefined) => {
    if (a && !priorities.includes(a) && priorities.length < MAX_PRIORITIES) priorities.push(a);
  };
  allowedPriorities(game, formateurId, jurisdictionId).slice(0, 2).forEach(add);
  for (const p of partners) add(allowedPriorities(game, p, jurisdictionId).find((a) => !priorities.includes(a)));
  if (priorities.length === 0) add(portfoliosFor(levelOf(jurisdictionId)).flatMap((p) => PORTFOLIO_AREAS[p] ?? [])[0]);

  const supportConcessions: Record<PartyId, PolicyArea> = {};
  for (const s of supportPartyIds) {
    const area = allowedPriorities(game, s, jurisdictionId)[0];
    if (area) supportConcessions[s] = area;
  }

  return {
    jurisdictionId,
    formateurId,
    headPartyId: formateurId,
    governingPartyIds: governing,
    supportPartyIds: [...supportPartyIds].sort(),
    portfolios: allocatePortfolios(game, jurisdictionId, governing, formateurId),
    priorities,
    budget: preferredBudget(seatWeightedStance(game, jurisdictionId, governing)),
    supportConcessions,
    durationQuarters: quartersUntilElection(game, jurisdictionId),
  };
}

/** Policy areas each governing party is responsible for under an agreement. */
export function responsibilities(terms: AgreementTerms): Record<PartyId, PolicyArea[]> {
  const out: Record<PartyId, PolicyArea[]> = {};
  for (const p of terms.governingPartyIds) out[p] = [];
  for (const [portfolio, party] of Object.entries(terms.portfolios)) {
    for (const area of PORTFOLIO_AREAS[portfolio] ?? []) {
      const list = (out[party] ??= []);
      if (!list.includes(area)) list.push(area);
    }
  }
  return out;
}

export function portfolioCount(terms: AgreementTerms, partyId: PartyId): number {
  return Object.values(terms.portfolios).filter((p) => p === partyId).length;
}

/**
 * Check that terms describe a government that could legally be formed.
 * `mode` "formation" requires the jurisdiction to be forming a government;
 * "renegotiation" requires an active government with the same members;
 * "draft" checks the terms alone.
 * Returns a reason when invalid, null when valid.
 */
export function validateTerms(game: GameState, terms: AgreementTerms, mode: "formation" | "renegotiation" | "draft"): string | null {
  const j = terms.jurisdictionId;
  if (j !== FEDERAL && !game.states[j]) return `unknown jurisdiction ${j}`;
  const level = levelOf(j);
  const seats = legislatureOf(game, j).seats;
  const gov = terms.governingPartyIds;
  const all = [...gov, ...terms.supportPartyIds];

  if (mode === "formation" && !formationOf(game, j)) return `${j} is not forming a government`;
  if (mode === "renegotiation") {
    const current = governmentOf(game, j);
    if (!current || current.status !== "active") return `${j} has no active government to renegotiate`;
    const same = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();
    if (!same(current.partyIds, gov) || !same(current.supportPartyIds, terms.supportPartyIds)) {
      return "a renegotiation cannot change who is in the government";
    }
    if (current.leadPartyId !== terms.headPartyId) return "a renegotiation cannot change the head of government";
  }
  if (gov.length === 0 || gov[0] !== terms.formateurId) return "the formateur must be the first governing party";
  if (mode !== "renegotiation") {
    // Parliament cannot reinstate the government it has just voted out: talks find another or end in an election.
    const defeated = defeatedGovernment(game, j);
    // The same parties in any arrangement (lead swapped, partner turned support party) count as the same government.
    const camp = (parties: readonly string[]) => [...parties].sort().join();
    if (defeated && camp([...defeated.partyIds, ...defeated.supportPartyIds]) === camp(all)) return "parliament has just withdrawn its confidence from this government";
  }
  if (new Set(all).size !== all.length) return "a party appears twice in the agreement";
  for (const p of all) {
    if (!game.parties[p]) return `unknown party ${p}`;
    if ((seats[p] ?? 0) === 0) return `${p} has no seats in this legislature`;
  }
  if (!gov.includes(terms.headPartyId)) return "the head of government must come from a governing party";
  if (!headIdFor(game, terms.headPartyId, j)) return `${terms.headPartyId} has no leader in ${j}`;

  const portfolios = portfoliosFor(level);
  const keys = Object.keys(terms.portfolios).sort();
  if (keys.join("|") !== [...portfolios].sort().join("|")) return "every portfolio must be assigned exactly once";
  if (terms.portfolios[portfolios[0] as string] !== terms.headPartyId) return "the head-of-government post must go to the head party";
  for (const [portfolio, p] of Object.entries(terms.portfolios)) {
    if (!gov.includes(p)) return `${portfolio} is assigned to a party outside the government`;
  }
  for (const p of gov) {
    if (portfolioCount(terms, p) > ministerPool(game, p, j).length) return `${p} lacks politicians for its portfolios`;
    if (portfolioCount(terms, p) === 0) return `${p} is in government without a portfolio`;
  }

  if (terms.priorities.length < 1 || terms.priorities.length > MAX_PRIORITIES) return `the programme needs 1–${MAX_PRIORITIES} priorities`;
  if (new Set(terms.priorities).size !== terms.priorities.length) return "duplicate priorities";
  const outside = terms.priorities.find((a) => !canActOn(level, a));
  if (outside) return `${outside} is not a ${level} power`;
  const b = terms.budget;
  if (Math.abs(b.spendingChange) > MAX_BUDGET_COMMITMENT || Math.abs(b.taxChange) > MAX_BUDGET_COMMITMENT) {
    return `budget commitments are limited to ±${MAX_BUDGET_COMMITMENT}pp`;
  }
  for (const [p, area] of Object.entries(terms.supportConcessions)) {
    if (!terms.supportPartyIds.includes(p)) return `concession for ${p}, which is not a support party`;
    if (!canActOn(level, area)) return `${area} is not a ${level} power`;
  }
  // Duration is checked against a full term: agreements are drafted a quarter before they are signed.
  if (terms.durationQuarters < 1 || terms.durationQuarters > MAX_DURATION) return `duration must be 1–${MAX_DURATION} quarters`;
  return null;
}

/** Deterministic id for an agreement. */
export function agreementId(terms: AgreementTerms, turn: number): string {
  return `agr-${terms.jurisdictionId}-${turn}-${terms.formateurId}`;
}

/** The formateur of an agreement, read back from its id (the inverse of `agreementId`). */
export function formateurOf(id: string, jurisdictionId: JurisdictionId): PartyId | null {
  const prefix = `agr-${jurisdictionId}-`;
  if (!id.startsWith(prefix)) return null;
  return /^\d+-(.+)$/.exec(id.slice(prefix.length))?.[1] ?? null;
}

export const NEGOTIATION = PARAMS.negotiation;
