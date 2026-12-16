/** Plain-text rendering of a game state for the CLI. No simulation logic here. */
import {
  federalDebtToGdp,
  gdpPerCapita,
  jurisdictionIds,
  nationalGdp,
  nationalPopulation,
  nationalSupport,
  nationalUnemployment,
  officialOpposition,
  partiesOf,
  partyStatus,
  statesOf,
  turnToDate,
  type ActionOutcome,
  type GameEvent,
  type GameState,
  type IndicatorSnapshot,
} from "../src/simulation/index.js";

const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;
const money = (v: number) =>
  Math.abs(v) >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => `${(v / 1e6).toFixed(2)}M`;

function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join("  ");
  return [line(headers), widths.map((w) => "─".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

function section(title: string): string {
  return `\n━━ ${title} ${"━".repeat(Math.max(0, 70 - title.length))}`;
}

const short = (g: GameState, id: string) => g.parties[id]?.shortName ?? id;
const person = (g: GameState, id: string) => g.politicians[id]?.name ?? "—";

export function renderHeader(g: GameState): string {
  const player = g.parties[g.playerPartyId];
  return `\n${"═".repeat(74)}\n  REPUBLIC OF VERIDIA · ${turnToDate(g.turn, g.startYear).label} · turn ${g.turn}` +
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
    ["Central bank rate", pct(g.economy.policyRate, 2)],
    ["Federal debt / GDP", delta(federalDebtToGdp(g) * 100, before ? before.debtToGdp * 100 : undefined, pct)],
    ["Federal deficit (last quarter)", g.turn === 0 ? "—" : `${money(fb.lastDeficit)} (${pct((fb.lastDeficit * 4 * 100) / gdp)} of GDP, annualised)`],
    ["Federal government approval", delta(g.federal.approval, before?.federalApproval, pct)],
  ];
  return section("National economy") + "\n" + table(["Indicator", "Value"], rows);
}

export function renderFederal(g: GameState): string {
  const gov = g.federal.government;
  const leg = g.federal.parliament;
  const opp = officialOpposition(leg, gov);
  const rows = partiesOf(g)
    .filter((p) => (leg.seats[p.id] ?? 0) > 0)
    .sort((a, b) => (leg.seats[b.id] ?? 0) - (leg.seats[a.id] ?? 0))
    .map((p) => {
      const seats = leg.seats[p.id] ?? 0;
      const role = gov?.leadPartyId === p.id ? "Government (lead)" : gov?.partyIds.includes(p.id) ? "Government" : p.id === opp ? "Official Opposition" : "Opposition";
      return [p.name, String(seats), "█".repeat(Math.round(seats / 4)), role];
    });
  const govSeats = gov ? gov.partyIds.reduce((s, p) => s + (leg.seats[p] ?? 0), 0) : 0;
  return section(`Federal Parliament (${leg.totalSeats} seats, majority ${leg.majority})`) + "\n" +
    table(["Party", "Seats", "", "Role"], rows) +
    `\n\nGovernment: ${gov?.partyIds.map((p) => short(g, p)).join(" + ")} ${gov?.kind} coalition, ${govSeats} seats` +
    `\nPrime Minister: ${gov ? person(g, gov.headId) : "—"} (${gov ? short(g, gov.leadPartyId) : ""})` +
    `${gov?.priority ? ` · priority: ${gov.priority}` : ""}` +
    `\nLeader of the Opposition: ${opp ? `${person(g, g.parties[opp]!.leaderId)} (${short(g, opp)})` : "—"}` +
    `\nNext federal election: ${turnToDate(g.federal.nextElectionTurn, g.startYear).label}`;
}

export function renderParties(g: GameState, before?: IndicatorSnapshot): string {
  const support = nationalSupport(g);
  const rows = partiesOf(g).map((p) => {
    const led = jurisdictionIds(g).filter((j) => j !== "federal" && partyStatus(g, p.id, j) === "governing").length;
    const share = support[p.id];
    const was = before?.nationalSupport[p.id];
    const shareText = share === undefined ? "regional" : was === undefined ? pct(share * 100) : `${pct(was * 100)} → ${pct(share * 100)}`;
    return [
      `${p.id === g.playerPartyId ? "▶ " : "  "}${p.shortName} ${p.name}`,
      shareText,
      String(g.federal.parliament.seats[p.id] ?? 0),
      partyStatus(g, p.id, "federal"),
      String(led),
      money(p.cash),
      p.members.toLocaleString("en-US"),
    ];
  });
  return section("Parties") + "\n" + table(["Party", "National poll", "Fed. seats", "Federal status", "States led", "Cash", "Members"], rows);
}

export function renderStates(g: GameState): string {
  const rows = statesOf(g).map((s) => {
    const gov = s.government;
    return [
      s.name,
      millions(s.economy.population),
      money(s.economy.gdp),
      `$${Math.round(s.economy.gdp / s.economy.population).toLocaleString("en-US")}`,
      pct(s.economy.unemployment),
      pct(s.economy.realGrowth),
      pct((s.budget.debt / s.economy.gdp) * 100),
      gov ? gov.partyIds.map((p) => short(g, p)).join("+") : "—",
      gov ? person(g, gov.headId) : "—",
      pct(s.approval, 0),
      turnToDate(s.nextElectionTurn, g.startYear).label,
    ];
  });
  return section("States") + "\n" +
    table(["State", "Pop.", "GDP", "GDP/cap", "Unemp.", "Growth", "Debt/GDP", "Government", "Chief Minister", "Appr.", "Election"], rows);
}

export function renderPlayerStatus(g: GameState): string {
  const p = g.parties[g.playerPartyId]!;
  const rows = jurisdictionIds(g).map((j) => {
    const leg = j === "federal" ? g.federal.parliament : g.states[j]!.assembly;
    const support = j === "federal" ? nationalSupport(g)[p.id] : g.states[j]!.support[p.id];
    return [j === "federal" ? "Federal" : g.states[j]!.name, partyStatus(g, p.id, j), `${leg.seats[p.id] ?? 0}/${leg.totalSeats}`, support === undefined ? "—" : pct(support * 100)];
  });
  const factions = p.factions.map((f) => `${f.name} ${Math.round(f.strength * 100)}% (mood ${Math.round(f.satisfaction)})`).join(", ");
  return section(`Your party: ${p.name}`) + "\n" +
    `Leader: ${person(g, p.leaderId)} · Deputy: ${person(g, p.deputyLeaderId)} · Cash ${money(p.cash)} · ${p.members.toLocaleString("en-US")} members` +
    `\nFactions: ${factions}\nManifesto priorities: ${p.manifesto.priorities.join(", ")}\n\n` +
    table(["Jurisdiction", "Status", "Seats", "Poll"], rows);
}

function describeAction(g: GameState, o: ActionOutcome): string {
  const a = o.action;
  const who = short(g, a.partyId);
  const what =
    a.type === "campaign" ? `campaigned in ${a.stateId} (${money(a.amount)})`
      : a.type === "fundraise" ? "held a fundraising drive"
      : a.type === "setPriority" ? `set the ${a.jurisdictionId} government priority to ${a.area}`
      : `adjusted the ${a.jurisdictionId} budget (spending ${a.spendingChange >= 0 ? "+" : ""}${a.spendingChange}pp, revenue ${a.taxChange >= 0 ? "+" : ""}${a.taxChange}pp)`;
  return o.status === "applied" ? `  ✓ ${who} ${what}` : `  ✗ ${who}: ${what} — rejected: ${o.reason}`;
}

function describeEvent(g: GameState, e: GameEvent): string {
  if (e.kind === "electionHeld") {
    const r = g.elections.find((x) => x.id === e.electionId);
    const seats = r ? Object.entries(r.seats).filter(([, v]) => v > 0).sort(([, a], [, b]) => b - a).map(([p, v]) => `${short(g, p)} ${v}`).join(", ") : "";
    return `  🗳  ${e.jurisdictionId === "federal" ? "Federal" : g.states[e.jurisdictionId]?.name} election: ${seats}`;
  }
  return `  🏛  New ${e.jurisdictionId} government: ${e.partyIds.map((p) => short(g, p)).join(" + ")} (${e.governmentKind})`;
}

export function renderTurnReport(g: GameState): string {
  const record = g.history[g.history.length - 1];
  if (!record) return "";
  const mine = record.actions.filter((o) => o.action.partyId === g.playerPartyId);
  const others = record.actions.filter((o) => o.action.partyId !== g.playerPartyId);
  return section(`What happened in ${record.date}`) +
    `\nYour actions:\n${mine.length ? mine.map((o) => describeAction(g, o)).join("\n") : "  (none)"}` +
    `\nOther parties:\n${others.map((o) => describeAction(g, o)).join("\n") || "  (none)"}` +
    `\nEvents:\n${record.events.map((e) => describeEvent(g, e)).join("\n") || "  (no elections this quarter)"}`;
}

export function renderOverview(g: GameState, before?: IndicatorSnapshot): string {
  return [renderHeader(g), renderEconomy(g, before), renderFederal(g), renderParties(g, before), renderStates(g), renderPlayerStatus(g)].join("\n");
}
