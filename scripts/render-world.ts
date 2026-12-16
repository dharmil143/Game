/** Plain-text views of the world beyond Veridia. Read-outs only: no simulation logic. */
import {
  activeAgreements,
  activeDispute,
  allCountryIds,
  countryConfig,
  disagreement,
  foreignIds,
  getScenario,
  isOrganisationMember,
  organisationMembers,
  profileOf,
  recalled,
  recentNews,
  relationOf,
  sanctioning,
  strategicAlignment,
  tradeFlows,
  turnToDate,
  VERIDIA,
  type CountryId,
  type GameState,
  type GovernmentType,
  type InternationalAgreement,
} from "../src/simulation/index.js";
import { agreementLabel, describeEvent, money, nation, organisationName, pct, section, signed, table } from "./render.js";

const config = (g: GameState) => getScenario(g.scenarioId);
const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;
const GOVERNMENT: Record<GovernmentType, string> = {
  parliamentaryDemocracy: "parliamentary democracy",
  presidentialRepublic: "presidential republic",
  constitutionalMonarchy: "constitutional monarchy",
  absoluteMonarchy: "absolute monarchy",
  authoritarianRepublic: "authoritarian republic",
  oneParty: "one-party state",
};
export const relationLabel = (r: number) => `${Math.round(r) >= 0 ? "+" : ""}${Math.round(r) || 0} (${r > 50 ? "close" : r > 15 ? "friendly" : r > -15 ? "cool" : r > -50 ? "tense" : "hostile"})`;
const groupName = (g: GameState, id: CountryId, groupId: string) => countryConfig(config(g), id).groups.find((x) => x.id === groupId)?.name ?? groupId;
const ruling = (g: GameState, id: CountryId) => g.world.countries[id]!.rulingGroupIds.map((x) => groupName(g, id, x)).join(" + ");

/** Every country at a glance, Veridia first. */
export function renderWorldOverview(g: GameState): string {
  const rows = allCountryIds(g).map((id) => {
    const p = profileOf(g, config(g), id);
    const c = g.world.countries[id];
    return [
      nation(g, id),
      p.region + (p.neighbour && id !== VERIDIA ? " (neighbour)" : ""),
      c ? GOVERNMENT[c.governmentType] : "federal parliamentary",
      money(p.gdp),
      c ? pct(c.economy.growth) : pct(g.economy.realGrowth),
      c ? pct(c.economy.inflation) : pct(g.economy.inflation),
      Math.round(p.stability).toString(),
      Math.round(p.military).toString(),
      id === VERIDIA ? "—" : relationLabel(relationOf(g, VERIDIA, id).relations),
    ];
  });
  const prices = Object.entries(g.world.commodities).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(", ");
  return section("The world") + "\n" +
    table(["Country", "Region", "System", "GDP", "Growth", "Infl.", "Stab.", "Mil.", "Relations with Veridia"], rows, [0, 1, 2, 8]) +
    `\n  World cycle ${signed(g.world.cycle, 1)}pp · Veridia's export markets grow ${pct(g.economy.worldGrowth)} · commodity prices (100 = normal): ${prices}`;
}

/** Who governs each foreign country and how secure they are. */
export function renderForeignGovernments(g: GameState): string {
  const rows = foreignIds(g).map((id) => {
    const c = g.world.countries[id]!;
    return [
      nation(g, id), GOVERNMENT[c.governmentType], c.leader, date(g, c.leaderSince), ruling(g, id),
      c.nextElectionTurn === null ? "—" : `${date(g, c.nextElectionTurn)}${c.governmentType === "oneParty" ? " (congress)" : ""}`,
      Math.round(c.stability).toString(),
    ];
  });
  return section("Foreign governments") + "\n" + table(["Country", "System", "Leader", "Since", "Ruling group", "Next vote", "Stability"], rows, [0, 1, 2, 4]);
}

