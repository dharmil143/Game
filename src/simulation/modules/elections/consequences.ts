/**
 * National consequences of a state election, for each party that stood
 * before (swing s = vote share now − at the previous election in the state, in
 * points; size = the state's population share × number of states, 1 for an
 * average state):
 *   momentum     support elsewhere shifts by momentum × s / 100 × size (log-odds)
 *   credibility  += swingCredibility × s × size
 *   setbacks     a fall of at least setbackSwing points is a setback; with n
 *                setbacks within setbackWindow (8) quarters, this one included, and
 *                n ≥ 2, the leadership is blamed: faction satisfaction −
 *                setbackFaction × (n − 1), credibility − setbackCredibility × (n − 1)
 * Nothing happens without a swing, so there is no bonus for simply winning;
 * a big state counts for more than a small one.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, shiftShares, sortedKeys } from "../../core/math.js";
import type { ElectionResult, PartyId } from "../../model/types.js";
import { populationWeights, stateSetbacks, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";

const S = PARAMS.states;

export function stateElectionConsequences(ctx: TurnContext, result: ElectionResult, previous: ElectionResult | undefined): void {
  if (!previous) return;
  const game = ctx.next;
  const states = statesOf(game);
  const size = must(populationWeights(game), result.jurisdictionId) * states.length;
  const shifts: Record<PartyId, number> = {};
  for (const p of sortedKeys(result.votes)) {
    const party = game.parties[p];
    if (!party || previous.votes[p] === undefined) continue;
    const swing = (must(result.votes, p) - (previous.votes[p] ?? 0)) * 100;
    shifts[p] = (S.momentum * swing / 100) * size;
    party.credibility = clamp(party.credibility + S.swingCredibility * swing * size, 0, 100);
    let detail = "";
    if (swing <= -S.setbackSwing) {
      const n = stateSetbacks(game, p, ctx.turn);
      if (n >= 2) {
        for (const f of party.factions) f.satisfaction = clamp(f.satisfaction - S.setbackFaction * (n - 1), 0, 100);
        party.credibility = clamp(party.credibility - S.setbackCredibility * (n - 1), 0, 100);
        detail = `${n} state setbacks within ${S.setbackWindow} quarters: the leadership is under pressure`;
      } else detail = "a setback for the party";
    } else if (swing >= S.setbackSwing) detail = "momentum for the party nationally";
    if (detail) ctx.events.push({ kind: "stateElectionVerdict", turn: ctx.turn, stateId: result.jurisdictionId, partyId: p, swing, detail });
  }
  for (const s of states) {
    if (s.id === result.jurisdictionId) continue;
    const deltas: Record<PartyId, number> = {};
    for (const p of sortedKeys(s.support)) if ((s.support[p] ?? 0) > 0 && shifts[p] !== undefined && game.parties[p]?.scope === "national") deltas[p] = must(shifts, p);
    s.support = shiftShares(s.support, deltas);
  }
}
