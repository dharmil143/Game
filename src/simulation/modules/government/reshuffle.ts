/**
 * Minister appointments between formations. The party that holds a portfolio under the coalition agreement may put
 * any politician from its own minister pool into it; the agreement decides whose post it is, so a reshuffle never
 * changes the coalition's balance. The head of government's post changes only with the party leadership.
 *
 *   moved         a minister moved from another post leaves that post; it is refilled from the party's pool (refillCabinet)
 *   dropped       the minister who loses the post and does not get another: their faction's satisfaction falls by
 *                 droppedFaction × influence / 10, and the party's credibility by popularCost × max(0, popularity − 50) / 10
 *                 (sacking a popular minister looks like infighting)
 *   settle        a newly appointed minister cannot be moved again for settleQuarters quarters (from the history)
 *
 * NPC parties keep the cabinets formation and careers give them; reshuffles are a choice the player makes.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must } from "../../core/math.js";
import type { GameState, JurisdictionId, PartyId, PoliticianId } from "../../model/types.js";
import { governmentOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { ministerPool } from "../coalition/agreement.js";
import { refillCabinet } from "../politicians/careers.js";

const R = PARAMS.reshuffle;

/** The politician's appointment this recent, if any (the quarter it happened). */
function recentlyAppointed(game: GameState, j: JurisdictionId, politicianId: PoliticianId): boolean {
  return game.history.slice(-R.settleQuarters).some((r) => game.turn - r.turn < R.settleQuarters &&
    r.events.some((e) => e.kind === "ministerAppointed" && e.jurisdictionId === j && e.politicianId === politicianId));
}

export function appointmentProblem(game: GameState, partyId: PartyId, j: JurisdictionId, portfolio: string, politicianId: PoliticianId): string | null {
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active") return `there is no active ${j} government`;
  if (!gov.partyIds.includes(partyId)) return "the party is not in this government";
  const index = gov.cabinet.findIndex((c) => c.portfolio === portfolio);
  if (index < 0 || gov.agreement.portfolios[portfolio] === undefined) return "no such cabinet post";
  if (index === 0) return "the head of government changes only with the party leadership";
  if (gov.agreement.portfolios[portfolio] !== partyId) return "the coalition agreement gives this post to another party";
  if (gov.cabinet[index]?.politicianId === politicianId) return "already holds this post";
  if (gov.headId === politicianId) return "the head of government cannot take another post";
  if (!ministerPool(game, partyId, j).some((p) => p.id === politicianId)) return "not one of the party's eligible ministers here";
  const current = gov.cabinet[index]?.politicianId;
  if (current && recentlyAppointed(game, j, current)) return "the minister was appointed too recently to move";
  if (recentlyAppointed(game, j, politicianId)) return "was appointed too recently to move again";
  return null;
}

/** Credibility the party would lose by dropping this minister (prediction and apply share it). */
export function droppedCost(game: GameState, politicianId: PoliticianId | undefined): { credibility: number; faction: number } {
  const p = politicianId ? game.politicians[politicianId] : undefined;
  if (!p) return { credibility: 0, faction: 0 };
  return { credibility: R.popularCost * Math.max(0, p.popularity - 50) / 10, faction: R.droppedFaction * p.influence / 10 };
}

export function appointMinister(ctx: TurnContext, partyId: PartyId, j: JurisdictionId, portfolio: string, politicianId: PoliticianId): void {
  const game = ctx.next;
  const gov = governmentOf(game, j);
  const post = gov?.cabinet.find((c) => c.portfolio === portfolio);
  if (!gov || !post) return;
  const replacedId = post.politicianId;
  gov.cabinet = gov.cabinet.filter((c) => c.politicianId !== politicianId || c.portfolio === portfolio);
  post.politicianId = politicianId;
  refillCabinet(game, j, partyId);
  if (!gov.cabinet.some((c) => c.politicianId === replacedId)) {
    const cost = droppedCost(ctx.prev, replacedId);
    const party = must(game.parties, partyId);
    const dropped = game.politicians[replacedId];
    party.credibility = clamp(party.credibility - cost.credibility, 0, 100);
    party.factions = party.factions.map((f) => (f.id === dropped?.factionId ? { ...f, satisfaction: clamp(f.satisfaction - cost.faction, 0, 100) } : f));
  }
  ctx.events.push({ kind: "ministerAppointed", turn: ctx.turn, jurisdictionId: j, partyId, portfolio, politicianId, replacedId });
}
