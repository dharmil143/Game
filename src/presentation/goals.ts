/**
 * Objectives, legacy, the scoreboard and a party's record, as plain data. Scores are the engine's (legacyOf,
 * goals/goals.ts); the record is read from what the engine keeps: governments, elections, bills, indicators.
 */
import {
  PARAMS,
  campaignOver,
  isMinorParty,
  legacyOf,
  openingFederalSeats,
  partiesOf,
  type GameState,
  type GovernmentEndReason,
  type JurisdictionId,
  type PartyId,
  type PolicyArea,
} from "../simulation/index.js";
import { date, pct, place } from "./format.js";
import { areaLabel, capital, readableReason } from "./labels.js";

const G = PARAMS.goals;

export interface ObjectiveView {
  id: string;
  title: string;
  description: string;
  points: number;
  achieved: string | null;
  progress: string | null;
}

export interface GoalsView {
  partyName: string;
  /** What kind of party this is, and so what it plays for. */
  tier: string;
  score: number;
  rating: string;
  quartersLeft: number;
  campaignYears: number;
  campaignOver: boolean;
  objectives: ObjectiveView[];
  legacy: { points: number; max: number; priorities: Array<{ area: string; delivered: boolean }> };
  /** How the score is worked out, in the engine's own rules. */
  rules: string[];
  ratings: Array<{ name: string; from: number }>;
  scoreboard: Array<{ partyId: PartyId; name: string; isPlayer: boolean; score: number; rating: string; objectives: string; priorities: string }>;
}

export function goalsView(g: GameState, partyId: PartyId = g.playerPartyId): GoalsView {
  const l = legacyOf(g, partyId);
  const party = g.parties[partyId]!;
  const tier = party.scope === "regional" ? "A regional party: you play for your home state and a voice in federal politics."
    : isMinorParty(g, party) ? "A minor national party: you play for a breakthrough and a place in government, not the premiership."
      : "A major national party: you play for power.";
  const pointsTotal = l.objectives.reduce((s, o) => s + o.points, 0);
  return {
    partyName: party.name,
    tier,
    score: l.score,
    rating: l.rating,
    quartersLeft: l.quartersLeft,
    campaignYears: G.campaignQuarters / 4,
    campaignOver: campaignOver(g),
    objectives: l.objectives.map((o) => ({
      id: o.id, title: o.title, description: readableReason(g, o.description), points: o.points,
      achieved: o.achievedTurn !== null ? date(g, o.achievedTurn) : null,
      progress: o.achievedTurn === null && o.progress ? o.progress : null,
    })),
    legacy: {
      points: l.legacyPoints,
      max: G.legacy,
      priorities: l.priorities.map((a) => ({ area: capital(areaLabel(a as PolicyArea)), delivered: l.delivered.includes(a) })),
    },
    rules: [
      `The campaign lasts ${G.campaignQuarters / 4} years (${G.campaignQuarters} quarters). You can play on afterwards, but the record is written.`,
      `Score = points for the objectives achieved (${pointsTotal} available) + legacy (up to ${G.legacy}), out of 100. An objective counts once, from the quarter it is first achieved.`,
      `Legacy = ${G.legacy} × the share of your manifesto priorities that have an act in force which you sponsored, or which passed while you sat in that government (partners share the credit). Repealed acts stop counting.`,
      "Every party is scored by the same rules, so the scoreboard compares like with like.",
    ],
    ratings: G.ratings.map((name, i) => ({ name, from: G.ratingFloors[i] ?? 0 })),
    scoreboard: partiesOf(g)
      .map((p) => ({ p, l: legacyOf(g, p.id) }))
      .sort((a, b) => b.l.score - a.l.score || a.p.id.localeCompare(b.p.id))
      .map(({ p, l: pl }) => ({
        partyId: p.id, name: p.name, isPlayer: p.id === g.playerPartyId, score: pl.score, rating: pl.rating,
        objectives: `${pl.objectives.filter((o) => o.achievedTurn !== null).length} of ${pl.objectives.length}`,
        priorities: `${pl.delivered.length} of ${pl.priorities.length}`,
      })),
  };
}

export interface RecordView {
  /** Quarters in each role, federal and in each state, since the start of play. */
  time: Array<{ place: string; lead: number; partner: number; support: number; outside: number }>;
  governments: Array<{ place: string; role: string; parties: string; from: string; to: string; ended: string | null }>;
  elections: Array<{ date: string; place: string; votes: number; seats: number; totalSeats: number; largest: boolean }>;
  laws: Array<{ date: string; place: string; title: string; repeal: boolean }>;
  growth: { supportOpening: number; supportNow: number; seatsOpening: number; seatsNow: number; peakSupport: number; peakDate: string | null };
  outcomes: Array<{ label: string; opening: string; now: string }>;
}

