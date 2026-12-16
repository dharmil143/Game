/**
 * Leadership: approval, challenges, contests, resignation and succession.
 * Same rules for every party, the player's included.
 *
 * A contest opens in quarter t (a challenge, a resignation, a retirement) and
 * is decided in t + 1, so every party can respond (endorse, negotiate). The
 * electorate is the party's factions, weighted by influence. Faction f splits
 * its weight over the candidates by softmax(appeal / temperature):
 *   appeal(f, c) = −2 distance(f, c's faction) + 0.4 [c in f] + 0.01 (popularity − 50)
 *                  + 0.008 (influence − 50) + 0.005 (competence + charisma − 110)
 *                  + incumbency × (leaderSupport_f − 50)/50 [c leads now] + endorsement [endorsed]
 *                  − 0.03 max(0, age − 60)
 * Contenders are under maxLeaderAge; a leader retires at leaderRetirementAge.
 * With three or more candidates and nobody above half, the top two go to a run-off.
 *
 * Emergent challenge: with leadership approval below challengeApproval, no
 * contest in the last contestCooldown quarters, and a contender whose
 * head-to-head backing reaches challengeBacking and who is ambitious (≥ 55)
 * and disloyal (< 55), or, when approval is below 30, anyone the majority
 * would back: the strongest such contender challenges.
 *
 * Consequences: every contest costs credibility; a change of leader costs
 * more, moves support by leaderPopularityEffect × Δpopularity / 50, and
 * factions on the losing side lose satisfaction (losingSide × their share
 * against). A defeated challenger loses loyalty and influence.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import type { GameState, Party, PartyId, Politician, PoliticianId } from "../../model/types.js";
import { contestsState, governmentOf, jurisdictionIds, partiesOf, statesOf } from "../../selectors.js";
import { addSupport, type TurnContext } from "../../turn/context.js";
import { ideologyDistance } from "../coalition/formCoalition.js";
import { headIdFor } from "../coalition/agreement.js";
import { eligibleFor, isActive, vacateOffices, setStateLeader, currentAge, retire } from "../politicians/careers.js";
import { factionInfluence, leaderSupport, leadershipApproval } from "./factions.js";

const I = PARAMS.internal;

/** Who could lead the party, strongest first (not those about to retire). */
export function contenders(game: GameState, party: Party): Politician[] {
  return eligibleFor(game, party, "leader").filter((p) => currentAge(game, p) < I.maxLeaderAge).sort((a, b) => b.influence + b.popularity - (a.influence + a.popularity) || (a.id < b.id ? -1 : 1));
}

function appeal(game: GameState, party: Party, factionId: string, c: Politician, endorsedId: PoliticianId | null): number {
  const f = must(Object.fromEntries(party.factions.map((x) => [x.id, x])), factionId);
  const own = party.factions.find((x) => x.id === c.factionId);
  return -2 * (own ? ideologyDistance(f.ideology, own.ideology) : 0) + (c.factionId === f.id ? 0.4 : 0) +
    0.01 * (c.popularity - 50) + 0.008 * (c.influence - 50) + 0.005 * (c.competence + c.charisma - 110) +
    (c.id === party.leaderId ? I.incumbency * (leaderSupport(game, party, f) - 50) / 50 : 0) +
    (c.id === endorsedId ? I.endorsement : 0) - 0.03 * Math.max(0, currentAge(game, c) - 60);
}

/** How one faction's votes split over the candidates. */
export function factionSplit(game: GameState, party: Party, factionId: string, candidateIds: readonly PoliticianId[], endorsedId: PoliticianId | null): Record<PoliticianId, number> {
  const scores = candidateIds.map((c) => appeal(game, party, factionId, must(game.politicians, c), endorsedId) / I.contestTemperature);
  const top = Math.max(...scores);
  const exp = scores.map((s) => Math.exp(s - top));
  const total = exp.reduce((a, b) => a + b, 0);
  return Object.fromEntries(candidateIds.map((c, i) => [c, (exp[i] ?? 0) / total]));
}

