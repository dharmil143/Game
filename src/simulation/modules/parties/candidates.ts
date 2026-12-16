/**
 * Candidate selection. Before each election a party chooses how its candidates
 * are picked in that jurisdiction; the result is a slate with a quality and a
 * share of nominations for each faction. Pool quality q₀ is the mean of
 * (competence + charisma)/2 over the party's politicians there.
 *
 *   incumbents  q = q₀ + 0.15 (mean experience − 40); shares = current strengths
 *   local       q = q₀ + 0.2 (branch organisation − 50); shares tilted to factions
 *               whose priorities match the branch's (state) or manifesto (federal)
 *   leadership  q = q₀ + 0.25 (leader competence − 55); the leader's faction's
 *               share × 1.6. Not open to regional parties, whose branches choose.
 *   open        q = q₀ + 4 − 0.2 max(0, 45 − unity); shares = influence; costs
 *               primaryCost per resident
 * Each faction's satisfaction moves by 25 × (its share − its strength); a
 * faction that loses ≥ 5 points of share while below 50 satisfaction disputes
 * the slate: it loses disputeSatisfaction more and the party loses
 * disputeSupport (log-odds) where the election is held.
 * On election day the party's vote moves by candidateEffect × clamp((q − 55)/25, −1, 1)
 * (log-odds), and after it the factions move towards the slate's shares by
 * slateWeight × the jurisdiction's national weight.
 * A party that has not chosen by the election uses "local".
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, normalize, sortedKeys } from "../../core/math.js";
import { FEDERAL, type GameState, type JurisdictionId, type Party, type PartyId, type SelectionApproach, type Slate } from "../../model/types.js";
import { contestsState, nationalWeight, nextElectionOf, prioritiesIn, statesIn } from "../../selectors.js";
import { addSupport, type TurnContext } from "../../turn/context.js";
import { poolOf } from "../politicians/careers.js";
import { factionInfluence, partyUnity, pullStrengths } from "./factions.js";
import { fundsInState } from "./branches.js";

const I = PARAMS.internal;

export interface SlateOutcome {
  quality: number;
  factionShares: Record<string, number>;
  /** Change in each faction's satisfaction. */
  satisfaction: Record<string, number>;
  disputedBy: string | null;
  cost: number;
}

function population(game: GameState, j: JurisdictionId): number {
  return statesIn(game, j).reduce((a, s) => a + s.economy.population, 0);
}

export function primaryCost(game: GameState, j: JurisdictionId): number {
  return Math.round(I.primaryCost * population(game, j));
}

/** What each approach would produce now. The engine, NPCs and CLI all use this. */
export function slateOutcome(game: GameState, partyId: PartyId, j: JurisdictionId, approach: SelectionApproach): SlateOutcome {
  const party = must(game.parties, partyId);
  const pool = poolOf(game, partyId, j);
  const mean = (f: (p: (typeof pool)[number]) => number) => pool.length ? pool.reduce((a, p) => a + f(p), 0) / pool.length : 50;
  const base = mean((p) => (p.competence + p.charisma) / 2);
  const strengths = Object.fromEntries(party.factions.map((f) => [f.id, f.strength]));
  let quality = base;
  let shares: Record<string, number> = strengths;
  let cost = 0;
  switch (approach) {
    case "incumbents":
      quality = base + 0.15 * (mean((p) => p.experience) - 40);
      break;
    case "local": {
      const orgs = statesIn(game, j).filter((s) => contestsState(party, s.id)).map((s) => party.branches[s.id]?.organization ?? 50);
      const org = orgs.length ? orgs.reduce((a, b) => a + b, 0) / orgs.length : 50;
      quality = base + 0.2 * (org - 50);
      const wanted = prioritiesIn(game, partyId, j);
      shares = normalize(Object.fromEntries(party.factions.map((f) => [f.id, f.strength * (1 + 0.5 * f.priorities.filter((a) => wanted.includes(a)).length / f.priorities.length)])));
      break;
    }
    case "leadership": {
      const leader = game.politicians[party.leaderId];
      quality = base + 0.25 * ((leader?.competence ?? 55) - 55);
      shares = normalize(Object.fromEntries(party.factions.map((f) => [f.id, f.strength * (f.id === leader?.factionId ? 1.6 : 1)])));
      break;
    }
    case "open":
      quality = base + 4 - 0.2 * Math.max(0, 45 - partyUnity(game, party));
      shares = normalize(factionInfluence(game, party));
      cost = primaryCost(game, j);
      break;
  }
  const satisfaction: Record<string, number> = {};
  let disputedBy: string | null = null;
  for (const f of party.factions) {
    const gain = (shares[f.id] ?? 0) - f.strength;
    satisfaction[f.id] = 25 * gain + (approach === "open" ? 2 : 0);
    if (!disputedBy && gain <= -0.05 && f.satisfaction < 50) disputedBy = f.id;
  }
  if (disputedBy) satisfaction[disputedBy] = (satisfaction[disputedBy] ?? 0) - I.disputeSatisfaction;
  return { quality: clamp(quality, 0, 100), factionShares: shares, satisfaction, disputedBy, cost };
}

