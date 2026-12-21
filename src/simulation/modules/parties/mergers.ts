/**
 * Mergers: two parties become one. Rare by design: an NPC party only proposes when it is small, to a close party on
 * fair terms with it that would agree, with a low chance a quarter and a cooldown after any split or merger.
 *
 * A party proposes (`proposeMerger`, quarter t); the other answers in t + 1 or t + 2 (`answerMerger`), or the offer
 * lapses. Every party decides with `assessMerger`, NPCs answering through the same action a player uses.
 *
 * The rule (`mergerProblem`): the two lines are at most `maxDistance` apart; if both sit in the federal parliament,
 * they are on the same side of its government (both in it, both supporting it from outside, or both out); neither
 * is holding a leadership contest; no other offer involves them. An accepted merger completes at the end of the
 * first quarter with no coalition talks in a legislature where either sits (talks are built on the parties of the
 * election just held), waiting at most `maxWait` quarters; the rule is checked again then. Where only one
 * of them sits, the merged party takes its place in or out of government, so a government can gain seats (its
 * majority is reassessed).
 *
 * The decision of party d about a merger with o (0..1 terms, closeness = 1 − distance / maxDistance):
 *   score = closenessWeight × closeness + relationWeight × relations_d→o / 100
 *         + weaknessWeight × max(0, (smallShare − strength_d) / smallShare)             (what d gains in strength)
 *         + [d absorbs o] (absorberBonus − (1 − closeness) × share_o / (share_d + share_o))  (o's voters, less dilution)
 *   strength_d = max(national vote share, half its share in its home state)
 *   d accepts when score ≥ acceptAt. A party that would be absorbed gives up its name and leader, so only a weak or
 *   very close one says yes; an absorber takes in a small, close party readily.
 *
 * Who absorbs whom (`absorberOf`): a national party absorbs a regional one; otherwise the one with the larger
 * national vote share (ties by id). The absorber keeps its name, id, leader, manifesto and offices. The absorbed
 * party's politicians, factions, branches, money, seats and vote join it, weighted by national vote share where they
 * must be combined (ideology, credibility, faction strengths, relations); its id lives on in `formerParties`.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { ideologyDistance } from "../../core/ideology.js";
import { FEDERAL, type GameState, type Government, type Ideology, type MergerOffer, type PartyBranch, type PartyId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, legislatureOf, nationalSupport } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { fillVacancies, resolveConflicts } from "../politicians/careers.js";
import { organizationTarget } from "./branches.js";
import { normaliseStrengths } from "./factions.js";
import { formationUnderway, reclassifyGovernments, recentPartyChange, sideIn, sortedRecord } from "./system.js";

const M = PARAMS.mergers;

const PENDING_BILL = new Set(["draft", "introduced", "debate", "amendments", "vote"]);

/** How strong a party feels: its national vote share, or half its home-state share for a regional party. */
export function partyStrength(game: GameState, partyId: PartyId): number {
  const party = must(game.parties, partyId);
  const national = nationalSupport(game)[partyId] ?? 0;
  const home = party.homeStateId ? game.states[party.homeStateId]?.support[partyId] ?? 0 : 0;
  return Math.max(national, home / 2);
}

/** The party that would absorb the other. */
export function absorberOf(game: GameState, a: PartyId, b: PartyId): PartyId {
  const pa = must(game.parties, a), pb = must(game.parties, b);
  if (pa.scope !== pb.scope) return pa.scope === "national" ? a : b;
  const share = nationalSupport(game);
  const sa = share[a] ?? 0, sb = share[b] ?? 0;
  if (sa !== sb) return sa > sb ? a : b;
  return a < b ? a : b;
}

/** Party d's view of merging with o: the score, its parts, and whether d would agree. */
export function assessMerger(game: GameState, deciderId: PartyId, otherId: PartyId): {
  accepts: boolean; score: number; closeness: number; relation: number; weakness: number; absorbs: boolean;
} {
  const d = must(game.parties, deciderId), o = must(game.parties, otherId);
  const distance = ideologyDistance(d.ideology, o.ideology);
  const closeness = Math.max(0, 1 - distance / M.maxDistance);
  const relation = clamp((d.relations[otherId] ?? 0) / 100, -1, 1);
  const weakness = Math.max(0, (M.smallShare - partyStrength(game, deciderId)) / M.smallShare);
  const absorbs = absorberOf(game, deciderId, otherId) === deciderId;
  const share = nationalSupport(game);
  const sd = share[deciderId] ?? 0, so = share[otherId] ?? 0;
  const dilution = (1 - closeness) * (sd + so > 0 ? so / (sd + so) : 0.5);
  const score = M.closenessWeight * closeness + M.relationWeight * relation + M.weaknessWeight * weakness + (absorbs ? M.absorberBonus - dilution : 0);
  return { accepts: distance <= M.maxDistance && score >= M.acceptAt, score, closeness, relation, weakness, absorbs };
}

