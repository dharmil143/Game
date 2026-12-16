import { sortedKeys } from "../../core/math.js";
import type { PartyId } from "../../model/types.js";

/**
 * D'Hondt highest-averages seat allocation.
 *
 * Parties below `threshold` (fraction of the votes cast) are excluded. Each seat
 * goes to the party with the highest quotient votes / (seatsWon + 1); ties go
 * to the party with more votes, then to the lower id, so results are stable.
 * Every party in `votes` appears in the result, with 0 if it won nothing.
 */
export function dhondt(votes: Readonly<Record<PartyId, number>>, seats: number, threshold = 0): Record<PartyId, number> {
  const parties = sortedKeys(votes);
  const total = parties.reduce((acc, p) => acc + (votes[p] ?? 0), 0);
  const result: Record<PartyId, number> = {};
  for (const p of parties) result[p] = 0;
  if (total <= 0) return result;

  const eligible = parties.filter((p) => (votes[p] ?? 0) / total >= threshold && (votes[p] ?? 0) > 0);
  if (eligible.length === 0) return result;

  for (let seat = 0; seat < seats; seat++) {
    let best: PartyId | undefined;
    let bestQuotient = -1;
    for (const p of eligible) {
      const v = votes[p] ?? 0;
      const q = v / ((result[p] ?? 0) + 1);
      const better =
        q > bestQuotient ||
        (q === bestQuotient && best !== undefined && v > (votes[best] ?? 0));
      if (better) {
        best = p;
        bestQuotient = q;
      }
    }
    if (best !== undefined) result[best] = (result[best] ?? 0) + 1;
  }
  return result;
}
