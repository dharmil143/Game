/**
 * Electoral strategy as plain data: where the party stands before the next elections, which states and voter
 * groups are its strengths and weaknesses, which campaign messages fit each state, and how the last elections went
 * against the polls. All figures come from the engine (vote intention, groupAppeal, campaignFit, election results,
 * the quarterly records); they are estimates of the engine's current state, never a forecast of the result.
 */
import {
  FEDERAL,
  POLICY_AREAS,
  campaignFit,
  campaignRoom,
  expansionTargets,
  federalSupportIn,
  getScenario,
  groupAppeal,
  hasSlate,
  nationalSupport,
  nextElectionOf,
  statesOf,
  type ElectionResult,
  type GameState,
  type JurisdictionId,
  type PartyId,
} from "../simulation/index.js";
import { date, money, place } from "./format.js";
import { areaLabel, capital } from "./labels.js";

export interface UpcomingElection {
  jurisdictionId: JurisdictionId;
  place: string;
  quartersAway: number;
  /** Vote intention now (state support, or the national federal vote). */
  supportNow: number;
  /** The party's share and seats at the last election there; null if it did not stand. */
  last: { share: number; seats: number; total: number } | null;
  candidatesChosen: boolean;
}

export interface StateStanding {
  stateId: string;
  place: string;
  support: number;
  federal: number;
  /** Change in state vote intention since the last state election there (null: no result yet). */
  sinceElection: number | null;
  organisation: number;
  campaignRoom: number;
  inPlan: boolean;
  /** The message that would go furthest here, and the one that would waste money. */
  bestIssue: { label: string; fit: number };
  worstIssue: { label: string; fit: number };
  bestGroup: { label: string; fit: number } | null;
}

export interface ResultView {
  jurisdictionId: JurisdictionId;
  place: string;
  date: string;
  share: number;
  seats: number;
  total: number;
  previous: { share: number; seats: number } | null;
  /** Vote intention the quarter before the election (the polls). */
  polled: number | null;
  /** Campaign money spent in the four quarters up to the election (federal: all states; state: that state). */
  campaignSpend: number | null;
  /** Each state's district in a federal election (since schema 14). */
  byState: Array<{ place: string; share: number; previous: number | null; seats: number; previousSeats: number | null }>;
  /** What happened, in plain sentences. */
  explanation: string[];
}

export interface ElectionsView {
  upcoming: UpcomingElection[];
  states: StateStanding[];
  groups: Array<{ name: string; appeal: number }>;
  strengths: string[];
  weaknesses: string[];
  risks: string[];
  opportunities: string[];
  results: ResultView[];
}

const pts = (v: number) => `${(v * 100).toFixed(1)}%`;

function resultsOf(g: GameState, j: JurisdictionId): ElectionResult[] {
  return g.elections.filter((e) => e.jurisdictionId === j).sort((a, b) => a.turn - b.turn);
}

function polledBefore(g: GameState, turn: number, partyId: PartyId, j: JurisdictionId): number | null {
  const r = g.history.find((x) => x.turn === turn - 1);
  if (!r) return null;
  if (j === FEDERAL) return r.indicators.nationalSupport[partyId] ?? null;
  return null;
}

function spentBefore(g: GameState, turn: number, partyId: PartyId, j: JurisdictionId): number | null {
  const recent = g.history.filter((r) => r.turn > turn - 4 && r.turn <= turn);
  if (recent.length === 0) return null;
  let total = 0;
  for (const r of recent) {
    for (const o of r.actions) {
      if (o.status !== "applied" || o.action.partyId !== partyId || o.action.type !== "campaign") continue;
      if (j === FEDERAL || o.action.stateId === j) total += o.action.amount;
    }
  }
  return total;
}