const END_REASONS: Record<GovernmentEndReason, string> = {
  election: "Ended by an election", noConfidence: "Brought down by a no-confidence motion", lostConfidenceVote: "Lost a confidence vote",
  budgetDefeat: "Lost its budget vote", replaced: "Replaced",
};

/** What the party has done: time in office, elections, laws, growth, and how the country fared over the period. */
export function recordView(g: GameState, partyId: PartyId = g.playerPartyId): RecordView {
  const party = g.parties[partyId]!;
  const played = g.turn;
  const places: JurisdictionId[] = ["federal", ...Object.keys(party.branches).sort()];
  const spans = (j: JurisdictionId, role: "lead" | "partner" | "support") => g.governmentHistory
    .filter((r) => r.jurisdictionId === j && (role === "lead" ? r.leadPartyId === partyId : role === "partner" ? r.partyIds.includes(partyId) && r.leadPartyId !== partyId : r.supportPartyIds.includes(partyId)))
    .reduce((s, r) => s + Math.max(0, (r.endedTurn ?? g.turn + 1) - Math.max(1, r.formedTurn)), 0);
  const time = places.map((j) => {
    const lead = spans(j, "lead");
    const partner = spans(j, "partner");
    const support = spans(j, "support");
    return { place: place(g, j), lead, partner, support, outside: Math.max(0, played - lead - partner - support) };
  });
  const governments = g.governmentHistory
    .filter((r) => r.partyIds.includes(partyId) || r.supportPartyIds.includes(partyId))
    .sort((a, b) => b.formedTurn - a.formedTurn)
    .map((r) => ({
      place: place(g, r.jurisdictionId),
      role: r.leadPartyId === partyId ? "Led" : r.partyIds.includes(partyId) ? "Coalition partner" : "Confidence and supply",
      parties: r.partyIds.map((p) => g.parties[p]?.shortName ?? p).join(" + "),
      from: date(g, r.formedTurn),
      to: r.endedTurn === null ? "now" : date(g, r.endedTurn),
      ended: r.endReason ? END_REASONS[r.endReason] : null,
    }));
  const elections = g.elections
    .filter((e) => e.votes[partyId] !== undefined && (e.jurisdictionId === "federal" || party.branches[e.jurisdictionId]))
    .sort((a, b) => b.turn - a.turn || (a.jurisdictionId < b.jurisdictionId ? -1 : 1))
    .map((e) => {
      const most = Math.max(...Object.values(e.seats));
      return { date: date(g, e.turn), place: place(g, e.jurisdictionId), votes: e.votes[partyId] ?? 0, seats: e.seats[partyId] ?? 0, totalSeats: e.totalSeats, largest: (e.seats[partyId] ?? 0) === most && most > 0 };
    });
  const laws = Object.values(g.bills)
    .filter((b) => b.sponsorPartyId === partyId && b.statusHistory.some((h) => h.status === "enacted"))
    .map((b) => ({ turn: b.statusHistory.find((h) => h.status === "enacted")!.turn, b }))
    .sort((x, y) => y.turn - x.turn)
    .map(({ turn, b }) => ({ date: date(g, turn), place: place(g, b.jurisdictionId), title: b.title, repeal: !!b.repeals }));
  const support = g.history.map((r) => ({ turn: r.turn, v: (r.indicators.nationalSupport[partyId] ?? 0) * 100 }));
  const peak = support.reduce((best, x) => (x.v > best.v ? x : best), { turn: -1, v: 0 });
  const first = g.history[0]?.indicators;
  const last = g.history[g.history.length - 1]?.indicators;
  const outcomes: RecordView["outcomes"] = first && last ? [
    { label: "GDP per person", opening: `$${Math.round(first.gdpPerCapita).toLocaleString("en-US")}`, now: `$${Math.round(last.gdpPerCapita).toLocaleString("en-US")}` },
    { label: "Unemployment", opening: pct(first.unemployment, 1), now: pct(last.unemployment, 1) },
    { label: "Inflation", opening: pct(first.inflation, 1), now: pct(last.inflation, 1) },
    { label: "Federal debt / GDP", opening: pct(first.debtToGdp * 100), now: pct(last.debtToGdp * 100) },
    { label: "Inequality index", opening: first.inequality.toFixed(1), now: last.inequality.toFixed(1) },
    { label: "Federal government approval", opening: pct(first.federalApproval), now: pct(last.federalApproval) },
  ] : [];
  return {
    time,
    governments,
    elections,
    laws,
    growth: {
      supportOpening: support[0]?.v ?? 0,
      supportNow: support[support.length - 1]?.v ?? 0,
      seatsOpening: openingFederalSeats(g, partyId),
      seatsNow: g.federal.parliament.seats[partyId] ?? 0,
      peakSupport: peak.v,
      peakDate: peak.turn >= 0 ? date(g, peak.turn) : null,
    },
    outcomes,
  };
}
