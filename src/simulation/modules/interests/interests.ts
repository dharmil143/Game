/**
 * Organised interests (config/interests.ts): unions, business, farmers, greens,
 * the energy industry and seniors. Each keeps a standing towards every party,
 * −100..100, and acts on it: it funds its friends, endorses one before an
 * election and turns on a government it resents.
 *
 * Standing, each quarter (the `interests` phase, after parliament and the world):
 *   target_ip   = affinity_ip + legacy × Σ_{live acts p sponsored} stake_i(act) × place weight
 *   s'          = s + reversion × (target − s) + events
 *   events      = vote × stake × net yes share of p's MPs × place weight      (each bill or treaty voted on)
 *               + sponsor × stake × place weight                               (the bill's sponsor; the federal lead
 *                                                                               party for a deal signed or sanctions
 *                                                                               imposed, partners half)
 *               + courting (applied with the action: courtEffects)
 * Place weight: 1 for federal business, a state's population share for state business.
 * Acts a party sponsored keep their weight while they stand, so an interest
 * forgives a vote within a few years but not a law it lives under until it
 * is repealed.
 *
 * Factions tied to an interest share its verdict: satisfaction += factionEcho × events_ip.
 *
 * Money (parties/organization.ts, capped with the rest of donations):
 *   w_ip   = max(0, s_ip − donateFloor) / (100 − donateFloor) × (1 + access [p governs anywhere])
 *   gift_ip = funds_i × w_ip / max(1, Σ_q w_iq) × (1 + campaignContributions [election within two quarters])
 * so a small party an interest loves gets more than its vote share would raise.
 *
 * Endorsements (derived): in the endorseWindow quarters before an election the
 * interest backs its best party there if its standing is at least endorseThreshold;
 * the party's log-odds move endorseEffect × the interest's base share in each state a quarter (opinion/update.ts).
 *
 * Pressure: an interest's grievance against the federal government is
 * max(0, −standing of the lead party); it triggers the interest's own crisis
 * (config/events.ts, metric "interestGrievance").
 */