/** Influence-weighted share of the party each candidate would win. */
export function contestShares(game: GameState, party: Party, candidateIds: readonly PoliticianId[], endorsedId: PoliticianId | null): Record<PoliticianId, number> {
  const influence = factionInfluence(game, party);
  const out: Record<PoliticianId, number> = Object.fromEntries(candidateIds.map((c) => [c, 0]));
  for (const f of party.factions) {
    const split = factionSplit(game, party, f.id, candidateIds, endorsedId);
    for (const c of candidateIds) out[c] = (out[c] ?? 0) + (influence[f.id] ?? 0) * (split[c] ?? 0);
  }
  return out;
}

/** The winner and final shares, with a run-off between the top two when nobody has half. */
export function decideContest(game: GameState, party: Party, candidateIds: readonly PoliticianId[], endorsedId: PoliticianId | null) {
  let shares = contestShares(game, party, candidateIds, endorsedId);
  const order = (s: Record<string, number>) => sortedKeys(s).sort((a, b) => (s[b] ?? 0) - (s[a] ?? 0) || (a < b ? -1 : 1));
  let ranked = order(shares);
  if (ranked.length > 2 && (shares[ranked[0]!] ?? 0) < 0.5) {
    shares = contestShares(game, party, ranked.slice(0, 2), endorsedId);
    ranked = order(shares);
  }
  return { winnerId: ranked[0] ?? party.leaderId, shares };
}

/** Head-to-head share a contender would win against the leader. */
export function backing(game: GameState, party: Party, candidateId: PoliticianId): number {
  return contestShares(game, party, [party.leaderId, candidateId], null)[candidateId] ?? 0;
}

/** Quarters since the party last chose or changed its leader (Infinity if never). */
export function sinceLeadershipChange(game: GameState, partyId: PartyId): number {
  for (let i = game.history.length - 1; i >= 0; i--) {
    const r = game.history[i]!;
    if (r.events.some((e) => (e.kind === "leadershipElection" || e.kind === "leaderChanged") && e.partyId === partyId)) return game.turn - r.turn;
  }
  return Infinity;
}

export function challengeLeaderProblem(game: GameState, partyId: PartyId, candidateId: PoliticianId): string | null {
  const party = must(game.parties, partyId);
  if (party.contest) return "a leadership contest is already under way";
  if (sinceLeadershipChange(game, partyId) < I.contestCooldown) return `the leadership was settled less than ${I.contestCooldown} quarters ago`;
  if (!contenders(game, party).some((p) => p.id === candidateId)) return "this politician cannot stand for the leadership";
  const b = backing(game, party, candidateId);
  if (b < I.challengeBacking) return `the challenger could count on only ${Math.round(b * 100)}% of the party (needs ${Math.round(I.challengeBacking * 100)}%)`;
  return null;
}

export function endorseProblem(game: GameState, partyId: PartyId, candidateId: PoliticianId): string | null {
  const contest = must(game.parties, partyId).contest;
  if (!contest) return "there is no leadership contest";
  if (!contest.candidateIds.includes(candidateId)) return "not a candidate in the contest";
  return null;
}

export function resignProblem(game: GameState, partyId: PartyId): string | null {
  const party = must(game.parties, partyId);
  if (party.contest) return "a leadership contest is already under way";
  if (!game.politicians[party.deputyLeaderId]) return "there is no deputy to lead in the interim";
  return null;
}

/**
 * Make a politician leader: they give up other offices (a state leader gives
 * up the state; a regional leader also leads the home state), and become head
 * of any government in which their party provides the head.
 */
