/**
 * NPC internal party decisions. The same predictions the CLI shows the player:
 *  - leadership: in a contest, the organisation endorses the leader while the
 *    party broadly approves of them (≥ 40), otherwise the candidate best placed
 *    to win and unite it; after a heavy federal defeat the leader stands down;
 *  - factions: concede to the least satisfied influential faction (< 40,
 *    influence ≥ 0.15) not dealt with in the last year: its priority when it is
 *    below 30, otherwise consultation;
 *  - discipline: strict after two rebellions in a year while unity holds (≥ 45),
 *    a free vote when unity is low (< 35), otherwise back to normal;
 *  - candidates: in each election window, the approach with the best predicted
 *    value (slateOutcome): candidate quality, faction mood, disputes and cost;
 *  - positioning: the repositioning or change of emphasis with the best predicted value, when it is
 *    worth at least npcMinGain points of vote (parties/positioning.ts);
 *  - organising: with money to spare, invest in the weakest branch facing an
 *    election within two years, if its organisation is below 60 (engagement
 *    where members are unhappy);
 *  - interests: court the organised interest whose predicted outcome (courtOutcome: interest money,
 *    endorsements won, faction mood) is worth most, if it is worth at least npcCourtMin.
 * At most one party-wide internal action a quarter, so governing and
 * opposition business keep their slots.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { FEDERAL, SELECTION_APPROACHES, type Action, type GameState, type JurisdictionId, type Party } from "../../model/types.js";
import { getScenario } from "../../config/index.js";
import { streamFor } from "../../core/rng.js";
import { contestsState, statesOf } from "../../selectors.js";
import { candidateMoves, positionOutcome, positionValue, type PositionMove } from "../parties/positioning.js";
import { appealBaseline } from "../opinion/appeal.js";
import { selectionProblem, slateOutcome } from "../parties/candidates.js";
import { concessionProblem, consultedRecently, factionInfluence, leadershipApproval, partyUnity, wantedPriority } from "../parties/factions.js";
import { contestShares, resignProblem } from "../parties/leadership.js";
import { INTERESTS } from "../../config/interests.js";
import { courtOutcome, courtProblem } from "../interests/interests.js";
import { lean, temperamentOf } from "./strategy.js";
import { expansionDecision, wantsNational } from "../parties/expansion.js";
import { mergerTarget } from "../parties/mergers.js";

const I = PARAMS.internal;
const ORGANISING_RESERVE = 1_600_000;

function heavyFederalDefeat(game: GameState, party: Party): boolean {
  const federal = game.elections.filter((e) => e.jurisdictionId === FEDERAL);
  const last = federal[federal.length - 1];
  const before = federal[federal.length - 2];
  return party.scope === "national" && !!last && !!before && last.turn === game.turn &&
    (before.seats[party.id] ?? 0) - (last.seats[party.id] ?? 0) >= Math.max(3, 0.2 * (before.seats[party.id] ?? 0));
}

function leadershipDecision(game: GameState, party: Party): Action | null {
  const c = party.contest;
  if (c) {
    const shares = contestShares(game, party, c.candidateIds, null);
    const unite = (id: string) => (shares[id] ?? 0) + (game.politicians[id]?.popularity ?? 0) / 200;
    const pick = c.incumbentId && leadershipApproval(game, party) >= 40
      ? c.incumbentId
      : [...c.candidateIds].sort((a, b) => unite(b) - unite(a) || (a < b ? -1 : 1))[0];
    return pick && pick !== c.endorsedId ? { type: "endorseCandidate", partyId: party.id, candidateId: pick } : null;
  }
  return heavyFederalDefeat(game, party) && !resignProblem(game, party.id) ? { type: "resignLeader", partyId: party.id } : null;
}

function factionDecision(game: GameState, party: Party): Action | null {
  const influence = factionInfluence(game, party);
  const f = party.factions
    .filter((x) => x.satisfaction < 40 && (influence[x.id] ?? 0) >= 0.15 && !consultedRecently(game, party.id, x.id, game.turn + 1))
    .sort((a, b) => a.satisfaction - b.satisfaction || (a.id < b.id ? -1 : 1))[0];
  if (!f) return null;
  const concession = f.satisfaction < 30 && wantedPriority(party, f) && !concessionProblem(game, party.id, f.id, "priority") ? "priority" : "consult";
  return { type: "negotiateFaction", partyId: party.id, factionId: f.id, concession };
}

function disciplineDecision(game: GameState, party: Party): Action | null {
  // history[i] is turn i (checkInvariants): the last 4 records are the last 4 quarters.
  const rebellions = game.history.slice(-4).filter((r) => game.turn - r.turn < 4).reduce((n, r) => n + r.events.filter((e) => e.kind === "rebellion" && e.partyId === party.id).length, 0);
  const unity = partyUnity(game, party);
  const regime = unity < 35 ? "free" : rebellions >= 2 && unity >= 45 ? "strict" : rebellions === 0 || unity < 45 ? "normal" : party.whipRegime;
  return regime !== party.whipRegime ? { type: "setDiscipline", partyId: party.id, regime } : null;
}

/** Predicted value of a candidate selection approach, in comparable units. */
export function selectionValue(game: GameState, party: Party, j: JurisdictionId, approach: (typeof SELECTION_APPROACHES)[number]): number {
  const o = slateOutcome(game, party.id, j, approach);
  const influence = factionInfluence(game, party);
  const mood = party.factions.reduce((a, f) => a + (influence[f.id] ?? 0) * (o.satisfaction[f.id] ?? 0), 0);
  return 20 * I.candidateEffect * clamp((o.quality - 55) / 25, -1, 1) + mood / 10 - (o.disputedBy ? 0.5 : 0) - o.cost / 2e6;
}

