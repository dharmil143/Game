/**
 * Crises, news and the record of events, as plain data. Crises and their histories are the engine's (game.crises,
 * crisis.trace, the event definitions); the news is the engine's own headlines (newsOf); the political report is
 * politicalReport. Nothing here judges or predicts a crisis.
 */
import {
  RESPONSES,
  VERIDIA,
  committedMitigation,
  definitionOf,
  getScenario,
  mediaProfile,
  mitigation,
  newsOf,
  politicalReport,
  severityLabel,
  type Crisis,
  type CrisisStatus,
  type GameEvent,
  type GameState,
  type PolicyTarget,
} from "../simulation/index.js";
import { describeEvent, eventJurisdiction } from "./describe.js";
import { date, place, short } from "./format.js";
import { READABLE, SECTOR_LABELS, SERVICE_LABELS, areaLabel, capital } from "./labels.js";

export const CRISIS_STATUS_LABELS: Record<CrisisStatus, string> = {
  triggered: "New", active: "Active", escalating: "Escalating", stabilizing: "Stabilising", resolved: "Resolved",
};

const TARGET_LABELS: Record<PolicyTarget, string> = {
  productivity: "productivity", investment: "investment", consumption: "consumer spending", exports: "exports", employment: "jobs", inflation: "prices",
};

const CATEGORY_LABELS: Record<Crisis["category"], string> = {
  economic: "Economic", social: "Social", political: "Political", disaster: "Disaster", international: "International",
};

export interface CrisisView {
  id: string;
  title: string;
  description: string;
  category: string;
  where: string;
  /** Government responsible for handling it. */
  responsible: string;
  affectedStates: string[];
  affectedPopulation: number;
  /** What it hits, from the event's definition: "jobs (worse)", "Agriculture (worse)", "Health care (strained)". */
  hits: string[];
  judgedOn: string | null;
  status: CrisisStatus;
  statusLabel: string;
  severity: number;
  severityLabel: string;
  peakSeverity: number;
  began: string;
  quarters: number;
  attention: number;
  coverage: string;
  sentiment: string;
  handling: number;
  /** Share of the crisis neutralised by responses now, and once all committed responses take effect. */
  mitigationNow: number;
  mitigationCommitted: number;
  outputLost: number;
  responseCost: number;
  implications: string;
  resolution: string;
  outcome: string | null;
  ended: string | null;
  trace: Array<{ date: string; severity: number; attention: number; status: string }>;
  responses: Array<{ date: string; party: string; place: string; title: string; result: string }>;
  opposition: Array<{ date: string; party: string; move: string; impact: number }>;
  concerns: string | null;
}

const OPPOSITION_MOVES = { criticise: "criticised the government", alternative: "proposed an alternative", support: "backed the government", challengeSpending: "challenged inadequate spending" } as const;

export function crisisView(g: GameState, c: Crisis): CrisisView {
  const def = definitionOf(c);
  const m = mediaProfile(g, getScenario(g.scenarioId), c);
  const hits: string[] = [];
  const sign = (v: number, worse: string, better: string) => (v < 0 ? worse : better);
  for (const [k, v] of Object.entries(def.impacts.targets ?? {})) if (v) hits.push(`${capital(TARGET_LABELS[k as PolicyTarget] ?? k)} (${k === "inflation" ? sign(-v, "up", "down") : sign(v, "down", "up")})`);
  for (const [k, v] of Object.entries(def.impacts.sectors ?? {})) if (v) hits.push(`${SECTOR_LABELS[k as keyof typeof SECTOR_LABELS] ?? k} (${sign(v, "hit", "boosted")})`);
  for (const [k, v] of Object.entries(def.impacts.services ?? {})) if (v) hits.push(`${SERVICE_LABELS[k as keyof typeof SERVICE_LABELS] ?? k} (${sign(v, "strained", "eased")})`);
  const where = c.stateIds.length === 1 ? (g.states[c.stateIds[0]!]?.name ?? "one state") : c.jurisdictionId === "federal" ? "Nationwide" : place(g, c.jurisdictionId);
  return {
    id: c.id,
    title: c.title,
    description: def.description,
    category: CATEGORY_LABELS[c.category],
    where,
    responsible: `${place(g, c.jurisdictionId)} government`,
    affectedStates: c.stateIds.map((id) => g.states[id]?.name ?? id),
    affectedPopulation: c.stateIds.reduce((s, id) => s + (g.states[id]?.economy.population ?? 0), 0),
    hits,
    judgedOn: def.area ? capital(areaLabel(def.area)) : null,
    status: c.status,
    statusLabel: CRISIS_STATUS_LABELS[c.status],
    severity: c.severity,
    severityLabel: capital(severityLabel(c.severity)),
    peakSeverity: c.peakSeverity,
    began: date(g, c.startTurn),
    quarters: (c.resolvedTurn ?? g.turn) - c.startTurn + 1,
    attention: c.attention,
    coverage: capital(m.coverage),
    sentiment: m.sentiment,
    handling: c.handling,
    mitigationNow: mitigation(c, g.turn),
    mitigationCommitted: committedMitigation(c),
    outputLost: c.outputLost,
    responseCost: c.responseCost,
    implications: def.implications,
    resolution: def.resolution,
    outcome: c.outcome,
    ended: c.resolvedTurn !== null ? date(g, c.resolvedTurn) : null,
    trace: c.trace.map((t) => ({ date: date(g, t.turn), severity: t.severity, attention: t.attention, status: CRISIS_STATUS_LABELS[t.status] })),
    responses: c.responses.map((r) => ({
      date: date(g, r.turn),
      party: short(g, r.partyId),
      place: place(g, r.jurisdictionId),
      title: RESPONSES[r.responseId].title,
      result: r.passed === null ? "Awaiting its vote" : r.passed ? (r.endedTurn !== null ? `Ended ${date(g, r.endedTurn)}` : g.turn >= r.effectiveTurn ? "In effect" : `Takes effect ${date(g, r.effectiveTurn)}`) : "Defeated",
    })),
    opposition: c.opposition.map((o) => ({ date: date(g, o.turn), party: short(g, o.partyId), move: OPPOSITION_MOVES[o.move], impact: o.impact })),
    concerns: c.subjectPartyId ? `${short(g, c.subjectPartyId)}${c.politicianId ? ` (${g.politicians[c.politicianId]?.name ?? "a politician"})` : ""}` : null,
  };
}

