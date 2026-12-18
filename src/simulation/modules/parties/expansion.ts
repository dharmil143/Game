/**
 * Expansion: a party opens a branch in a state it does not yet contest, and a party with a wide enough base
 * turns national. Reach is not a fixed label: a party contests every state where it has a branch
 * (`contestsState`), so a regional party that builds branches elsewhere stands there in state and federal
 * elections like anyone else. Every rule here applies to every party; NPCs use the same prospects (npc/party.ts).
 *
 * Prospect of party p in state s (0..1), a weighted sum of what the party has going for it there:
 *   appeal      = min(1, policy_p(s) / (1.25 × mean policy_p where p already stands))
 *                 policy_p(s): the share of s's voters the appeal model gives p's positions (opinion/appeal.ts),
 *                 with p's manifesto and the state priorities its branch would adopt
 *   neighbour   = organisation of p's strongest branch in a neighbouring state / 100
 *   similarity  = max over p's branches t of (cos(demographics_s, demographics_t) − floor) / (1 − floor), in 0..1
 *   discontent  = (discontentFrom − approval of s's government) / discontentRange, in 0..1
 *   prospect    = appealWeight·appeal + neighbourWeight·neighbour + similarityWeight·similarity + discontentWeight·discontent
 *
 * A new branch costs branchBaseCost + branchCostPerResident × population. It opens at the end of the quarter with
 *   vote intention  = minShare + shareRange × prospect   (taken in proportion from the parties already there)
 *   members         = cadre × (0.5 + prospect), organisation at its resting level for those members
 *   politicians     = `recruits` newcomers to state politics, the strongest leading the branch
 * and with no shift built up in the appeal model (its anchor is its current appeal, as for a founded party). From
 * then on it grows or withers by the ordinary rules: campaigns, organising, appeal, credibility, elections.
 * Nothing guarantees seats: below the threshold a branch wins none.
 *
 * Turning national (`goNational`): a regional party with branches in `nationalBranches` states and seats outside
 * its home state (or federal seats) moves its leader into federal politics (leadership.ts `installLeader`), recruits
 * a federal team, and stops being tied to a home state. Regionalist factions lose `nationalStrain` satisfaction,
 * the others gain half of it, and the party gains `credibilityGain` credibility as a national contender.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { getScenario } from "../../config/index.js";
import { clamp, must, normalize, sortedKeys, sum } from "../../core/math.js";
import { streamFor } from "../../core/rng.js";
import { FEDERAL, type GameState, type Party, type PartyBranch, type PartyId, type Politician, type StateId } from "../../model/types.js";
import { contestsState, governmentOf, jurisdictionIds, populationWeights, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { anchorsWithNewParty, brandOf, currentPolicyShares, issuesIn, policyShares, positionsIn } from "../opinion/appeal.js";
import { headIdFor } from "../coalition/agreement.js";
import { nextIndex, refillCabinet } from "../politicians/careers.js";
import { recruitPolitician, standing } from "../politicians/generate.js";
import { organizationTarget, statePriorities } from "./branches.js";
import { installLeader } from "./leadership.js";

const E = PARAMS.expansion;

export interface ExpansionProspect {
  stateId: StateId;
  /** 0..1, the weighted sum of the parts. */
  prospect: number;
  parts: { appeal: number; neighbour: number; similarity: number; discontent: number };
  cost: number;
  /** Vote intention the branch would open with (share). */
  openingShare: number;
  members: number;
}

function cosine(a: Readonly<Record<string, number>>, b: Readonly<Record<string, number>>): number {
  const keys = sortedKeys({ ...a, ...b });
  const dot = sum(keys.map((k) => (a[k] ?? 0) * (b[k] ?? 0)));
  const na = Math.sqrt(sum(keys.map((k) => (a[k] ?? 0) ** 2)));
  const nb = Math.sqrt(sum(keys.map((k) => (b[k] ?? 0) ** 2)));
  return na && nb ? dot / (na * nb) : 0;
}

export function branchCost(game: GameState, stateId: StateId): number {
  return Math.round(E.branchBaseCost + E.branchCostPerResident * must(game.states, stateId).economy.population);
}

/** The party's share of a state's voters under the appeal model if it stood there with the priorities its branch would adopt. */
function prospectiveAppeal(game: GameState, config: ScenarioConfig, party: Party, stateId: StateId): number {
  const state = must(game.states, stateId);
  const positions = {
    ...positionsIn(game, stateId),
    [party.id]: { ideology: party.perceived, priorities: [...new Set([...party.manifesto.priorities, ...statePriorities(game, config, party, stateId)])], brand: brandOf(party) },
  };
  return policyShares(state.demographics, config.groups, positions)[party.id] ?? 0;
}

