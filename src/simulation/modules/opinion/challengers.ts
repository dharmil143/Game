/**
 * Challengers: how parties outside government grow, so a small party has a path that does not depend on money.
 *
 * Protest. In a state s, a party p gains, from each government G it is not part of (the federal one, and the state's own),
 *   protestEffect × max(0, protestApproval − A_G)/protestApproval × min(1, distance(p, lead of G)/2)
 * where distance is between perceived positions (core/ideology.ts). Discontented voters go to the parties least
 * like the government. A party that sat in G's jurisdiction's government (lead, partner or support) within
 * `protestMemory` quarters is part of the establishment there and gains nothing.
 *
 * Issue ownership. Each running crisis affecting s in an area the party's factions own (its brand, opinion/appeal.ts)
 * gives  ownershipEffect × severity × attention/100  to a party outside the responsible government: voters turn to
 * the party known for the issue while it dominates the news.
 *
 * Both act through log-odds and renormalisation (opinion/update.ts), from the frozen snapshot.
 */
import { PARAMS } from "../../config/parameters.js";
import { ideologyDistance } from "../../core/ideology.js";
import { must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type GameState, type Government, type JurisdictionId, type PartyId, type StateId } from "../../model/types.js";
import { definitionOf } from "../events/crises.js";
import { unresolved } from "../events/triggers.js";
import { brandOf } from "./appeal.js";

const O = PARAMS.opinion;

const ESTABLISHMENT = new WeakMap<GameState, Map<JurisdictionId, Set<PartyId>>>();

/**
 * Parties that governed in each jurisdiction (lead, partner or support) within `protestMemory` quarters. One pass over
 * the government history per snapshot (cached on the game object; the turn reads the frozen snapshot), not one per
 * party, state and government.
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
  if (Object.isFrozen(game)) ESTABLISHMENT.set(game, out);
  return out;
}

/** Whether the party governed in the jurisdiction (lead, partner or support) within the last `protestMemory` quarters. */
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

/** Log-odds each party gains this quarter in a state from protest and issue ownership. */
export function challengerShift(game: GameState, stateId: StateId): Record<PartyId, number> {
  const state = must(game.states, stateId);
  const crises = unresolved(game).filter((c) => c.stateIds.includes(stateId) && definitionOf(c).area !== null);
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(state.support)) {
    const party = game.parties[p];
    if (!party) continue;
    let shift = protest(game, game.federal.government, game.federal.approval, FEDERAL, p) + protest(game, state.government, state.approval, stateId, p);
    const brand = brandOf(party);
    for (const c of crises) {
      const gov = c.jurisdictionId === FEDERAL ? game.federal.government : game.states[c.jurisdictionId]?.government ?? null;
      if (gov && (gov.partyIds.includes(p) || gov.supportPartyIds.includes(p))) continue;
      if (brand.includes(definitionOf(c).area!)) shift += O.ownershipEffect * c.severity * c.attention / 100;
    }
    if (shift !== 0) out[p] = shift;
  }
  return out;
}