/** One country in full: politics, economy, interests, relations and commitments. */
export function renderCountryProfile(g: GameState, id: CountryId): string {
  const cfg = countryConfig(config(g), id);
  const c = g.world.countries[id]!;
  const p = profileOf(g, config(g), id);
  const groups = cfg.groups
    .map((x) => `${x.name}${c.rulingGroupIds.includes(x.id) ? " [governing]" : ""} ${pct((c.groupShares[x.id] ?? 0) * 100, 0)} — ${x.ideology.economic > 0.2 ? "market" : x.ideology.economic < -0.2 ? "statist" : "centrist"}, ${x.openness > 0.2 ? "open to trade" : x.openness < -0.2 ? "protectionist" : "mixed on trade"}, ${x.hawkishness > 0.6 ? "hawkish" : x.hawkishness < 0.35 ? "dovish" : "pragmatic"}`)
    .map((l) => `    ${l}`).join("\n");
  const relRows = allCountryIds(g).filter((o) => o !== id).map((o) => {
    const r = relationOf(g, id, o);
    const marks = [
      sanctioning(g, id, o) ? "sanctions it" : "", sanctioning(g, o, id) ? "sanctioned by it" : "",
      recalled(g, id, o) || recalled(g, o, id) ? "ambassador recalled" : "",
      activeDispute(g, id, o) ? `dispute ${Math.round(activeDispute(g, id, o)!.intensity * 100)}%` : "",
    ].filter(Boolean).join(", ");
    return [nation(g, o), relationLabel(r.relations), r.trust.toFixed(0), marks || "—"];
  });
  const orgs = config(g).world.organizations.filter((o) => isOrganisationMember(g, o.id, id)).map((o) => o.name).join(", ") || "none";
  const deals = activeAgreements(g).filter((a) => a.parties.includes(id)).map((a) => agreementLabel(g, a.id)).join("; ") || "none";
  return section(`${cfg.name}`) +
    `\n  ${GOVERNMENT[c.governmentType]} in the ${cfg.region}${cfg.neighbour ? ", bordering Veridia" : ""}. ${c.leader} has led since ${date(g, c.leaderSince)}; stability ${Math.round(c.stability)}/100.` +
    `\n  Population ${(c.economy.population / 1e6).toFixed(1)}M · GDP ${money(c.economy.gdp)} (${money(c.economy.gdp / c.economy.population)} per head) · growth ${pct(c.economy.growth)} · inflation ${pct(c.economy.inflation)} · unemployment ${pct(c.economy.unemployment)}` +
    `\n  Tariff ${pct(c.tariff * 100, 0)} · military ${Math.round(c.military)} · energy ${cfg.energyBalance > 0.05 ? "exporter" : cfg.energyBalance < -0.05 ? "importer" : "self-sufficient"} · main sectors: ${cfg.sectors.join(", ")}` +
    `\n  Interests: ${cfg.interests.join(", ")} · trade policy ${p.openness > 0.2 ? "open" : p.openness < -0.2 ? "protectionist" : "mixed"}, outlook ${p.hawkishness > 0.6 ? "hawkish" : p.hawkishness < 0.35 ? "dovish" : "pragmatic"}` +
    `\n  Political groups:\n${groups}` +
    `\n  Organisations: ${orgs}\n  Agreements: ${deals}\n` +
    table(["Relations with", "Relations", "Trust", "Notes"], relRows, [0, 1, 3]);
}

/** World growth, prices, and the channels by which they reach Veridia. */
export function renderInternationalEconomy(g: GameState): string {
  const rows = foreignIds(g).map((id) => {
    const c = g.world.countries[id]!;
    const sanctions = g.world.sanctions.filter((s) => s.endTurn === null && (s.by === id || s.target === id)).length;
    return [nation(g, id), money(c.economy.gdp), pct(c.economy.growth), pct(c.economy.inflation), pct(c.economy.unemployment), pct(c.tariff * 100, 0), sanctions ? `${sanctions}` : "—"];
  });
  const prices = Object.entries(g.world.commodities).map(([k, v]) => `    ${k.padEnd(7)} ${v.toFixed(0).padStart(4)}  ${v > 130 ? "shortage pricing" : v < 75 ? "glut" : v > 110 ? "elevated" : v < 90 ? "soft" : "normal"}`).join("\n");
  return section("International economy") + "\n" +
    table(["Country", "GDP", "Growth", "Inflation", "Unemp.", "Tariff", "Sanctions"], rows) +
    `\n  Global cycle ${signed(g.world.cycle, 1)}pp; rest-of-world import demand ${pct(g.world.restGrowth)}` +
    `\n  Commodity prices (real, 100 = normal):\n${prices}` +
    `\n  For Veridia: export markets grow ${pct(g.economy.worldGrowth)} a year; foreign goods enter on access ${(Object.values(g.world.trade).reduce((s, l) => s + l.importWeight * l.importAccess, 0)).toFixed(2)} (1 = normal); ` +
    `energy and food prices feed inflation and the energy, agriculture and manufacturing sectors.`;
}

