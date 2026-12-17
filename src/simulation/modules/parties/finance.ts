/**
 * Party finance rules. Party money comes only from members, donors and
 * statutory public funding, and is spent only on the party; it never touches
 * a government budget, and no action moves money between the two.
 *
 *   donations   = donationsPerPoint × reach (pp) × credibility / 50
 *                 × (1 + donationsGoverning [governing]) × (1 + campaignContributions [election within 2 quarters])
 *                 (small donors; organised interests give on top: interests/interests.ts)
 *   fundraising = (fundraiseBase + fundraisePerMember × members) × (0.8 + 0.4 treasurer competence / 100)
 *                 × fundraisingFatigue^(drives in the last four quarters)
 *   donations + interest money + fundraising ≤ donationCap each quarter (fundraising counts first, then small donors)
 *   campaign spending in a state over four quarters ≤ campaignLimitPerResident × population
 */
import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import type { GameState, Party, PartyId, PartyLedger, StateId } from "../../model/types.js";
import { membersOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { isGoverningAnywhere, partyReach } from "./organization.js";

const I = PARAMS.internal;
const P = PARAMS.parties;

export function emptyLedger(): PartyLedger {
  return { dues: 0, donations: 0, interestDonations: 0, fundraising: 0, publicFunding: 0, administration: 0, seatCosts: 0, campaigns: 0, organising: 0 };
}

/** This quarter's ledger of a party, created on first use. */
export function ledgerOf(ctx: TurnContext, partyId: PartyId): PartyLedger {
  return (ctx.effects.ledgers[partyId] ??= emptyLedger());
}

export const ledgerIncome = (l: PartyLedger) => l.dues + l.donations + l.interestDonations + l.fundraising + l.publicFunding;
export const ledgerSpending = (l: PartyLedger) => l.administration + l.seatCosts + l.campaigns + l.organising;

/** Whether the party faces an election (federal, or in a state it contests) within two quarters. */
export function electionSoon(game: GameState, party: Party): boolean {
  const soon = (t: number) => t - game.turn <= 2;
  return (party.contestsFederalElections && soon(game.federal.nextElectionTurn)) ||
    Object.keys(party.branches).some((s) => soon(game.states[s]?.nextElectionTurn ?? Infinity));
}

/** Donations a party would attract this quarter, before the cap. */
export function donationsFor(game: GameState, party: Party): number {
  return I.donationsPerPoint * partyReach(game, party.id) * 100 * party.credibility / 50 *
    (1 + (isGoverningAnywhere(game, party.id) ? I.donationsGoverning : 0)) * (1 + (electionSoon(game, party) ? I.campaignContributions : 0));
}

/** Fundraising drives in the four quarters before `turn`. */
function recentDrives(game: GameState, partyId: PartyId, turn: number): number {
  // history[i] is turn i (checkInvariants): the last 6 records cover the window.
  return game.history.slice(-6).filter((r) => turn - r.turn <= 4 && r.actions.some((o) => o.status === "applied" && o.action.type === "fundraise" && o.action.partyId === partyId)).length;
}

/** What a fundraising drive would raise now (before the cap). */
export function fundraisingYield(game: GameState, party: Party): number {
  const treasurer = party.officials.treasurer ? game.politicians[party.officials.treasurer] : undefined;
  return (P.fundraiseBase + P.fundraisePerMember * membersOf(party)) * (0.8 + 0.4 * (treasurer?.competence ?? 50) / 100) *
    I.fundraisingFatigue ** recentDrives(game, party.id, game.turn + 1);
}

/** Campaign spending (campaigns and criticism campaigns) by a party in a state over the last `quarters` quarters. */
export function campaignSpent(game: GameState, partyId: PartyId, stateId: StateId, quarters = 3): number {
  let out = 0;
  for (let i = game.history.length - 1; i >= 0; i--) {
    const r = game.history[i]!;
    if (game.turn - r.turn >= quarters) break; // history is in turn order, so every earlier record is older still
    for (const o of r.actions) {
      if (o.status !== "applied" || o.action.partyId !== partyId) continue;
      const a = o.action;
      if (a.type === "campaign" && a.stateId === stateId) out += a.amount;
      if (a.type === "criticismCampaign" && a.jurisdictionId === stateId) out += a.amount;
    }
  }
  return out;
}

/** How much more a party may spend campaigning in a state this quarter. */
export function campaignRoom(game: GameState, partyId: PartyId, stateId: StateId): number {
  const limit = I.campaignLimitPerResident * must(game.states, stateId).economy.population;
  return Math.max(0, Math.floor(limit - campaignSpent(game, partyId, stateId)));
}
