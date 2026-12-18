/**
 * Withdrawing a bill. The sponsoring party may withdraw a bill it introduced before the division (budget bills are
 * the government's supply and cannot be withdrawn). The bill leaves the order paper at once, its history notes the
 * withdrawal, and the sponsor pays in credibility: governmentCredibility for a government bill (a climb-down),
 * privateCredibility for a private member's bill.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must } from "../../core/math.js";
import type { GameState, PartyId } from "../../model/types.js";
import type { TurnContext } from "../../turn/context.js";

export function withdrawalProblem(game: GameState, partyId: PartyId, billId: string): string | null {
  const bill = game.bills[billId];
  if (!bill) return "no such bill";
  if (bill.sponsorPartyId !== partyId) return "only the sponsoring party can withdraw a bill";
  if (bill.status !== "introduced") return "the bill is no longer before parliament";
  if (bill.kind === "budget") return "the budget cannot be withdrawn";
  return null;
}

export function withdrawalCost(game: GameState, billId: string): number {
  return game.bills[billId]?.kind === "government" ? PARAMS.withdrawal.governmentCredibility : PARAMS.withdrawal.privateCredibility;
}

export function withdrawBill(ctx: TurnContext, partyId: PartyId, billId: string): void {
  const bill = ctx.next.bills[billId];
  if (!bill) return;
  bill.status = "withdrawn";
  bill.statusHistory.push({ turn: ctx.turn, status: "withdrawn", note: "withdrawn by its sponsor" });
  const party = must(ctx.next.parties, partyId);
  party.credibility = clamp(party.credibility - withdrawalCost(ctx.prev, billId), 0, 100);
  ctx.events.push({ kind: "billWithdrawn", turn: ctx.turn, billId, partyId });
}
