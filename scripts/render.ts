/** Plain-text rendering of a game state for the CLI. No simulation logic here: only selectors and engine read-outs. */
import {
  membersOf,
  approvalOf,
  assessTerms,
  confidenceSeats,
  federalDebtToGdp,
  formationOf,
  gdpPerCapita,
  governmentOf,
  jurisdictionIds,
  legislatureOf,
  nationalGdp,
  nationalOutputGap,
  nationalPopulation,
  nationalSupport,
  pollAverage,
  temperamentLabel,
  temperamentOf,
  pollIn,
  pollsOf,
  nationalUnemployment,
  nextElectionOf,
  officialOpposition,
  partiesOf,
  partyStatus,
  responsibilities,
  statesOf,
  supportIn,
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
} from "../src/presentation/index.js";

export {
  agreementLabel, billLine, crisisName, describeAction, describeEvent, money, MOVE_LABELS, nation, organisationName, pct, person, place,
  programmeName, short, signed, statusLabel, voteLine,
};

const millions = (v: number) => `${(v / 1e6).toFixed(2)}M`;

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
  const fb = g.federal.budget;
  const gdp = nationalGdp(g);
  const delta = (now: number, then: number | undefined, fmt: (v: number) => string) =>
    then === undefined ? fmt(now) : `${fmt(then)} → ${fmt(now)}`;
  const rows: string[][] = [
    ["Population", delta(nationalPopulation(g), before?.population, millions)],
    ["GDP (annual)", delta(gdp, before?.gdp, money)],
    ["GDP per capita", delta(gdpPerCapita(g), before?.gdpPerCapita, (v) => `$${Math.round(v).toLocaleString("en-US")}`)],
    ["Real growth (annualised)", delta(g.economy.realGrowth, before?.realGrowth, (v) => pct(v, 2))],
    ["Unemployment", delta(nationalUnemployment(g), before?.unemployment, (v) => pct(v, 2))],
    ["Inflation", delta(g.economy.inflation, before?.inflation, (v) => pct(v, 2))],
    ["Central bank rate", delta(g.economy.policyRate, before?.policyRate, (v) => pct(v, 2))],
    ["Output gap (GDP vs potential)", pct(nationalOutputGap(g) * 100, 2)],
    ["Federal debt / GDP", delta(federalDebtToGdp(g) * 100, before ? before.debtToGdp * 100 : undefined, pct)],
    ["Federal deficit (last quarter)", `${money(fb.accounts.deficit)} (${pct((fb.accounts.deficit * 4 * 100) / gdp)} of GDP, annualised)`],
    ["Federal government approval", delta(g.federal.approval, before?.federalApproval, pct)],
  ];
  return section("National economy") + "\n" + table(["Indicator", "Value"], rows);
}

/** One-line description of who governs a jurisdiction. */
export function governmentLine(g: GameState, j: JurisdictionId): string {
  const gov = governmentOf(g, j);
  if (!gov) return "no government";
  const support = gov.supportPartyIds.length ? ` with confidence and supply from ${parties(g, gov.supportPartyIds)}` : "";
  const status = gov.status === "caretaker" ? " — CARETAKER while a new government is formed" : "";
  return `${parties(g, gov.partyIds)} (${gov.kind}${support}), ${confidenceSeats(g, j)}/${legislatureOf(g, j).totalSeats} seats${status}`;
}

