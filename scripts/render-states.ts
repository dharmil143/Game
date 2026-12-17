/** Plain-text views of state politics and federal-state relations. Read-outs only: no simulation logic. */
import {
  branchMembers,
  electionCalendar,
  federalSupportIn,
  grievance,
  lastTwoElections,
  partyStatus,
  pollAverage,
  pollsOf,
  programmeGrants,
  relationsBase,
  statesOf,
  turnToDate,
  type GameState,
  type JurisdictionId,
  type StateId,
} from "../src/simulation/index.js";
import { renderBudget } from "./render-economy.js";
import { money, pct, person, place, renderBusiness, renderGovernment, section, short, statusLabel, table } from "./render.js";

const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;
const relationsLabel = (r: number) => `${r >= 0 ? "+" : ""}${r.toFixed(0)} (${r > 40 ? "cooperative" : r > 0 ? "cordial" : r > -40 ? "strained" : "hostile"})`;

/** Every state at a glance: who governs, how popular, when it votes, how it gets on with the federation, and where you stand. */
export function renderStatesOverview(g: GameState): string {
  const rows = statesOf(g).map((s) => {
    const gov = s.government;
    const poll = pollAverage(g, s.id);
    const leader = Object.keys(poll).sort((a, b) => poll[b]! - poll[a]!)[0];
    return [
      s.name,
      gov ? `${gov.partyIds.map((p) => short(g, p)).join("+")}${gov.supportPartyIds.length ? ` (cs ${gov.supportPartyIds.map((p) => short(g, p)).join("+")})` : ""}${gov.status === "caretaker" ? " [caretaker]" : ""} · ${gov.kind}` : "—",
      gov ? person(g, gov.headId) : "—",
      pct(s.approval, 0),
      date(g, s.nextElectionTurn),
      leader ? `${short(g, leader)} ${pct(poll[leader]! * 100, 0)}` : "—",
      relationsLabel(s.federalRelations),
      statusLabel(g, g.playerPartyId, s.id),
    ];
  });
  return section("State politics") + "\n" +
    table(["State", "Government", "Chief Minister", "Appr.", "Election", "Poll lead", "Relations with federation", "You"], rows, [0, 1, 2, 6, 7]);
}

/** Upcoming elections, soonest first, with the latest poll. */
export function renderElectionCalendar(g: GameState): string {
  const rows = electionCalendar(g).map(({ jurisdictionId: j, turn }) => {
    const poll = pollAverage(g, j);
    const top = Object.keys(poll).sort((a, b) => poll[b]! - poll[a]!).slice(0, 3).map((p) => `${short(g, p)} ${pct(poll[p]! * 100, 0)}`).join(", ");
    const firms = pollsOf(g, j).map((x) => {
      const lead = Object.keys(x.shares).sort((a, b) => x.shares[b]! - x.shares[a]!)[0]!;
      return `${x.name.split(" ")[0]} ${short(g, lead)} ${pct(x.shares[lead]! * 100, 0)}`;
    }).join(" · ");
    return [place(g, j), date(g, turn), `${turn - g.turn}q`, top, firms];
  });
  return section("Election calendar and polls") + "\n" + table(["Legislature", "Election", "In", "Poll average (top three)", "Each pollster's leader"], rows, [0, 3, 4]) +
    "\nPolls are what every party acts on. Each firm leans a little for or against some parties, and the whole industry can miss together; elections tell the truth.";
}

/** A state's parties: seats, polls, federal intention, organisation, leaders and manifestos. */
function renderStandings(g: GameState, stateId: StateId): string {
  const s = g.states[stateId]!;
  const poll = pollAverage(g, stateId);
  const polls = pollsOf(g, stateId);
  const last = lastTwoElections(g, stateId).latest;
  const rows = Object.keys(poll)
    .sort((a, b) => (poll[b] ?? 0) - (poll[a] ?? 0))
    .map((p) => {
      const party = g.parties[p]!;
      const b = party.branches[stateId];
      return [
        party.shortName,
        `${s.assembly.seats[p] ?? 0}/${s.assembly.totalSeats}`,
        last ? pct((last.votes[p] ?? 0) * 100) : "—",
        pct((poll[p] ?? 0) * 100),
        `${pct(Math.min(...polls.map((x) => x.shares[p] ?? 0)) * 100, 0)}–${pct(Math.max(...polls.map((x) => x.shares[p] ?? 0)) * 100, 0)}`,
        b ? `${b.organization.toFixed(0)}` : "—",
        b ? money(b.cash) : "—",
        Math.round(branchMembers(g, p, stateId)).toLocaleString("en-US"),
        person(g, party.stateLeaderIds[stateId] ?? ""),
        b ? b.priorities.slice(0, 3).join(", ") : "",
      ];
    });
  return section(`${s.name}: parties`) + "\n" +
    table(["Party", "Seats", "Last vote", "Poll average", "Pollsters' range", "Org.", "Branch cash", "Members", "State leader", "State manifesto"], rows, [0, 8, 9]);
}