/** The rule for a merger between two parties, whoever proposes it. `offerId` is the offer being answered, if any. */
export function mergerProblem(game: GameState, fromId: PartyId, toId: PartyId, offerId: string | null = null): string | null {
  const from = game.parties[fromId], to = game.parties[toId];
  if (!from || !to) return "no such party";
  if (fromId === toId) return "a party cannot merge with itself";
  if (ideologyDistance(from.ideology, to.ideology) > M.maxDistance) return `${from.shortName} and ${to.shortName} stand too far apart to merge`;
  const seats = legislatureOf(game, FEDERAL).seats;
  const bothSit = (seats[fromId] ?? 0) > 0 && (seats[toId] ?? 0) > 0;
  if (bothSit && sideIn(game, fromId, FEDERAL) !== sideIn(game, toId, FEDERAL)) return "parties on opposite sides of the federal government cannot merge";
  if (from.contest || to.contest) return "not while a leadership contest is under way";
  if (game.mergerOffers.some((m) => m.id !== offerId && [m.fromId, m.toId].some((p) => p === fromId || p === toId))) return "a merger offer involving one of these parties is already waiting";
  return null;
}

export function findMergerOffer(game: GameState, offerId: string): MergerOffer | undefined {
  return game.mergerOffers.find((m) => m.id === offerId);
}

/** The rule for answering an offer. */
export function answerMergerProblem(game: GameState, partyId: PartyId, offerId: string, accept: boolean): string | null {
  const offer = findMergerOffer(game, offerId);
  if (!offer || offer.agreedTurn !== null) return "no such merger offer is waiting";
  if (offer.toId !== partyId) return "only the party the offer was made to can answer it";
  return accept ? mergerProblem(game, offer.fromId, offer.toId, offer.id) : null;
}

/** NPC choice (not a rule): a small party seeks a close partner when the cooldown has passed. Returns the target, if any. */
export function mergerTarget(game: GameState, partyId: PartyId): PartyId | null {
  if (recentPartyChange(game, game.turn + 1, M.cooldown)) return null;
  const me = must(game.parties, partyId);
  if (partyStrength(game, partyId) >= M.smallShare) return null;
  const candidates = sortedKeys(game.parties)
    .filter((o) => o !== partyId)
    .filter((o) => ideologyDistance(me.ideology, must(game.parties, o).ideology) <= M.npcMaxDistance && (me.relations[o] ?? 0) >= M.npcMinRelation)
    .filter((o) => !mergerProblem(game, partyId, o) && assessMerger(game, partyId, o).accepts && assessMerger(game, o, partyId).accepts)
    .sort((a, b) => assessMerger(game, partyId, b).score - assessMerger(game, partyId, a).score || (a < b ? -1 : 1));
  return candidates[0] ?? null;
}

const weighted = (a: number, b: number, wa: number) => wa * a + (1 - wa) * b;
const blend = (a: Ideology, b: Ideology, wa: number): Ideology => ({ economic: weighted(a.economic, b.economic, wa), social: weighted(a.social, b.social, wa) });

/** Replace one party id with another in a list, keeping the first occurrence. */
const remap = (ids: readonly PartyId[], from: PartyId, to: PartyId) => [...new Set(ids.map((p) => (p === from ? to : p)))];

/**
 * The merged party takes over both parties' places in a government. In the federal parliament both are on the same
 * side (`mergerProblem`); in a state they may not be, and the merged party then governs where either governed: it
 * steps into the absorbed party's place in a government, and a government the absorber sits in gains the absorbed
 * party's seats (`reclassifyGovernments` reassesses its majority).
 */