export function renderLegislature(g: GameState, j: JurisdictionId): string {
  const gov = governmentOf(g, j);
  const leg = legislatureOf(g, j);
  const opp = officialOpposition(leg, gov);
  const rows = partiesOf(g)
    .filter((p) => (leg.seats[p.id] ?? 0) > 0)
    .sort((a, b) => (leg.seats[b.id] ?? 0) - (leg.seats[a.id] ?? 0))
    .map((p) => {
      const seats = leg.seats[p.id] ?? 0;
      const role = gov?.leadPartyId === p.id ? "Government (lead)"
        : gov?.partyIds.includes(p.id) ? "Government"
        : gov?.supportPartyIds.includes(p.id) ? "Confidence & supply"
        : p.id === opp ? "Official Opposition" : "Opposition";
      return [`${p.id === g.playerPartyId ? "▶ " : "  "}${p.name}`, String(seats), "█".repeat(Math.round((seats / leg.totalSeats) * 50)), role];
    });
  const head = j === "federal" ? "Prime Minister" : "Chief Minister";
  const title = j === "federal" ? `Federal Parliament (${leg.totalSeats} seats, majority ${leg.majority})` : `${place(g, j)} Assembly (${leg.totalSeats} seats, majority ${leg.majority})`;
  const formation = formationOf(g, j);
  return section(title) + "\n" + table(["Party", "Seats", "", "Role"], rows) +
    `\n\nGovernment: ${governmentLine(g, j)}` +
    `\n${head}: ${gov ? `${person(g, gov.headId)} (${short(g, gov.leadPartyId)})` : "—"}${gov?.priority ? ` · priority: ${gov.priority}` : ""}` +
    `\nLeader of the Opposition: ${opp ? `${person(g, g.parties[opp]!.leaderId)} (${short(g, opp)})` : "—"}` +
    (formation ? `\nGovernment formation: round ${formation.rounds + 1}, since ${date(g, formation.startedTurn)}` : "") +
    `\nNext election: ${date(g, nextElectionOf(g, j))}`;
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

export function renderParties(g: GameState, before?: IndicatorSnapshot): string {
  const support = pollAverage(g, "federal");
  const polls = pollsOf(g, "federal");
  const rows = partiesOf(g).map((p) => {
    const led = jurisdictionIds(g).filter((j) => j !== "federal" && partyStatus(g, p.id, j) === "governing").length;
    const share = support[p.id];
    const range = polls.map((x) => (x.shares[p.id] ?? 0) * 100);
    const shareText = share === undefined ? "—" : `${pct(share * 100)} (${Math.min(...range).toFixed(0)}–${Math.max(...range).toFixed(0)})`;
    return [
      `${p.id === g.playerPartyId ? "▶ " : "  "}${p.shortName} ${p.name}`,
      shareText,
      String(g.federal.parliament.seats[p.id] ?? 0),
      statusLabel(g, p.id, "federal"),
      String(led),
      String(Math.round(p.credibility)),
      money(p.cash),
      temperamentLabel(temperamentOf(g, p)),
    ];
  });
  return section("Parties") + "\n" + table(["Party", "Poll average (range)", "Fed. seats", "Federal status", "States led", "Credibility", "Cash", "Style (from ideology, leader, size and polls)"], rows, [0, 7]);
}

export function renderStates(g: GameState): string {
  const rows = statesOf(g).map((s) => {
    const gov = s.government;
    return [
      s.name,
      millions(s.economy.population),
      money(s.economy.gdp),
      pct(s.economy.unemployment),
      pct(s.economy.realGrowth),
      pct((s.budget.debt / s.economy.gdp) * 100),
      gov ? `${parties(g, gov.partyIds)}${gov.supportPartyIds.length ? ` (cs: ${parties(g, gov.supportPartyIds)})` : ""}${gov.status === "caretaker" ? " [caretaker]" : ""}` : "—",
      gov ? person(g, gov.headId) : "—",
      pct(s.approval, 0),
      date(g, s.nextElectionTurn),
    ];
  });
  return section("States") + "\n" +
    table(["State", "Pop.", "GDP", "Unemp.", "Growth", "Debt/GDP", "Government", "Chief Minister", "Appr.", "Election"], rows);
}

export function renderPlayerStatus(g: GameState): string {
  const p = g.parties[g.playerPartyId]!;
  const rows = jurisdictionIds(g).map((j) => {
    const leg = legislatureOf(g, j);
    const contested = j === "federal" ? p.contestsFederalElections : p.scope === "national" || p.homeStateId === j;
    return [place(g, j), statusLabel(g, p.id, j), `${leg.seats[p.id] ?? 0}/${leg.totalSeats}`, contested ? pct(pollIn(g, p.id, j) * 100) : "—"];
  });
  const factions = p.factions.map((f) => `${f.name} ${Math.round(f.strength * 100)}% (mood ${Math.round(f.satisfaction)})`).join(", ");
  const shadow = p.shadowCabinets.federal;
  return section(`Your party: ${p.name}`) + "\n" +
    `Leader: ${person(g, p.leaderId)} · Deputy: ${person(g, p.deputyLeaderId)} · Cash ${money(p.cash)} · ${membersOf(p).toLocaleString("en-US")} members` +
    `\nCredibility ${Math.round(p.credibility)}/100 · Discipline ${Math.round(p.discipline * 100)}%` +
    `\nFactions: ${factions}\nManifesto priorities: ${p.manifesto.priorities.join(", ")}` +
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
    renderParties(g, before),
    renderStates(g),
    renderPlayerStatus(g),
  ].join("\n");
}

/** Approval of the player's governments, for the position summary. */
export function approvalLine(g: GameState, j: JurisdictionId): string {
  return `${place(g, j)} government approval ${pct(approvalOf(g, j))}`;
}
