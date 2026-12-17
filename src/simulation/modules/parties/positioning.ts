/**
 * Electoral positioning: a party moves its line on one axis (`reposition`) or
 * changes what it campaigns on (`emphasise`). Voters respond through
 * opinion/appeal.ts: a move helps by the voters it brings closer, against how
 * crowded the ground is, and is believed only gradually (`Party.perceived`).
 *
 *   reposition   ideology.axis += direction × step            (kept within −1..1)
 *   emphasise    adds an area to the manifesto (four at most; the last priority makes way)
 *   cooldown     one move of either kind per `cooldown` quarters (read from the history of applied actions)
 *   factions     each faction's satisfaction shifts by factionShock × (its distance to the line before − after);
 *                the party line then drifts back towards the factions' centre at ideologyDrift (parties/factions.ts)
 *   flip-flop    reversing a move of the last `flipWindow` quarters (the same axis the other way, or dropping an
 *                area just emphasised) costs `flipCredibility` credibility
 * Nothing here is special to the player: NPCs weigh the same predicted vote gain (`predictedGain`)
 * against the strain on their factions.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, must } from "../../core/math.js";
import type { GameState, Ideology, Party, PartyId, PolicyArea } from "../../model/types.js";
import { ideologyDistance } from "../../core/ideology.js";
import { appealBaseline, brandOf, predictedGain, type AppealBaseline } from "../opinion/appeal.js";
import { factionInfluence, priorityMatch } from "./factions.js";

const X = PARAMS.positioning;
export const MAX_PRIORITIES = 4;

export type PositionMove =
  | { kind: "reposition"; axis: "economic" | "social"; direction: 1 | -1 }
  | { kind: "emphasise"; area: PolicyArea };

/** Applied positioning actions of a party, most recent first, with the quarter they took effect. */
function movesOf(game: GameState, partyId: PartyId): Array<{ turn: number; move: PositionMove }> {
  const out: Array<{ turn: number; move: PositionMove }> = [];
  for (let i = game.history.length - 1; i >= 0; i--) {
    const r = game.history[i]!;
    for (const o of r.actions) {
      if (o.status !== "applied" || o.action.partyId !== partyId) continue;
      if (o.action.type === "reposition") out.push({ turn: r.turn, move: { kind: "reposition", axis: o.action.axis, direction: o.action.direction } });
      else if (o.action.type === "emphasise") out.push({ turn: r.turn, move: { kind: "emphasise", area: o.action.area } });
    }
    if (game.turn - r.turn > Math.max(X.cooldown, X.flipWindow)) break; // history is in turn order
  }
  return out;
}

/** The party's line after a move. */
export function movedIdeology(ideology: Ideology, axis: "economic" | "social", direction: 1 | -1): Ideology {
  return { ...ideology, [axis]: clamp(ideology[axis] + direction * X.step, -1, 1) };
}

/** The manifesto priorities after emphasising an area. */
export function emphasisedPriorities(priorities: readonly PolicyArea[], area: PolicyArea): PolicyArea[] {
  return [area, ...priorities.filter((a) => a !== area)].slice(0, MAX_PRIORITIES);
}

/** The area an emphasis pushes out of a full manifesto, if any. */
export function droppedBy(priorities: readonly PolicyArea[], area: PolicyArea): PolicyArea | null {
  return priorities.length >= MAX_PRIORITIES && !priorities.includes(area) ? priorities[priorities.length - 1] ?? null : null;
}

export function positionProblem(game: GameState, partyId: PartyId, move: PositionMove): string | null {
  const party = game.parties[partyId];
  if (!party) return `unknown party ${partyId}`;
  const last = movesOf(game, partyId)[0];
  if (last && game.turn + 1 - last.turn < X.cooldown) return `the party changed its positioning ${game.turn + 1 - last.turn} quarter(s) ago: voters need time to take it in`;
  if (move.kind === "reposition") {
    const now = party.ideology[move.axis];
    return Math.abs(now + move.direction * X.step) > 1 + 1e-9 ? `the party already stands at the edge of the ${move.axis} axis` : null;
  }
  return party.manifesto.priorities.includes(move.area) && party.manifesto.priorities[0] === move.area ? `${move.area} is already the party's first priority` : null;
}