function mergeGovernment(gov: Government, a: PartyId, b: PartyId): void {
  if (gov.partyIds.includes(b)) {
    if (gov.leadPartyId === b) gov.leadPartyId = a;
    gov.partyIds = remap(gov.partyIds, b, a);
    gov.cabinet = gov.cabinet.map((c) => (c.partyId === b ? { ...c, partyId: a } : c));
  }
  gov.supportPartyIds = remap(gov.supportPartyIds, b, a).filter((p) => !gov.partyIds.includes(p));
  const satisfaction = { ...gov.partnerSatisfaction };
  const bSat = satisfaction[b];
  delete satisfaction[b];
  if (satisfaction[a] === undefined && bSat !== undefined) satisfaction[a] = bSat;
  if (gov.leadPartyId === a) delete satisfaction[a];
  gov.partnerSatisfaction = sortedRecord(satisfaction);
  gov.demands = gov.demands.filter((d) => d.partyId !== b && d.partyId !== gov.leadPartyId);
  const ag = gov.agreement;
  const governing = remap(ag.governingPartyIds, b, a);
  const { [b]: bSeats, ...seats } = ag.seats;
  const { [b]: bConcession, ...concessions } = ag.supportConcessions;
  const support = remap(ag.supportPartyIds, b, a).filter((p) => !governing.includes(p));
  if (bConcession && support.includes(a) && !concessions[a]) concessions[a] = bConcession;
  gov.agreement = {
    ...ag,
    formateurId: ag.formateurId === b ? a : ag.formateurId,
    headPartyId: ag.headPartyId === b ? a : ag.headPartyId,
    governingPartyIds: governing,
    supportPartyIds: support,
    portfolios: Object.fromEntries(sortedKeys(ag.portfolios).map((k) => [k, ag.portfolios[k] === b ? a : must(ag.portfolios, k)])),
    supportConcessions: Object.fromEntries(sortedKeys(concessions).filter((p) => support.includes(p)).map((p) => [p, must(concessions, p)])),
    seats: bSeats === undefined ? seats : sortedRecord({ ...seats, [a]: (seats[a] ?? 0) + bSeats }),
  };
}

