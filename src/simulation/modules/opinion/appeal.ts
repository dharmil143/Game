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
 * A party's issues in a state are its national manifesto plus its branch's state
 * priorities (`issuesIn`).
 *
 * Only the change matters. Each state stores the policy shares of the opening
 * position (`State.policyAnchor`; extended when a party is founded so that the
 * shifts already built up are kept, see `anchorsWithNewParty`) and vote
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
import { clamp, must, normalize, sortedKeys, sum } from "../../core/math.js";
import type { GameState, Ideology, Party, PartyId, PolicyArea, StateId } from "../../model/types.js";
import { prioritiesIn, statesOf } from "../../selectors.js";
import { ideologyDistance } from "../../core/ideology.js";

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

/** choice_gp: how one group splits its vote between the given parties on policy alone (softmax of u_gp). */
export function groupChoice(group: DemographicGroup, positions: Readonly<Record<PartyId, Position>>): Record<PartyId, number> {
  const ids = sortedKeys(positions);
  const u = ids.map((p) => {
    const pos = must(positions, p);
    return -A.distanceWeight * ideologyDistance(group.ideology, pos.ideology) + A.issueWeight * issueMatch(group, pos);
  });
  const top = Math.max(...u);
  const e = u.map((x) => Math.exp(x - top));
  const z = sum(e);
  return Object.fromEntries(ids.map((p, i) => [p, e[i]! / z]));
}

/**
 * A party's policy appeal to each group nationally: choice_gp in each state it contests, weighted by the group's
 * residents there (0 for a group living only where the party does not stand).
 */
export function groupAppeal(game: GameState, groups: readonly DemographicGroup[], partyId: PartyId): Record<string, number> {
  const out: Record<string, number> = {};
  const weights: Record<string, number> = {};
  for (const s of statesOf(game)) {
    if (s.support[partyId] === undefined) continue;
    const positions = positionsIn(game, s.id);
    for (const g of groups) {
      const w = (s.demographics[g.id] ?? 0) * s.economy.population;
      if (w <= 0) continue;
      out[g.id] = (out[g.id] ?? 0) + w * (groupChoice(g, positions)[partyId] ?? 0);
      weights[g.id] = (weights[g.id] ?? 0) + w;
    }
  }
  return Object.fromEntries(groups.map((g) => [g.id, weights[g.id] ? out[g.id]! / weights[g.id]! : 0]));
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
    const choice = groupChoice(g, positions);
    for (const p of ids) out[p] = must(out, p) + weight * must(choice, p);
  }
  const total = sum(ids.map((p) => must(out, p)));
  return Object.fromEntries(ids.map((p) => [p, must(out, p) / (total || 1)]));
}

/**
 * The issues a party campaigns on in a state: its national manifesto plus its branch's state priorities
 * (`prioritiesIn`). A state's support is the normal vote behind both its federal and its state
 * elections, so voters there hear both.
 */
export function issuesIn(game: GameState, partyId: PartyId, stateId: StateId, national: readonly PolicyArea[] = must(game.parties, partyId).manifesto.priorities): PolicyArea[] {
  return [...new Set([...national, ...prioritiesIn(game, partyId, stateId)])];
}

/** How voters in a state see each party contesting it: perceived position, issues and brand. */
export function positionsIn(game: GameState, stateId: StateId): Record<PartyId, Position> {
  return Object.fromEntries(sortedKeys(must(game.states, stateId).support).map((p) => {
    const party = must(game.parties, p);
    return [p, { ideology: party.perceived, priorities: issuesIn(game, p, stateId), brand: brandOf(party) }];
  }));
}

/** Policy shares in a state now, among the parties contesting it. */
export function currentPolicyShares(game: GameState, groups: readonly DemographicGroup[], stateId: StateId): Record<PartyId, number> {
  return policyShares(must(game.states, stateId).demographics, groups, positionsIn(game, stateId));
}

/** Log-odds shift in a state's normal vote from how voters see the parties now against the opening position. */
export function appealShift(game: GameState, groups: readonly DemographicGroup[], stateId: StateId): Record<PartyId, number> {
  const state = must(game.states, stateId);
  const now = currentPolicyShares(game, groups, stateId);
  return Object.fromEntries(sortedKeys(now).map((p) => {
    const anchor = state.policyAnchor[p];
    return [p, anchor && anchor > 0 ? clamp(A.effect * Math.log(must(now, p) / anchor), -A.maxShift, A.maxShift) : 0];
  }));
}

/** Every state's current positions and policy shares: the "before" side of `predictedGain`, shared across the moves compared. */
export interface AppealBaseline {
  positions: Record<StateId, Record<PartyId, Position>>;
  shares: Record<StateId, Record<PartyId, number>>;
}

export function appealBaseline(game: GameState, groups: readonly DemographicGroup[]): AppealBaseline {
  const positions: AppealBaseline["positions"] = {};
  const shares: AppealBaseline["shares"] = {};
  for (const state of statesOf(game)) {
    positions[state.id] = positionsIn(game, state.id);
    shares[state.id] = policyShares(state.demographics, groups, positions[state.id]!);
  }
  return { positions, shares };
}

/**
 * Eventual change in a party's national vote (points of share) if voters saw it at `moved`
 * (perceived position and national manifesto) instead: in each state
 * support × (policy_after / policy_before)^effect − support, weighted by population.
 * What NPCs and the CLI use to weigh a repositioning; shares elsewhere are renormalised by the
 * vote model, so this is a good guide rather than exact arithmetic.
 */
export function predictedGain(
  game: GameState,
  groups: readonly DemographicGroup[],
  partyId: PartyId,
  moved: Position,
  base: AppealBaseline = appealBaseline(game, groups),
): number {
  let population = 0;
  let gain = 0;
  for (const state of statesOf(game)) {
    const support = state.support[partyId];
    if (!support) continue;
    const before = must(base.positions, state.id);
    const after = { ...before, [partyId]: { ...moved, priorities: issuesIn(game, partyId, state.id, moved.priorities) } };
    const ratio = must(policyShares(state.demographics, groups, after), partyId) / Math.max(1e-9, must(must(base.shares, state.id), partyId));
    gain += state.economy.population * support * (ratio ** A.effect - 1);
    population += state.economy.population;
  }
  return population > 0 ? (100 * gain) / population : 0;
}

/**
 * Anchors after a party is founded. The newcomer starts with no shift; every existing party keeps the
 * shift it had built up against the field without the newcomer:
 *   anchor'_p ∝ anchor_p · now_p / without_p      anchor'_new ∝ now_new
 * normalised to 1. Normalising adds the same constant to every shift, which the vote model's
 * renormalisation cancels.
 */
export function anchorsWithNewParty(game: GameState, groups: readonly DemographicGroup[], stateId: StateId, newPartyId: PartyId): Record<PartyId, number> {
  const state = must(game.states, stateId);
  const now = currentPolicyShares(game, groups, stateId);
  const others = Object.fromEntries(Object.entries(positionsIn(game, stateId)).filter(([p]) => p !== newPartyId));
  const without = policyShares(state.demographics, groups, others);
  // The old parties' anchors as they stood before the newcomer took a slice of every share.
  const old = normalize(Object.fromEntries(sortedKeys(without).map((p) => [p, state.policyAnchor[p] ?? 0])));
  const raw: Record<PartyId, number> = {};
  for (const p of sortedKeys(now)) {
    const anchor = old[p];
    raw[p] = p === newPartyId || !anchor ? must(now, p) : anchor * must(now, p) / must(without, p);
  }
  return normalize(raw);
}
