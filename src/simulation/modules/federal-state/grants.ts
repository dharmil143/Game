/**
 * Targeted federal grants to particular states: emergency assistance in a
 * crisis (events/grants.ts) and conditional programme grants (programmes.ts).
 * Equalisation is shared out by formula (transfers.ts); these go to the states
 * they were made for. Every grant is a transfer, paid once by the federation
 * and received once by the state (economy/finances.ts), never a purchase, so
 * it adds nothing to GDP by itself: only what the state then spends does.
 */
import { sortedKeys } from "../../core/math.js";
import type { GameState, StateId } from "../../model/types.js";
import { emergencyGrants } from "../events/grants.js";
import { programmeGrants } from "./programmes.js";

/** Annual targeted grants to each state this quarter, $. */
export function targetedGrants(game: GameState, turn = game.turn): Record<StateId, number> {
  const a = emergencyGrants(game, turn);
  const b = programmeGrants(game, turn);
  const out: Record<StateId, number> = {};
  for (const id of sortedKeys({ ...a, ...b })) out[id] = (a[id] ?? 0) + (b[id] ?? 0);
  return out;
}