export function installLeader(ctx: TurnContext, party: Party, politicianId: PoliticianId, outgoingId: PoliticianId | null = null): void {
  const game = ctx.next;
  const p = must(game.politicians, politicianId);
  // A national leader moves to federal politics first, so the state posts they leave are refilled from others.
  if (party.scope === "national") p.level = "federal";
  game.politicians = { ...game.politicians };
  vacateOffices(game, politicianId, party.scope === "regional" ? ["stateLeader"] : []);
  if (party.deputyLeaderId === politicianId) party.deputyLeaderId = outgoingId === party.leaderId ? "" : party.leaderId;
  party.leaderId = politicianId;
  if (party.scope === "regional" && party.homeStateId) setStateLeader(game, party, party.homeStateId, politicianId);
  for (const j of jurisdictionIds(game)) {
    const gov = governmentOf(game, j);
    if (gov?.agreement.headPartyId !== party.id || headIdFor(game, party.id, j) !== politicianId) continue;
    const head = gov.cabinet[0];
    gov.cabinet = gov.cabinet.filter((c, i) => i === 0 || c.politicianId !== politicianId);
    if (head) head.politicianId = politicianId;
    gov.headId = politicianId;
  }
  if (!game.politicians[party.deputyLeaderId] || party.deputyLeaderId === politicianId ||
      !isActive(must(game.politicians, party.deputyLeaderId)) || !eligibleFor(game, party, "deputy").some((x) => x.id === party.deputyLeaderId)) {
    const deputy = eligibleFor(game, party, "deputy").find((x) => x.id !== outgoingId);
    if (deputy) party.deputyLeaderId = deputy.id;
  }
  ctx.events.push({ kind: "leaderChanged", turn: ctx.turn, partyId: party.id, politicianId });
}

function openContest(ctx: TurnContext, party: Party, reason: string, challengerId: PoliticianId | null, incumbentId: PoliticianId | null, excludeId: PoliticianId | null = null): void {
  const others = contenders(ctx.next, party).filter((p) => p.id !== challengerId && p.id !== excludeId).slice(0, incumbentId ? 0 : 2).map((p) => p.id);
  const candidateIds = [...new Set([...(incumbentId ? [incumbentId] : [party.leaderId]), ...(challengerId ? [challengerId] : []), ...others])].sort();
  party.contest = { openedTurn: ctx.turn, reason, incumbentId, candidateIds, endorsedId: null };
  ctx.events.push({ kind: "leadershipChallenge", turn: ctx.turn, partyId: party.id, challengerId, incumbentId, reason });
}

/** The leader stands down: the deputy leads in the interim and a contest follows. */
export function vacateLeadership(ctx: TurnContext, party: Party, reason: string, retiring = false): void {
  const outgoing = party.leaderId;
  const interim = party.deputyLeaderId;
  ctx.events.push({ kind: "leaderResigned", turn: ctx.turn, partyId: party.id, politicianId: outgoing, interimId: interim, reason });
  installLeader(ctx, party, interim, outgoing);
  // A leader who stands down does not stand again; one who retires leaves politics.
  if (retiring) retire(ctx, must(ctx.next.politicians, outgoing), "retired from politics after leading the party");
  openContest(ctx, party, reason, null, null, outgoing);
}

/** Why the party's members are restless, for the record. */
export function grievanceOf(game: GameState, party: Party): string {
  const federal = game.elections.filter((e) => e.jurisdictionId === "federal");
  const [before, last] = federal.slice(-2);
  if (last && before && game.turn - last.turn <= 4 && (last.seats[party.id] ?? 0) < (before.seats[party.id] ?? 0)) return "an election defeat";
  if (game.crises.some((c) => c.status !== "resolved" && c.subjectPartyId === party.id && c.definitionId.includes("scandal"))) return "a scandal";
  const led = jurisdictionIds(game).map((j) => governmentOf(game, j)).find((g) => g?.leadPartyId === party.id && g.status === "active");
  if (led && (led.jurisdictionId === "federal" ? game.federal.approval : game.states[led.jurisdictionId]?.approval ?? 50) < 40) return "poor government performance";
  if (jurisdictionIds(game).some((j) => { const g = governmentOf(game, j); return g?.status === "active" && g.partyIds.includes(party.id) && g.partyIds.length > 1; }) &&
      party.factions.some((f) => f.satisfaction < 40)) return "coalition compromises";
  const unhappy = [...party.factions].sort((a, b) => a.satisfaction - b.satisfaction)[0];
  return unhappy && unhappy.satisfaction < 45 ? `the ${unhappy.name} have lost faith in the leader` : "ideological disagreement";
}

