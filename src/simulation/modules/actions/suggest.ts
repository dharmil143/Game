/**
 * Suggested moves: what the party's own rules (npc/decide.ts `decideForParty`) would do this quarter, offered to a
 * front end as catalogue options. A suggestion is the move autopilot would submit for the party, drawn from the same
 * stream (`npcStream`), so following every suggestion plays the quarter as autopilot would.
 *
 * Only moves the catalogue offers are suggested: a move is kept when it is an instance of a catalogue option, that is
 * the same action with each adjustable amount inside the option's range and each choice among its values. Anything
 * else is dropped. That keeps suggestions within what the player could build by hand, and keeps other parties'
 * private valuations out of them: a renegotiation drafted from a partner's exact demands (assessTerms) is not a
 * catalogue option and is never suggested, while a proposal the catalogue already drafts (bestProposal, from the
 * formateur's reading) is. Standing orders (routine campaigning and question time) are the engine's own and are not
 * suggested.
 */
import { getScenario } from "../../config/index.js";
import type { Action, GameState, PartyId } from "../../model/types.js";
import { decideForParty, npcStream } from "../npc/decide.js";
import { isStanding } from "../parties/standing.js";
import { availableActions, type ActionOption } from "./catalogue.js";

export interface Suggestion {
  /** The catalogue option the move belongs to. */
  option: ActionOption;
  /** The move itself: the option's action with the amounts and choices the party's rules would pick. */
  action: Action;
}

/** Tolerance for amounts that sit on a range's edge after rounding. */
const EPS = 1e-9;

type Value = string | number | boolean | null | undefined;

function fieldOf(action: Action, field: string): Value {
  let v: unknown = action;
  for (const key of field.split(".")) v = (v as Record<string, unknown> | undefined)?.[key];
  return v as Value;
}

function withField(action: Action, field: string, value: Value): Action {
  const copy = structuredClone(action) as unknown as Record<string, unknown>;
  const path = field.split(".");
  let target = copy;
  for (const key of path.slice(0, -1)) {
    if (typeof target[key] !== "object" || target[key] === null) return action;
    target = target[key] as Record<string, unknown>;
  }
  target[path[path.length - 1]!] = value;
  return copy as unknown as Action;
}

/** JSON with object keys sorted, so two actions built in different orders compare equal. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
}

/** Whether the action is the option's move, differing at most in its adjustable amounts (within range) and choices. */
export function isInstanceOf(option: ActionOption, action: Action): boolean {
  if (option.action.type !== action.type || isStanding(action)) return false;
  let normalised = action;
  for (const r of option.amounts) {
    const v = fieldOf(action, r.field);
    if (typeof v !== "number" || v < r.min - EPS || v > r.max + EPS || (v === 0 && r.zero === "excluded")) return false;
    normalised = withField(normalised, r.field, fieldOf(option.action, r.field));
  }
  for (const c of option.choices) {
    const v = fieldOf(action, c.field);
    if (!c.values.some((x) => x === v)) return false;
    normalised = withField(normalised, c.field, fieldOf(option.action, c.field));
  }
  return canonical(normalised) === canonical(option.action);
}

/**
 * The moves the party's rules would make this quarter that the catalogue offers, in the rules' order of precedence.
 * Pass the catalogue when it is already built (a front end usually has it) to avoid building it twice.
 */
export function suggestedMoves(game: GameState, partyId: PartyId, options: readonly ActionOption[] = availableActions(game, partyId)): Suggestion[] {
  if (!game.parties[partyId]) return [];
  const plan = decideForParty(game, partyId, getScenario(game.scenarioId), npcStream(game, partyId));
  const out: Suggestion[] = [];
  for (const action of plan) {
    const option = options.find((o) => isInstanceOf(o, action));
    if (option) out.push({ option, action });
  }
  return out;
}