/** Veridia's trade by partner. */
export function renderTrade(g: GameState): string {
  const flows = tradeFlows(g);
  const rows = flows.map((f) => {
    const link = g.world.trade[f.partnerId]!;
    const deal = f.partnerId === "rest" ? "" : activeAgreements(g).find((a) => a.kind === "trade" && a.parties.includes(VERIDIA) && a.parties.includes(f.partnerId));
    return [
      f.partnerId === "rest" ? "Rest of world" : nation(g, f.partnerId),
      money(f.exports), money(f.imports), money(f.balance),
      pct(link.exportWeight * 100), link.exportAccess.toFixed(2), link.importAccess.toFixed(2),
      deal ? `${Math.round(deal.terms.tariffCut * 100)}% tariff cut` : f.partnerId !== "rest" && sanctioning(g, f.partnerId, VERIDIA) ? "sanctions on us" : f.partnerId !== "rest" && sanctioning(g, VERIDIA, f.partnerId) ? "our sanctions" : "—",
    ];
  });
  const x = flows.reduce((s, f) => s + f.exports, 0);
  const m = flows.reduce((s, f) => s + f.imports, 0);
  return section("Veridia's trade (annual)") + "\n" +
    table(["Partner", "Exports", "Imports", "Balance", "Export share", "Our access", "Their access", "Terms"], rows, [0, 7]) +
    `\n  Total exports ${money(x)}, imports ${money(m)}, balance ${money(x - m)}. Exports and imports are part of GDP once, in the national accounts; partners only split them.`;
}

/** Veridia's standing with every country. */
export function renderRelations(g: GameState): string {
  const me = profileOf(g, config(g), VERIDIA);
  const rows = foreignIds(g).map((id) => {
    const r = relationOf(g, VERIDIA, id);
    const them = profileOf(g, config(g), id);
    const d = activeDispute(g, VERIDIA, id);
    const status = [
      sanctioning(g, VERIDIA, id) ? "we sanction" : "", sanctioning(g, id, VERIDIA) ? "sanctions us" : "",
      recalled(g, VERIDIA, id) ? "our ambassador recalled" : "", recalled(g, id, VERIDIA) ? "their ambassador recalled" : "",
      d ? `dispute: ${d.issue} (${Math.round(d.intensity * 100)}%)` : "",
      (g.world.talks[[VERIDIA, id].sort().join("|")] ?? 0) > 0.5 ? "talks under way" : "",
    ].filter(Boolean).join("; ");
    return [nation(g, id), relationLabel(r.relations), r.trust.toFixed(0), signed(strategicAlignment(me, them), 2), disagreement(me, them).toFixed(2), status || "—"];
  });
  return section("Veridia's diplomatic relations") + "\n" +
    table(["Country", "Relations", "Trust", "Alignment", "Disagreement", "Status"], rows, [0, 1, 5]) +
    `\n  Alignment −1..1 compares outlooks (democracy, trade, security); trust (0–100) grows when agreements are kept and falls with sanctions and broken deals.`;
}