/** Credibility lost to a flip-flop: reversing a recent move of this party. */
export function flipCost(game: GameState, partyId: PartyId, move: PositionMove): number {
  const party = must(game.parties, partyId);
  for (const m of movesOf(game, partyId)) {
    if (game.turn + 1 - m.turn > X.flipWindow) break;
    if (move.kind === "reposition" && m.move.kind === "reposition" && m.move.axis === move.axis && m.move.direction === -move.direction) return X.flipCredibility;
    if (move.kind === "emphasise" && m.move.kind === "emphasise" && droppedBy(party.manifesto.priorities, move.area) === m.move.area) return X.flipCredibility;
  }
  return 0;
}

/** Change in each faction's satisfaction when the line moves (positive where it moves closer). */
export function factionReaction(party: Party, from: Ideology, to: Ideology): Record<string, number> {
  return Object.fromEntries(party.factions.map((f) => [f.id, X.factionShock * (ideologyDistance(f.ideology, from) - ideologyDistance(f.ideology, to))]));
}

/** Influence-weighted loss of factions' priorities in a manifesto (0 when the new one serves them as well). */
export function priorityStrain(game: GameState, party: Party, priorities: readonly PolicyArea[]): number {
  const influence = factionInfluence(game, party);
  const after = { ...party, manifesto: { ...party.manifesto, priorities: [...priorities] } };
  return party.factions.reduce((a, f) => a + (influence[f.id] ?? 0) * (priorityMatch(party, f) - priorityMatch(after, f)), 0);
}

/** Influence-weighted squared distance of the factions from a line: the strain it puts on the party (convex: small drifts are cheap, a break with the base is not). */
export function lineStrain(game: GameState, party: Party, line: Ideology): number {
  const influence = factionInfluence(game, party);
  return party.factions.reduce((a, f) => a + (influence[f.id] ?? 0) * ideologyDistance(f.ideology, line) ** 2, 0);
}

export interface PositionOutcome {
  /** Eventual change in national vote share, points. */
  gain: number;
  /** Added strain on the factions (positive is worse; a move towards the base relieves it). */
  strain: number;
  credibility: number;
  ideology: Ideology;
  priorities: PolicyArea[];
}

export function positionOutcome(
  game: GameState,
  groups: readonly DemographicGroup[],
  partyId: PartyId,
  move: PositionMove,
  base: AppealBaseline = appealBaseline(game, groups),
): PositionOutcome {
  const party = must(game.parties, partyId);
  const ideology = move.kind === "reposition" ? movedIdeology(party.ideology, move.axis, move.direction) : party.ideology;
  const priorities = move.kind === "emphasise" ? emphasisedPriorities(party.manifesto.priorities, move.area) : [...party.manifesto.priorities];
  // Voters see the new line only gradually; the eventual effect is what is compared.
  const perceived = move.kind === "reposition" ? ideology : party.perceived;
  return {
    gain: predictedGain(game, groups, partyId, { ideology: perceived, priorities, brand: brandOf(party) }, base),
    strain: move.kind === "reposition" ? lineStrain(game, party, ideology) - lineStrain(game, party, party.ideology) : priorityStrain(game, party, priorities),
    credibility: -flipCost(game, partyId, move),
    ideology,
    priorities,
  };
}

/** Every move open to a party that would change anything. */
export function candidateMoves(game: GameState, groups: readonly DemographicGroup[], partyId: PartyId): PositionMove[] {
  const moves: PositionMove[] = [];
  for (const axis of ["economic", "social"] as const) for (const direction of [1, -1] as const) moves.push({ kind: "reposition", axis, direction });
  const areas = new Set<PolicyArea>();
  for (const g of groups) for (const a of Object.keys(g.priorities) as PolicyArea[]) areas.add(a);
  for (const area of [...areas].sort()) moves.push({ kind: "emphasise", area });
  return moves.filter((m) => positionProblem(game, partyId, m) === null);
}

/** The value an NPC puts on a move: vote gain against faction strain and lost credibility. */
export function positionValue(o: PositionOutcome): number {
  return o.gain - X.strainWeight * o.strain + X.credibilityWeight * o.credibility;
}