/** How well placed a party is to open a branch in a state (see the header). Pure; used by the validator's caller, NPCs, predictions and front ends. */
export function expansionProspect(game: GameState, partyId: PartyId, stateId: StateId): ExpansionProspect {
  const config = getScenario(game.scenarioId);
  const party = must(game.parties, partyId);
  const state = must(game.states, stateId);
  const own = sortedKeys(party.branches).filter((s) => game.states[s]);
  const shares = own.map((s) => currentPolicyShares(game, config.groups, s)[partyId] ?? 0);
  const mean = shares.length ? sum(shares) / shares.length : 0;
  const appeal = mean > 0 ? clamp(prospectiveAppeal(game, config, party, stateId) / (1.25 * mean), 0, 1) : 0;
  const neighbours = config.states.find((s) => s.id === stateId)?.neighbours ?? [];
  const neighbour = Math.max(0, ...neighbours.map((n) => (party.branches[n]?.organization ?? 0) / 100));
  const similarity = Math.max(0, ...own.map((t) => clamp((cosine(state.demographics, must(game.states, t).demographics) - E.similarityFloor) / (1 - E.similarityFloor), 0, 1)));
  const approval = state.government ? state.approval : E.discontentFrom;
  const discontent = clamp((E.discontentFrom - approval) / E.discontentRange, 0, 1);
  const prospect = clamp(E.appealWeight * appeal + E.neighbourWeight * neighbour + E.similarityWeight * similarity + E.discontentWeight * discontent, 0, 1);
  return {
    stateId,
    prospect,
    parts: { appeal, neighbour, similarity, discontent },
    cost: branchCost(game, stateId),
    openingShare: E.minShare + E.shareRange * prospect,
    members: Math.round(E.cadre * (0.5 + prospect)),
  };
}

/**
 * NPC expansion (the same rules as the player's): with chance npcChance a quarter, a party whose home organisation is
 * at least npcMinOrganisation opens a branch in its best prospect if that reaches npcMinProspect and it holds
 * npcCashMultiple × the cost. Regional and national parties alike.
 */
export function expansionDecision(game: GameState, partyId: PartyId): StateId | null {
  const party = must(game.parties, partyId);
  if (streamFor(game.seed, game.turn + 1, "expand", partyId).next() >= E.npcChance) return null;
  const orgs = sortedKeys(party.branches).map((s) => party.branches[s]!.organization);
  if (Math.max(0, ...orgs) < E.npcMinOrganisation) return null;
  const best = expansionTargets(game, partyId)[0];
  if (!best || best.prospect < E.npcMinProspect || party.cash < E.npcCashMultiple * best.cost) return null;
  return best.stateId;
}

/** States a party could open a branch in, best prospect first. */
export function expansionTargets(game: GameState, partyId: PartyId): ExpansionProspect[] {
  const party = must(game.parties, partyId);
  return statesOf(game).filter((s) => !contestsState(party, s.id)).map((s) => expansionProspect(game, partyId, s.id))
    .sort((a, b) => b.prospect - a.prospect || (a.stateId < b.stateId ? -1 : 1));
}

export function expansionProblem(game: GameState, partyId: PartyId, stateId: StateId): string | null {
  const party = must(game.parties, partyId);
  if (!game.states[stateId]) return `unknown state ${stateId}`;
  if (contestsState(party, stateId)) return `${party.shortName} already has a branch in ${stateId}`;
  return null;
}

/** Why a party cannot turn national now, or null. */
export function nationalProblem(game: GameState, partyId: PartyId): string | null {
  const party = must(game.parties, partyId);
  if (party.scope === "national") return `${party.shortName} is already a national party`;
  const branches = Object.keys(party.branches).length;
  if (branches < E.nationalBranches) return `a party needs branches in ${E.nationalBranches} states to go national (it has ${branches})`;
  // Every assembly is checked, not only branch states: a party with no branch in a state never holds seats there.
  // The branch count above only counts states, so key order does not matter.
  const outside = statesOf(game).some((s) => s.id !== party.homeStateId && (s.assembly.seats[partyId] ?? 0) > 0);
  if (!outside && (game.federal.parliament.seats[partyId] ?? 0) === 0) return "a party needs seats outside its home state, or in the federal parliament, to go national";
  return null;
}

/** Share of the party's voters (state vote intention × population) who live outside its home state; 1 for a national party. */
export function outsideShare(game: GameState, partyId: PartyId): number {
  const party = must(game.parties, partyId);
  if (!party.homeStateId) return 1;
  const w = populationWeights(game);
  let all = 0, outside = 0;
  for (const s of statesOf(game)) {
    const v = (s.support[partyId] ?? 0) * (w[s.id] ?? 0);
    all += v;
    if (s.id !== party.homeStateId) outside += v;
  }
  return all > 0 ? outside / all : 0;
}

/** NPC choice (not a rule): a regional party goes national once enough of its voters live outside its home state. */
export function wantsNational(game: GameState, partyId: PartyId): boolean {
  return !nationalProblem(game, partyId) && outsideShare(game, partyId) >= E.npcNationalOutside;
}

/** Each faction's change in satisfaction if the party turns national. */
export function nationalStrain(party: Party): Record<string, number> {
  return Object.fromEntries(party.factions.map((f) => [f.id, f.type === "regionalist" ? -E.nationalStrain : E.nationalStrain / 2]));
}

