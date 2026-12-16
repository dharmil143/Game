/**
 * Coalition formation. One rule set for every legislature and every party; the
 * player's party is not treated differently.
 *
 * 1. Parties with seats take turns as formateur, largest first (ties by id).
 * 2. A formateur considers every combination of partners that reaches a
 *    majority and is *minimal winning* (dropping any partner loses the majority).
 * 3. A combination is feasible if every partner is within `maxPartnerDistance`
 *    of the formateur's ideology, the coalition's ideological spread is within
 *    `maxSpread`, and no pair of members has relations at or below `vetoRelation`.
 * 4. Feasible combinations are scored (lower is better):
 *       spreadWeight × spread + partyCountWeight × (parties − 1)
 *     + surplusWeight × surplusSeats / totalSeats − relationWeight × meanRelation / 100
 *    Ties break on the sorted member ids.
 * 5. The first formateur with a feasible coalition forms the government. If no
 *    one can, the largest party forms a single-party minority government.
 */
import { PARAMS } from "../../config/parameters.js";
import { sortedKeys, sum } from "../../core/math.js";
import type { Ideology, PartyId } from "../../model/types.js";

export interface CoalitionCandidate {
  ideology: Ideology;
  relations: Readonly<Record<PartyId, number>>;
}

export interface CoalitionOutcome {
  formateurId: PartyId;
  /** Formateur first, then partners by seats (desc) and id. */
  partyIds: PartyId[];
  seats: number;
  kind: "majority" | "minority";
}

export function ideologyDistance(a: Ideology, b: Ideology): number {
  return Math.hypot(a.economic - b.economic, a.social - b.social);
}

export function coalitionSeats(seats: Readonly<Record<PartyId, number>>, partyIds: readonly PartyId[]): number {
  return sum(partyIds.map((p) => seats[p] ?? 0));
}

/** Mutual relation: the lower of the two parties' attitudes towards each other. */
function relation(parties: Readonly<Record<PartyId, CoalitionCandidate>>, a: PartyId, b: PartyId): number {
  return Math.min(parties[a]?.relations[b] ?? 0, parties[b]?.relations[a] ?? 0);
}

function pairs(ids: readonly PartyId[]): Array<[PartyId, PartyId]> {
  const out: Array<[PartyId, PartyId]> = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) out.push([ids[i] as PartyId, ids[j] as PartyId]);
  }
  return out;
}

function ideologyOf(parties: Readonly<Record<PartyId, CoalitionCandidate>>, id: PartyId): Ideology {
  const p = parties[id];
  if (!p) throw new Error(`No coalition data for party ${id}`);
  return p.ideology;
}

function spread(parties: Readonly<Record<PartyId, CoalitionCandidate>>, ids: readonly PartyId[]): number {
  return Math.max(0, ...pairs(ids).map(([a, b]) => ideologyDistance(ideologyOf(parties, a), ideologyOf(parties, b))));
}

function isMinimalWinning(seats: Readonly<Record<PartyId, number>>, ids: readonly PartyId[], majority: number, formateur: PartyId): boolean {
  const total = coalitionSeats(seats, ids);
  if (total < majority) return false;
  return ids.every((p) => p === formateur || total - (seats[p] ?? 0) < majority);
}

function isFeasible(parties: Readonly<Record<PartyId, CoalitionCandidate>>, ids: readonly PartyId[], formateur: PartyId): boolean {
  const c = PARAMS.coalition;
  const f = ideologyOf(parties, formateur);
  if (ids.some((p) => ideologyDistance(f, ideologyOf(parties, p)) > c.maxPartnerDistance)) return false;
  if (pairs(ids).some(([a, b]) => relation(parties, a, b) <= c.vetoRelation)) return false;
  return spread(parties, ids) <= c.maxSpread;
}

export function scoreCoalition(
  seats: Readonly<Record<PartyId, number>>,
  parties: Readonly<Record<PartyId, CoalitionCandidate>>,
  ids: readonly PartyId[],
  majority: number,
  totalSeats: number,
): number {
  const c = PARAMS.coalition;
  const ps = pairs(ids);
  const meanRelation = ps.length ? sum(ps.map(([a, b]) => relation(parties, a, b))) / ps.length : 0;
  const surplus = coalitionSeats(seats, ids) - majority;
  return (
    c.spreadWeight * spread(parties, ids) +
    c.partyCountWeight * (ids.length - 1) +
    (c.surplusWeight * surplus) / totalSeats -
    (c.relationWeight * meanRelation) / 100
  );
}

function bySeatsDesc(seats: Readonly<Record<PartyId, number>>) {
  return (a: PartyId, b: PartyId) => (seats[b] ?? 0) - (seats[a] ?? 0) || (a < b ? -1 : 1);
}

/** Best feasible coalition for a formateur, or null if there is none. */
export function bestCoalitionFor(
  formateur: PartyId,
  seats: Readonly<Record<PartyId, number>>,
  majority: number,
  parties: Readonly<Record<PartyId, CoalitionCandidate>>,
): PartyId[] | null {
  const others = sortedKeys(seats).filter((p) => p !== formateur && (seats[p] ?? 0) > 0);
  const totalSeats = sum(Object.values(seats));
  let best: { ids: PartyId[]; score: number; key: string } | null = null;

  for (let mask = 0; mask < 1 << others.length; mask++) {
    const ids = [formateur, ...others.filter((_, i) => mask & (1 << i))];
    if (!isMinimalWinning(seats, ids, majority, formateur) || !isFeasible(parties, ids, formateur)) continue;
    const score = scoreCoalition(seats, parties, ids, majority, totalSeats);
    const key = [...ids].sort().join(",");
    if (!best || score < best.score - 1e-12 || (Math.abs(score - best.score) <= 1e-12 && key < best.key)) {
      best = { ids, score, key };
    }
  }
  if (!best) return null;
  const [head, ...partners] = best.ids;
  return [head as PartyId, ...partners.sort(bySeatsDesc(seats))];
}

export function formCoalition(
  seats: Readonly<Record<PartyId, number>>,
  majority: number,
  parties: Readonly<Record<PartyId, CoalitionCandidate>>,
): CoalitionOutcome {
  const order = sortedKeys(seats).filter((p) => (seats[p] ?? 0) > 0).sort(bySeatsDesc(seats));
  const largest = order[0];
  if (largest === undefined) throw new Error("Cannot form a government in an empty legislature");

  for (const formateur of order) {
    const ids = bestCoalitionFor(formateur, seats, majority, parties);
    if (ids) return { formateurId: formateur, partyIds: ids, seats: coalitionSeats(seats, ids), kind: "majority" };
  }
  return { formateurId: largest, partyIds: [largest], seats: seats[largest] ?? 0, kind: "minority" };
}
