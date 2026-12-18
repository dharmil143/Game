/**
 * The party system in words: how close each faction is to walking out, what a breakaway would take, which parties
 * a merger is possible with, offers waiting, and how the parties came and went. Every figure is the engine's
 * (splitRisk, splitShares, mergerProblem, absorberOf); this file only words and orders them.
 *
 * A merger view never shows the other party's own assessment (its private valuation): only public facts (how
 * close the two lines are, relations, size, who would absorb whom) and what the rule allows.
 */
import {
  PARAMS,
  absorberOf,
  breakawayName,
  breakawayProblem,
  getScenario,
  ideologyDistance,
  leavers,
  mergerProblem,
  nationalSupport,
  splitRisk,
  splitShares,
  type Faction,
  type GameState,
  type Party,
  type PartyId,
} from "../simulation/index.js";
import { date, money, partyName, place, short } from "./format.js";
import { readableReason } from "./labels.js";

const S = PARAMS.splits;

export interface WalkoutView {
  /** none: content or unable to leave; restless: a run of unrest under way; danger: could walk out this quarter. */
  level: "none" | "restless" | "danger";
  text: string;
}

/** How close a faction is to walking out, in words (parties/splits.ts splitRisk). */
export function walkoutView(g: GameState, party: Party, f: Faction): WalkoutView {
  const r = splitRisk(g, party, f);
  const blocker = r.leaders ? "it is the leader's own faction" : !r.strongEnough ? "it is too small to go it alone" : !r.farEnough ? "it is too close to the party line to leave" : null;
  if (r.eligible) return { level: "danger", text: `Very unhappy for ${r.unrest} quarters: it could walk out and found a party of its own at the end of any quarter. A concession or a softer whip ends the run.` };
  if (r.unrest > 0) {
    return blocker
      ? { level: "none", text: `Very unhappy for ${r.unrest} ${r.unrest === 1 ? "quarter" : "quarters"}, but ${blocker}.` }
      : { level: "restless", text: `Very unhappy for ${r.unrest} of the ${r.needed} quarters in a row it takes before a faction may walk out.` };
  }
  return { level: "none", text: blocker ? `Will not walk out: ${blocker}.` : f.satisfaction < S.unrestBelow + 15 ? "Unhappy, but not yet in revolt." : "Settled." };
}

export interface BreakawayOption {
  factionId: string;
  faction: string;
  strength: number;
  /** Suggested names (the player may choose others). */
  name: string;
  shortName: string;
  /** Seats the new party would take, by place. */
  seats: Array<{ place: string; seats: number }>;
  politicians: number;
  members: number;
  cash: number;
  /** Expected national vote of the new party. */
  vote: number;
  /** Why it cannot be done now, or null. */
  problem: string | null;
}

/** What leading each faction out would take with it (parties/splits.ts). */
export function breakawayView(g: GameState, partyId: PartyId = g.playerPartyId): { options: BreakawayOption[]; note: string } {
  const party = g.parties[partyId];
  if (!party) return { options: [], note: "" };
  const config = getScenario(g.scenarioId);
  const national = nationalSupport(g)[partyId] ?? 0;
  const options = party.factions.map((f) => {
    const names = breakawayName(g, config, f);
    const shares = splitShares(g, party, f);
    const problem = breakawayProblem(g, partyId, f.id, names.name, names.shortName);
    return {
      factionId: f.id, faction: f.name, strength: f.strength, name: names.name, shortName: names.shortName,
      seats: Object.entries(shares.seats).filter(([, n]) => n > 0).map(([j, n]) => ({ place: place(g, j), seats: n })),
      politicians: leavers(g, party, f).length, members: shares.members, cash: shares.cash,
      vote: national * f.strength * S.voteShare,
      problem: problem ? readableReason(g, problem) : null,
    };
  }).sort((a, b) => b.strength - a.strength);
  return {
    options,
    note: `You leave ${party.name} with the faction and run the new party from then on; ${party.shortName} carries on without you. Politicians holding office (the leader, deputy, ministers, officials and state leaders) stay behind. Takes ${PARAMS.actions.bigMoveCost} action slots and happens at the end of the quarter.`,
  };
}

const closenessWord = (d: number) => (d < 0.2 ? "very close" : d < 0.4 ? "close" : d <= PARAMS.mergers.maxDistance ? "some distance apart" : "too far apart");
const relationWord = (r: number) => (r >= 50 ? "warm" : r >= 20 ? "friendly" : r > -20 ? "cool" : "hostile");