import { INTERESTS, interestDefinition, type InterestDefinition } from "../../config/interests.js";
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import { FEDERAL, VERIDIA, type GameState, type InterestState, type JurisdictionId, type Party, type PartyId, type StateId } from "../../model/types.js";
import { governmentOf, jurisdictionIds, nationalWeight, nextElectionOf, partiesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { ideologyDistance } from "../../core/ideology.js";
import { isLive } from "../policies/effects.js";
import { electionSoon } from "../parties/finance.js";
import { isGoverningAnywhere } from "../parties/organization.js";
import { agreementStake, billStake, interestAffinity, standingOf } from "./stakes.js";

const N = PARAMS.interests;

/** The opening standings: every interest sees every party by ideology alone. */
export function initialInterests(parties: Readonly<Record<PartyId, Party>>): Record<string, InterestState> {
  return Object.fromEntries(INTERESTS.map((def) => [def.id, {
    standing: Object.fromEntries(sortedKeys(parties).map((p) => [p, interestAffinity(def, must(parties, p).ideology)])),
  }]));
}

/** Σ stake × place weight over the live acts a party sponsored, per interest. */
function sponsoredStakes(game: GameState, turn: number): Record<PartyId, Record<string, number>> {
  const out: Record<PartyId, Record<string, number>> = {};
  for (const p of game.policies) {
    if (!isLive(p, turn)) continue;
    const bill = game.bills[p.billId];
    if (!bill || bill.kind === "budget") continue;
    const w = nationalWeight(game, p.jurisdictionId);
    const byInterest = (out[bill.sponsorPartyId] ??= {});
    for (const def of INTERESTS) {
      const s = billStake(game, bill, def);
      if (s !== 0) byInterest[def.id] = (byInterest[def.id] ?? 0) + s * w;
    }
  }
  return out;
}

/** Where an interest's standing towards a party is heading: ideology, plus the acts the party gave it to live under. */
export function standingTarget(game: GameState, def: InterestDefinition, party: Party, legacy = sponsoredStakes(game, game.turn)): number {
  return clamp(interestAffinity(def, party.ideology) + N.legacy * (legacy[party.id]?.[def.id] ?? 0), -100, 100);
}

/** What each interest would give each party this quarter, $, before the donation cap. */
export function interestGifts(game: GameState, standing: (interestId: string, partyId: PartyId) => number = (i, p) => standingOf(game, i, p)): Record<PartyId, Record<string, number>> {
  const parties = partiesOf(game);
  const governing = Object.fromEntries(parties.map((p) => [p.id, isGoverningAnywhere(game, p.id)]));
  const soon = Object.fromEntries(parties.map((p) => [p.id, electionSoon(game, p)]));
  const out: Record<PartyId, Record<string, number>> = Object.fromEntries(parties.map((p) => [p.id, {}]));
  for (const def of INTERESTS) {
    const w = Object.fromEntries(parties.map((p) => [p.id,
      Math.max(0, standing(def.id, p.id) - N.donateFloor) / (100 - N.donateFloor) * (1 + (governing[p.id] ? N.access : 0))]));
    const total = Math.max(1, sum(Object.values(w)));
    for (const p of parties) {
      const share = must(w, p.id) / total;
      if (share > 0) must(out, p.id)[def.id] = def.funds * share * (1 + (soon[p.id] ? PARAMS.internal.campaignContributions : 0));
    }
  }
  return out;
}

/** Interest money a party would attract this quarter, before the cap. */
export function interestDonationsFor(game: GameState, partyId: PartyId): number {
  return sum(Object.values(interestGifts(game)[partyId] ?? {}));
}

function contests(party: Party, j: JurisdictionId): boolean {
  return j === FEDERAL ? party.contestsFederalElections : party.branches[j] !== undefined;
}

/** Whether a jurisdiction's election falls within the endorsement window after `game.turn`. */
export function endorsementOpen(game: GameState, j: JurisdictionId): boolean {
  const ahead = nextElectionOf(game, j) - game.turn;
  return ahead > 0 && ahead <= N.endorseWindow;
}

/** The party an interest would endorse in a jurisdiction now (ignoring the window), or null. */
export function endorsementChoice(game: GameState, def: InterestDefinition, j: JurisdictionId, standing = (p: PartyId) => standingOf(game, def.id, p)): PartyId | null {
  let best: PartyId | null = null;
  let top: number = N.endorseThreshold;
  for (const p of partiesOf(game)) {
    if (!contests(p, j)) continue;
    const s = standing(p.id);
    if (s >= top && (best === null || s > top)) { best = p.id; top = s; }
  }
  return best;
}

/** Endorsements in force in a jurisdiction: interest → party (only in the window before its election). */
export function endorsementsIn(game: GameState, j: JurisdictionId): Record<string, PartyId> {
  if (!endorsementOpen(game, j)) return {};
  const out: Record<string, PartyId> = {};
  for (const def of INTERESTS) {
    const p = endorsementChoice(game, def, j);
    if (p) out[def.id] = p;
  }
  return out;
}

/** Share of a state's voters who follow an interest's lead (its base groups, weighted). */
export function baseShare(def: InterestDefinition, demographics: Readonly<Record<string, number>>): number {
  return sum(Object.entries(def.base).map(([g, w]) => w * (demographics[g] ?? 0)));
}

/** Log-odds per quarter each party gains in a state from the endorsements for its federal and state elections. */
export function endorsementShift(game: GameState, stateId: StateId): Record<PartyId, number> {
  const demographics = must(game.states, stateId).demographics;
  const seen = new Set<string>();
  const out: Record<PartyId, number> = {};
  for (const j of [FEDERAL, stateId]) {
    const e = endorsementsIn(game, j);
    for (const i of sortedKeys(e)) {
      const p = must(e, i);
      if (seen.has(`${i}:${p}`)) continue;
      seen.add(`${i}:${p}`);
      out[p] = (out[p] ?? 0) + N.endorseEffect * baseShare(interestDefinition(i), demographics);
    }
  }
  return out;
}

/** How much an interest resents the federal government: max(0, −standing of its lead party). */
export function interestGrievance(game: GameState, interestId: string, j: JurisdictionId = FEDERAL): number {
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active") return 0;
  return Math.max(0, -standingOf(game, interestId, gov.leadPartyId));
}

// --- Courting --------------------------------------------------------------------------

/** Whether a party courted this interest in the four quarters before `turn`. */
export function courtedRecently(game: GameState, partyId: PartyId, interestId: string, turn = game.turn + 1): boolean {
  // history[i] is turn i (checkInvariants): the last 6 records cover the window.
  return game.history.slice(-6).some((r) => turn - r.turn <= 4 && r.actions.some((o) =>
    o.status === "applied" && o.action.type === "courtInterest" && o.action.partyId === partyId && o.action.interestId === interestId));
}

export function courtProblem(game: GameState, partyId: PartyId, interestId: string): string | null {
  if (!INTERESTS.some((i) => i.id === interestId)) return `unknown interest ${interestId}`;
  if (!game.parties[partyId]) return `unknown party ${partyId}`;
  if (courtedRecently(game, partyId, interestId)) return `already courted the ${interestDefinition(interestId).name} in the last year`;
  return null;
}

export interface CourtEffects {
  /** Standing change per interest. */
  standing: Record<string, number>;
  /** Faction satisfaction change. */
  satisfaction: Record<string, number>;
}

/**
 * Courting an interest (once a year each): + courtGain × (100 − standing) / 100; interests far from it
 * (distance > rivalDistance) lose rivalCost; factions tied to an interest share factionEcho of its change,
 * and factions far from the courted interest (> courtFactionDistance) lose courtFaction.
 */
export function courtEffects(game: GameState, partyId: PartyId, interestId: string): CourtEffects {
  const def = interestDefinition(interestId);
  const party = must(game.parties, partyId);
  const standing: Record<string, number> = { [def.id]: N.courtGain * (100 - standingOf(game, def.id, partyId)) / 100 };
  for (const other of INTERESTS) {
    if (other.id !== def.id && ideologyDistance(other.ideology, def.ideology) > N.rivalDistance) standing[other.id] = -N.rivalCost;
  }
  const satisfaction: Record<string, number> = {};
  for (const f of party.factions) {
    let d = 0;
    for (const id of sortedKeys(standing)) if (interestDefinition(id).factions.includes(f.type)) d += N.factionEcho * must(standing, id);
    if (ideologyDistance(f.ideology, def.ideology) > N.courtFactionDistance) d -= N.courtFaction;
    if (d !== 0) satisfaction[f.id] = d;
  }
  return { standing, satisfaction };
}

export interface CourtOutcome extends CourtEffects {
  /** Change in the interest money the party would receive next quarter, $ (before the cap). */
  donations: number;
  /** Elections within a year where the courted interest would now endorse the party. */
  endorsements: JurisdictionId[];
}

/** Elections the party contests within `quarters`. */
function upcoming(game: GameState, party: Party, quarters: number): JurisdictionId[] {
  return jurisdictionIds(game).filter((j) => contests(party, j) && nextElectionOf(game, j) - game.turn <= quarters && nextElectionOf(game, j) > game.turn);
}

/** What courting an interest would bring: the effects, the money and the endorsements won (CLI and NPCs alike). */
export function courtOutcome(game: GameState, partyId: PartyId, interestId: string): CourtOutcome {
  const effects = courtEffects(game, partyId, interestId);
  const after = (i: string, p: PartyId) => standingOf(game, i, p) + (p === partyId ? (effects.standing[i] ?? 0) : 0);
  const before = interestDonationsFor(game, partyId);
  const donations = sum(Object.values(interestGifts(game, after)[partyId] ?? {})) - before;
  const def = interestDefinition(interestId);
  const party = must(game.parties, partyId);
  const endorsements = upcoming(game, party, 4).filter((j) =>
    endorsementChoice(game, def, j) !== partyId && endorsementChoice(game, def, j, (p) => after(def.id, p)) === partyId);
  return { ...effects, donations, endorsements };
}

/** Factions tied to an interest share its verdict on their party (votes, sponsored bills, deals, sanctions). */
function applyStandingEvents(game: GameState, deltas: Record<string, Record<PartyId, number>>): void {
  for (const party of partiesOf(game)) {
    for (const f of party.factions) {
      let d = 0;
      for (const def of INTERESTS) if (def.factions.includes(f.type)) d += N.factionEcho * (deltas[def.id]?.[party.id] ?? 0);
      if (d !== 0) f.satisfaction = clamp(f.satisfaction + d, 0, 100);
    }
  }
}

// --- The quarterly update -----------------------------------------------------------------

function add(deltas: Record<string, Record<PartyId, number>>, interestId: string, partyId: PartyId, x: number): void {
  if (x === 0) return;
  const byParty = (deltas[interestId] ??= {});
  byParty[partyId] = (byParty[partyId] ?? 0) + x;
}

/** The federal government's parties with their share of responsibility: lead 1, partners ½. */
function governmentShares(game: GameState): Array<[PartyId, number]> {
  const gov = governmentOf(game, FEDERAL);
  if (!gov) return [];
  return gov.partyIds.map((p) => [p, p === gov.leadPartyId ? 1 : 0.5]);
}

/** Standing won or lost this quarter through votes, sponsored bills, deals and sanctions. */
export function standingEvents(ctx: TurnContext): Record<string, Record<PartyId, number>> {
  const game = ctx.next;
  const deltas: Record<string, Record<PartyId, number>> = {};
  for (const e of ctx.events) {
    if (e.kind === "billVote") {
      const bill = game.bills[e.billId];
      if (!bill) continue;
      const w = nationalWeight(game, bill.jurisdictionId);
      for (const def of INTERESTS) {
        const stake = billStake(game, bill, def);
        if (stake === 0) continue;
        for (const v of e.result.byParty) {
          const n = v.yes + v.no + v.abstain;
          if (n > 0) add(deltas, def.id, v.partyId, N.vote * stake * w * (v.yes - v.no) / n);
        }
        add(deltas, def.id, bill.sponsorPartyId, N.sponsor * stake * w);
      }
    } else if (e.kind === "ratificationVote") {
      const ag = game.world.agreements.find((a) => a.id === e.agreementId);
      if (!ag) continue;
      for (const def of INTERESTS) {
        const stake = agreementStake(ctx.config, ag, def);
        if (stake === 0) continue;
        for (const v of e.result.byParty) {
          const n = v.yes + v.no + v.abstain;
          if (n > 0) add(deltas, def.id, v.partyId, N.vote * stake * (v.yes - v.no) / n);
        }
      }
    } else if (e.kind === "agreementUpdate" && e.status === "signed") {
      const ag = game.world.agreements.find((a) => a.id === e.agreementId);
      if (!ag?.parties.includes(VERIDIA)) continue;
      for (const def of INTERESTS) {
        const stake = agreementStake(ctx.config, ag, def);
        for (const [p, share] of governmentShares(game)) add(deltas, def.id, p, N.sponsor * stake * share);
      }
    } else if (e.kind === "diplomacy" && e.by === VERIDIA && (e.move === "sanctions" || e.move === "liftSanctions")) {
      for (const def of INTERESTS) {
        const stake = (e.move === "sanctions" ? 1 : -1) * def.sanctions;
        for (const [p, share] of governmentShares(game)) add(deltas, def.id, p, N.sponsor * stake * share);
      }
    }
  }
  return deltas;
}

/** The `interests` phase: standings move towards their targets and with this quarter's events; endorsements are announced. */
export function updateInterests(ctx: TurnContext): void {
  const game = ctx.next;
  const deltas = standingEvents(ctx);
  const legacy = sponsoredStakes(game, ctx.turn);
  for (const def of INTERESTS) {
    const state = (game.interests[def.id] ??= { standing: {} });
    const standing: Record<PartyId, number> = {};
    for (const party of partiesOf(game)) {
      const target = standingTarget(game, def, party, legacy);
      const s = state.standing[party.id] ?? target;
      standing[party.id] = clamp(s + N.reversion * (target - s) + (deltas[def.id]?.[party.id] ?? 0), -100, 100);
    }
    state.standing = standing;
  }
  applyStandingEvents(game, deltas);

  // Announce endorsements as they are made (new, or switched to another party).
  for (const j of jurisdictionIds(game)) {
    const before = endorsementsIn(ctx.prev as GameState, j);
    const now = endorsementsIn(game, j);
    for (const i of sortedKeys(now)) {
      const p = must(now, i);
      if (before[i] === p) continue;
      const def = interestDefinition(i);
      ctx.events.push({
        kind: "interest", turn: ctx.turn, interestId: i, partyId: p, move: "endorsed", jurisdictionId: j,
        detail: `The ${def.name} endorsed ${must(game.parties, p).name} for the ${j === FEDERAL ? "federal" : must(game.states, j).name} election`,
      });
    }
  }
}
