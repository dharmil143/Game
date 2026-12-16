/**
 * Federal assistance to states in crisis: a grant of `grant × state GDP` a
 * year to each affected state while the response runs. It is paid by the
 * federation as a transfer and received by the state as income, each recorded
 * once (economy/finances.ts), so it is never counted as spending at both levels.
 */
import { must } from "../../core/math.js";
import type { GameState, StateId } from "../../model/types.js";

/** Annual federal grants to each state this quarter, $. */
export function emergencyGrants(game: GameState, turn = game.turn): Record<StateId, number> {
  const out: Record<StateId, number> = {};
  for (const c of game.crises) {
    if (c.status === "resolved") continue;
    for (const r of c.responses) {
      if (r.grant <= 0 || r.passed !== true || r.endedTurn !== null || turn < r.effectiveTurn) continue;
      for (const id of c.stateIds) out[id] = (out[id] ?? 0) + r.grant * must(game.states, id).economy.gdp;
    }
  }
  return out;
}
