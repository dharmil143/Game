/**
 * Political careers. A politician's roles are derived from the offices they
 * hold (party posts, governments, shadow cabinets, seats), never stored, and a
 * career history is derived from the `careerChange` events written when roles
 * change. Each quarter, with k = traitAdjustment and the politician's most
 * senior role r:
 *   experience'  = e + 0.2 + roleExperience(r)                         (cap 100)
 *   influence'   = i + k (0.35 e + 0.25 (competence + charisma)/2 + roleWeight(r) − i)
 *   popularity'  = p + k (25 + 0.5 charisma + visibility(r) × (performance − 50) × 0.5 − p)
 *   loyalty'     = l + k (55 + 20 [in the leader's faction] − 30 distance(faction, leader's faction)
 *                         + 10 [holds office] − 0.3 (ambition − 55) − 5 [strict whip]
 *                         − 0.6 max(0, 55 − leadership approval) − l)
 *   performance' = m × performance + (1 − m) × score(r)       (m = performanceMemory)
 * where score is 50 plus how the role went: a government's approval for its
 * head and ministers, the party's polling and credibility for its leadership,
 * the branch's polling for a state leader.
 * Retirement: a keyed draw against retirementHazard × max(0, age − retirementAge).
 * Legislators are the party's most influential politicians at a level, as
 * many as it holds seats.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, round, sortedKeys } from "../../core/math.js";
import {
  FEDERAL,
  OFFICIAL_POSTS,
  type GameState,
  type JurisdictionId,
  type OfficialPost,
  type Party,
  type PartyId,
  type Politician,
  type PoliticianId,
  type StateId,
} from "../../model/types.js";
import { contestsState, governmentOf, jurisdictionIds, legislatureOf, partiesOf, statesOf } from "../../selectors.js";
import { ideologyDistance } from "../../core/ideology.js";
import { portfoliosFor } from "../../config/powers.js";
import type { TurnContext } from "../../turn/context.js";
import { recruitPolitician } from "./generate.js";
import { ministerPool } from "../coalition/agreement.js";

const I = PARAMS.internal;

export type RoleKind = "leader" | "deputy" | "headOfGovernment" | "minister" | "stateLeader" | "shadowMinister" | "official" | "legislator";

export interface Role {
  kind: RoleKind;
  jurisdictionId: JurisdictionId | null;
  /** Portfolio or party post. */
  post: string | null;
}

const SENIORITY: RoleKind[] = ["leader", "headOfGovernment", "deputy", "minister", "stateLeader", "official", "shadowMinister", "legislator"];
const ROLE_EXPERIENCE: Record<RoleKind, number> = { leader: 1.5, headOfGovernment: 2, deputy: 1, minister: 1.2, stateLeader: 1, shadowMinister: 0.8, official: 0.6, legislator: 0.5 };
const ROLE_WEIGHT: Record<RoleKind, number> = { leader: 35, headOfGovernment: 30, deputy: 20, minister: 15, stateLeader: 15, official: 12, shadowMinister: 8, legislator: 3 };
const VISIBILITY: Record<RoleKind, number> = { leader: 1, headOfGovernment: 1, deputy: 0.5, minister: 0.6, stateLeader: 0.5, shadowMinister: 0.4, official: 0.3, legislator: 0.2 };

export const isActive = (p: Politician) => p.retiredTurn === null;

/** Age now: age on entering politics plus the years since. */
export function currentAge(game: GameState, p: Politician): number {
  return p.age + Math.floor((game.turn - p.enteredTurn) / 4);
}

/**
 * Active politicians grouped by party and by where they work ("party|federal",
 * "party|<state>") and by party alone ("party|*"), in id order. Memoised per
 * politicians record: code that changes a politician replaces the record.
 */
