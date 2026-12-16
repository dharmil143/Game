/**
 * Party-level voting with deterministic, configurable dissent.
 *
 * A vote is described by a *stance function*: the utility a party (or one of
 * its factions, passing the faction's ideology) attaches to voting yes. The
 * party whips yes above +threshold, no below −threshold, and abstains in
 * between, unless its leadership has issued an explicit whip instruction.
 *
 * Dissent: each faction whose own view differs from the whip contributes
 *   rebels = seats × strength × (1 − discipline) × min(1, |view| × dissentScale)
 *            × (1 + (60 − satisfaction) / 100)
 * where discipline includes the whip regime (strict or free vote, factions.ts).
 * who vote the faction's way. Nothing is random: rebellions happen when a
 * faction genuinely disagrees and the party's discipline is not enough.
 */
import { PARAMS } from "../../config/parameters.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, sortedKeys } from "../../core/math.js";
import type { Ideology, JurisdictionId, Party, PartyId, PartyVote, VoteChoice, VoteResult, GameState } from "../../model/types.js";
import { legislatureOf } from "../../selectors.js";
import { ideologyDistance } from "../coalition/formCoalition.js";

export type StanceFn = (party: Party, ideology: Ideology) => number;

export type PassRule =
  /** More yes than no votes. */
  | "relative"
  /** Yes votes reach an absolute majority of the house. */
  | "absolute";

export interface VoteOptions {
  turn: number;
  rule: PassRule;
  /** Leadership instructions that override a party's own reading. */
  whips?: Readonly<Record<PartyId, VoteChoice>>;
  /** Whether factions may rebel (legislation: yes; confidence matters: no). */
  dissent: boolean;
  threshold?: number;
}

export function choiceFrom(utility: number, threshold: number): VoteChoice {
  if (utility > threshold) return "yes";
  if (utility < -threshold) return "no";
  return "abstain";
}

/** Discipline with the whip regime: strict whipping holds more MPs, a free vote releases them. */
export function effectiveDiscipline(party: Party): number {
  const shift = party.whipRegime === "strict" ? PARAMS.internal.strictDiscipline : party.whipRegime === "free" ? PARAMS.internal.freeDiscipline : 0;
  return clamp(party.discipline + shift, 0.3, 0.99);
}

function rebels(party: Party, seats: number, whip: VoteChoice, stance: StanceFn, threshold: number): Record<VoteChoice, number> {
  const out: Record<VoteChoice, number> = { yes: 0, no: 0, abstain: 0 };
  for (const f of party.factions) {
    const view = stance(party, f.ideology);
    const preferred = choiceFrom(view, threshold);
    if (preferred === whip) continue;
    const mood = 1 + (60 - f.satisfaction) / 100;
    const share = f.strength * (1 - effectiveDiscipline(party)) * Math.min(1, Math.abs(view) * PARAMS.parliament.dissentScale) * mood;
    out[preferred] += Math.round(seats * clamp(share, 0, f.strength));
  }
  return out;
}

export function conductVote(game: GameState, jurisdictionId: JurisdictionId, stance: StanceFn, options: VoteOptions): VoteResult {
  const leg = legislatureOf(game, jurisdictionId);
  const threshold = options.threshold ?? PARAMS.parliament.whipThreshold;
  const byParty: PartyVote[] = [];
  for (const id of sortedKeys(leg.seats)) {
    const seats = leg.seats[id] ?? 0;
    const party = game.parties[id];
    if (seats === 0 || !party) continue;
    const whip = options.whips?.[id] ?? choiceFrom(stance(party, party.ideology), threshold);
    const counts: Record<VoteChoice, number> = { yes: 0, no: 0, abstain: 0 };
    let loyal = seats;
    if (options.dissent) {
      const r = rebels(party, seats, whip, stance, threshold);
      for (const c of ["yes", "no", "abstain"] as const) {
        const n = Math.min(r[c], loyal);
        counts[c] += n;
        loyal -= n;
      }
    }
    counts[whip] += loyal;
    byParty.push({ partyId: id, whip, ...counts });
  }
  const yes = byParty.reduce((s, v) => s + v.yes, 0);
  const no = byParty.reduce((s, v) => s + v.no, 0);
  const abstain = byParty.reduce((s, v) => s + v.abstain, 0);
  const passed = options.rule === "absolute" ? yes >= leg.majority : yes > no;
  return { turn: options.turn, yes, no, abstain, passed, byParty };
}

/** MPs of a party who voted against their own whip. */
export function rebelsIn(v: PartyVote): number {
  return v.yes + v.no + v.abstain - v[v.whip];
}

// --- Public reaction to policies -------------------------------------------

/** How a demographic group views a policy position: +1 loves it, −1 hates it, 0 at distance 0.5. */
export function groupView(group: DemographicGroup, policy: Ideology): number {
  return clamp(1 - 2 * ideologyDistance(group.ideology, policy), -1, 1);
}

/** Popularity of a policy position with a population of demographic groups (−1..1). */
export function publicView(demographics: Readonly<Record<string, number>>, groups: readonly DemographicGroup[], policy: Ideology): number {
  return groups.reduce((s, g) => s + (demographics[g.id] ?? 0) * groupView(g, policy), 0);
}

/**
 * Popularity of a policy with a party's own voters. A party's electorate is the
 * population's groups weighted by how close each sits to the party.
 */
export function votersView(
  demographics: Readonly<Record<string, number>>,
  groups: readonly DemographicGroup[],
  party: Party,
  policy: Ideology,
): number {
  let total = 0;
  let view = 0;
  for (const g of groups) {
    const w = (demographics[g.id] ?? 0) * Math.exp(-3 * ideologyDistance(g.ideology, party.ideology));
    total += w;
    view += w * groupView(g, policy);
  }
  return total > 0 ? view / total : 0;
}
