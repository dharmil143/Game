/** Plain-text rendering of a game state for the CLI. No simulation logic here: only selectors and engine read-outs. */
import {
  countryName,
  getScenario,
  VERIDIA,
  type CountryId,
  membersOf,
  approvalOf,
  assessTerms,
  findCrisis,
  severityLabel,
  RESPONSES,
  type CrisisMove,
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
  turnToDate,
  type ActionOutcome,
  type AgreementTerms,
  type Assessment,
  type Bill,
  type GameEvent,
  type GameState,
  type IndicatorSnapshot,
  type JurisdictionId,
  type PartyStatus,
  type VoteResult,
} from "../src/simulation/index.js";
import { INTERESTS, type InterestDefinition } from "../src/simulation/config/interests.js";

export const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;
export const money = (v: number): string =>
  v < 0 ? `−${money(-v)}`
    : v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString("en-US")}`;
const millions = (v: number) => `${(v / 1e6).toFixed(2)}M`;
export const signed = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}`;

/** A plain-text table; columns in `left` (by default the first) are left-aligned, the rest right-aligned. */
export function table(headers: string[], rows: string[][], left: readonly number[] = [0]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (cells: string[]) => cells.map((c, i) => (left.includes(i) ? c.padEnd(widths[i]!) : c.padStart(widths[i]!))).join("  ").trimEnd();
  return [line(headers), widths.map((w) => "─".repeat(w)).join("  "), ...rows.map(line)].join("\n");
}

export function section(title: string): string {
  return `\n━━ ${title} ${"━".repeat(Math.max(0, 70 - title.length))}`;
}

export const short = (g: GameState, id: string) => g.parties[id]?.shortName ?? id;

export const MOVE_LABELS: Record<CrisisMove, string> = {
  criticise: "criticised the government",
  alternative: "proposed an alternative response",
  support: "backed the government",
  challengeSpending: "challenged inadequate spending",
};

/** "Floods in Coastland", "Recession", "Corruption scandal (federal)". */
export function crisisName(g: GameState, id: string): string {
  const c = findCrisis(g, id);
  if (!c) return id;
  const where = c.stateIds.length === 1 ? ` in ${g.states[c.stateIds[0]!]?.name ?? c.stateIds[0]}` : c.jurisdictionId === "federal" ? "" : ` (${place(g, c.jurisdictionId)})`;
  return `${c.title.toLowerCase()}${where}`;
}

const STATUS_LABELS: Record<PartyStatus, string> = {
  governing: "leads the government",
  coalitionPartner: "coalition partner",
  supportParty: "confidence & supply",
  officialOpposition: "official opposition",
  opposition: "opposition",
  unrepresented: "no seats",
};
/** Readable label for a party's status in a jurisdiction. */
export const statusLabel = (g: GameState, partyId: string, j: JurisdictionId) => STATUS_LABELS[partyStatus(g, partyId, j)];
export const person = (g: GameState, id: string) => g.politicians[id]?.name ?? "—";
export const place = (g: GameState, j: JurisdictionId) => (j === "federal" ? "Federal" : g.states[j]?.name ?? j);
const parties = (g: GameState, ids: readonly string[]) => ids.map((p) => short(g, p)).join(" + ") || "—";
const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;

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

export function billLine(g: GameState, b: Bill): string {
  const fiscal = b.fiscalImpact === 0 ? "fiscally neutral" : `${b.fiscalImpact > 0 ? "costs" : "saves"} ${money(Math.abs(b.fiscalImpact))}/yr`;
  const start = b.kind === "budget" ? "" : `, implementation from ${date(g, b.implementationTurn)}`;
  return `${b.title} [${b.kind}, ${short(g, b.sponsorPartyId)}] — ${b.kind === "budget" ? b.area : `${b.effects.category}/${b.area}`}, ${fiscal}${start}`;
}

export function renderBill(g: GameState, b: Bill): string {
  return `  ${billLine(g, b)}\n    ${b.description}\n    Responsible: ${person(g, b.responsibleId)}` +
    `\n    + ${b.benefits.join("; ")}\n    − ${b.disadvantages.join("; ")}` +
    (b.amendments.length ? `\n    Amendments: ${b.amendments.map((a) => `${a.kind} by ${short(g, a.partyId)} ${a.passed ? "carried" : "lost"}`).join(", ")}` : "");
}

