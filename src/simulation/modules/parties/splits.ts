/**
 * Splits: a faction leaves its party and founds a new one. Rare by design.
 *
 * Unrest. Every quarter a faction whose satisfaction is below `unrestBelow` adds one to its `unrest`; any quarter
 * above it resets the count. Concessions (negotiateFaction), a softer whip or a better result end a run of unrest.
 *
 * A walkout happens at the end of a quarter, with chance `chance`, when all of these hold:
 *   unrest ≥ unrestQuarters, strength ≥ minStrength, distance(faction, party line) ≥ minDistance,
 *   it is not the leader's own faction, the party has another faction, no leadership contest is under way, no coalition
 *   talks are under way in a legislature where the party sits (`formationUnderway`), and no party split or merged in
 *   the last `cooldown` quarters. At most one walkout a quarter.
 * It is a consequence, not a decision, so it can happen to any party, the player's included; the player stays
 * with the party they lead.
 *
 * A breakaway (`leadBreakaway`) is the same split chosen by the party's leadership: it names the new party and the
 * founders then run it (the player's control follows them). NPC parties never choose one. Its rule (`breakawayProblem`)
 * shares the walkout's fixed conditions: never the leader's own faction (the leader's power base stays with the
 * leader), another faction left behind, no contest, no talks where the party sits; it needs `breakawayMinStrength`
 * rather than unrest, and the party must not have split, merged or been founded by a split in the last `cooldown`
 * quarters (so breakaways cannot be chained). Unlike walkouts, a split or merger elsewhere does not block it.
 *
 * What goes with a faction of strength s (seatShare, voteShare, memberShare, cashShare = k):
 *   seats in each legislature where the party sits   round(seats × s × k_seat), leaving the party at least one
 *   vote intention in each state it contests          support × s × k_vote (also baseline and structural support)
 *   members and money of each branch, national cash    × s × k_member, × s × k_cash
 *   politicians                                        the faction's members who hold no party or government office
 *                                                      (leader, deputy, state leader, official, minister, head)
 * The new party stands where the old one stood, with the faction's views and priorities, one founding faction,
 * credibility `newCredibility`; a leader, deputy and state leaders from its politicians by standing, recruits where
 * it has too few. Relations: −40 with the party it left; others see it as they saw that party. The party left
 * behind loses `parentCredibilityCost` credibility, and a government it belongs to can lose its majority.
 */