const agreementLine = (g: GameState, a: InternationalAgreement) => {
  const term = a.endTurn === null ? (a.status === "active" ? "permanent" : "") : `until ${date(g, a.endTurn)}${a.terms.renewable ? ", renewable" : ""}`;
  const terms = a.kind === "trade" ? `${Math.round(a.terms.tariffCut * 100)}% tariff cut` : a.kind === "treaty" && a.terms.disputeId ? "settles a dispute" : "";
  return `  ${a.id}: ${agreementLabel(g, a.id)} — ${a.status}${a.startTurn !== null ? ` since ${date(g, a.startTurn)}` : ` (proposed ${date(g, a.proposedTurn)})`}${term ? `, ${term}` : ""}${terms ? `; ${terms}` : ""}`;
};

/** Agreements, treaties and memberships. */
export function renderTreaties(g: GameState, all = false): string {
  const mine = g.world.agreements.filter((a) => a.parties.includes(VERIDIA));
  const live = mine.filter((a) => a.status === "active" || a.status === "proposed" || a.status === "offered");
  const past = mine.filter((a) => !live.includes(a)).slice(-8);
  const orgs = config(g).world.organizations.map((o) => `  ${o.name} (${o.kind}): ${organisationMembers(g, o.id).map((m) => nation(g, m)).join(", ")}${isOrganisationMember(g, o.id, VERIDIA) ? " — Veridia is a member" : ""}`);
  const foreign = all ? g.world.agreements.filter((a) => a.status === "active" && !a.parties.includes(VERIDIA)).map((a) => agreementLine(g, a)) : [];
  return section("Treaties and agreements") +
    `\nVeridia's agreements:\n${live.map((a) => agreementLine(g, a)).join("\n") || "  (none)"}` +
    (past.length ? `\nEnded or refused:\n${past.map((a) => agreementLine(g, a)).join("\n")}` : "") +
    `\nOrganisations:\n${orgs.join("\n")}` +
    (all ? `\nAgreements between other countries:\n${foreign.join("\n") || "  (none)"}` : "");
}

/** Disputes, conflicts, emergencies and the last year of world developments. */
export function renderGeopolitics(g: GameState): string {
  const disputes = g.world.disputes.filter((d) => d.resolvedTurn === null)
    .map((d) => `  ${d.countryIds.map((c) => nation(g, c)).join("–")}: ${d.issue}, intensity ${Math.round(d.intensity * 100)}% (since ${date(g, d.startTurn)})`);
  const conflicts = g.world.conflicts.filter((c) => c.endedTurn === null)
    .map((c) => `  ${c.countryIds.map((x) => nation(g, x)).join(" vs ")}: intensity ${Math.round(c.intensity * 100)}% (since ${date(g, c.startTurn)})`);
  const h = g.world.healthEmergency;
  const recent = g.history.slice(-4).flatMap((r) => r.events.filter((e) => e.kind === "worldDevelopment" || (e.kind === "foreignPolitics" && e.change !== "congress") || (e.kind === "diplomacy" && (e.move === "sanctions" || e.move === "recall"))));
  return section("Geopolitics") +
    `\nDisputes:\n${disputes.join("\n") || "  (none)"}` +
    `\nArmed conflicts:\n${conflicts.join("\n") || "  (none)"}` +
    `\nHealth: ${h && h.endedTurn === null ? `an international health emergency since ${date(g, h.startTurn)} (severity ${Math.round(h.severity * 100)}%)` : "no international emergency"}` +
    `\nThe last year:\n${recent.map((e) => `  [${date(g, e.turn)}] ${describeEvent(g, e)}`).join("\n") || "  (quiet)"}`;
}

/** International news of the last year (derived from history, like all news). */
export function renderInternationalNews(g: GameState, quarters = 4): string {
  const news = recentNews(g, quarters).filter((n) => n.international);
  if (news.length === 0) return section("International news") + "\nLittle of note abroad.";
  return section("International news") + "\n" + news.slice(0, 14).map((n) => `  [${n.date}] ${n.headline}\n      ${n.summary}`).join("\n");
}

/** Pending items that need Veridia's attention, for the foreign-affairs menu. */
export function pendingForVeridia(g: GameState): InternationalAgreement[] {
  return g.world.agreements.filter((a) => (a.status === "proposed" || a.status === "offered") && a.parties.includes(VERIDIA));
}

export { organisationName };
