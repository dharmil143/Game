import type { ScenarioConfig } from "../config/schema.js";
import { streamFor, type Rng } from "../core/rng.js";
import type { GameEvent, GameState, PartyId, StateId } from "../model/types.js";

/** Effects of this turn's actions that later phases consume. */
export interface PendingEffects {
  /** Campaign spending this quarter, $ by state then party. */
  campaignSpend: Record<StateId, Record<PartyId, number>>;
}

/**
 * Everything a phase of the turn pipeline may use.
 * - `prev` is the frozen previous-quarter snapshot. Decisions read from it.
 * - `next` is the state being built. Phases write only to it.
 * - `rng(...keys)` gives a stream keyed by seed, turn and the given keys, so
 *   random draws do not depend on the order phases iterate in.
 */
export interface TurnContext {
  readonly prev: Readonly<GameState>;
  readonly next: GameState;
  readonly turn: number;
  readonly config: ScenarioConfig;
  readonly effects: PendingEffects;
  readonly events: GameEvent[];
  rng(...keys: Array<string | number>): Rng;
}

export function createTurnContext(prev: GameState, config: ScenarioConfig): TurnContext {
  const next = structuredClone(prev);
  next.turn = prev.turn + 1;
  return {
    prev: deepFreeze(structuredClone(prev)),
    next,
    turn: next.turn,
    config,
    effects: { campaignSpend: {} },
    events: [],
    rng: (...keys) => streamFor(prev.seed, next.turn, ...keys),
  };
}

/** Freeze recursively so any accidental write to the snapshot throws. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