/** The contender who would challenge now, if any (same rule for every party). */
export function likelyChallenger(game: GameState, party: Party): Politician | null {
  if (party.contest || sinceLeadershipChange(game, party.id) < I.contestCooldown) return null;
  const approval = leadershipApproval(game, party);
  if (approval >= I.challengeApproval) return null;
  return contenders(game, party)
    .filter((p) => {
      const b = backing(game, party, p.id);
      return (p.ambition >= 55 && p.loyalty < 55 && b >= I.challengeBacking) || (approval < 30 && b >= 0.5);
    })
    .sort((a, b) => b.ambition * b.influence * (100 - b.loyalty) - a.ambition * a.influence * (100 - a.loyalty) || (a.id < b.id ? -1 : 1))[0] ?? null;
}

function resolveContest(ctx: TurnContext, party: Party): void {
  const contest = party.contest;
  if (!contest) return;
  const game = ctx.next;
  const standing = contest.candidateIds.filter((id) => game.politicians[id] && isActive(must(game.politicians, id)));
  const candidates = standing.length ? standing : [party.leaderId];
  const { winnerId, shares } = decideContest(game, party, candidates, contest.endorsedId);
  const before = must(game.politicians, party.leaderId);
  // Each faction resents the result in proportion to the share of its vote that went against the winner.
  for (const f of party.factions) {
    const against = 1 - (factionSplit(game, party, f.id, candidates, contest.endorsedId)[winnerId] ?? 0);
    f.satisfaction = clamp(f.satisfaction - I.losingSide * against, 0, 100);
  }
  party.credibility = clamp(party.credibility - I.contestCredibility, 0, 100);
  if (winnerId !== party.leaderId) {
    const winner = must(game.politicians, winnerId);
    installLeader(ctx, party, winnerId);
    party.credibility = clamp(party.credibility - I.changeCredibility, 0, 100);
    const shift = I.leaderPopularityEffect * (winner.popularity - before.popularity) / 50;
    addSupport(ctx, statesOf(game).filter((s) => contestsState(party, s.id)).map((s) => s.id), party.id, shift);
  } else {
    for (const c of candidates) {
      if (c === winnerId) continue;
      const loser = must(game.politicians, c);
      loser.loyalty = clamp(loser.loyalty - I.defeatedChallengerLoyalty, 0, 100);
      loser.influence = clamp(loser.influence - 10, 0, 100);
    }
    game.politicians = { ...game.politicians };
  }
  ctx.events.push({ kind: "leadershipElection", turn: ctx.turn, partyId: party.id, winnerId, incumbentId: contest.incumbentId, shares });
  party.contest = null;
}

/**
 * Leadership phase: decide last quarter's contests, then resignations and
 * challenges submitted this quarter, then retirements of leaders, then
 * emergent challenges.
 */
export function processLeadership(ctx: TurnContext): void {
  const settled = new Set<PartyId>();
  for (const party of partiesOf(ctx.next)) {
    if (!party.contest || party.contest.openedTurn >= ctx.turn) continue;
    resolveContest(ctx, party);
    settled.add(party.id);
  }
  for (const a of ctx.accepted) {
    const party = must(ctx.next.parties, a.partyId);
    if (party.contest || settled.has(party.id)) continue;
    if (a.type === "resignLeader") vacateLeadership(ctx, party, "the leader stood down");
    if (a.type === "challengeLeader") openContest(ctx, party, "a challenge from within the party", a.candidateId, party.leaderId);
  }
  for (const party of partiesOf(ctx.next)) {
    if (party.contest || settled.has(party.id)) continue;
    const leader = must(ctx.next.politicians, party.leaderId);
    if (currentAge(ctx.next, leader) >= I.leaderRetirementAge) {
      vacateLeadership(ctx, party, "the leader retired", true);
      continue;
    }
    const challenger = likelyChallenger(ctx.prev as GameState, must(ctx.prev.parties, party.id));
    if (challenger && ctx.next.politicians[challenger.id] && isActive(must(ctx.next.politicians, challenger.id)) && challenger.id !== party.leaderId) {
      openContest(ctx, party, grievanceOf(ctx.prev as GameState, must(ctx.prev.parties, party.id)), challenger.id, party.leaderId);
    }
  }
}
