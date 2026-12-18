/**
 * The party system changing shape: what splits (parties/splits.ts) and mergers (parties/mergers.ts) share.
 *
 * Splits and mergers wait while a government is being formed where the parties concerned sit: coalition talks are
 * built on the parties and seats of the election just held. Both are rare by design, and a cooldown after any split or merger keeps the
 * NPC-driven ones apart (PARAMS.splits.cooldown, PARAMS.mergers.cooldown).
 */
import { sortedKeys } from "../../core/math.js";
import { type GameEvent, type GameState, type PartyId } from "../../model/types.js";
import { formationOf, governmentOf, jurisdictionIds, legislatureOf, seatsOf } from "../../selectors.js";

/** A party's place in one jurisdiction's government: in cabinet, supporting it from outside, or neither. */
export function sideIn(game: GameState, partyId: PartyId, j: string): "governing" | "support" | "out" {
  const gov = governmentOf(game, j);
  if (gov?.partyIds.includes(partyId)) return "governing";
  if (gov?.supportPartyIds.includes(partyId)) return "support";
  return "out";
}

/**
 * Whether coalition talks are under way in a legislature where one of these parties sits (talks are built on the
 * parties and seats of the election just held). With no parties given: anywhere.
 */
export function formationUnderway(game: GameState, partyIds: readonly PartyId[] | null = null): boolean {
  return jurisdictionIds(game).some((j) => formationOf(game, j) !== null && (partyIds === null || partyIds.some((p) => (legislatureOf(game, j).seats[p] ?? 0) > 0)));
}

/** Whether a party split or merged within the last `quarters` quarters (this quarter's events included when given). */
export function recentPartyChange(game: GameState, turn: number, quarters: number, current: readonly GameEvent[] = []): boolean {
  const changed = (e: GameEvent) => e.kind === "partySplit" || e.kind === "partiesMerged";
  if (current.some(changed)) return true;
  return game.history.slice(-quarters).some((r) => turn - r.turn < quarters && r.events.some(changed));
}

/** Whether this party split, merged or was founded by a split within the last `quarters` quarters, counted back from `turn`. */
export function partyChangedRecently(game: GameState, partyId: PartyId, turn: number, quarters: number): boolean {
  const involves = (e: GameEvent) =>
    (e.kind === "partySplit" && (e.partyId === partyId || e.newPartyId === partyId)) || (e.kind === "partiesMerged" && e.partyId === partyId);
  return game.history.slice(-quarters).some((r) => turn - r.turn < quarters && r.events.some(involves));
}

/** Whether a name or short name is already taken by a party, now or in the past (case and spacing ignored). */
export function nameTaken(game: GameState, name: string, shortName: string): string | null {
  const key = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const all = [...Object.values(game.parties), ...Object.values(game.formerParties)];
  if (all.some((p) => key(p.name) === key(name))) return `the name "${name.trim()}" is already taken`;
  if (all.some((p) => key(p.shortName) === key(shortName))) return `the short name "${shortName.trim()}" is already taken`;
  return null;
}

/** A fresh, deterministic party id for a party founded in `turn`. Never reuses an id, current or former. */
export function newPartyId(game: GameState, turn: number): PartyId {
  for (let n = 0; ; n++) {
    const id = `p${turn}${n ? `-${n}` : ""}`;
    if (!game.parties[id] && !game.formerParties[id]) return id;
  }
}

/** Shares with keys in canonical order. */
export function sortedRecord(record: Readonly<Record<string, number>>): Record<string, number> {
  return Object.fromEntries(sortedKeys(record).map((k) => [k, record[k]!]));
}

/**
 * Seat changes outside elections (splits) can cost a government its majority: its kind follows its seats again.
 * A merger can add seats to a government when the merged party steps into the place of one that sat alone.
 */
export function reclassifyGovernments(game: GameState): void {
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (!gov || gov.status !== "active") continue;
    const seats = seatsOf(game, j, [...gov.partyIds, ...gov.supportPartyIds]);
    gov.kind = seats >= legislatureOf(game, j).majority ? "majority" : "minority";
  }
}