/** Carry out a merger in `ctx.next`: `absorbedId` joins `absorberId` and ceases to exist. */
export function mergeParties(ctx: TurnContext, absorberId: PartyId, absorbedId: PartyId): void {
  const game = ctx.next;
  const A = must(game.parties, absorberId), B = must(game.parties, absorbedId);
  const share = nationalSupport(game);
  const sa = share[absorberId] ?? 0, sb = share[absorbedId] ?? 0;
  const wa = sa + sb > 0 ? sa / (sa + sb) : 0.5;

  // Factions join the absorber's. Ids are unique by construction (scenario ids carry the party's prefix, founded
  // parties use `<party>-founders` / `<party>-core`); should one ever clash, the newcomer takes the absorbed party's
  // id as a prefix so one party never holds two factions with one id.
  const used = new Set(A.factions.map((f) => f.id));
  const rename = new Map(B.factions.map((f) => [f.id, used.has(f.id) ? `${absorbedId}-${f.id}` : f.id]));
  // Politicians (retired ones too, so every record names a party and faction that exist).
  game.politicians = Object.fromEntries(sortedKeys(game.politicians).map((id) => {
    const p = must(game.politicians, id);
    return [id, p.partyId === absorbedId ? { ...p, partyId: absorberId, factionId: rename.get(p.factionId) ?? p.factionId } : p];
  }));
  A.factions = [
    ...A.factions.map((f) => ({ ...f, strength: f.strength * wa })),
    ...B.factions.map((f) => ({ ...f, id: must(Object.fromEntries(rename), f.id), strength: f.strength * (1 - wa) })),
  ];
  normaliseStrengths(A);
  // Slates already chosen make room for the newcomers (their own slate's shares where they had one, else their
  // strength), so an election before the next selection does not pull the absorbed factions towards nothing.
  for (const j of sortedKeys(A.slates)) {
    const slate = must(A.slates, j);
    const theirs = B.slates[j]?.factionShares ?? Object.fromEntries(B.factions.map((f) => [f.id, f.strength]));
    const shares: Record<string, number> = {};
    for (const id of sortedKeys(slate.factionShares)) shares[id] = must(slate.factionShares, id) * wa;
    for (const id of sortedKeys(theirs)) shares[rename.get(id) ?? id] = must(theirs, id) * (1 - wa);
    A.slates[j] = { ...slate, factionShares: shares };
  }

  // Organisation: branches and money combine; the absorber's offices stand, the absorbed party's state leaders
  // keep the states where the absorber had nobody.
  const branches: Record<string, PartyBranch> = {};
  for (const st of [...new Set([...sortedKeys(A.branches), ...sortedKeys(B.branches)])].sort()) {
    const x = A.branches[st], y = B.branches[st];
    if (!x || !y) {
      branches[st] = { ...(x ?? y)! };
      continue;
    }
    const members = x.members + y.members;
    const wm = members > 0 ? x.members / members : 0.5;
    const merged: PartyBranch = { members, memberSatisfaction: weighted(x.memberSatisfaction, y.memberSatisfaction, wm), cash: x.cash + y.cash, organization: 0, priorities: [...x.priorities] };
    merged.organization = Math.max(x.organization, y.organization, organizationTarget(game, merged, st));
    branches[st] = merged;
  }
  A.branches = branches;
  for (const st of sortedKeys(B.stateLeaderIds)) if (!A.stateLeaderIds[st]) A.stateLeaderIds = { ...A.stateLeaderIds, [st]: must(B.stateLeaderIds, st) };
  A.cash += B.cash;
  A.initiatives = [...A.initiatives, ...B.initiatives];
  A.credibility = clamp(weighted(A.credibility, B.credibility, wa) + M.credibilityGain, 0, 100);
  A.discipline = weighted(A.discipline, B.discipline, wa);
  A.ideology = blend(A.ideology, B.ideology, wa);
  A.perceived = blend(A.perceived, B.perceived, wa);
  A.manifesto = { ...A.manifesto, fiscalStance: weighted(A.manifesto.fiscalStance, B.manifesto.fiscalStance, wa) };

  // Relations: others see the merged party as a blend of how they saw the two.
  const relations: Record<PartyId, number> = {};
  for (const o of sortedKeys(game.parties)) {
    if (o === absorberId || o === absorbedId) continue;
    const other = must(game.parties, o);
    const view = weighted(other.relations[absorberId] ?? 0, other.relations[absorbedId] ?? 0, wa);
    const { [absorbedId]: _gone, ...rest } = other.relations;
    other.relations = { ...rest, [absorberId]: view };
    relations[o] = weighted(A.relations[o] ?? 0, B.relations[o] ?? 0, wa);
  }
  A.relations = relations;

  // Votes and seats.
  for (const id of sortedKeys(game.states)) {
    const state = must(game.states, id);
    const fold = (rec: Record<PartyId, number>) => {
      const { [absorbedId]: b = 0, ...rest } = rec;
      return sortedRecord({ ...rest, [absorberId]: (rest[absorberId] ?? 0) + b });
    };
    const sA = state.support[absorberId] ?? 0, sB = state.support[absorbedId] ?? 0;
    const leanA = state.federalLean[absorberId] ?? 0, leanB = state.federalLean[absorbedId] ?? 0;
    const hadEither = absorberId in state.support || absorbedId in state.support;
    if (hadEither) {
      state.support = fold(state.support);
      state.baselineSupport = fold(state.baselineSupport);
      state.structuralSupport = fold(state.structuralSupport);
      state.policyAnchor = fold(state.policyAnchor);
    }
    const { [absorbedId]: _lean, ...lean } = state.federalLean;
    state.federalLean = absorberId in state.federalLean || absorbedId in state.federalLean
      ? sortedRecord({ ...lean, [absorberId]: sA + sB > 0 ? (sA * leanA + sB * leanB) / (sA + sB) : leanA })
      : lean;
  }
  for (const j of jurisdictionIds(game)) {
    const leg = legislatureOf(game, j);
    const { [absorbedId]: b = 0, ...rest } = leg.seats;
    leg.seats = sortedRecord({ ...rest, [absorberId]: (rest[absorberId] ?? 0) + b });
    const gov = governmentOf(game, j);
    if (gov && (gov.partyIds.includes(absorbedId) || gov.supportPartyIds.includes(absorbedId))) mergeGovernment(gov, absorberId, absorbedId);
  }
  reclassifyGovernments(game);

  // Business under way passes to the merged party; decided business keeps its record.
  for (const bill of Object.values(game.bills)) {
    if (!PENDING_BILL.has(bill.status)) continue;
    if (bill.sponsorPartyId === absorbedId) bill.sponsorPartyId = absorberId;
    bill.amendments = bill.amendments.map((x) => (x.partyId === absorbedId ? { ...x, partyId: absorberId } : x));
  }
  for (const motion of Object.values(game.motions)) if (motion.status === "tabled" && motion.partyId === absorbedId) motion.partyId = absorberId;
  for (const c of game.crises) {
    if (c.status === "resolved") continue;
    if (c.subjectPartyId === absorbedId) c.subjectPartyId = absorberId;
    c.responses = c.responses.map((r) => (r.partyId === absorbedId ? { ...r, partyId: absorberId } : r));
    c.opposition = c.opposition.map((r) => (r.partyId === absorbedId ? { ...r, partyId: absorberId } : r));
  }
  for (const p of game.programmes) if (p.endedTurn === null && p.partyId === absorbedId) p.partyId = absorberId;
  for (const id of sortedKeys(game.interests)) {
    const record = must(game.interests, id);
    const { [absorbedId]: _gone, ...rest } = record.standing;
    record.standing = rest;
  }

  game.mergerOffers = game.mergerOffers.filter((m) => m.fromId !== absorbedId && m.toId !== absorbedId);
  const { [absorbedId]: _absorbed, ...parties } = game.parties;
  game.parties = parties;
  game.formerParties = { ...game.formerParties, [absorbedId]: { id: absorbedId, name: B.name, shortName: B.shortName, endedTurn: ctx.turn, mergedInto: absorberId } };
  if (game.playerPartyId === absorbedId) game.playerPartyId = absorberId;
  fillVacancies(game, A);
  resolveConflicts(game);
  ctx.events.push({ kind: "partiesMerged", turn: ctx.turn, partyId: absorberId, absorbedId, absorbedName: B.name, absorbedShortName: B.shortName });
}