function resultView(g: GameState, partyId: PartyId, e: ElectionResult, prev: ElectionResult | undefined): ResultView {
  const share = e.votes[partyId] ?? 0, seats = e.seats[partyId] ?? 0;
  const previous = prev && prev.votes[partyId] !== undefined ? { share: prev.votes[partyId] ?? 0, seats: prev.seats[partyId] ?? 0 } : null;
  const polled = polledBefore(g, e.turn, partyId, e.jurisdictionId);
  const spend = spentBefore(g, e.turn, partyId, e.jurisdictionId);
  const byState = e.byState ? Object.keys(e.byState).sort().map((s) => ({
    place: place(g, s),
    share: e.byState![s]!.votes[partyId] ?? 0,
    previous: prev?.byState?.[s] ? prev.byState[s]!.votes[partyId] ?? 0 : null,
    seats: e.byState![s]!.seats[partyId] ?? 0,
    previousSeats: prev?.byState?.[s] ? prev.byState[s]!.seats[partyId] ?? 0 : null,
  })) : [];
  const explanation: string[] = [];
  if (previous) {
    const d = seats - previous.seats;
    explanation.push(`${seats} of ${e.totalSeats} seats, ${d === 0 ? "no change" : `${Math.abs(d)} ${d > 0 ? "gained" : "lost"}`} on last time; vote ${pts(share)} against ${pts(previous.share)}.`);
  } else {
    explanation.push(`${seats} of ${e.totalSeats} seats on ${pts(share)} of the vote, the party's first result here.`);
  }
  if (polled !== null) {
    const gap = share - polled;
    explanation.push(Math.abs(gap) < 0.005 ? "The result matched the polls." : `${gap > 0 ? "Better" : "Worse"} than the polls by ${(Math.abs(gap) * 100).toFixed(1)} points (polled ${pts(polled)}). Candidates, turnout and late swings make up the difference.`);
  }
  if (spend !== null && spend > 0) explanation.push(`${money(spend)} spent on campaigns in the year before.`);
  if (share > 0 && seats === 0) explanation.push("Votes without seats: the party fell below the threshold or was too thinly spread to win a district.");
  const gains = byState.filter((s) => s.previousSeats !== null && s.seats !== s.previousSeats).sort((a, b) => (b.seats - (b.previousSeats ?? 0)) - (a.seats - (a.previousSeats ?? 0)));
  if (gains.length) explanation.push(`Seats moved in ${gains.map((s) => `${s.place} (${s.seats - (s.previousSeats ?? 0) > 0 ? "+" : "−"}${Math.abs(s.seats - (s.previousSeats ?? 0))})`).join(", ")}.`);
  return { jurisdictionId: e.jurisdictionId, place: place(g, e.jurisdictionId), date: date(g, e.turn), share, seats, total: e.totalSeats, previous, polled, campaignSpend: spend, byState, explanation };
}