const groupCache = new WeakMap<object, Map<string, Politician[]>>();
export function politicianGroups(game: GameState): Map<string, Politician[]> {
  const hit = groupCache.get(game.politicians);
  if (hit) return hit;
  const out = new Map<string, Politician[]>();
  const push = (key: string, p: Politician) => {
    const list = out.get(key);
    if (list) list.push(p);
    else out.set(key, [p]);
  };
  for (const id of sortedKeys(game.politicians)) {
    const p = must(game.politicians, id);
    if (!isActive(p)) continue;
    push(`${p.partyId}|*`, p);
    push(`${p.partyId}|${p.level === "federal" ? FEDERAL : p.homeStateId}`, p);
  }
  groupCache.set(game.politicians, out);
  return out;
}

/** The party's active politicians who work at a level (and in a state). */
export function poolOf(game: GameState, partyId: PartyId, jurisdictionId: JurisdictionId): Politician[] {
  return [...(politicianGroups(game).get(`${partyId}|${jurisdictionId}`) ?? [])];
}

/** Every active politician of a party. */
export function membersOfParty(game: GameState, partyId: PartyId): readonly Politician[] {
  return politicianGroups(game).get(`${partyId}|*`) ?? [];
}

const byInfluence = (a: Politician, b: Politician) => b.influence - a.influence || (a.id < b.id ? -1 : 1);

/** Every role of every politician, derived from the offices in the game. */
export function roleMap(game: GameState): Map<PoliticianId, Role[]> {
  const out = new Map<PoliticianId, Role[]>();
  const add = (id: PoliticianId | undefined, role: Role) => {
    if (!id) return;
    const list = out.get(id) ?? [];
    list.push(role);
    out.set(id, list);
  };
  for (const party of partiesOf(game)) {
    add(party.leaderId, { kind: "leader", jurisdictionId: null, post: null });
    add(party.deputyLeaderId, { kind: "deputy", jurisdictionId: null, post: null });
    for (const s of sortedKeys(party.stateLeaderIds)) add(party.stateLeaderIds[s], { kind: "stateLeader", jurisdictionId: s, post: null });
    for (const post of OFFICIAL_POSTS) add(party.officials[post], { kind: "official", jurisdictionId: null, post });
    for (const j of sortedKeys(party.shadowCabinets)) {
      if (governmentOf(game, j)?.partyIds.includes(party.id)) continue;
      const cabinet = must(party.shadowCabinets, j);
      for (const post of sortedKeys(cabinet)) add(cabinet[post], { kind: "shadowMinister", jurisdictionId: j, post });
    }
    for (const j of jurisdictionIds(game)) {
      const seats = legislatureOf(game, j).seats[party.id] ?? 0;
      if (seats <= 0) continue;
      for (const p of poolOf(game, party.id, j).sort(byInfluence).slice(0, seats)) add(p.id, { kind: "legislator", jurisdictionId: j, post: null });
    }
  }
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (!gov) continue;
    gov.cabinet.forEach((c, i) => add(c.politicianId, { kind: i === 0 ? "headOfGovernment" : "minister", jurisdictionId: j, post: c.portfolio }));
  }
  for (const list of out.values()) list.sort((a, b) => SENIORITY.indexOf(a.kind) - SENIORITY.indexOf(b.kind));
  return out;
}

export function rolesOf(game: GameState, politicianId: PoliticianId): Role[] {
  return roleMap(game).get(politicianId) ?? [];
}

const place = (game: GameState, j: JurisdictionId | null) => (j === null || j === FEDERAL ? "federal" : game.states[j]?.name ?? j);

export function roleLabel(game: GameState, r: Role): string {
  switch (r.kind) {
    case "leader": return "party leader";
    case "deputy": return "deputy leader";
    case "headOfGovernment": return r.jurisdictionId === FEDERAL ? "Prime Minister" : `Chief Minister of ${place(game, r.jurisdictionId)}`;
    case "minister": return `${r.post} minister (${place(game, r.jurisdictionId)})`;
    case "stateLeader": return `state leader in ${place(game, r.jurisdictionId)}`;
    case "shadowMinister": return `shadow ${r.post?.includes("Minister") ? r.post : `${r.post} minister`} (${place(game, r.jurisdictionId)})`;
    case "official": return `party ${r.post === "campaignDirector" ? "campaign director" : r.post}`;
    case "legislator": return r.jurisdictionId === FEDERAL ? "member of the Federal Parliament" : `member of the ${place(game, r.jurisdictionId)} assembly`;
  }
}

