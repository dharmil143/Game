/**
 * A quarter's record, sorted into what a party's player wants to read: its own actions and their outcome,
 * what every other party did, then events at home (federal and involving the party), in the states and abroad.
 * Plain data (strings and ids), so any front end can lay it out. Derived from the history; nothing is stored.
 */
import type { GameEvent, GameState, JurisdictionId, PartyId } from "../simulation/index.js";
import { describeAction, describeEvent, eventJurisdiction, involvesParty, isNotable, isWorldEvent } from "./describe.js";
import { RAW, type Names } from "./labels.js";

export interface SummaryAction {
  text: string;
  applied: boolean;
  /** Why it was rejected, or null. */
  reason: string | null;
  /** Carried out under the party's standing orders. */
  standing: boolean;
}

export interface SummaryEvent {
  kind: GameEvent["kind"];
  jurisdictionId: JurisdictionId | null;
  text: string;
}

export interface TurnSummary {
  turn: number;
  date: string;
  own: SummaryAction[];
  /** Other parties' applied actions, by party (in party order). */
  others: Array<{ partyId: PartyId; actions: string[] }>;
  /** Federal events and anything involving the party. */
  home: SummaryEvent[];
  /** Other state events (routine questions and amendment votes left out). */
  states: SummaryEvent[];
  /** Notable world events. */
  abroad: SummaryEvent[];
}

/** The summary of a quarter (the latest by default) for a party (the player's by default); null if not in the history. `n` chooses the words. */
export function turnSummary(g: GameState, partyId: PartyId = g.playerPartyId, turn = g.turn, n: Names = RAW): TurnSummary | null {
  const record = g.history[turn]?.turn === turn ? g.history[turn] : g.history.find((r) => r.turn === turn);
  if (!record) return null;
  const event = (e: GameEvent): SummaryEvent => ({ kind: e.kind, jurisdictionId: eventJurisdiction(g, e), text: describeEvent(g, e, n) });
  const others = new Map<PartyId, string[]>();
  for (const o of record.actions) {
    if (o.action.partyId === partyId || o.status !== "applied") continue;
    others.set(o.action.partyId, [...(others.get(o.action.partyId) ?? []), describeAction(g, o.action, n)]);
  }
  const home = record.events.filter((e) => eventJurisdiction(g, e) === "federal" || involvesParty(e, partyId));
  return {
    turn: record.turn,
    date: record.date,
    own: record.actions.filter((o) => o.action.partyId === partyId).map((o) => ({
      text: describeAction(g, o.action, n),
      applied: o.status === "applied",
      reason: o.status === "applied" ? null : o.reason ?? null,
      standing: (o.action.type === "campaign" || o.action.type === "askQuestion") && o.action.standing === true,
    })),
    others: [...others].map(([id, actions]) => ({ partyId: id, actions })),
    home: home.map(event),
    states: record.events.filter((e) => !home.includes(e) && !isWorldEvent(e) && e.kind !== "parliamentaryActivity" && e.kind !== "amendmentVote").map(event),
    abroad: record.events.filter((e) => isWorldEvent(e) && isNotable(e)).map(event),
  };
}