/** Running crises (national first, then by attention) and resolved ones (most recent first). */
export function crisesView(g: GameState): { running: CrisisView[]; resolved: CrisisView[] } {
  const running = g.crises.filter((c) => c.status !== "resolved")
    .sort((a, b) => (a.jurisdictionId === "federal" ? 0 : 1) - (b.jurisdictionId === "federal" ? 0 : 1) || b.attention - a.attention || (a.id < b.id ? -1 : 1));
  const resolved = g.crises.filter((c) => c.status === "resolved").sort((a, b) => (b.resolvedTurn ?? 0) - (a.resolvedTurn ?? 0) || (a.id < b.id ? -1 : 1));
  return { running: running.map((c) => crisisView(g, c)), resolved: resolved.slice(0, 20).map((c) => crisisView(g, c)) };
}

export interface NewsStory {
  date: string;
  headline: string;
  summary: string;
  where: string | null;
  international: boolean;
  crisisId: string | null;
}

/** The engine's headlines for the last few quarters, front page first within each quarter. */
export function newsFeed(g: GameState, quarters = 4): Array<{ date: string; stories: NewsStory[] }> {
  const out: Array<{ date: string; stories: NewsStory[] }> = [];
  for (let t = g.turn; t > g.turn - quarters && t >= 0; t--) {
    const items = newsOf(g, t);
    if (!items.length) continue;
    out.push({
      date: date(g, t),
      stories: items.map((n) => ({ date: n.date, headline: n.headline, summary: n.summary, where: n.jurisdictionId ? place(g, n.jurisdictionId) : null, international: n.international === true, crisisId: n.crisisId })),
    });
  }
  return out;
}

/** The stories that matter most now and how each government is judged (the engine's report). */
export const politicalBriefing = (g: GameState): string[] => politicalReport(g, getScenario(g.scenarioId));

/** Kinds of events worth keeping in the long record. */
const MILESTONES = new Set<GameEvent["kind"]>([
  "electionHeld", "governmentFormed", "governmentFell", "snapElectionCalled", "coalitionWithdrawal", "leaderChanged", "creditRating",
  "crisisStarted", "crisisResolved", "billVote", "federalChallenge", "agreementUpdate", "stateElectionVerdict",
]);

/** Political and economic milestones, newest first: elections, governments, laws passed, crises, ratings. */
export function eventTimeline(g: GameState, limit = 60): Array<{ date: string; kind: string; where: string | null; text: string }> {
  const out: Array<{ date: string; kind: string; where: string | null; text: string }> = [];
  for (let i = g.history.length - 1; i >= 0 && out.length < limit; i--) {
    const r = g.history[i]!;
    for (const e of r.events) {
      if (!MILESTONES.has(e.kind)) continue;
      if (e.kind === "billVote" && !e.result.passed) continue;
      if (e.kind === "agreementUpdate" && !e.agreementId.includes(VERIDIA)) continue;
      const j = eventJurisdiction(g, e);
      out.push({ date: r.date, kind: e.kind, where: j ? place(g, j) : null, text: describeEvent(g, e, READABLE) });
    }
  }
  return out.slice(0, limit);
}

