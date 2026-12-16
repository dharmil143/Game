/**
 * Policy appeal: how voters choose between parties on what they stand for.
 *
 * Each demographic group g (ideology, issue priorities) judges every party p
 * contesting a state by
 *   u_gp   = −λ · distance(group ideology, p's perceived position)
 *            + κ · match_gp                  (the group's priorities the manifesto addresses, 0..1; areas
 *                                             outside the party's brand count borrowedIssue)
 *   choice = softmax_p(u_g)                  (a group splits its vote between its nearest parties)
 *   policy_p(s) = Σ_g demographics_g(s) · choice_gp
 * Voters see a party's position late: `Party.perceived` follows `Party.ideology`
 * by `perceptionLag` a quarter (parties/factions.ts), so a repositioning is believed slowly.
 *
 * Only the change matters. Each state stores the policy shares of the opening
 * position (`State.policyAnchor`; recomputed when a party is founded) and vote
 * intention's normal vote moves by
 *   shift_p = effect · ln(policy_p / anchor_p)
 * (opinion/update.ts). Nothing moves while every party keeps its position, and
 * a move helps a party by how many voters it brings closer, against how
 * crowded that ground is: a party alone near a large group gains much, one
 * that joins two others there splits the vote three ways. A move away from
 * the voters it already has costs it them.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import type { GameState, Ideology, Party, PartyId, PolicyArea } from "../../model/types.js";
import { ideologyDistance } from "../coalition/formCoalition.js";

const A = PARAMS.appeal;

/**
 * The share of a group's priorities that a party's manifesto addresses (0..1). Areas outside the
 * party's brand (the ones its factions champion) are believed less: they count `borrowedIssue`.
 */
export function issueMatch(group: DemographicGroup, position: Pick<Position, "priorities" | "brand">): number {
  const weights = Object.entries(group.priorities) as Array<[PolicyArea, number]>;
  const total = sum(weights.map(([, w]) => w));
  if (total <= 0) return 0;
  const covered = weights.filter(([a]) => position.priorities.includes(a)).map(([a, w]) => w * (position.brand.includes(a) ? 1 : A.borrowedIssue));
  return sum(covered) / total;
}

export interface Position {
  ideology: Ideology;
  priorities: readonly PolicyArea[];
  /** Areas the party owns: its factions' priorities. */
  brand: readonly PolicyArea[];
}

/** The areas a party owns in voters' minds. */
export function brandOf(party: Party): PolicyArea[] {
  return [...new Set(party.factions.flatMap((f) => f.priorities))];
}

/** policy_p for the given parties' positions among a state's demographic groups. */
export function policyShares(
  demographics: Readonly<Record<string, number>>,
  groups: readonly DemographicGroup[],
  positions: Readonly<Record<PartyId, Position>>,
): Record<PartyId, number> {
  const ids = sortedKeys(positions);
  const out: Record<PartyId, number> = Object.fromEntries(ids.map((p) => [p, 0]));
  for (const g of groups) {
    const weight = demographics[g.id] ?? 0;
    if (weight <= 0) continue;
    const u = ids.map((p) => {
      const pos = must(positions, p);
      return -A.distanceWeight * ideologyDistance(g.ideology, pos.ideology) + A.issueWeight * issueMatch(g, pos);
    });
    const top = Math.max(...u);
    const e = u.map((x) => Math.exp(x - top));
    const z = sum(e);
    ids.forEach((p, i) => { out[p] = must(out, p) + (weight * e[i]!) / z; });
  }
  const total = sum(Object.values(out));
  return Object.fromEntries(ids.map((p) => [p, must(out, p) / (total || 1)]));
}

/** What voters currently see of each party in a state: perceived position and manifesto. */
export function perceivedPositions(parties: Readonly<Record<PartyId, Party>>, ids: readonly PartyId[]): Record<PartyId, Position> {
  return Object.fromEntries(ids.map((p) => {
    const party = must(parties, p);
    return [p, { ideology: party.perceived, priorities: party.manifesto.priorities, brand: brandOf(party) }];
  }));
}

/** Policy shares in a state now, among the parties contesting it. */
export function currentPolicyShares(game: GameState, groups: readonly DemographicGroup[], stateId: string): Record<PartyId, number> {
  const state = must(game.states, stateId);
  return policyShares(state.demographics, groups, perceivedPositions(game.parties, sortedKeys(state.support)));
}

/** Log-odds shift in a state's normal vote from how voters see the parties now against the opening position. */
export function appealShift(game: GameState, groups: readonly DemographicGroup[], stateId: string): Record<PartyId, number> {
  const state = must(game.states, stateId);
  const now = currentPolicyShares(game, groups, stateId);
  return Object.fromEntries(sortedKeys(now).map((p) => {
    const anchor = state.policyAnchor[p];
    return [p, anchor && anchor > 0 ? clamp(A.effect * Math.log(must(now, p) / anchor), -A.maxShift, A.maxShift) : 0];
  }));
}

/**
 * Eventual change in a party's national vote (points of share) if voters saw it at `moved`
 * instead: in each state support × (policy_after / policy_before)^effect − support, weighted by population.
 * What NPCs and the CLI use to weigh a repositioning; shares elsewhere are renormalised by the
 * vote model, so this is a good guide rather than exact arithmetic.
 */
export function predictedGain(game: GameState, groups: readonly DemographicGroup[], partyId: PartyId, moved: Position): number {
  let population = 0;
  let gain = 0;
  for (const state of Object.values(game.states)) {
    const support = state.support[partyId];
    if (!support) continue;
    const before = perceivedPositions(game.parties, sortedKeys(state.support));
    const after = { ...before, [partyId]: moved };
    const ratio = must(policyShares(state.demographics, groups, after), partyId) / Math.max(1e-9, must(policyShares(state.demographics, groups, before), partyId));
    gain += state.economy.population * support * (ratio ** A.effect - 1);
    population += state.economy.population;
  }
  return population > 0 ? (100 * gain) / population : 0;
}