/** End-of-quarter phase: answers to waiting offers, agreed mergers completing, lapsed offers, then new offers. */
export function processMergers(ctx: TurnContext): void {
  const game = ctx.next;
  const answer = (offer: MergerOffer, outcome: "accepted" | "refused" | "lapsed" | "fellThrough", reason = "") =>
    ctx.events.push({ kind: "mergerAnswered", turn: ctx.turn, partyId: offer.toId, fromId: offer.fromId, offerId: offer.id, outcome, reason });
  const drop = (offer: MergerOffer) => { game.mergerOffers = game.mergerOffers.filter((m) => m.id !== offer.id); };
  for (const a of ctx.accepted) {
    if (a.type !== "answerMerger") continue;
    const offer = findMergerOffer(game, a.offerId);
    if (!offer || offer.agreedTurn !== null) continue;
    if (!a.accept) { drop(offer); answer(offer, "refused"); continue; }
    const problem = mergerProblem(game, offer.fromId, offer.toId, offer.id);
    if (problem) { drop(offer); answer(offer, "fellThrough", problem); continue; }
    game.mergerOffers = game.mergerOffers.map((m) => (m.id === offer.id ? { ...m, agreedTurn: ctx.turn } : m));
    answer(offer, "accepted", formationUnderway(game, [offer.fromId, offer.toId]) ? "it takes effect once coalition talks involving them end" : "");
  }
  // Agreed mergers complete once no talks involve the parties; the rule is checked again first.
  for (const offer of game.mergerOffers.filter((m) => m.agreedTurn !== null)) {
    if (!game.parties[offer.fromId] || !game.parties[offer.toId]) { drop(offer); continue; }
    const problem = mergerProblem(game, offer.fromId, offer.toId, offer.id);
    const waiting = formationUnderway(game, [offer.fromId, offer.toId]);
    if (problem || (waiting && ctx.turn - offer.agreedTurn! >= M.maxWait)) {
      drop(offer);
      answer(offer, "fellThrough", problem ?? "coalition talks went on too long");
    } else if (!waiting) {
      drop(offer);
      const absorber = absorberOf(game, offer.fromId, offer.toId);
      mergeParties(ctx, absorber, absorber === offer.fromId ? offer.toId : offer.fromId);
    }
  }
  for (const offer of game.mergerOffers.filter((m) => m.agreedTurn === null && m.expiresTurn < ctx.turn)) answer(offer, "lapsed");
  game.mergerOffers = game.mergerOffers.filter((m) => m.agreedTurn !== null || m.expiresTurn >= ctx.turn);
  // New offers, by proposer id: two parties proposing to one target in a quarter resolve the same way whatever the
  // order the actions arrived in (the first by id stands; the other is blocked by "another offer involves them").
  const proposals = ctx.accepted.flatMap((a) => (a.type === "proposeMerger" ? [a] : [])).sort((x, y) => (x.partyId < y.partyId ? -1 : x.partyId > y.partyId ? 1 : 0));
  for (const a of proposals) {
    if (mergerProblem(game, a.partyId, a.targetId)) continue;
    const offer: MergerOffer = { id: `merger-${ctx.turn}-${a.partyId}`, fromId: a.partyId, toId: a.targetId, turn: ctx.turn, expiresTurn: ctx.turn + M.answerQuarters, agreedTurn: null };
    game.mergerOffers = [...game.mergerOffers, offer];
    ctx.events.push({ kind: "mergerProposed", turn: ctx.turn, partyId: a.partyId, targetId: a.targetId, offerId: offer.id });
  }
}