export function voteLine(g: GameState, r: VoteResult): string {
  const parts = r.byParty.map((v) => {
    const rebels = v.yes + v.no + v.abstain - v[v.whip];
    return `${short(g, v.partyId)} ${v.whip}${rebels ? ` (${rebels} rebel${rebels > 1 ? "s" : ""})` : ""}`;
  });
  return `${r.passed ? "CARRIED" : "DEFEATED"} ${r.yes}–${r.no}, ${r.abstain} abstained · ${parts.join(", ")}`;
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

export function describeAction(g: GameState, a: ActionOutcome["action"]): string {
  switch (a.type) {
    case "campaign": return `campaigned in ${a.stateId} (${money(a.amount)})`;
    case "fundraise": return "held a fundraising drive";
    case "introduceRepeal": return `introduced a repeal of the ${g.bills[a.policyId]?.title ?? a.policyId}`;
    case "setBudgetPackage": return `set the ${place(g, a.jurisdictionId)} budget package (spending ${signed(a.package.spendingChange, 2)}pp${a.package.focus ? ` on ${a.package.focus}` : ""}, revenue ${signed(a.package.taxChange, 2)}pp of GDP)`;
    case "reposition": return `moved the party line ${a.direction > 0 ? "up" : "down"} the ${a.axis} axis`;
    case "emphasise": return `made ${a.area} the party's headline issue`;
    case "setPriority": return `set the ${place(g, a.jurisdictionId)} government priority to ${a.area}`;
    case "adjustBudget": return `adjusted the ${place(g, a.jurisdictionId)} budget across the board (spending ${signed(a.spendingChange, 1)}pp, revenue ${signed(a.taxChange, 1)}pp of GDP)`;
    case "adjustSpending": return `changed ${place(g, a.jurisdictionId)} ${a.department} spending by ${signed(a.change, 2)}pp of GDP`;
    case "adjustTax": return `changed the ${place(g, a.jurisdictionId)} ${a.tax} rate by ${signed(a.change, 2)} points`;
    case "proposeGovernment": return `proposed a ${place(g, a.terms.jurisdictionId)} government: ${parties(g, a.terms.governingPartyIds)}${a.terms.supportPartyIds.length ? ` with ${parties(g, a.terms.supportPartyIds)} support` : ""}`;
    case "respondToOffer": return `${a.accept ? "accepted" : "declined"} offer ${a.agreementId}`;
    case "withdrawFromGovernment": return `withdrew from the ${place(g, a.jurisdictionId)} government`;
    case "renegotiate": return `proposed revised ${place(g, a.terms.jurisdictionId)} coalition terms`;
    case "introduceBill": return `introduced ${a.templateId} in ${place(g, a.jurisdictionId)}`;
    case "proposeAmendment": return `proposed to ${a.kind} ${g.bills[a.billId]?.title ?? a.billId}`;
    case "setWhip": return `whipped ${a.choice} on ${a.target.kind === "bill" ? g.bills[a.target.billId]?.title ?? a.target.billId : a.target.kind === "motion" ? `motion ${a.target.motionId}` : a.target.kind === "agreement" ? agreementLabel(g, a.target.agreementId) : `the ${place(g, a.target.jurisdictionId)} investiture`}`;
    case "tableMotion": return `tabled ${a.kind === "inquiry" || a.kind === "opposition" ? "an" : "a"} ${a.kind} motion in ${place(g, a.jurisdictionId)}${a.area ? ` on ${a.area}` : ""}`;
    case "askQuestion": return `asked questions on ${a.area} in ${place(g, a.jurisdictionId)}`;
    case "scrutinizeSpending": return `scrutinised ${place(g, a.jurisdictionId)} spending`;
    case "criticismCampaign": return `ran a ${money(a.amount)} campaign attacking the ${place(g, a.jurisdictionId)} government on ${a.area}`;
    case "appointShadowCabinet": return `appointed a ${place(g, a.jurisdictionId)} shadow cabinet`;
    case "challengeLeader": return `backed ${person(g, a.candidateId)} to challenge for the leadership`;
    case "endorseCandidate": return `endorsed ${person(g, a.candidateId)} in the leadership contest`;
    case "resignLeader": return `the leader stood down`;
    case "negotiateFaction": return `${a.concession === "priority" ? "adopted the priority of" : "consulted"} the ${g.parties[a.partyId]?.factions.find((f) => f.id === a.factionId)?.name ?? a.factionId}`;
    case "courtInterest": return `courted the ${INTERESTS.find((i) => i.id === a.interestId)?.name ?? a.interestId}`;
    case "setDiscipline": return `set the whip to ${a.regime}`;
    case "appointOfficial": return `appointed ${person(g, a.politicianId)} ${a.post === "deputy" ? "deputy leader" : `party ${a.post}`}`;
    case "selectCandidates": return `chose ${place(g, a.jurisdictionId)} candidates (${a.approach})`;
    case "organize": return a.kind === "visit" ? `sent the leader to ${place(g, a.stateId)}` : `funded ${a.kind} in ${place(g, a.stateId)} (${money(a.amount)})`;
    case "respondToCrisis": return `responded to the ${crisisName(g, a.crisisId)}: ${RESPONSES[a.response].title.toLowerCase()}`;
    case "crisisOpposition": return `${MOVE_LABELS[a.move]} on the ${crisisName(g, a.crisisId)}`;
    case "proposeProgramme": return `offered the states a ${a.department} programme (grant ${a.grant.toFixed(2)}pp of state GDP a year)`;
    case "answerProgramme": return `${a.accept ? "joined" : "declined"} the ${programmeName(g, a.programmeId)} in ${place(g, a.stateId)}`;
    case "challengeFederal": return a.policyId
      ? `refused to implement ${g.bills[a.policyId]?.title ?? a.policyId} in ${place(g, a.stateId)}`
      : `challenged the federal government over ${place(g, a.stateId)}'s funding`;
    case "proposeAgreement": return a.kind === "membership"
      ? `applied to join the ${organisationName(g, a.counterpartId)}`
      : `proposed a ${a.kind} agreement to ${nation(g, a.counterpartId)}${a.kind === "trade" ? ` (${Math.round(a.depth * 100)}% tariff cut)` : ""}`;
    case "answerAgreement": return `${a.accept ? "accepted" : "declined"} the ${agreementLabel(g, a.agreementId)}`;
    case "withdrawAgreement": return `withdrew from the ${agreementLabel(g, a.agreementId)}`;
    case "sanctions": return `${a.impose ? "imposed sanctions on" : "lifted sanctions on"} ${nation(g, a.countryId)}`;
    case "ambassador": return a.recall ? `recalled the ambassador from ${nation(g, a.countryId)}` : `sent the ambassador back to ${nation(g, a.countryId)}`;
    case "diplomaticTalks": return `opened talks with ${nation(g, a.countryId)}`;
    case "humanitarianAid": return `pledged ${money(a.amount)} a year in humanitarian aid to ${nation(g, a.countryId)}`;
  }
}

/** A country's name (Veridia included). */
export const nation = (g: GameState, id: CountryId) => countryName(getScenario(g.scenarioId), id);

export function organisationName(g: GameState, id: string): string {
  return getScenario(g.scenarioId).world.organizations.find((o) => o.id === id)?.name ?? id;
}

/** "trade agreement between Veridia and Calderra", "Veridia's membership of the …". */
export function agreementLabel(g: GameState, id: string): string {
  const ag = g.world.agreements.find((a) => a.id === id);
  if (!ag) return id.startsWith("member-") ? `${organisationName(g, id.slice(7))} membership` : id;
  if (ag.kind === "membership") return `${nation(g, ag.parties[0]!)} membership of the ${organisationName(g, ag.organizationId ?? "")}`;
  return `${{ trade: "trade agreement", partnership: "strategic partnership", treaty: "treaty", membership: "membership" }[ag.kind]} between ${ag.parties.map((p) => nation(g, p)).join(" and ")}`;
}

const MOVE_ICON: Record<string, string> = { sanctions: "⛔", liftSanctions: "🔓", recall: "🧳", restore: "🤝", aid: "🛟", talks: "💬", tariff: "🧾" };

export function programmeName(g: GameState, id: string): string {
  const p = g.programmes.find((x) => x.id === id);
  return p ? `federal ${p.department} programme` : id;
}

function outcomeLine(g: GameState, o: ActionOutcome): string {
  const what = describeAction(g, o.action);
  return o.status === "applied" ? `  ✓ ${what}` : `  ✗ ${what} — rejected: ${o.reason}`;
}

export function describeEvent(g: GameState, e: GameEvent): string {
  const bill = (id: string) => g.bills[id]?.title ?? id;
  switch (e.kind) {
    case "electionHeld": {
      const r = g.elections.find((x) => x.id === e.electionId);
      const seats = r ? Object.entries(r.seats).filter(([, v]) => v > 0).sort(([, a], [, b]) => b - a).map(([p, v]) => `${short(g, p)} ${v}`).join(", ") : "";
      return `🗳  ${place(g, e.jurisdictionId)} election: ${seats}`;
    }
    case "positioning": return `🧭 ${short(g, e.partyId)}: ${e.detail}${e.flipped ? " (seen as a flip-flop)" : ""}`;
    case "governmentFormed":
      return `🏛  New ${place(g, e.jurisdictionId)} government: ${parties(g, e.partyIds)} (${e.governmentKind})${e.supportPartyIds.length ? `, supported by ${parties(g, e.supportPartyIds)}` : ""}`;
    case "formationStarted": return `⏳ ${place(g, e.jurisdictionId)}: coalition talks begin (${e.reason})`;
    case "offerMade": return `✉  ${place(g, e.jurisdictionId)}: ${short(g, e.formateurId)} offers terms to ${parties(g, e.awaiting)} (answer next quarter)`;
    case "offerDeclined": return `✗  ${place(g, e.jurisdictionId)}: ${short(g, e.partyId)} blocked ${e.agreementId} — ${e.reason}`;
    case "investitureVote": return `⚖  ${place(g, e.jurisdictionId)} investiture of ${short(g, e.formateurId)}: ${voteLine(g, e.result)}`;
    case "governmentFell": return `💥 The ${place(g, e.jurisdictionId)} government fell (${e.reason})`;
    case "coalitionWithdrawal": return `🚪 ${short(g, e.partyId)} withdrew ${e.role === "partner" ? "from the" : "its confidence and supply from the"} ${place(g, e.jurisdictionId)} government`;
    case "renegotiation": return `🤝 ${place(g, e.jurisdictionId)}: ${short(g, e.partyId)} renegotiated the coalition agreement — ${e.accepted ? "agreed" : e.detail}`;
    case "snapElectionCalled": return `📣 Snap ${place(g, e.jurisdictionId)} election called for ${date(g, e.electionTurn)}`;
    case "billIntroduced": return `📜 Introduced: ${g.bills[e.billId] ? billLine(g, g.bills[e.billId]!) : e.billId}`;
    case "amendmentVote": return `✎  Amendment (${e.amendment}) by ${short(g, e.partyId)} to ${bill(e.billId)}: ${e.result.passed ? "carried" : "lost"} ${e.result.yes}–${e.result.no}`;
    case "billVote": return `📜 ${bill(e.billId)}: ${voteLine(g, e.result)}`;
    case "motionTabled": {
      const m = g.motions[e.motionId];
      return `📋 ${m ? `${short(g, m.partyId)} tabled a ${m.kind} motion in ${place(g, m.jurisdictionId)}${m.area ? ` on ${m.area}` : ""}` : e.motionId}`;
    }
    case "motionVote": {
      const m = g.motions[e.motionId];
      return `📋 ${m ? `${m.kind} motion (${short(g, m.partyId)})` : e.motionId}: ${voteLine(g, e.result)}`;
    }
    case "rebellion": return `⚡ ${e.rebels} ${short(g, e.partyId)} MPs rebelled on ${e.subject}`;
    case "parliamentaryActivity": return `🎙  ${short(g, e.partyId)} ${e.summary} (${place(g, e.jurisdictionId)}, impact ${signed(e.impact)})`;
    case "leaderChanged": return `👤 ${short(g, e.partyId)} has a new leader: ${person(g, e.politicianId)}`;
    case "leadershipChallenge":
      return e.challengerId ? `⚔  ${person(g, e.challengerId)} challenges ${person(g, e.incumbentId ?? "")} for the ${short(g, e.partyId)} leadership (${e.reason})` : `⚔  ${short(g, e.partyId)} leadership contest opens (${e.reason})`;
    case "leadershipElection": {
      const shares = Object.entries(e.shares).sort((a, b) => b[1] - a[1]).map(([c, s]) => `${person(g, c)} ${Math.round(s * 100)}%`).join(", ");
      const verdict = e.incumbentId === null ? "is elected leader" : e.winnerId === e.incumbentId ? "survives the challenge" : "ousts the leader";
      return `🗳  ${person(g, e.winnerId)} ${verdict} of the ${short(g, e.partyId)} (${shares})`;
    }
    case "leaderResigned": return `🚪 ${person(g, e.politicianId)} stands down as ${short(g, e.partyId)} leader (${e.reason}); ${person(g, e.interimId)} leads in the interim`;
    case "creditRating": return `${e.detail.includes("upgraded") ? "📈" : "📉"} ${e.detail} (market confidence ${Math.round(e.confidence)})`;
    case "interest": return `${e.move === "endorsed" ? "📣" : "🤝"} ${e.detail}`;
    case "factionDeal": return `🤝 ${short(g, e.partyId)} and the ${g.parties[e.partyId]?.factions.find((f) => f.id === e.factionId)?.name ?? e.factionId}: ${e.detail}`;
    case "candidatesSelected": {
      const disputed = e.disputedBy ? `; the ${g.parties[e.partyId]?.factions.find((f) => f.id === e.disputedBy)?.name ?? e.disputedBy} dispute the nominations` : "";
      return `📋 ${short(g, e.partyId)} chose ${place(g, e.jurisdictionId)} candidates (${e.approach}${e.automatic ? ", by default" : ""}): quality ${Math.round(e.quality)}${disputed}`;
    }
    case "careerChange": return `${person(g, e.politicianId)} (${short(g, e.partyId)}) ${e.started ? "becomes" : "leaves post as"} ${e.role}`;
    case "politicianRetired": return `👋 ${person(g, e.politicianId)} (${short(g, e.partyId)}) ${e.reason}; ${person(g, e.successorId)} comes in`;
    case "policyMilestone": return `⚙  ${e.summary} (${place(g, g.bills[e.billId]?.jurisdictionId ?? "federal")})`;
    case "crisisStarted": return `🚨 ${crisisName(g, e.crisisId)} (${severityLabel(e.severity)})`;
    case "crisisChanged": return `🚨 ${crisisName(g, e.crisisId)} is ${e.to === "escalating" ? "escalating" : "stabilising"} (${severityLabel(e.severity)})`;
    case "crisisResolved": return `✅ ${crisisName(g, e.crisisId)} is over: ${e.outcome}`;
    case "crisisResponse": return `🛟 ${short(g, e.partyId)} (${place(g, e.jurisdictionId)}): ${RESPONSES[e.response].title.toLowerCase()} for the ${crisisName(g, e.crisisId)} — ${e.result}`;
    case "crisisOpposition": return `📢 ${short(g, e.partyId)} ${MOVE_LABELS[e.move]} on the ${crisisName(g, e.crisisId)} (impact ${signed(e.impact)})`;
    case "ministerResigned": return `🚪 ${person(g, e.politicianId)} (${short(g, e.partyId)}) resigned from the ${place(g, e.jurisdictionId)} cabinet`;
    case "programmeProposed": return `🤝 ${short(g, e.partyId)} offers the states a ${programmeName(g, e.programmeId)} (answers due next quarter)`;
    case "programmeAnswer": return `🤝 ${place(g, e.stateId)} ${e.accepted ? "joins" : "declines"} the ${programmeName(g, e.programmeId)}`;
    case "programmeCompliance": return e.complying
      ? `✅ ${place(g, e.stateId)} meets the ${programmeName(g, e.programmeId)} conditions again: the grant resumes`
      : `⛔ ${place(g, e.stateId)} cut its own spending below the ${programmeName(g, e.programmeId)} conditions: the grant is suspended`;
    case "programmeEnded": return `🤝 The ${programmeName(g, e.programmeId)} has ended`;
    case "federalChallenge": return `⚔  ${short(g, e.partyId)} (${place(g, e.stateId)}) ${e.policyId ? `refuses to implement ${g.bills[e.policyId]?.title ?? e.policyId}` : "takes on the federal government over funding"} — ${e.credible ? "a case that resonates" : "voters are unconvinced"} (impact ${signed(e.impact)})`;
    case "foreignPolitics": return `🌐 ${nation(g, e.countryId)}: ${e.detail}${e.change === "election" || e.change === "coup" || e.change === "revolution" || e.change === "leader" ? ` — ${e.leader} leads` : ""}`;
    case "diplomacy": return e.move === "tariff" ? `${MOVE_ICON.tariff} ${nation(g, e.by)} ${e.detail}` : `${MOVE_ICON[e.move]} ${nation(g, e.by)} → ${nation(g, e.target)}: ${e.detail}`;
    case "agreementUpdate": return `📜 ${agreementLabel(g, e.agreementId)}: ${e.status === "ratificationFailed" ? "ratification failed" : e.status} — ${e.detail}`;
    case "ratificationVote": return `🗳  Ratification of the ${agreementLabel(g, e.agreementId)}: ${voteLine(g, e.result)}`;
    case "worldDevelopment": return `🌍 ${e.countryIds.length ? `${e.countryIds.map((c) => nation(g, c)).join("–")}: ` : ""}${e.detail}`;
    case "stateElectionVerdict": return `${e.swing >= 0 ? "📈" : "📉"} ${short(g, e.partyId)} ${signed(e.swing, 1)} points in ${place(g, e.stateId)}: ${e.detail}`;
  }
}

const jurisdictionOf = (g: GameState, e: GameEvent): JurisdictionId | null => {
  if ("jurisdictionId" in e) return e.jurisdictionId;
  if (e.kind === "ratificationVote") return "federal";
  if ("billId" in e) return g.bills[e.billId]?.jurisdictionId ?? null;
  if ("motionId" in e) return g.motions[e.motionId]?.jurisdictionId ?? null;
  if ("crisisId" in e) return findCrisis(g, e.crisisId)?.jurisdictionId ?? null;
  if ("stateId" in e) return e.stateId;
  if ("programmeId" in e) return "federal";
  return null;
};

const involvesPlayer = (g: GameState, e: GameEvent) =>
  ("partyId" in e && e.partyId === g.playerPartyId) ||
  ("awaiting" in e && e.awaiting.includes(g.playerPartyId)) ||
  ("partyIds" in e && e.partyIds.includes(g.playerPartyId));

export function renderTurnReport(g: GameState): string {
  const record = g.history[g.history.length - 1];
  if (!record) return "";
  const mine = record.actions.filter((o) => o.action.partyId === g.playerPartyId);
  const byParty = new Map<string, string[]>();
  for (const o of record.actions) {
    if (o.action.partyId === g.playerPartyId || o.status !== "applied") continue;
    const list = byParty.get(o.action.partyId) ?? [];
    list.push(describeAction(g, o.action));
    byParty.set(o.action.partyId, list);
  }
  const federal = record.events.filter((e) => jurisdictionOf(g, e) === "federal" || involvesPlayer(g, e));
  const abroad = record.events.filter((e) => isWorldEvent(e) && notable(e));
  const elsewhere = record.events.filter((e) => !federal.includes(e) && !isWorldEvent(e) && e.kind !== "parliamentaryActivity" && e.kind !== "amendmentVote");
  return section(`What happened in ${record.date}`) +
    `\nYour actions:\n${mine.length ? mine.map((o) => outcomeLine(g, o)).join("\n") : "  (none)"}` +
    `\nOther parties:\n${[...byParty].map(([p, list]) => `  ${short(g, p)}: ${list.join("; ")}`).join("\n") || "  (none)"}` +
    `\nFederal parliament and your party:\n${federal.map((e) => `  ${describeEvent(g, e)}`).join("\n") || "  (quiet quarter)"}` +
    (elsewhere.length ? `\nIn the states:\n${elsewhere.map((e) => `  ${describeEvent(g, e)}`).join("\n")}` : "") +
    (abroad.length ? `\nAbroad:\n${abroad.map((e) => `  ${describeEvent(g, e)}`).join("\n")}` : "");
}

const isWorldEvent = (e: GameEvent) => e.kind === "foreignPolitics" || e.kind === "diplomacy" || e.kind === "agreementUpdate" || e.kind === "worldDevelopment";
/** Routine talks, tariffs and renewals between other countries stay off the turn report (the world screens list them). */
const notable = (e: GameEvent) =>
  e.kind === "diplomacy" ? e.by === VERIDIA || e.target === VERIDIA || (e.move !== "talks" && e.move !== "tariff")
    : e.kind === "agreementUpdate" ? e.status !== "renewed" || e.agreementId.includes(VERIDIA)
      : true;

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