/** A politician's career: each role taken up or left, from the history. */
export function careerOf(game: GameState, politicianId: PoliticianId): Array<{ turn: number; role: string; started: boolean }> {
  return game.history.flatMap((r) => r.events.flatMap((e) =>
    e.kind === "careerChange" && e.politicianId === politicianId ? [{ turn: e.turn, role: e.role, started: e.started }] : []));
}

/** Career events: every role that changed between two snapshots. */
export function careerEvents(prev: GameState, next: GameState, turn: number) {
  const before = roleMap(prev);
  const after = roleMap(next);
  const labels = (g: GameState, roles: Role[] | undefined) => new Set((roles ?? []).map((r) => roleLabel(g, r)));
  const out: Array<{ kind: "careerChange"; turn: number; partyId: PartyId; politicianId: PoliticianId; role: string; started: boolean }> = [];
  for (const id of sortedKeys(next.politicians)) {
    const p = must(next.politicians, id);
    const was = labels(prev, before.get(id));
    const now = labels(next, after.get(id));
    for (const role of [...was].sort()) if (!now.has(role)) out.push({ kind: "careerChange", turn, partyId: p.partyId, politicianId: id, role, started: false });
    for (const role of [...now].sort()) if (!was.has(role)) out.push({ kind: "careerChange", turn, partyId: p.partyId, politicianId: id, role, started: true });
  }
  return out;
}

// --- Appointments ------------------------------------------------------------

/** Who may hold a party post: the leader and deputy come from the party's leadership level, officials from anyone without office. */
export function eligibleFor(game: GameState, party: Party, post: OfficialPost | "deputy" | "leader", roles = roleMap(game)): Politician[] {
  const holds = (id: PoliticianId, kinds: RoleKind[]) => (roles.get(id) ?? []).some((r) => kinds.includes(r.kind));
  return [...membersOfParty(game, party.id)]
    .filter((p) => {
      if (p.id === party.leaderId) return false;
      if (post === "deputy" || post === "leader") {
        const level = party.scope === "national" ? "federal" : "state";
        const home = party.scope === "national" || p.homeStateId === party.homeStateId;
        // A state leader may run for the national leadership (and gives up the state post if elected).
        const stateLeaderBid = post === "leader" && party.scope === "national" && holds(p.id, ["stateLeader"]);
        return home && (p.level === level || stateLeaderBid) && !holds(p.id, ["official"]) && (post === "leader" || p.id !== party.deputyLeaderId);
      }
      return !holds(p.id, ["leader", "deputy", "headOfGovernment", "minister", "stateLeader", "official"]);
    })
    .sort((a, b) => b.influence + b.competence - (a.influence + a.competence) || (a.id < b.id ? -1 : 1));
}

/** Make `politicianId` the party's leader in a state, and head of the state government the party leads there. */
export function setStateLeader(game: GameState, party: Party, stateId: StateId, politicianId: PoliticianId): void {
  party.stateLeaderIds[stateId] = politicianId;
  const gov = governmentOf(game, stateId);
  if (gov?.agreement.headPartyId === party.id && gov.cabinet[0]) {
    gov.cabinet = gov.cabinet.filter((c, i) => i === 0 || c.politicianId !== politicianId);
    const head = gov.cabinet[0];
    if (head) head.politicianId = politicianId;
    gov.headId = politicianId;
    refillCabinet(game, stateId, party.id);
  }
}