/** The last election held in a jurisdiction (turn), or −1. */
function lastElectionTurn(game: GameState, j: JurisdictionId): number {
  for (let i = game.elections.length - 1; i >= 0; i--) if (game.elections[i]!.jurisdictionId === j) return game.elections[i]!.turn;
  return -1;
}

/** Whether the party has already chosen its candidates for the coming election in j. */
export function hasSlate(game: GameState, party: Party, j: JurisdictionId): boolean {
  const slate = party.slates[j];
  return !!slate && slate.turn > lastElectionTurn(game, j);
}

export function selectionProblem(game: GameState, partyId: PartyId, j: JurisdictionId, approach: SelectionApproach): string | null {
  const party = must(game.parties, partyId);
  if (j !== FEDERAL && !game.states[j]) return `unknown jurisdiction ${j}`;
  if (j === FEDERAL ? !party.contestsFederalElections : !contestsState(party, j)) return `${party.shortName} does not stand there`;
  const until = nextElectionOf(game, j) - game.turn;
  if (until > I.selectionWindow) return `candidates are chosen in the ${I.selectionWindow} quarters before an election (${until} to go)`;
  if (hasSlate(game, party, j)) return "candidates for this election have already been chosen";
  if (approach === "leadership" && party.scope === "regional") return "a regional party's branches choose their own candidates";
  const cost = slateOutcome(game, partyId, j, approach).cost;
  if (cost > fundsInState(party, j === FEDERAL ? null : j)) return `open primaries cost $${cost.toLocaleString("en-US")}`;
  return null;
}

/** Record a slate and its effects on the factions and, if disputed, on the party's support. */
export function applySelection(ctx: TurnContext, partyId: PartyId, j: JurisdictionId, approach: SelectionApproach, automatic: boolean): Slate {
  const outcome = slateOutcome(ctx.prev as GameState, partyId, j, approach);
  const party = must(ctx.next.parties, partyId);
  for (const f of party.factions) f.satisfaction = clamp(f.satisfaction + (outcome.satisfaction[f.id] ?? 0), 0, 100);
  const slate: Slate = { approach, turn: ctx.turn, quality: Math.round(outcome.quality * 10) / 10, factionShares: outcome.factionShares, disputedBy: outcome.disputedBy };
  party.slates[j] = slate;
  if (outcome.disputedBy) addSupport(ctx, statesIn(ctx.next, j).map((s) => s.id), partyId, -I.disputeSupport);
  ctx.events.push({ kind: "candidatesSelected", turn: ctx.turn, partyId, jurisdictionId: j, approach, quality: slate.quality, disputedBy: outcome.disputedBy, automatic });
  return slate;
}

/** Election-day log-odds shift from each party's candidates in j. */
export function candidateShifts(game: GameState, j: JurisdictionId): Record<PartyId, number> {
  const out: Record<PartyId, number> = {};
  for (const id of sortedKeys(game.parties)) {
    const slate = must(game.parties, id).slates[j];
    out[id] = slate && slate.turn > lastElectionTurn(game, j) ? I.candidateEffect * clamp((slate.quality - 55) / 25, -1, 1) : 0;
  }
  return out;
}

/** Before an election: every standing party without a slate gets the default one. */
export function ensureSlates(ctx: TurnContext, j: JurisdictionId): void {
  for (const id of sortedKeys(ctx.next.parties)) {
    const party = must(ctx.next.parties, id);
    const stands = j === FEDERAL ? party.contestsFederalElections : contestsState(party, j);
    if (stands && !hasSlate(ctx.next, party, j)) applySelection(ctx, id, j, "local", true);
  }
}

/** After an election: the factions move towards the shares of the slate that was elected. */
export function seatSlates(ctx: TurnContext, j: JurisdictionId): void {
  const w = I.slateWeight * nationalWeight(ctx.next, j);
  for (const id of sortedKeys(ctx.next.parties)) {
    const party = must(ctx.next.parties, id);
    const slate = party.slates[j];
    // The slate used in this election: chosen within the selection window (or by default today).
    if (!slate || slate.turn < ctx.turn - I.selectionWindow) continue;
    pullStrengths(party, slate.factionShares, w);
  }
}