function selectionDecisions(game: GameState, party: Party): Action[] {
  const out: Action[] = [];
  const places: JurisdictionId[] = [...(party.contestsFederalElections ? [FEDERAL] : []), ...sortedKeys(party.branches)];
  for (const j of places) {
    const options = SELECTION_APPROACHES.filter((a) => !selectionProblem(game, party.id, j, a));
    const best = [...options].sort((a, b) => selectionValue(game, party, j, b) - selectionValue(game, party, j, a))[0];
    if (best) out.push({ type: "selectCandidates", partyId: party.id, jurisdictionId: j, approach: best });
  }
  return out;
}

function organisingDecision(game: GameState, party: Party): Action | null {
  if (party.cash < ORGANISING_RESERVE * 2) return null;
  const target = statesOf(game)
    .filter((s) => contestsState(party, s.id) && s.nextElectionTurn - game.turn <= 8 && (party.branches[s.id]?.organization ?? 100) < 60)
    .sort((a, b) => (party.branches[a.id]?.organization ?? 0) - (party.branches[b.id]?.organization ?? 0) || (a.id < b.id ? -1 : 1))[0];
  if (!target) return null;
  const branch = must(party.branches, target.id);
  const amount = Math.floor(Math.min(500_000, 0.05 * party.cash, 20 * branch.members));
  return { type: "organize", partyId: party.id, stateId: target.id, kind: branch.memberSatisfaction < 45 ? "engagement" : "investment", amount };
}

/**
 * Positioning: the move with the best predicted value (vote gain against faction strain and flip-flop
 * credibility, positioning.ts), if it clears `npcMinGain`; made with chance `npcChance` a quarter.
 */
function positioningDecision(game: GameState, party: Party): Action | null {
  const groups = getScenario(game.scenarioId).groups;
  const risk = temperamentOf(game, party).risk;
  if (streamFor(game.seed, game.turn + 1, "position", party.id).next() >= PARAMS.positioning.npcChance * lean(risk, PARAMS.strategy.positionChanceSpread)) return null;
  const moves = candidateMoves(game, groups, party.id);
  if (!moves.length) return null;
  const base = appealBaseline(game, groups);
  let best: { move: PositionMove; value: number; gain: number } | null = null;
  for (const move of moves) {
    const o = positionOutcome(game, groups, party.id, move, base);
    if (o.gain < PARAMS.positioning.npcMinGain * lean(1 - risk, PARAMS.strategy.positionGainSpread)) continue;
    const value = positionValue(o);
    if (value > 0 && (!best || value > best.value + 1e-9)) best = { move, value, gain: o.gain };
  }
  if (!best) return null;
  return best.move.kind === "reposition"
    ? { type: "reposition", partyId: party.id, axis: best.move.axis, direction: best.move.direction }
    : { type: "emphasise", partyId: party.id, area: best.move.area };
}

/**
 * Courting: value = Δ interest money + 2 × npcCourtMin per endorsement won + 20 000 × influence-weighted
 * faction mood; the best interest if its value reaches npcCourtMin.
 */
function courtingDecision(game: GameState, party: Party): Action | null {
  const influence = factionInfluence(game, party);
  let best: { id: string; value: number } | null = null;
  for (const def of INTERESTS) {
    if (courtProblem(game, party.id, def.id)) continue;
    const o = courtOutcome(game, party.id, def.id);
    const mood = party.factions.reduce((a, f) => a + (influence[f.id] ?? 0) * (o.satisfaction[f.id] ?? 0), 0);
    const value = o.donations + 2 * PARAMS.interests.npcCourtMin * o.endorsements.length + 20_000 * mood;
    if (value >= PARAMS.interests.npcCourtMin && (!best || value > best.value + 1e-9)) best = { id: def.id, value };
  }
  return best ? { type: "courtInterest", partyId: party.id, interestId: best.id } : null;
}

/** Internal decisions: one party-wide action at most, plus candidate selections and organising. */
export function internalDecisions(game: GameState, party: Party): { partyWide: Action[]; local: Action[] } {
  const partyWide = [leadershipDecision(game, party) ?? factionDecision(game, party) ?? disciplineDecision(game, party) ?? positioningDecision(game, party)].filter((a): a is Action => a !== null);
  const organising = organisingDecision(game, party);
  const courting = courtingDecision(game, party);
  const branch = expansionDecision(game, party.id);
  if (branch) partyWide.push({ type: "establishBranch", partyId: party.id, stateId: branch });
  if (wantsNational(game, party.id)) partyWide.push({ type: "goNational", partyId: party.id });
  // Mergers are rare: a small party looks for a partner only with chance npcChance a quarter (parties/mergers.ts).
  if (streamFor(game.seed, game.turn + 1, "merger", party.id).next() < PARAMS.mergers.npcChance) {
    const target = mergerTarget(game, party.id);
    if (target) partyWide.push({ type: "proposeMerger", partyId: party.id, targetId: target });
  }
  return { partyWide, local: [...selectionDecisions(game, party), ...(organising ? [organising] : []), ...(courting ? [courting] : [])] };
}