/** Fill cabinet posts left without a holder from the party's pool. */
export function refillCabinet(game: GameState, j: JurisdictionId, partyId: PartyId): void {
  const gov = governmentOf(game, j);
  if (!gov) return;
  const held = new Set(gov.cabinet.map((c) => c.politicianId));
  // Party officials cannot also be ministers.
  for (const id of Object.values(game.parties[partyId]?.officials ?? {})) if (id) held.add(id);
  const pool = poolOf(game, partyId, j).filter((p) => !held.has(p.id)).sort((a, b) => b.competence + b.charisma - (a.competence + a.charisma) || (a.id < b.id ? -1 : 1));
  const portfolios = portfoliosFor(j === FEDERAL ? "federal" : "state");
  for (const portfolio of portfolios) {
    if (gov.cabinet.some((c) => c.portfolio === portfolio)) continue;
    const owner = gov.agreement.portfolios[portfolio];
    if (owner !== partyId) continue;
    const next = pool.shift();
    if (next) gov.cabinet.push({ portfolio, politicianId: next.id, partyId });
  }
}

/**
 * Give up every office except the party leadership (handled by leadership.ts):
 * deputy, state leader, officials, shadow and cabinet posts are filled from the
 * party's pool. Used when a politician retires or moves up.
 */
export function vacateOffices(game: GameState, politicianId: PoliticianId, keep: RoleKind[] = []): void {
  const p = must(game.politicians, politicianId);
  const party = must(game.parties, p.partyId);
  if (party.deputyLeaderId === politicianId && !keep.includes("deputy")) {
    const next = eligibleFor(game, party, "deputy")[0];
    if (next) party.deputyLeaderId = next.id;
  }
  for (const s of sortedKeys(party.stateLeaderIds)) {
    if (party.stateLeaderIds[s] !== politicianId || keep.includes("stateLeader")) continue;
    if (party.scope === "regional" && s === party.homeStateId && party.leaderId === politicianId) continue;
    const next = poolOf(game, party.id, s).filter((x) => x.id !== politicianId && x.id !== party.leaderId).sort(byInfluence)[0];
    if (next) setStateLeader(game, party, s, next.id);
  }
  for (const post of OFFICIAL_POSTS) {
    if (party.officials[post] !== politicianId || keep.includes("official")) continue;
    delete party.officials[post];
    const next = eligibleFor(game, party, post)[0];
    if (next) party.officials[post] = next.id;
  }
  if (!keep.includes("shadowMinister")) {
    for (const j of sortedKeys(party.shadowCabinets)) {
      const cabinet = must(party.shadowCabinets, j);
      for (const post of sortedKeys(cabinet)) if (cabinet[post] === politicianId) delete cabinet[post];
    }
  }
  if (!keep.includes("minister")) {
    for (const j of jurisdictionIds(game)) {
      const gov = governmentOf(game, j);
      if (!gov || !gov.cabinet.some((c, i) => i > 0 && c.politicianId === politicianId)) continue;
      gov.cabinet = gov.cabinet.filter((c, i) => i === 0 || c.politicianId !== politicianId);
      refillCabinet(game, j, party.id);
    }
  }
}

/** Fill the party posts left empty (the opening game, or after a departure). */
export function fillVacancies(game: GameState, party: Party): void {
  if (!party.deputyLeaderId || party.deputyLeaderId === party.leaderId || !game.politicians[party.deputyLeaderId] || !isActive(must(game.politicians, party.deputyLeaderId))) {
    const next = eligibleFor(game, party, "deputy")[0];
    if (next) party.deputyLeaderId = next.id;
  }
  for (const post of OFFICIAL_POSTS) {
    const id = party.officials[post];
    if (id && game.politicians[id] && isActive(must(game.politicians, id))) continue;
    delete party.officials[post];
    const next = eligibleFor(game, party, post)[0];
    if (next) party.officials[post] = next.id;
  }
}

/**
 * Offices nobody may hold together. A cabinet post takes precedence over a
 * party office, so an official who joins a cabinet (or the leadership) leaves
 * the party post, which is refilled.
 */