/** How a state and the federation get on: relations, money, programmes and disputes. */
function renderStateRelations(g: GameState, stateId: StateId): string {
  const s = g.states[stateId]!;
  const grants = programmeGrants(g)[stateId] ?? 0;
  const progs = g.programmes.filter((p) => p.endedTurn === null).map((p) => {
    const part = p.participants.find((x) => x.stateId === stateId)!;
    return `  ${p.department} programme (${(p.grant * 100).toFixed(2)}pp grant, ${p.match.toFixed(2)}pp match, to ${date(g, p.endTurn)}): ${part.status}`;
  });
  const refused = g.policies.filter((p) => p.resistedBy.includes(stateId)).map((p) => p.title);
  const govLead = s.government?.leadPartyId;
  const case_ = govLead ? grievance(g, govLead, stateId, null) : null;
  return section(`${s.name} and the federation`) +
    `\nRelations ${relationsLabel(s.federalRelations)}, settling towards ${relationsBase(g, stateId).toFixed(0)} given who governs where` +
    `\nTransfers received last quarter ${money(s.budget.accounts.transfers * 4)}/yr (${money(s.budget.accounts.transfers * 4 / s.economy.population)} per resident), of which programme grants ${money(grants)}/yr` +
    (case_ ? `\nFunding grievance: ${case_.credible ? "credible" : "weak"} — ${case_.reason}` : "") +
    `\nFederal programmes:\n${progs.join("\n") || "  none running"}` +
    (refused.length ? `\nFederal policies the state refuses to implement: ${refused.join(", ")}` : "");
}

/** One state in full. */
export function renderStateDetail(g: GameState, stateId: StateId): string {
  return [
    renderStandings(g, stateId),
    renderGovernment(g, stateId),
    renderBusiness(g, stateId),
    renderBudget(g, stateId),
    renderStateRelations(g, stateId),
  ].join("\n");
}

/** Relations of every state with the federation, the programmes, and recent disputes. */
export function renderFederalRelations(g: GameState): string {
  const rows = statesOf(g).map((s) => [
    s.name, relationsLabel(s.federalRelations), relationsBase(g, s.id).toFixed(0),
    money(s.budget.accounts.transfers * 4 / s.economy.population),
    g.programmes.filter((p) => p.endedTurn === null && p.participants.some((x) => x.stateId === s.id && x.status === "member")).map((p) => p.department).join(", ") || "—",
  ]);
  const programmes = g.programmes.slice(-6).map((p) => {
    const members = p.participants.filter((x) => x.status === "member" || x.status === "suspended").map((x) => `${place(g, x.stateId)}${x.status === "suspended" ? " (suspended)" : ""}`);
    return `  ${p.department} — offered by ${short(g, p.partyId)} ${date(g, p.proposedTurn)}, ${p.endedTurn === null ? `runs to ${date(g, p.endTurn)}` : `ended ${date(g, p.endedTurn)}`}: ${members.join(", ") || "no members"}`;
  });
  const disputes = g.history.slice(-12).flatMap((r) => r.events).flatMap((e) => (e.kind === "federalChallenge"
    ? [`  ${date(g, e.turn)} ${place(g, e.stateId)} (${short(g, e.partyId)}): ${e.policyId ? `refused ${g.bills[e.policyId]?.title ?? e.policyId}` : "funding dispute"} — ${e.credible ? "credible" : "unconvincing"}`]
    : []));
  return section("Federal-state relations") + "\n" +
    table(["State", "Relations", "Baseline", "Transfers/resident/yr", "Programmes joined"], rows, [0, 1, 4]) +
    `\nProgrammes:\n${programmes.join("\n") || "  none yet"}` +
    `\nRecent disputes:\n${disputes.join("\n") || "  none"}`;
}

/** Where a party stands in every jurisdiction, with its state branches. */
export function renderBranches(g: GameState, partyId = g.playerPartyId): string {
  const party = g.parties[partyId]!;
  const rows = (["federal", ...statesOf(g).map((s) => s.id)] as JurisdictionId[]).map((j) => {
    const b = j === "federal" ? undefined : party.branches[j];
    return [
      place(g, j), statusLabel(g, partyId, j),
      j === "federal" ? person(g, party.leaderId) : person(g, party.stateLeaderIds[j] ?? ""),
      b ? b.organization.toFixed(0) : "—", b ? money(b.cash) : money(party.cash),
      b ? b.priorities.slice(0, 3).join(", ") : party.manifesto.priorities.slice(0, 3).join(", "),
    ];
  });
  const governs = statesOf(g).filter((s) => partyStatus(g, partyId, s.id) === "governing").length;
  return section(`${party.name}: positions and branches`) + `\nLeads ${governs} of ${statesOf(g).length} state governments; federally: ${statusLabel(g, partyId, "federal")}.\n` +
    table(["Jurisdiction", "Position", "Leader", "Org.", "Funds", "Priorities"], rows, [0, 1, 2, 5]);
}
