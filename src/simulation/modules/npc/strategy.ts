/**
 * A party's temperament: how it plays, derived (never stored) from who it is and where it stands.
 * Every party, the player's on autopilot included, has one and the NPC rules read it through the same
 * function, so parties differ in style while following identical rules.
 *
 *   aggression = 0.5 + extremity·(‖ideology‖/√2 − extremityCentre) + leaderAmbition·a − leaderIntegrity·i
 *   risk       = 0.5 + leaderAmbition·a + small·(smallShare − share) + trailing·(last result − poll)·10
 *   thrift     = 0.5 + economic·ideology.economic + competence·c
 * with a, i, c the leader's ambition, integrity and competence scaled to −1..1, share the party's seat
 * share in its main legislature, each clamped to 0..1 (0.5 is an ordinary party).
 *
 * The NPC rules use it as a multiplier on their thresholds, `lean(t, spread) = 1 + spread·(2t − 1)`:
 *   aggression  lowers the bar for questions and spending scrutiny, raises it for constructive amendments;
 *   risk        lowers the poll gain needed to topple a government, makes repositioning likelier and
 *               less picky, and lets a junior partner walk out sooner;
 *   thrift      raises the cash reserve and lowers the share of cash spent campaigning each quarter.
 * A new leader brings a new temperament, so a party's style changes with its leadership.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp } from "../../core/math.js";
import { FEDERAL, type GameState, type Party } from "../../model/types.js";
import { lastElectionShare, legislatureOf, pollIn } from "../../selectors.js";

const T = PARAMS.strategy;

export interface Temperament {
  aggression: number;
  risk: number;
  thrift: number;
}

const scaled = (v: number | undefined) => ((v ?? 50) - 50) / 50;

export function temperamentOf(game: GameState, party: Party): Temperament {
  const leader = game.politicians[party.leaderId];
  const j = party.scope === "regional" && party.homeStateId ? party.homeStateId : FEDERAL;
  const leg = legislatureOf(game, j);
  const share = (leg.seats[party.id] ?? 0) / leg.totalSeats;
  const extremity = Math.hypot(party.ideology.economic, party.ideology.social) / Math.SQRT2;
  const trailing = clamp(lastElectionShare(game, party.id, j) - pollIn(game, party.id, j), -0.05, 0.05);
  return {
    aggression: clamp(0.5 + T.extremity * (extremity - T.extremityCentre) + T.leaderAmbition * scaled(leader?.ambition) - T.leaderIntegrity * scaled(leader?.integrity), 0, 1),
    risk: clamp(0.5 + T.leaderAmbition * scaled(leader?.ambition) + T.small * (T.smallShare - share) + T.trailing * trailing * 10, 0, 1),
    thrift: clamp(0.5 + T.economic * party.ideology.economic + T.competence * scaled(leader?.competence), 0, 1),
  };
}

/** A threshold multiplier: 1 for an ordinary party (t = 0.5), 1 ± spread at the extremes. */
export function lean(t: number, spread: number): number {
  return 1 + spread * (2 * t - 1);
}

/** Plain words for the CLI. */
export function temperamentLabel(t: Temperament): string {
  const word = (v: number, low: string, mid: string, high: string) => (v < 0.4 ? low : v > 0.6 ? high : mid);
  return [
    word(t.aggression, "constructive", "measured", "combative"),
    word(t.risk, "cautious", "steady", "bold"),
    word(t.thrift, "free-spending", "balanced budget", "frugal"),
  ].join(", ");
}