export function resolveConflicts(game: GameState): void {
  const roles = roleMap(game);
  for (const party of partiesOf(game)) {
    for (const post of OFFICIAL_POSTS) {
      const id = party.officials[post];
      if (!id) continue;
      const clash = (roles.get(id) ?? []).some((r) => ["leader", "deputy", "headOfGovernment", "minister", "stateLeader"].includes(r.kind));
      const twice = OFFICIAL_POSTS.some((other) => other < post && party.officials[other] === id);
      if (!clash && !twice) continue;
      delete party.officials[post];
      const next = eligibleFor(game, party, post, roleMap(game))[0];
      if (next) party.officials[post] = next.id;
    }
  }
}

// --- Quarterly update ------------------------------------------------------------

export interface CareerContext {
  prev: GameState;
  next: GameState;
}

function roleScore(c: CareerContext, p: Politician, r: Role | undefined): number {
  const party = must(c.next.parties, p.partyId);
  const reachChange = (g: GameState) => statesOf(g).reduce((a, s) => a + (s.support[p.partyId] ?? 0) * s.economy.population, 0) /
    statesOf(g).reduce((a, s) => a + s.economy.population, 0);
  switch (r?.kind) {
    case "headOfGovernment":
    case "minister": {
      const approval = r.jurisdictionId === FEDERAL ? c.next.federal.approval : c.next.states[r.jurisdictionId ?? ""]?.approval ?? 50;
      return r.kind === "headOfGovernment" ? approval : 50 + 0.5 * (approval - 50) + 0.3 * (p.competence - 55);
    }
    case "leader":
    case "deputy":
    case "official":
      return 50 + 1000 * (reachChange(c.next) - reachChange(c.prev)) + 0.5 * (party.credibility - 50);
    case "stateLeader": {
      const s = r.jurisdictionId ?? "";
      const change = (c.next.states[s]?.support[p.partyId] ?? 0) - (c.prev.states[s]?.support[p.partyId] ?? 0);
      return 50 + 1000 * change + 0.2 * ((party.branches[s]?.organization ?? 50) - 50);
    }
    case "shadowMinister":
      return 50 + 0.5 * (party.credibility - 50);
    default:
      return 50 + 0.2 * (p.competence - 55);
  }
}

/** Loyalty a politician settles at under the current leader; a failing leader loses even loyalists. */
export function loyaltyTarget(game: GameState, p: Politician, holdsOffice: boolean, approval = 55): number {
  const party = must(game.parties, p.partyId);
  const leader = game.politicians[party.leaderId];
  const leaderFaction = party.factions.find((f) => f.id === leader?.factionId);
  const own = party.factions.find((f) => f.id === p.factionId);
  const distance = own && leaderFaction ? ideologyDistance(own.ideology, leaderFaction.ideology) : 0;
  if (p.id === party.leaderId) return 100;
  return clamp(55 + (leader && leader.factionId === p.factionId ? 20 : 0) - 30 * distance + (holdsOffice ? 10 : 0) -
    0.3 * (p.ambition - 55) - (party.whipRegime === "strict" ? 5 : 0) - 0.6 * Math.max(0, 55 - approval), 0, 100);
}

function influenceTarget(p: Politician, r: Role | undefined): number {
  return clamp(0.35 * p.experience + 0.25 * (p.competence + p.charisma) / 2 + (r ? ROLE_WEIGHT[r.kind] : 0), 0, 100);
}

/** Opening careers: influence and loyalty at their targets for the roles held at the start. */
export function initialiseCareers(game: GameState): void {
  const roles = roleMap(game);
  for (const id of sortedKeys(game.politicians)) {
    const p = must(game.politicians, id);
    const r = roles.get(id)?.[0];
    p.influence = round(influenceTarget(p, r), 1);
    p.loyalty = round(loyaltyTarget(game, p, r !== undefined && r.kind !== "legislator"), 1);
  }
}