import { PARAMS } from "../../config/parameters.js";
import { INTERESTS } from "../../config/interests.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { ideologyDistance } from "../../core/ideology.js";
import { FEDERAL, type Faction, type GameState, type Party, type PartyId, type Politician, type StateId } from "../../model/types.js";
import { jurisdictionIds, legislatureOf, nationalSupport, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { anchorsWithNewParty } from "../opinion/appeal.js";
import { interestAffinity } from "../interests/stakes.js";
import { fillVacancies, isActive, membersOfParty, poolOf, resolveConflicts, roleMap } from "../politicians/careers.js";
import { standing } from "../politicians/generate.js";
import { organizationTarget, statePriorities } from "./branches.js";
import { recruit } from "./expansion.js";
import { leaderFaction, normaliseStrengths } from "./factions.js";
import { defaultStandingOrders } from "./standing.js";
import { formationUnderway, nameTaken, newPartyId, partyChangedRecently, reclassifyGovernments, recentPartyChange, sortedRecord } from "./system.js";

const S = PARAMS.splits;

/** Offices whose holders stay with the party when their faction leaves. */
const STAYS = new Set(["leader", "deputy", "headOfGovernment", "minister", "stateLeader", "official"]);

/** Count quarters of unrest: called once a quarter, after satisfaction has moved. */
export function updateUnrest(game: GameState): void {
  for (const id of sortedKeys(game.parties)) {
    const party = must(game.parties, id);
    party.factions = party.factions.map((f) => ({ ...f, unrest: f.satisfaction < S.unrestBelow ? f.unrest + 1 : 0 }));
  }
}

/** Distance between a faction and the party line. */
export function lineDistance(party: Party, f: Faction): number {
  return ideologyDistance(f.ideology, party.ideology);
}

/** How close a faction is to walking out, for the leadership's eyes: every condition and whether it holds. */
export function splitRisk(game: GameState, party: Party, f: Faction): { unrest: number; needed: number; strongEnough: boolean; farEnough: boolean; leaders: boolean; eligible: boolean } {
  const strongEnough = f.strength >= S.minStrength;
  const farEnough = lineDistance(party, f) >= S.minDistance;
  const leaders = leaderFaction(game, party)?.id === f.id;
  const eligible = f.unrest >= S.unrestQuarters && strongEnough && farEnough && !leaders && party.factions.length > 1 && !party.contest;
  return { unrest: f.unrest, needed: S.unrestQuarters, strongEnough, farEnough, leaders, eligible };
}

/** The rule for a breakaway the leadership leads (validator, catalogue, CLI and web alike). */
export function breakawayProblem(game: GameState, partyId: PartyId, factionId: string, name: string, shortName: string): string | null {
  const party = game.parties[partyId];
  if (!party) return `unknown party ${partyId}`;
  const f = party.factions.find((x) => x.id === factionId);
  if (!f) return "no such faction in the party";
  if (party.factions.length < 2) return "a party with a single faction has nobody to leave behind";
  if (leaderFaction(game, party)?.id === f.id) return `${f.name} is the leader's own faction, which stays with the leader`;
  if (partyChangedRecently(game, partyId, game.turn + 1, S.cooldown)) return `the party split or merged too recently (a breakaway needs ${S.cooldown / 4} years without one)`;
  if (f.strength < S.breakawayMinStrength) return `${f.name} is too small to found a party (it needs ${Math.round(S.breakawayMinStrength * 100)}% of the party)`;
  if (party.contest) return "not while a leadership contest is under way";
  if (formationUnderway(game, [partyId])) return "not while coalition talks involving the party are under way";
  return nameTaken(game, name, shortName);
}

/** The first of the scenario's names for a faction of this type that no party has used. */
export function breakawayName(game: GameState, config: TurnContext["config"], f: Faction): { name: string; shortName: string } {
  for (const n of config.breakawayNames[f.type]) if (!nameTaken(game, n.name, n.shortName)) return n;
  for (let i = 2; ; i++) {
    const n = { name: `${f.name} ${i}`, shortName: `${f.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}${i}` };
    if (!nameTaken(game, n.name, n.shortName)) return n;
  }
}

/** Politicians who leave with the faction: its members holding no office the party keeps. */
export function leavers(game: GameState, party: Party, f: Faction): Politician[] {
  const roles = roleMap(game);
  return membersOfParty(game, party.id).filter((p) => p.factionId === f.id && isActive(p) && !(roles.get(p.id) ?? []).some((r) => STAYS.has(r.kind)));
}

/** What a split would take, before it happens (shown to the leadership and used by the split itself). */
export function splitShares(game: GameState, party: Party, f: Faction): { seats: Record<string, number>; members: number; cash: number } {
  const seats: Record<string, number> = {};
  for (const j of jurisdictionIds(game)) {
    const held = legislatureOf(game, j).seats[party.id] ?? 0;
    const stands = j === FEDERAL ? party.contestsFederalElections : !!party.branches[j];
    if (held > 0 && stands) seats[j] = Math.min(held - 1, Math.round(held * f.strength * S.seatShare));
  }
  const members = sortedKeys(party.branches).reduce((a, s) => a + Math.round(must(party.branches, s).members * f.strength * S.memberShare), 0);
  return { seats, members, cash: Math.round(party.cash * f.strength * S.cashShare) };
}

const byStanding = (a: Politician, b: Politician) => standing(b) - standing(a) || (a.id < b.id ? -1 : 1);

/** Carry out a split in `ctx.next`. Returns the new party's id. */
export function splitParty(ctx: TurnContext, parentId: PartyId, factionId: string, names: { name: string; shortName: string }, led: boolean): PartyId {
  const game = ctx.next;
  const parent = must(game.parties, parentId);
  const f = must(Object.fromEntries(parent.factions.map((x) => [x.id, x])), factionId);
  const s = f.strength;
  const id = newPartyId(game, ctx.turn);
  const shares = splitShares(game, parent, f);
  const going = leavers(game, parent, f);
  const coreId = `${id}-core`;

  const party: Party = {
    id, name: names.name.trim(), shortName: names.shortName.trim(),
    scope: parent.scope, homeStateId: parent.homeStateId, contestsFederalElections: parent.contestsFederalElections,
    ideology: { ...f.ideology }, perceived: { ...f.ideology },
    manifesto: {
      priorities: [...new Set([...f.priorities, ...parent.manifesto.priorities])].slice(0, 5),
      fiscalStance: clamp(parent.manifesto.fiscalStance + (f.ideology.economic - parent.ideology.economic), -1, 1),
    },
    factions: [{ id: coreId, name: f.name, type: f.type, ideology: { ...f.ideology }, priorities: [...f.priorities], strength: 1, satisfaction: 70, unrest: 0 }],
    leaderId: "", deputyLeaderId: "", stateLeaderIds: {},
    cash: shares.cash, relations: {}, credibility: S.newCredibility, discipline: 0.85,
    shadowCabinets: {}, branches: {}, officials: {}, whipRegime: "normal", contest: null, slates: {}, initiatives: [],
    standingOrders: defaultStandingOrders(),
  };
  parent.cash -= shares.cash;
  game.parties = { ...game.parties, [id]: party };

  // Seat entries for the newcomer everywhere, then the seats that go with the faction.
  for (const j of jurisdictionIds(game)) {
    const leg = legislatureOf(game, j);
    const take = shares.seats[j] ?? 0;
    leg.seats = sortedRecord({ ...leg.seats, [id]: take, [parentId]: (leg.seats[parentId] ?? 0) - take });
  }

  // Politicians: the faction's members without office move across, into the founding faction.
  game.politicians = { ...game.politicians, ...Object.fromEntries(going.map((p) => [p.id, { ...p, partyId: id, factionId: coreId }])) };
  const goingIds = new Set(going.map((p) => p.id));
  for (const j of sortedKeys(parent.shadowCabinets)) {
    const cabinet = must(parent.shadowCabinets, j);
    parent.shadowCabinets[j] = Object.fromEntries(sortedKeys(cabinet).filter((post) => !goingIds.has(must(cabinet, post))).map((post) => [post, must(cabinet, post)]));
  }

  // Branches, members and money, and the vote that follows the faction.
  for (const st of sortedKeys(parent.branches)) {
    const pb = must(parent.branches, st);
    const members = Math.round(pb.members * s * S.memberShare);
    const cash = Math.round(pb.cash * s * S.cashShare);
    parent.branches = { ...parent.branches, [st]: { ...pb, members: pb.members - members, cash: pb.cash - cash } };
    const branch = { members, memberSatisfaction: 65, cash, organization: 0, priorities: statePriorities(game, ctx.config, party, st) };
    branch.organization = organizationTarget(game, branch, st);
    party.branches = { ...party.branches, [st]: branch };
    const state = must(game.states, st);
    const move = (rec: Record<PartyId, number>) => {
      const moved = (rec[parentId] ?? 0) * s * S.voteShare;
      return sortedRecord({ ...rec, [parentId]: (rec[parentId] ?? 0) - moved, [id]: moved });
    };
    state.support = move(state.support);
    state.baselineSupport = move(state.baselineSupport);
    state.structuralSupport = move(state.structuralSupport);
    state.federalLean = sortedRecord({ ...state.federalLean, [id]: state.federalLean[parentId] ?? 0 });
    state.policyAnchor = anchorsWithNewParty(game, ctx.config.groups, st, id);
  }

  // Leadership: the founders by standing, recruits where the faction brought too few.
  const federalTeam = going.filter((p) => p.level === "federal").sort(byStanding);
  const homeTeam = (st: StateId) => going.filter((p) => p.level === "state" && p.homeStateId === st).sort(byStanding);
  const fallbackState = parent.homeStateId ?? sortedKeys(party.branches)[0] ?? statesOf(game)[0]!.id;
  const pickOrRecruit = (pool: Politician[], level: Politician["level"], st: StateId, taken: Set<string>): Politician => {
    const found = pool.find((p) => !taken.has(p.id));
    return found ?? recruit(game, party, 1, level, () => st, ctx.turn)[0]!;
  };
  const taken = new Set<string>();
  const leader = party.scope === "national"
    ? pickOrRecruit(federalTeam, "federal", fallbackState, taken)
    : pickOrRecruit(homeTeam(fallbackState), "state", fallbackState, taken);
  taken.add(leader.id);
  party.leaderId = leader.id;
  const deputy = pickOrRecruit([...federalTeam, ...going.slice().sort(byStanding)], party.scope === "national" ? "federal" : "state", fallbackState, taken);
  taken.add(deputy.id);
  party.deputyLeaderId = deputy.id;
  for (const st of sortedKeys(party.branches)) {
    const own = party.scope === "regional" && st === party.homeStateId ? leader : pickOrRecruit(homeTeam(st), "state", st, taken);
    taken.add(own.id);
    party.stateLeaderIds = { ...party.stateLeaderIds, [st]: own.id };
  }
  // Enough politicians to fill the seats it took.
  for (const j of sortedKeys(shares.seats)) {
    const short = must(shares.seats, j) - poolOf(game, id, j).length;
    if (short > 0) recruit(game, party, short, j === FEDERAL ? "federal" : "state", () => (j === FEDERAL ? fallbackState : j), ctx.turn);
  }

  // Relations and organised interests.
  for (const other of sortedKeys(game.parties)) {
    if (other === id) continue;
    const o = must(game.parties, other);
    const view = other === parentId ? S.splitRelation : o.relations[parentId] ?? 0;
    o.relations = { ...o.relations, [id]: view };
    party.relations[other] = other === parentId ? S.splitRelation : parent.relations[other] ?? 0;
  }
  for (const def of INTERESTS) {
    const record = game.interests[def.id];
    if (record) record.standing = sortedRecord({ ...record.standing, [id]: interestAffinity(def, party.ideology) });
  }

  // The party left behind: the faction is gone, its remaining members (retired ones too, so every record names a
  // faction that exists) join the nearest faction.
  parent.factions = parent.factions.filter((x) => x.id !== factionId);
  normaliseStrengths(parent);
  const nearest = parent.factions.slice().sort((a, b) => ideologyDistance(a.ideology, f.ideology) - ideologyDistance(b.ideology, f.ideology) || (a.id < b.id ? -1 : 1))[0]!.id;
  const stayers = Object.values(game.politicians).filter((p) => p.partyId === parentId && p.factionId === factionId);
  if (stayers.length) game.politicians = { ...game.politicians, ...Object.fromEntries(stayers.map((p) => [p.id, { ...p, factionId: nearest }])) };
  for (const j of sortedKeys(parent.slates)) {
    const slate = must(parent.slates, j);
    const { [factionId]: _gone, ...rest } = slate.factionShares;
    parent.slates[j] = { ...slate, factionShares: rest };
  }
  parent.credibility = clamp(parent.credibility - S.parentCredibilityCost, 0, 100);

  fillVacancies(game, party);
  resolveConflicts(game);
  reclassifyGovernments(game);
  if (led && game.playerPartyId === parentId) game.playerPartyId = id;
  ctx.events.push({
    kind: "partySplit", turn: ctx.turn, partyId: parentId, newPartyId: id, factionId, factionName: f.name,
    name: party.name, shortName: party.shortName, seats: shares.seats[FEDERAL] ?? 0, support: nationalSupport(game)[id] ?? 0, led,
  });
  return id;
}

/** End-of-quarter phase: breakaways the leadership chose, then (rarely) a faction that walks out on its own. */
export function processSplits(ctx: TurnContext): void {
  const game = ctx.next;
  for (const a of ctx.accepted) {
    if (a.type !== "leadBreakaway" || breakawayProblem(game, a.partyId, a.factionId, a.name, a.shortName)) continue;
    splitParty(ctx, a.partyId, a.factionId, { name: a.name, shortName: a.shortName }, true);
  }
  updateUnrest(game);
  if (recentPartyChange(game, ctx.turn, S.cooldown, ctx.events)) return;
  for (const party of sortedKeys(game.parties).map((p) => must(game.parties, p))) {
    if (formationUnderway(game, [party.id])) continue;
    for (const f of party.factions.slice().sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (!splitRisk(game, party, f).eligible) continue;
      if (ctx.rng("split", party.id, f.id).next() >= S.chance) continue;
      splitParty(ctx, party.id, f.id, breakawayName(game, ctx.config, f), false);
      return;
    }
  }
}
