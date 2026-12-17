/**
 * Challengers: how parties outside government grow, so a small party has a path that does not depend on money.
 *
 * Protest. In a state s, a party p gains, from each government G it is not part of (the federal one, and the state's own),
 *   protestEffect × max(0, protestApproval − A_G)/protestApproval × min(1, distance(p, lead of G)/2)
 * where distance is between perceived positions (core/ideology.ts). Discontented voters go to the parties least
 * like the government. A party that sat in G's jurisdiction's government (lead, partner or support) within
 * `protestMemory` quarters is part of the establishment there and gains nothing; so is one that turned down a place
 * in a government there (declined, or left unanswered, an offer to join or support it) in that time or in the current
 * parliament (since the jurisdiction's last election, or turn 0 before its first): voters do not reward a party for
 * refusing the responsibility it was offered. Every refusal counts, including one over the price (an NPC whose
 * assessTerms finds the terms too poor): voters see a party that stayed out, not the terms it was offered. Protest begins only below protestApproval, so an
 * ordinary mid-term government feeds the opposition little and an unpopular one a lot.
 *
 * Issue ownership. Each running crisis affecting s in an area the party's factions own (its brand, opinion/appeal.ts)
 * gives  ownershipEffect × severity × attention/100  to a party outside the responsible government: voters turn to
 * the party known for the issue while it dominates the news.
 *
 * Both act through log-odds and renormalisation (opinion/update.ts), from the frozen snapshot. Voters punish a
 * government at its own elections: protest against the federal government, and ownership of crises the federal
 * government answers for, move the state's federal lean (how its voters judge the parties federally); protest against
 * the state government and ownership of the state's own crises move state support, which both votes build on.
 */
import { PARAMS } from "../../config/parameters.js";
import { ideologyDistance } from "../../core/ideology.js";
import { must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type GameState, type Government, type JurisdictionId, type PartyId, type StateId } from "../../model/types.js";
import { formateurOf } from "../coalition/agreement.js";
import { definitionOf } from "../events/crises.js";
import { unresolved } from "../events/triggers.js";
import { brandOf } from "./appeal.js";
import { jurisdictionIds } from "../../selectors.js";

const O = PARAMS.opinion;

const ESTABLISHMENT = new WeakMap<GameState, Map<JurisdictionId, Set<PartyId>>>();

/**
 * Parties that governed in each jurisdiction (lead, partner or support), or declined a place in its government,
 * within `protestMemory` quarters (refusals: or in the current parliament). One pass over the government history and
 * the turn records since the earliest of those per snapshot: cached on frozen games (the turn reads its frozen snapshot,
 * one pass a quarter). An unfrozen game is scanned on every call, since it may have changed; nothing outside the turn
 * calls this in a loop (predictions and the catalogue never reach it; all states of a 30-year game take about 2 ms).
 */
function establishment(game: GameState): Map<JurisdictionId, Set<PartyId>> {
  const cached = ESTABLISHMENT.get(game);
  if (cached && Object.isFrozen(game)) return cached;
  const out = new Map<JurisdictionId, Set<PartyId>>();
  for (const g of game.governmentHistory) {
    if (g.endedTurn !== null && game.turn - g.endedTurn >= O.protestMemory) continue;
    const set = out.get(g.jurisdictionId) ?? new Set<PartyId>();
    for (const p of [...g.partyIds, ...g.supportPartyIds]) set.add(p);
    out.set(g.jurisdictionId, set);
  }
  // Refusals count for protestMemory quarters, and for the rest of the parliament in which they were made. A jurisdiction
  // with no election on record is still in the parliament the game began with (from turn 0).
  const window = game.turn - O.protestMemory + 1;
  const since = new Map<JurisdictionId, number>(jurisdictionIds(game).map((j) => [j, Math.min(0, window)]));
  const seen = new Set<JurisdictionId>();
  for (let i = game.elections.length - 1; i >= 0; i--) {
    const e = game.elections[i]!;
    if (seen.has(e.jurisdictionId)) continue;
    seen.add(e.jurisdictionId);
    since.set(e.jurisdictionId, Math.min(e.turn, window));
  }
  const earliest = Math.min(window, ...since.values());
  for (let i = game.history.length - 1; i >= 0; i--) {
    const record = game.history[i]!;
    if (record.turn < earliest) break;
    for (const e of record.events) {
      // An offer is declined by a prospective partner; the formateur's own invalid proposal is not a refusal.
      if (e.kind !== "offerDeclined" || e.partyId === formateurOf(e.agreementId, e.jurisdictionId)) continue;
      if (record.turn < (since.get(e.jurisdictionId) ?? window)) continue;
      const set = out.get(e.jurisdictionId) ?? new Set<PartyId>();
      set.add(e.partyId);
      out.set(e.jurisdictionId, set);
    }
  }
  if (Object.isFrozen(game)) ESTABLISHMENT.set(game, out);
  return out;
}

/** Whether the party governed in the jurisdiction (lead, partner or support), or declined to, within the last `protestMemory` quarters. */
export function establishedIn(game: GameState, partyId: PartyId, j: JurisdictionId): boolean {
  return establishment(game).get(j)?.has(partyId) ?? false;
}

function protest(game: GameState, gov: Government | null, approval: number, j: JurisdictionId, partyId: PartyId): number {
  if (!gov || gov.partyIds.includes(partyId) || gov.supportPartyIds.includes(partyId)) return 0;
  const discontent = Math.max(0, O.protestApproval - approval) / O.protestApproval;
  if (discontent === 0 || establishedIn(game, partyId, j)) return 0;
  const lead = game.parties[gov.leadPartyId];
  const party = must(game.parties, partyId);
  return O.protestEffect * discontent * Math.min(1, (lead ? ideologyDistance(party.perceived, lead.perceived) : 1) / 2);
}

/** Log-odds each party gains this quarter in a state from protest and issue ownership: in state support, and in the state's federal lean. */
export function challengerShift(game: GameState, stateId: StateId): { support: Record<PartyId, number>; lean: Record<PartyId, number> } {
  const state = must(game.states, stateId);
  const crises = unresolved(game).filter((c) => c.stateIds.includes(stateId) && definitionOf(c).area !== null);
  const support: Record<PartyId, number> = {};
  const lean: Record<PartyId, number> = {};
  for (const p of sortedKeys(state.support)) {
    const party = game.parties[p];
    if (!party) continue;
    let own = protest(game, state.government, state.approval, stateId, p);
    let federal = protest(game, game.federal.government, game.federal.approval, FEDERAL, p);
    const brand = brandOf(party);
    for (const c of crises) {
      const gov = c.jurisdictionId === FEDERAL ? game.federal.government : game.states[c.jurisdictionId]?.government ?? null;
      if (gov && (gov.partyIds.includes(p) || gov.supportPartyIds.includes(p))) continue;
      if (!brand.includes(definitionOf(c).area!)) continue;
      const gain = O.ownershipEffect * c.severity * c.attention / 100;
      if (c.jurisdictionId === FEDERAL) federal += gain;
      else own += gain;
    }
    if (own !== 0) support[p] = own;
    if (federal !== 0) lean[p] = federal;
  }
  return { support, lean };
}