/** Experience, influence, popularity, loyalty and performance for every active politician. */
export function updateCareers(c: CareerContext, approval: Readonly<Record<PartyId, number>> = {}): void {
  const roles = roleMap(c.next);
  const k = I.traitAdjustment;
  for (const id of sortedKeys(c.next.politicians)) {
    const p = must(c.next.politicians, id);
    if (!isActive(p)) continue;
    const r = roles.get(id)?.[0];
    p.experience = clamp(p.experience + 0.2 + (r ? ROLE_EXPERIENCE[r.kind] : 0), 0, 100);
    p.performance = clamp(I.performanceMemory * p.performance + (1 - I.performanceMemory) * roleScore(c, p, r), 0, 100);
    p.influence = clamp(p.influence + k * (influenceTarget(p, r) - p.influence), 0, 100);
    p.popularity = clamp(p.popularity + k * (25 + 0.5 * p.charisma + (r ? VISIBILITY[r.kind] : 0.1) * (p.performance - 50) * 0.5 - p.popularity), 0, 100);
    p.loyalty = clamp(p.loyalty + k * (loyaltyTarget(c.next, p, r !== undefined && r.kind !== "legislator", approval[p.partyId]) - p.loyalty), 0, 100);
  }
  c.next.politicians = { ...c.next.politicians };
}

// --- Leaving politics ------------------------------------------------------------

export function nextIndex(game: GameState, party: Party): number {
  let max = -1;
  for (const id of Object.keys(game.politicians)) {
    if (!id.startsWith(`${party.id}-`)) continue;
    const n = Number(id.slice(party.id.length + 1));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

/**
 * Keep every party able to staff the cabinet it could form. In each legislature where it holds seats, a party's
 * minister pool (coalition/agreement.ts `ministerPool`: active politicians at that level and place, party officials
 * excluded) is topped up with newcomers to
 *   min(seats, number of portfolios at that level)
 * Pools start one or two above the portfolio count, and party officials (drawn from them), breakaways and one-for-one
 * successors can leave a bench short for good; a party without a minister for every post cannot govern alone however
 * many seats it wins, and talks end in snap election after snap election. Federal newcomers come from the party's
 * states in turn. Returns the newcomers.
 */
export function topUpBenches(game: GameState, party: Party, turn: number): Politician[] {
  const recruits: Politician[] = [];
  let index = nextIndex(game, party);
  const states = statesOf(game).map((s) => s.id).filter((s) => contestsState(party, s));
  for (const j of jurisdictionIds(game)) {
    const seats = legislatureOf(game, j).seats[party.id] ?? 0;
    if (seats === 0) continue;
    const level = j === FEDERAL ? "federal" : "state";
    const short = Math.min(seats, portfoliosFor(level).length) - ministerPool(game, party.id, j).length;
    for (let i = 0; i < short; i++) {
      const home = j === FEDERAL ? (states[(index + i) % Math.max(1, states.length)] ?? party.homeStateId ?? statesOf(game)[0]!.id) : j;
      recruits.push(recruitPolitician(game.seed, party, index + i, level, home, turn));
    }
    index += Math.max(0, short);
  }
  // A new record (not a mutation), so memoised minister pools are recomputed.
  if (recruits.length) game.politicians = { ...game.politicians, ...Object.fromEntries(recruits.map((p) => [p.id, p])) };
  return recruits;
}

/** A politician leaves politics; a newcomer joins the same pool and their offices are refilled. */
export function retire(ctx: TurnContext, p: Politician, reason: string): Politician {
  const party = must(ctx.next.parties, p.partyId);
  p.retiredTurn = ctx.turn;
  const successor = recruitPolitician(ctx.next.seed, party, nextIndex(ctx.next, party), p.level, p.homeStateId, ctx.turn);
  // A new record (not a mutation), so memoised minister pools are recomputed.
  ctx.next.politicians = { ...ctx.next.politicians, [successor.id]: successor };
  vacateOffices(ctx.next, p.id);
  ctx.events.push({ kind: "politicianRetired", turn: ctx.turn, partyId: party.id, politicianId: p.id, successorId: successor.id, reason });
  return successor;
}