export interface MergerCandidate {
  partyId: PartyId;
  party: string;
  name: string;
  vote: number;
  seats: number;
  closeness: string;
  relations: string;
  /** Who would keep the name, leader and manifesto. */
  absorber: "you" | "them";
  problem: string | null;
}

export interface MergerOfferView {
  offerId: string;
  from: string;
  fromId: PartyId;
  to: string;
  expires: string;
  absorber: string;
  problem: string | null;
}

export interface MergersView {
  candidates: MergerCandidate[];
  /** Offers made to the party, waiting for its answer. */
  incoming: MergerOfferView[];
  /** Offers the party has made, waiting for the other's answer. */
  outgoing: MergerOfferView[];
  /** Mergers agreed and waiting for coalition talks involving the parties to end. */
  agreed: MergerOfferView[];
}

/** Which parties a merger is possible with, and offers waiting (parties/mergers.ts). */
export function mergersView(g: GameState, partyId: PartyId = g.playerPartyId): MergersView {
  const me = g.parties[partyId];
  if (!me) return { candidates: [], incoming: [], outgoing: [], agreed: [] };
  const vote = nationalSupport(g);
  const candidates = Object.keys(g.parties).sort().filter((p) => p !== partyId).map((p) => {
    const other = g.parties[p]!;
    const problem = mergerProblem(g, partyId, p);
    return {
      partyId: p, party: other.shortName, name: other.name, vote: vote[p] ?? 0, seats: g.federal.parliament.seats[p] ?? 0,
      closeness: closenessWord(ideologyDistance(me.ideology, other.ideology)),
      relations: relationWord(me.relations[p] ?? 0),
      absorber: absorberOf(g, partyId, p) === partyId ? "you" as const : "them" as const,
      problem: problem ? readableReason(g, problem) : null,
    };
  }).sort((a, b) => Number(a.problem !== null) - Number(b.problem !== null) || b.vote - a.vote);
  const offerView = (m: GameState["mergerOffers"][number]): MergerOfferView => {
    const problem = mergerProblem(g, m.fromId, m.toId, m.id);
    return {
      offerId: m.id, from: short(g, m.fromId), fromId: m.fromId, to: short(g, m.toId),
      expires: m.expiresTurn <= g.turn + 1 ? "this quarter" : `by ${date(g, m.expiresTurn)}`,
      absorber: short(g, absorberOf(g, m.fromId, m.toId)),
      problem: problem ? readableReason(g, problem) : null,
    };
  };
  return {
    candidates,
    incoming: g.mergerOffers.filter((m) => m.toId === partyId && m.agreedTurn === null).map(offerView),
    outgoing: g.mergerOffers.filter((m) => m.fromId === partyId && m.agreedTurn === null).map(offerView),
    agreed: g.mergerOffers.filter((m) => m.agreedTurn !== null && (m.fromId === partyId || m.toId === partyId)).map(offerView),
  };
}

export interface PartyChange {
  turn: number;
  date: string;
  kind: "split" | "breakaway" | "merger";
  text: string;
  /** Whether the viewer's party was one of those involved. */
  yours: boolean;
}

/** Every split, breakaway and merger so far, oldest first: the party system's family tree. */
export function partyChanges(g: GameState, partyId: PartyId = g.playerPartyId): PartyChange[] {
  const out: PartyChange[] = [];
  for (const r of g.history) {
    for (const e of r.events) {
      if (e.kind === "partySplit") {
        out.push({
          turn: e.turn, date: date(g, e.turn), kind: e.led ? "breakaway" : "split",
          text: `${e.name} (${e.shortName}) ${e.led ? "breaks away from" : "splits from"} ${partyName(g, e.partyId)}, founded by its ${e.factionName}${e.seats ? ` with ${e.seats} federal seat${e.seats === 1 ? "" : "s"}` : ""}`,
          yours: e.partyId === partyId || e.newPartyId === partyId,
        });
      } else if (e.kind === "partiesMerged") {
        out.push({
          turn: e.turn, date: date(g, e.turn), kind: "merger",
          text: `${e.absorbedName} (${e.absorbedShortName}) merges into ${partyName(g, e.partyId)}`,
          yours: e.partyId === partyId || e.absorbedId === partyId,
        });
      }
    }
  }
  return out;
}

/** One line about money for the breakaway panel. */
export const breakawayMoney = (o: BreakawayOption) => `${o.members.toLocaleString("en-US")} members and ${money(o.cash)}`;
