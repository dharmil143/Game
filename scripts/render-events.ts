/** Plain-text views of events, crises, news and public attention. Read-outs only: no simulation logic. */
import {
  committedMitigation,
  definitionOf,
  getScenario,
  mediaProfile,
  mitigation,
  politicalReport,
  recentNews,
  RESPONSES,
  severityLabel,
  turnToDate,
  type Crisis,
  type GameState,
} from "../src/simulation/index.js";
import { crisisName, money, MOVE_LABELS, place, section, short, table } from "./render.js";

const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;
const signed = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}`;

const STATUS: Record<Crisis["status"], string> = {
  triggered: "new",
  active: "active",
  escalating: "escalating ▲",
  stabilizing: "stabilising ▼",
  resolved: "resolved",
};

function where(g: GameState, c: Crisis): string {
  return c.stateIds.length === 1 ? (g.states[c.stateIds[0]!]?.name ?? c.stateIds[0]!) : place(g, c.jurisdictionId);
}

function responseSummary(c: Crisis): string {
  const taken = c.responses.filter((r) => r.passed !== false);
  if (taken.length === 0) return c.status === "resolved" ? "none" : "none yet";
  return taken.map((r) => `${RESPONSES[r.responseId].title.toLowerCase()}${r.passed === null ? " (vote pending)" : ""}`).join(", ");
}

function handlingLabel(h: number): string {
  return h > 0.3 ? `praised (${signed(h)})` : h < -0.3 ? `criticised (${signed(h)})` : `mixed (${signed(h)})`;
}

/** Running crises: national first, then by attention. */
export function renderCrises(g: GameState): string {
  const config = getScenario(g.scenarioId);
  const running = g.crises
    .filter((c) => c.status !== "resolved")
    .sort((a, b) => (a.jurisdictionId === "federal" ? 0 : 1) - (b.jurisdictionId === "federal" ? 0 : 1) || b.attention - a.attention);
  if (running.length === 0) return section("Crises") + "\nNo crisis is running. Veridia is quiet — for now.";
  const rows = running.map((c) => [
    c.title,
    where(g, c),
    STATUS[c.status],
    `${severityLabel(c.severity)} ${(c.severity * 100).toFixed(0)}`,
    `${g.turn - c.startTurn + 1}q`,
    `${c.attention.toFixed(0)} (${mediaProfile(g, config, c).coverage})`,
    handlingLabel(c.handling),
    responseSummary(c),
  ]);
  return section("Crises") + "\n" + table(["Crisis", "Where", "Status", "Severity", "For", "Attention", "Handling", "Response"], rows, [0, 1, 2, 6, 7]);
}

/** One crisis in full: what it is, how it has developed, who did what, what it cost. */
export function renderCrisis(g: GameState, c: Crisis): string {
  const def = definitionOf(c);
  const config = getScenario(g.scenarioId);
  const m = mediaProfile(g, config, c);
  const trace = c.trace.map((t) => `${date(g, t.turn)} ${STATUS[t.status]} ${(t.severity * 100).toFixed(0)}/${t.attention.toFixed(0)}`).join(" → ");
  const responses = c.responses.map((r) => {
    const result = r.passed === null ? "awaiting its vote" : r.passed ? (r.endedTurn !== null ? `ended ${date(g, r.endedTurn)}` : g.turn >= r.effectiveTurn ? "in effect" : `takes effect ${date(g, r.effectiveTurn)}`) : "defeated";
    return `  ${date(g, r.turn)}  ${short(g, r.partyId)} (${place(g, r.jurisdictionId)}): ${RESPONSES[r.responseId].title} — ${result}`;
  });
  const opposition = c.opposition.map((o) => `  ${date(g, o.turn)}  ${short(g, o.partyId)} ${MOVE_LABELS[o.move]} (impact ${signed(o.impact)})`);
  return section(`${c.title} — ${where(g, c)}`) +
    `\n${def.description}` +
    `\nCategory: ${c.category} · responsible: ${place(g, c.jurisdictionId)} government · began ${date(g, c.startTurn)}` +
    (c.subjectPartyId ? ` · concerns ${short(g, c.subjectPartyId)}${c.politicianId ? ` (${g.politicians[c.politicianId]?.name ?? c.politicianId})` : ""}` : "") +
    `\nStatus: ${STATUS[c.status]} · severity ${severityLabel(c.severity)} (${(c.severity * 100).toFixed(0)}, peak ${(c.peakSeverity * 100).toFixed(0)})` +
    `\nPublic attention ${c.attention.toFixed(0)}/100 · coverage: ${m.coverage} · sentiment: ${m.sentiment} · salience ${(m.salience * 100).toFixed(1)}% · regions: ${m.regions.join(", ")}` +
    `\nHandling: ${handlingLabel(c.handling)} · responses neutralise ${(mitigation(c, g.turn) * 100).toFixed(0)}% now, ${(committedMitigation(c) * 100).toFixed(0)}% once all take effect` +
    `\nEstimated output lost: ${money(c.outputLost)} · cost of the response: ${money(c.responseCost)}` +
    `\nPolitics: ${def.implications}` +
    `\nResolution: ${def.resolution}${c.outcome ? ` — outcome: ${c.outcome} (${date(g, c.resolvedTurn ?? g.turn)})` : ""}` +
    `\nHistory (severity/attention): ${trace}` +
    `\nGovernment responses:\n${responses.join("\n") || "  none"}` +
    `\nOpposition:\n${opposition.join("\n") || "  none"}`;
}

export function renderNews(g: GameState, quarters = 4): string {
  const news = recentNews(g, quarters);
  if (news.length === 0) return section("News") + "\nA quiet spell for the newsrooms.";
  return section("News") + "\n" + news.slice(0, 16).map((n) => `  [${n.date}] ${n.headline}\n      ${n.summary}`).join("\n");
}

export function renderPoliticalReport(g: GameState): string {
  return section("Political report") + "\n" + politicalReport(g, getScenario(g.scenarioId)).map((l) => `  • ${l}`).join("\n");
}

/** Resolved crises: how each one ended. */
export function renderEventHistory(g: GameState): string {
  const done = g.crises.filter((c) => c.status === "resolved").sort((a, b) => (b.resolvedTurn ?? 0) - (a.resolvedTurn ?? 0));
  if (done.length === 0) return section("Event history") + "\nNo crisis has ended yet.";
  const rows = done.slice(0, 20).map((c) => [
    c.title, where(g, c), `${date(g, c.startTurn)}–${date(g, c.resolvedTurn ?? g.turn)}`,
    severityLabel(c.peakSeverity), responseSummary(c), money(c.outputLost), c.outcome ?? "",
  ]);
  return section("Event history") + "\n" + table(["Crisis", "Where", "When", "Peak", "Response", "Output lost", "Outcome"], rows, [0, 1, 2, 3, 4, 6]);
}

export function crisisLabel(g: GameState, c: Crisis): string {
  return `${crisisName(g, c.id)} — ${STATUS[c.status]}, ${severityLabel(c.severity)}, attention ${c.attention.toFixed(0)}`;
}