/** Shares with a newcomer at `share`, the others scaled down in proportion. */
export function withNewcomer(shares: Readonly<Record<PartyId, number>>, id: PartyId, share: number): Record<PartyId, number> {
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(shares)) if (p !== id) out[p] = must(shares, p) * (1 - share);
  out[id] = share;
  return normalize(out);
}

export function recruit(game: GameState, party: Party, count: number, level: Politician["level"], homeOf: (i: number) => StateId, turn: number): Politician[] {
  const out: Politician[] = [];
  let index = nextIndex(game, party);
  for (let i = 0; i < count; i++) out.push(recruitPolitician(game.seed, party, index++, level, homeOf(i), turn));
  game.politicians = { ...game.politicians, ...Object.fromEntries(out.map((p) => [p.id, p])) };
  return out;
}

/** Open the branch (end of the quarter; the prospect is read from the quarter's opening state, as predicted). */
function openBranch(ctx: TurnContext, partyId: PartyId, stateId: StateId): void {
  const game = ctx.next;
  const party = must(game.parties, partyId);
  const state = must(game.states, stateId);
  if (contestsState(party, stateId)) return;
  const p = expansionProspect(ctx.prev as GameState, partyId, stateId);
  // Never guaranteed: the launch lands better or worse than the prospect suggests.
  const share = clamp(p.openingShare * Math.exp(ctx.rng("branch", partyId, stateId).normal(0, E.openingSd)), E.minShare / 2, 0.1);
  const branch: PartyBranch = { members: p.members, memberSatisfaction: 60, cash: 0, organization: 0, priorities: statePriorities(game, ctx.config, party, stateId) };
  branch.organization = organizationTarget(game, branch, stateId);
  party.branches = { ...party.branches, [stateId]: branch };
  state.support = withNewcomer(state.support, partyId, share);
  state.baselineSupport = withNewcomer(state.baselineSupport, partyId, share);
  state.structuralSupport = withNewcomer(state.structuralSupport, partyId, share);
  state.federalLean = Object.fromEntries(sortedKeys({ ...state.federalLean, [partyId]: 0 }).map((x) => [x, state.federalLean[x] ?? 0]));
  state.assembly.seats = { ...state.assembly.seats, [partyId]: state.assembly.seats[partyId] ?? 0 };
  // The newcomer's policy anchor comes from where the old parties stand now (opinion/appeal.ts), not from `share`.
  state.policyAnchor = anchorsWithNewParty(game, ctx.config.groups, stateId, partyId);
  const team = recruit(game, party, Math.max(2, E.recruits), "state", () => stateId, ctx.turn).sort((a, b) => standing(b) - standing(a) || (a.id < b.id ? -1 : 1));
  party.stateLeaderIds = { ...party.stateLeaderIds, [stateId]: team[0]!.id };
  ctx.events.push({ kind: "branchEstablished", turn: ctx.turn, partyId, stateId, support: share, members: p.members });
}

function turnNational(ctx: TurnContext, partyId: PartyId): void {
  const game = ctx.next;
  const party = must(game.parties, partyId);
  if (nationalProblem(ctx.prev as GameState, partyId) || party.scope === "national") return;
  const home = party.homeStateId;
  const states = sortedKeys(party.branches);
  const rng = streamFor(game.seed, ctx.turn, "national", partyId);
  recruit(game, party, E.federalRecruits, "federal", () => rng.pick(states), ctx.turn);
  const strain = nationalStrain(party);
  party.factions = party.factions.map((f) => ({ ...f, satisfaction: clamp(f.satisfaction + (strain[f.id] ?? 0), 0, 100) }));
  party.credibility = clamp(party.credibility + E.credibilityGain, 0, 100);
  party.scope = "national";
  party.homeStateId = null;
  // The leader moves to federal politics; the posts they leave are refilled (leadership.ts).
  installLeader(ctx, party, party.leaderId);
  // A state government the leader headed passes to the party's new state leader there.
  for (const j of jurisdictionIds(game)) {
    if (j === FEDERAL) continue;
    const gov = governmentOf(game, j);
    if (!gov || gov.agreement.headPartyId !== partyId) continue;
    const head = headIdFor(game, partyId, j);
    if (!head || head === gov.headId) continue;
    gov.cabinet = gov.cabinet.filter((c, i) => i === 0 || c.politicianId !== head);
    if (gov.cabinet[0]) gov.cabinet[0] = { ...gov.cabinet[0], politicianId: head };
    gov.headId = head;
    refillCabinet(game, j, partyId);
  }
  if (home) ctx.events.push({ kind: "wentNational", turn: ctx.turn, partyId, homeStateId: home });
}

/** End-of-quarter phase: branches opened and parties turned national this quarter. */
export function processExpansion(ctx: TurnContext): void {
  for (const a of ctx.accepted) if (a.type === "establishBranch") openBranch(ctx, a.partyId, a.stateId);
  for (const a of ctx.accepted) if (a.type === "goNational") turnNational(ctx, a.partyId);
}