export function electionsView(g: GameState, partyId: PartyId = g.playerPartyId): ElectionsView {
  const party = g.parties[partyId]!;
  const groups = getScenario(g.scenarioId).groups;
  const places: JurisdictionId[] = [...(party.contestsFederalElections ? [FEDERAL] : []), ...Object.keys(party.branches).sort()];
  const national = nationalSupport(g)[partyId] ?? 0;

  const upcoming: UpcomingElection[] = places.map((j) => {
    const last = resultsOf(g, j).at(-1);
    const supportNow = j === FEDERAL ? national : g.states[j]?.support[partyId] ?? 0;
    return {
      jurisdictionId: j,
      place: place(g, j),
      quartersAway: nextElectionOf(g, j) - g.turn,
      supportNow,
      last: last && last.votes[partyId] !== undefined ? { share: last.votes[partyId] ?? 0, seats: last.seats[partyId] ?? 0, total: last.totalSeats } : null,
      candidatesChosen: hasSlate(g, party, j),
    };
  }).sort((a, b) => a.quartersAway - b.quartersAway);

  const plan = party.standingOrders.campaign;
  const states: StateStanding[] = statesOf(g).filter((s) => party.branches[s.id]).map((s) => {
    const last = resultsOf(g, s.id).at(-1);
    const fits = POLICY_AREAS.map((a) => ({ label: capital(areaLabel(a)), fit: campaignFit(g, groups, partyId, s.id, { area: a, groupId: null }).fit })).sort((a, b) => b.fit - a.fit);
    const groupFits = groups.map((x) => ({ label: x.name, fit: campaignFit(g, groups, partyId, s.id, { area: null, groupId: x.id }).fit })).sort((a, b) => b.fit - a.fit);
    return {
      stateId: s.id,
      place: s.name,
      support: s.support[partyId] ?? 0,
      federal: federalSupportIn(g, s)[partyId] ?? 0,
      sinceElection: last && last.votes[partyId] !== undefined ? (s.support[partyId] ?? 0) - (last.votes[partyId] ?? 0) : null,
      organisation: party.branches[s.id]!.organization,
      campaignRoom: campaignRoom(g, partyId, s.id),
      inPlan: !!plan && (plan.stateIds === null || plan.stateIds.includes(s.id)),
      bestIssue: fits[0]!,
      worstIssue: fits.at(-1)!,
      bestGroup: groupFits[0] && groupFits[0].fit > 1 ? groupFits[0] : null,
    };
  }).sort((a, b) => b.support - a.support);

  const appeal = groupAppeal(g, groups, partyId);
  const groupRows = groups.map((x) => ({ name: x.name, appeal: appeal[x.id] ?? 0 })).sort((a, b) => b.appeal - a.appeal);

  const strengths: string[] = [], weaknesses: string[] = [], risks: string[] = [], opportunities: string[] = [];
  if (states[0]) strengths.push(`Strongest in ${states[0].place} (${pts(states[0].support)}).`);
  if (states.length > 1) weaknesses.push(`Weakest in ${states.at(-1)!.place} (${pts(states.at(-1)!.support)}).`);
  if (groupRows[0]) strengths.push(`${groupRows[0].name} like the platform most (${pts(groupRows[0].appeal)} would choose it on policy).`);
  if (groupRows.length > 1) weaknesses.push(`${groupRows.at(-1)!.name} are the hardest to reach (${pts(groupRows.at(-1)!.appeal)}).`);
  if (party.credibility >= 60) strengths.push(`Credible with the public (${Math.round(party.credibility)}/100).`);
  if (party.credibility < 40) weaknesses.push(`Low credibility (${Math.round(party.credibility)}/100) blunts every campaign.`);
  const weakOrg = states.filter((s) => s.organisation < 40);
  if (weakOrg.length) weaknesses.push(`Thin organisation in ${weakOrg.map((s) => s.place).join(", ")}: campaign money goes less far there.`);
  for (const s of states) if (s.sinceElection !== null && s.sinceElection < -0.02) risks.push(`Support in ${s.place} is down ${(Math.abs(s.sinceElection) * 100).toFixed(1)} points since the last election.`);
  for (const u of upcoming) if (u.quartersAway <= 2 && !u.candidatesChosen) risks.push(`${u.place} votes in ${u.quartersAway === 1 ? "1 quarter" : `${u.quartersAway} quarters`} and no candidates have been chosen yet: local branches will pick.`);
  for (const s of states) if (s.campaignRoom <= 0) risks.push(`No campaign room left in ${s.place} this year: the spending limit is reached.`);
  for (const s of states.filter((x) => x.bestIssue.fit >= 1.3).slice(0, 3)) opportunities.push(`In ${s.place}, campaigning on ${s.bestIssue.label.toLowerCase()} would stretch money ×${s.bestIssue.fit.toFixed(2)}.`);
  const prospect = expansionTargets(g, partyId)[0];
  if (prospect && prospect.prospect >= 0.45) opportunities.push(`${place(g, prospect.stateId)} looks open to a new branch (opening support about ${pts(prospect.openingShare)}).`);

  const results: ResultView[] = [];
  for (const j of places) {
    const list = resultsOf(g, j);
    const last = list.at(-1);
    if (last && last.turn > 0 && last.votes[partyId] !== undefined) results.push(resultView(g, partyId, last, list.at(-2)));
  }

  return { upcoming, states, groups: groupRows, strengths, weaknesses, risks, opportunities, results };
}
