import type { ScenarioConfig } from "../config/schema.js";
import { streamFor, type Rng } from "../core/rng.js";
import type { Action, GameEvent, GameState, JurisdictionId, PartyId, PartyLedger, StateId, VoteChoice, WhipTarget } from "../model/types.js";

/** Effects of this turn's actions and parliamentary business that later phases consume. */
export interface PendingEffects {
  /** Campaign spending this quarter, $ by state then party. */
  campaignSpend: Record<StateId, Record<PartyId, number>>;
  /** Approval points added to a government's approval this quarter (negative = damage). */
  approvalDelta: Record<JurisdictionId, number>;
  /** Log-odds added to a party's support in a state this quarter. */
  supportDelta: Record<StateId, Record<PartyId, number>>;
  /** Federal approval points each demographic group contributed this quarter (for the turn record). */
  groupResponses: Record<string, number>;
  /** Bills enacted this quarter. */
  enactedBillIds: string[];
  /** Party finances this quarter (parties/finance.ts). */
  ledgers: Record<PartyId, PartyLedger>;
}

export interface WhipInstruction {
  partyId: PartyId;
  target: WhipTarget;
  choice: VoteChoice;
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
  /** Actions accepted this quarter, in canonical order. */
  readonly accepted: Action[];
  /** Parties under human control this quarter (empty on autopilot). Only they answer offers across quarters. */
  readonly humanPartyIds: ReadonlySet<PartyId>;
  rng(...keys: Array<string | number>): Rng;
}

export function createTurnContext(prev: GameState, config: ScenarioConfig, humanPartyIds: ReadonlySet<PartyId> = new Set()): TurnContext {
  const next = structuredClone(prev);
  next.turn = prev.turn + 1;
  return {
    prev: deepFreeze(structuredClone(prev)),
    next,
    turn: next.turn,
    config,
    effects: { campaignSpend: {}, approvalDelta: {}, supportDelta: {}, groupResponses: {}, enactedBillIds: [], ledgers: {} },
    events: [],
    accepted: [],
    humanPartyIds,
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

/** Whip instructions submitted this quarter. */
export function whipsOf(ctx: TurnContext): WhipInstruction[] {
  return ctx.accepted.flatMap((a) => (a.type === "setWhip" ? [{ partyId: a.partyId, target: a.target, choice: a.choice }] : []));
}

export function addApproval(ctx: TurnContext, jurisdictionId: JurisdictionId, delta: number): void {
  ctx.effects.approvalDelta[jurisdictionId] = (ctx.effects.approvalDelta[jurisdictionId] ?? 0) + delta;
}

export function addSupport(ctx: TurnContext, stateIds: readonly StateId[], partyId: PartyId, delta: number): void {
  for (const s of stateIds) {
    const byParty = (ctx.effects.supportDelta[s] ??= {});
    byParty[partyId] = (byParty[partyId] ?? 0) + delta;
  }
}
