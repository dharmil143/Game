/** Plain-text rendering of a game state for the CLI. No simulation logic here: only selectors and engine read-outs. */
import {
  approvalOf,
  assessTerms,
  formationOf,
  governmentOf,
  jurisdictionIds,
  legislatureOf,
  responsibilities,
  type AgreementTerms,
  type Assessment,
  type Bill,
  type GameState,
  type IndicatorSnapshot,
  type JurisdictionId,
} from "../src/simulation/index.js";
import { INTERESTS, type InterestDefinition } from "../src/simulation/config/interests.js";
import {
  agreementLabel, billLine, crisisName, date, describeAction, describeEvent,
  money, MOVE_LABELS, nation, organisationName, partyList as parties, pct, person, place, programmeName, short, signed, statusLabel, turnSummary, voteLine,
  governmentLine, indicatorRows, legislatureView, partyRows, playerView, stateRows,
} from "../src/presentation/index.js";

export {
  agreementLabel, billLine, crisisName, describeAction, describeEvent, money, MOVE_LABELS, nation, organisationName, pct, person, place,
  programmeName, short, signed, statusLabel, voteLine,
};


/** A plain-text table; columns in `left` (by default the first) are left-aligned, the rest right-aligned. */
export function table(headers: string[], rows: string[][], left: readonly number[] = [0]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((c, i) => (left.includes(i) ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join("  ").trimEnd();
  return [line(headers), widths.map((w) => "─".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

export function section(title: string): string {
  return `\n━━ ${title} ${"━".repeat(Math.max(0, 70 - title.length))}`;
}





export function renderHeader(g: GameState): string {
  const player = g.parties[g.playerPartyId];
  return `\n${"═".repeat(74)}\n  REPUBLIC OF VERIDIA · ${date(g, g.turn)} · turn ${g.turn}` +
    `\n  You lead: ${player?.name} (${player?.shortName})\n${"═".repeat(74)}`;
}

export function renderEconomy(g: GameState, before?: IndicatorSnapshot): string {
  const rows = indicatorRows(g, before).map((r) => [r.label, r.before === null ? r.value : `${r.before} → ${r.value}`]);
  return section("National economy") + "\n" + table(["Indicator", "Value"], rows);
}

export { governmentLine };

export function renderLegislature(g: GameState, j: JurisdictionId): string {
  const v = legislatureView(g, j);
  const rows = v.seats.map((r) => [`${r.isPlayer ? "▶ " : "  "}${r.name}`, String(r.seats), "█".repeat(Math.round((r.seats / v.totalSeats) * 50)), r.role]);
  return section(`${v.title} (${v.totalSeats} seats, majority ${v.majority})`) + "\n" + table(["Party", "Seats", "", "Role"], rows) +
    `\n\nGovernment: ${v.government}` +
    `\n${v.headTitle}: ${v.head}${v.priority ? ` · priority: ${v.priority}` : ""}` +
    `\nLeader of the Opposition: ${v.leaderOfOpposition}` +
    (v.formation ? `\nGovernment formation: round ${v.formation.round}, since ${v.formation.since}` : "") +
    `\nNext election: ${v.nextElection}`;
}

export const renderFederal = (g: GameState) => renderLegislature(g, "federal");

/** Cabinet, coalition agreement and partner satisfaction. */
export function renderGovernment(g: GameState, j: JurisdictionId): string {
  const gov = governmentOf(g, j);
  if (!gov) return section(`${place(g, j)} government`) + "\nNone.";
  const a = gov.agreement;
  const cabinet = table(["Portfolio", "Minister", "Party"], gov.cabinet.map((c) => [c.portfolio, person(g, c.politicianId), short(g, c.partyId)]));
  const resp = responsibilities(a);
  const satisfaction = Object.entries(gov.partnerSatisfaction)
    .map(([p, s]) => `${short(g, p)} ${Math.round(s)}/100${s < 25 ? " (on the brink)" : s < 38 ? " (restless)" : ""}`).join(", ");
  return section(`${place(g, j)} government (${gov.status}) — formed ${date(g, gov.formedTurn)}`) + "\n" + cabinet +
    `\n\nCoalition agreement ${a.id}, signed ${date(g, a.signedTurn)}, for ${a.durationQuarters} quarters` +
    `\n  Programme priorities: ${a.priorities.join(", ")}` +
    `\n  Budget commitments: spending ${signed(a.budget.spendingChange, 1)}pp, tax ${signed(a.budget.taxChange, 1)}pp of GDP` +
    `\n  Responsibilities: ${Object.entries(resp).map(([p, areas]) => `${short(g, p)}: ${areas.join(", ") || "—"}`).join(" · ")}` +
    (a.supportPartyIds.length ? `\n  Confidence & supply: ${a.supportPartyIds.map((p) => `${short(g, p)} (concession: ${a.supportConcessions[p] ?? "none"})`).join(", ")}` : "") +
    `\n  Partner satisfaction: ${satisfaction || "single-party government"}`;
}

export function renderParties(g: GameState): string {
  const rows = partyRows(g).map((p) => [
    `${p.isPlayer ? "▶ " : "  "}${p.shortName} ${p.name}`,
    p.poll ? `${pct(p.poll.average)} (${p.poll.low.toFixed(0)}–${p.poll.high.toFixed(0)})` : "—",
    String(p.federalSeats),
    p.federalStatusLabel,
    String(p.statesLed),
    String(p.credibility),
    p.cash,
    p.style,
  ]);
  return section("Parties") + "\n" + table(["Party", "Poll average (range)", "Fed. seats", "Federal status", "States led", "Credibility", "Cash", "Style (from ideology, leader, size and polls)"], rows, [0, 7]);
}

export function renderStates(g: GameState): string {
  const rows = stateRows(g).map((s) => [s.name, s.population, s.gdp, s.unemployment, s.growth, s.debtToGdp, s.government, s.chiefMinister, s.approval, s.nextElection]);
  return section("States") + "\n" +
    table(["State", "Pop.", "GDP", "Unemp.", "Growth", "Debt/GDP", "Government", "Chief Minister", "Appr.", "Election"], rows);
}

export function renderPlayerStatus(g: GameState): string {
  const p = g.parties[g.playerPartyId]!;
  const v = playerView(g);
  const rows = v.position.map((r) => [r.place, r.status, r.seats, r.poll ?? "—"]);
  const factions = v.factions.map((f) => `${f.name} ${f.strength}% (mood ${f.mood})`).join(", ");
  const shadow = p.shadowCabinets.federal;
  return section(`Your party: ${v.name}`) + "\n" +
    `Leader: ${v.leader} · Deputy: ${v.deputy} · Cash ${v.cash} · ${v.members} members` +
    `\nCredibility ${v.credibility}/100 · Discipline ${v.discipline}%` +
    `\nFactions: ${factions}\nManifesto priorities: ${v.priorities.join(", ")}` +
    (shadow ? `\nFederal shadow cabinet: ${Object.entries(shadow).slice(0, 4).map(([post, id]) => `${post}: ${person(g, id)}`).join(", ")}…` : "") +
    "\n\n" + table(["Jurisdiction", "Status", "Seats", "Poll"], rows);
}

// --- Parliament ----------------------------------------------------------------


export function renderBill(g: GameState, b: Bill): string {
  return `  ${billLine(g, b)}\n    ${b.description}\n    Responsible: ${person(g, b.responsibleId)}` +
    `\n    + ${b.benefits.join("; ")}\n    − ${b.disadvantages.join("; ")}` +
    (b.amendments.length ? `\n    Amendments: ${b.amendments.map((a) => `${a.kind} by ${short(g, a.partyId)} ${a.passed ? "carried" : "lost"}`).join(", ")}` : "");
}


/** Business before a legislature: bills awaiting their vote and tabled motions. */
export function renderBusiness(g: GameState, j: JurisdictionId): string {
  const bills = Object.values(g.bills).filter((b) => b.jurisdictionId === j && b.status === "introduced");
  const motions = Object.values(g.motions).filter((m) => m.jurisdictionId === j && m.status === "tabled");
  const lines = [
    ...bills.map((b) => renderBill(g, b)),
    ...motions.map((m) => `  Motion: ${m.kind}${m.area ? ` on ${m.area}` : ""} tabled by ${short(g, m.partyId)} (vote next quarter)`),
  ];
  return section(`Before the ${place(g, j)} legislature`) + "\n" + (lines.join("\n") || "  Nothing awaiting a vote.");
}

/** Recently decided bills, newest first. */
export function renderRecentLaws(g: GameState, j: JurisdictionId, n = 6): string {
  const decided = Object.values(g.bills)
    .filter((b) => b.jurisdictionId === j && b.vote)
    .sort((a, b) => (b.vote!.turn - a.vote!.turn) || (a.id < b.id ? -1 : 1))
    .slice(0, n);
  return section(`Recent votes in the ${place(g, j)} legislature`) + "\n" +
    (decided.map((b) => `  ${date(g, b.vote!.turn)} ${b.status.toUpperCase()}: ${b.title} (${short(g, b.sponsorPartyId)}) ${b.vote!.yes}–${b.vote!.no}`).join("\n") || "  None yet.");
}

// --- Negotiation -------------------------------------------------------------------

export function renderTerms(g: GameState, t: AgreementTerms): string {
  const seats = legislatureOf(g, t.jurisdictionId).seats;
  const gov = t.governingPartyIds.reduce((s, p) => s + (seats[p] ?? 0), 0);
  const all = gov + t.supportPartyIds.reduce((s, p) => s + (seats[p] ?? 0), 0);
  const posts = t.governingPartyIds.map((p) => `${short(g, p)} ${Object.values(t.portfolios).filter((x) => x === p).length}`).join(", ");
  return `  Government: ${parties(g, t.governingPartyIds)} (${gov} seats)` +
    (t.supportPartyIds.length ? ` + confidence & supply from ${parties(g, t.supportPartyIds)} (${all} seats in all)` : "") +
    `\n  Head of government: ${short(g, t.headPartyId)} · Cabinet posts: ${posts}` +
    `\n  Priorities: ${t.priorities.join(", ")} · Budget: spending ${signed(t.budget.spendingChange, 1)}pp, tax ${signed(t.budget.taxChange, 1)}pp` +
    (t.supportPartyIds.length ? ` · Concessions: ${t.supportPartyIds.map((p) => `${short(g, p)}→${t.supportConcessions[p] ?? "none"}`).join(", ")}` : "") +
    `\n  Duration: ${t.durationQuarters} quarters`;
}

export function renderAssessment(g: GameState, a: Assessment & { spread?: number }): string {
  const reasons = a.reasons.length ? ` — ${a.reasons.slice(0, 2).join("; ")}` : "";
  const margin = a.value - a.reservation;
  const spread = a.spread ?? 0;
  if (spread === 0) return `  ${short(g, a.partyId)} (${a.role}): ${a.accepts ? "ACCEPTS" : "REFUSES"} (value ${a.value.toFixed(2)} vs ${a.reservation.toFixed(2)} needed)${reasons}`;
  // Someone else's verdict: your reading of it, as a likely range.
  const vetoed = a.reasons[0]?.startsWith("refuses to work with") ?? false;
  const verdict = vetoed ? "WILL REFUSE" : margin > spread ? "LIKELY ACCEPTS" : margin < -spread ? "LIKELY REFUSES" : "UNCERTAIN";
  return `  ${short(g, a.partyId)} (${a.role}): ${verdict} (your read: margin ${margin >= 0 ? "+" : ""}${margin.toFixed(2)} ± ${spread.toFixed(2)})${reasons}`;
}

export function renderFormation(g: GameState, j: JurisdictionId): string {
  const f = formationOf(g, j);
  if (!f) return "";
  const offers = f.pendingOffers.map((o) => {
    const mine = o.awaiting.includes(g.playerPartyId);
    const view = mine ? `\n${renderAssessment(g, assessTerms(g, o.agreement, g.playerPartyId))}` : "";
    return `  Offer ${o.agreement.id} from ${short(g, o.agreement.formateurId)}, awaiting ${parties(g, o.awaiting)}${mine ? " — YOUR ANSWER IS NEEDED" : ""}\n${renderTerms(g, o.agreement)}${view}`;
  });
  return section(`${place(g, j)}: government formation (round ${f.rounds + 1})`) + "\n" + (offers.join("\n") || "  No offers pending.");
}

/** Which organised interests back (+) or fight (−) something, e.g. "Unions ++, Business −−" (++ / −− for stakes of 0.7 or more). */
export function interestTag(stake: (def: InterestDefinition) => number): string {
  return INTERESTS.map((def) => ({ def, s: stake(def) })).filter((x) => x.s !== 0)
    .sort((a, b) => Math.abs(b.s) - Math.abs(a.s) || (a.def.id < b.def.id ? -1 : 1))
    .map(({ def, s }) => `${def.shortName} ${(s > 0 ? "+" : "−").repeat(Math.abs(s) >= 0.7 ? 2 : 1)}`).join(", ");
}

// --- Turn report ---------------------------------------------------------------------








export function renderTurnReport(g: GameState): string {
  const t = turnSummary(g);
  if (!t) return "";
  const own = t.own.map((o) => (o.applied ? `  ✓ ${o.text}` : `  ✗ ${o.text} — rejected: ${o.reason}`));
  const lines = (events: typeof t.home) => events.map((e) => `  ${e.text}`).join("\n");
  return section(`What happened in ${t.date}`) +
    `\nYour actions:\n${own.length ? own.join("\n") : "  (none)"}` +
    `\nOther parties:\n${t.others.map((o) => `  ${short(g, o.partyId)}: ${o.actions.join("; ")}`).join("\n") || "  (none)"}` +
    `\nFederal parliament and your party:\n${lines(t.home) || "  (quiet quarter)"}` +
    (t.states.length ? `\nIn the states:\n${lines(t.states)}` : "") +
    (t.abroad.length ? `\nAbroad:\n${lines(t.abroad)}` : "");
}


export function renderOverview(g: GameState, before?: IndicatorSnapshot): string {
  const formations = jurisdictionIds(g).filter((j) => formationOf(g, j)).map((j) => renderFormation(g, j));
  return [
    renderHeader(g),
    renderEconomy(g, before),
    renderFederal(g),
    ...formations,
    renderParties(g),
    renderStates(g),
    renderPlayerStatus(g),
  ].join("\n");
}

/** Approval of the player's governments, for the position summary. */
export function approvalLine(g: GameState, j: JurisdictionId): string {
  return `${place(g, j)} government approval ${pct(approvalOf(g, j))}`;
}
