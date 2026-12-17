/**
 * What organised interests want, and how much parties listen to them. Pure
 * functions of the game and config/interests.ts, shared by the engine, NPCs and the CLI.
 *
 *   affinity_ip    = clamp(maxAffinity × (1 − distance(interest, party line) / affinityScale), ±maxAffinity)
 *   stake_i(bill)  = stakes_i[template]; a repeal: −stakes_i[repealed act's template]; budgets: 0
 *   stake_i(deal)  = trade_i × depth (trade agreement: its tariff cut; joining a trade bloc: 1)
 *   lobby_p(x)     = lobbyWeight × Σ_i stake_i(x) × max(0, standing_ip) / 100
 * `lobby` is added to a party's stance on bills (billMerit) and treaties (ratificationStance):
 * a party weighs what its friends want, so donors buy influence and unpopular measures get votes.
 */
import { INTERESTS, type InterestDefinition } from "../../config/interests.js";
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, sum } from "../../core/math.js";
import type { Bill, GameState, Ideology, InternationalAgreement, PartyId } from "../../model/types.js";
import { ideologyDistance } from "../coalition/formCoalition.js";

const N = PARAMS.interests;

/** How an interest sees a party's ideology alone, −maxAffinity..maxAffinity. */
export function interestAffinity(def: InterestDefinition, ideology: Ideology): number {
  return clamp(N.maxAffinity * (1 - ideologyDistance(def.ideology, ideology) / N.affinityScale), -N.maxAffinity, N.maxAffinity);
}

/** An interest's stake in a bill, −1..1 (0 for budgets and bills it ignores). */
export function billStake(game: GameState, bill: Bill, def: InterestDefinition): number {
  if (bill.kind === "budget") return 0;
  if (bill.repeals !== null) {
    const act = game.bills[bill.repeals];
    return act ? -(def.stakes[act.templateId] ?? 0) : 0;
  }
  return def.stakes[bill.templateId] ?? 0;
}

/** How far an agreement opens trade: a trade deal's tariff cut, 1 for joining a trade bloc, otherwise 0. */
export function tradeDepth(config: ScenarioConfig, ag: InternationalAgreement): number {
  if (ag.kind === "trade") return ag.terms.tariffCut;
  if (ag.kind === "membership" && ag.organizationId) {
    return config.world.organizations.find((o) => o.id === ag.organizationId)?.kind === "tradeBloc" ? 1 : 0;
  }
  return 0;
}

export function agreementStake(config: ScenarioConfig, ag: InternationalAgreement, def: InterestDefinition): number {
  return def.trade * tradeDepth(config, ag);
}

export function standingOf(game: GameState, interestId: string, partyId: PartyId): number {
  return game.interests[interestId]?.standing[partyId] ?? 0;
}

/** Pull of a party's friendly interests on a decision, given each interest's stake in it. */
export function lobby(game: GameState, partyId: PartyId, stake: (def: InterestDefinition) => number): number {
  return N.lobbyWeight * sum(INTERESTS.map((def) => {
    const s = stake(def);
    return s === 0 ? 0 : s * Math.max(0, standingOf(game, def.id, partyId)) / 100;
  }));
}

/** Interests that care about a bill, with their stakes, strongest first (for the CLI). */
export function billInterests(game: GameState, bill: Bill): Array<{ def: InterestDefinition; stake: number }> {
  return INTERESTS.map((def) => ({ def, stake: billStake(game, bill, def) }))
    .filter((x) => x.stake !== 0)
    .sort((a, b) => Math.abs(b.stake) - Math.abs(a.stake) || (a.def.id < b.def.id ? -1 : 1));
}
