/**
 * The world as Veridia's foreign ministry sees it, as plain data: every country's government and economy,
 * relations and trust with Veridia, trade by partner, agreements, organisations, disputes and conflicts, and
 * international news. All of it is the engine's world simulation, read through its selectors.
 */
import {
  VERIDIA,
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
  relationOf,
  sanctioning,
  strategicAlignment,
  tradeFlows,
  type CountryId,
  type GameState,
  type GovernmentType,
  type InternationalAgreement,
  type OrganizationKind,
  type StrategicInterest,
} from "../simulation/index.js";
import { describeEvent } from "./describe.js";
import { agreementLabel, date, nation } from "./format.js";
import { READABLE, SECTOR_LABELS, capital } from "./labels.js";

export const GOVERNMENT_LABELS: Record<GovernmentType, string> = {
  parliamentaryDemocracy: "Parliamentary democracy", presidentialRepublic: "Presidential republic", constitutionalMonarchy: "Constitutional monarchy",
  absoluteMonarchy: "Absolute monarchy", authoritarianRepublic: "Authoritarian republic", oneParty: "One-party state",
};

/** −100..100 relations in a word. */
const INTEREST_LABELS: Record<StrategicInterest, string> = {
  openTrade: "Open trade", protectedIndustry: "Protecting its industry", energyExports: "Selling energy abroad", energySecurity: "Secure energy supplies",
  regionalSecurity: "Regional security", regionalInfluence: "Influence in its region", globalInfluence: "Global influence", humanRights: "Human rights", territory: "Territorial claims",
};
const ORGANISATION_KIND_LABELS: Record<OrganizationKind, string> = { tradeBloc: "Trade bloc", global: "Global body", security: "Security alliance" };

export const relationWord = (r: number): string => (r > 50 ? "Close" : r > 15 ? "Friendly" : r > -15 ? "Cool" : r > -50 ? "Tense" : "Hostile");

export interface CountryView {
  id: CountryId;
  name: string;
  region: string;
  neighbour: boolean;
  system: string;
  leader: string;
  leaderSince: string;
  ruling: string;
  nextVote: string | null;
  stability: number;
  military: number;
  population: number;
  gdp: number;
  growth: number;
  inflation: number;
  unemployment: number;
  tariff: number;
  sectors: string[];
  interests: string[];
  outlook: { trade: string; security: string };
  groups: Array<{ name: string; share: number; governing: boolean; leaning: string }>;
  relations: number;
  relationWord: string;
  trust: number;
  alignment: number;
  disagreement: number;
  /** Sanctions, recalled ambassadors, disputes, talks: what is going on between it and Veridia. */
  status: string[];
  organisations: string[];
  agreements: string[];
}

export interface TradeRow {
  partner: string;
  exports: number;
  imports: number;
  balance: number;
  exportShare: number;
  terms: string | null;
}

export interface AgreementRow {
  id: string;
  label: string;
  kind: string;
  status: string;
  since: string;
  term: string | null;
  terms: string | null;
  /** It awaits Veridia's answer or parliament's ratification. */
  pending: boolean;
}

export interface WorldView {
  countries: CountryView[];
  veridia: { gdp: number; growth: number; inflation: number };
  cycle: number;
  exportMarketGrowth: number;
  commodities: Array<{ name: string; price: number; word: string }>;
  trade: { rows: TradeRow[]; exports: number; imports: number; balance: number };
  agreements: { live: AgreementRow[]; past: AgreementRow[] };
  organisations: Array<{ name: string; kind: string; members: string[]; veridiaMember: boolean }>;
  disputes: Array<{ between: string; issue: string; intensity: number; since: string }>;
  conflicts: Array<{ between: string; intensity: number; since: string }>;
  healthEmergency: string | null;
  /** International events of the last year, newest first. */
  developments: Array<{ date: string; text: string }>;
}

const STATUS_LABELS: Record<InternationalAgreement["status"], string> = {
  proposed: "Proposed, awaiting an answer", offered: "Offered to Veridia", active: "In force", rejected: "Refused", expired: "Expired", withdrawn: "Withdrawn",
};

function agreementRow(g: GameState, a: InternationalAgreement): AgreementRow {
  return {
    id: a.id,
    label: capital(agreementLabel(g, a.id)),
    kind: capital(READABLE.agreementKind(a.kind)),
    status: STATUS_LABELS[a.status],
    since: a.startTurn !== null ? `Since ${date(g, a.startTurn)}` : `Proposed ${date(g, a.proposedTurn)}`,
    term: a.endTurn === null ? (a.status === "active" ? "Permanent" : null) : `Until ${date(g, a.endTurn)}${a.terms.renewable ? ", renewable" : ""}`,
    terms: a.kind === "trade" ? `${Math.round(a.terms.tariffCut * 100)}% tariff cut` : a.kind === "treaty" && a.terms.disputeId ? "Settles a dispute" : null,
    pending: a.status === "proposed" || a.status === "offered",
  };
}

const sectorName = (s: string) => SECTOR_LABELS[s as keyof typeof SECTOR_LABELS] ?? capital(s);

export function worldView(g: GameState): WorldView {
  const config = getScenario(g.scenarioId);
  const me = profileOf(g, config, VERIDIA);
  const countries = foreignIds(g).map((id): CountryView => {
    const cfg = countryConfig(config, id);
    const c = g.world.countries[id]!;
    const p = profileOf(g, config, id);
    const r = relationOf(g, VERIDIA, id);
    const d = activeDispute(g, VERIDIA, id);
    const status = [
      sanctioning(g, VERIDIA, id) ? "Veridia sanctions it" : "", sanctioning(g, id, VERIDIA) ? "It sanctions Veridia" : "",
      recalled(g, VERIDIA, id) ? "Our ambassador recalled" : "", recalled(g, id, VERIDIA) ? "Their ambassador recalled" : "",
      d ? `Dispute over ${d.issue} (${Math.round(d.intensity * 100)}%)` : "",
      (g.world.talks[[VERIDIA, id].sort().join("|")] ?? 0) > 0.5 ? "Talks under way" : "",
    ].filter(Boolean);
    return {
      id,
      name: cfg.name,
      region: cfg.region,
      neighbour: cfg.neighbour,
      system: GOVERNMENT_LABELS[c.governmentType],
      leader: c.leader,
      leaderSince: date(g, c.leaderSince),
      ruling: c.rulingGroupIds.map((x) => cfg.groups.find((grp) => grp.id === x)?.name ?? "the ruling group").join(" + "),
      nextVote: c.nextElectionTurn === null ? null : `${date(g, c.nextElectionTurn)}${c.governmentType === "oneParty" ? " (party congress)" : ""}`,
      stability: c.stability,
      military: c.military,
      population: c.economy.population,
      gdp: c.economy.gdp,
      growth: c.economy.growth,
      inflation: c.economy.inflation,
      unemployment: c.economy.unemployment,
      tariff: c.tariff,
      sectors: cfg.sectors.map(sectorName),
      interests: cfg.interests.map((i) => INTEREST_LABELS[i]),
      outlook: {
        trade: p.openness > 0.2 ? "Open to trade" : p.openness < -0.2 ? "Protectionist" : "Mixed on trade",
        security: p.hawkishness > 0.6 ? "Hawkish" : p.hawkishness < 0.35 ? "Dovish" : "Pragmatic",
      },
      groups: cfg.groups.map((x) => ({
        name: x.name, share: c.groupShares[x.id] ?? 0, governing: c.rulingGroupIds.includes(x.id),
        leaning: `${x.ideology.economic > 0.2 ? "pro-market" : x.ideology.economic < -0.2 ? "statist" : "centrist"}, ${x.openness > 0.2 ? "open to trade" : x.openness < -0.2 ? "protectionist" : "mixed on trade"}, ${x.hawkishness > 0.6 ? "hawkish" : x.hawkishness < 0.35 ? "dovish" : "pragmatic"}`,
      })),
      relations: r.relations,
      relationWord: relationWord(r.relations),
      trust: r.trust,
      alignment: strategicAlignment(me, p),
      disagreement: disagreement(me, p),
      status,
      organisations: config.world.organizations.filter((o) => isOrganisationMember(g, o.id, id)).map((o) => o.name),
      agreements: activeAgreements(g).filter((a) => a.parties.includes(id)).map((a) => capital(agreementLabel(g, a.id))),
    };
  });
  const flows = tradeFlows(g);
  const mine = g.world.agreements.filter((a) => a.parties.includes(VERIDIA));
  const live = mine.filter((a) => a.status === "active" || a.status === "proposed" || a.status === "offered");
  const h = g.world.healthEmergency;
  const developments: WorldView["developments"] = [];
  for (const r of g.history.slice(-4).reverse()) {
    for (const e of r.events) {
      const relevant = e.kind === "worldDevelopment" || (e.kind === "foreignPolitics" && e.change !== "congress") || (e.kind === "diplomacy" && (e.by === VERIDIA || e.target === VERIDIA || e.move === "sanctions" || e.move === "recall")) || (e.kind === "agreementUpdate" && e.agreementId.includes(VERIDIA)) || e.kind === "ratificationVote";
      if (relevant) developments.push({ date: r.date, text: describeEvent(g, e, READABLE) });
    }
  }
  return {
    countries,
    veridia: { gdp: profileOf(g, config, VERIDIA).gdp, growth: g.economy.realGrowth, inflation: g.economy.inflation },
    cycle: g.world.cycle,
    exportMarketGrowth: g.economy.worldGrowth,
    commodities: Object.entries(g.world.commodities).map(([k, v]) => ({
      name: capital(k), price: v, word: v > 130 ? "Shortage pricing" : v < 75 ? "Glut" : v > 110 ? "Elevated" : v < 90 ? "Soft" : "Normal",
    })),
    trade: {
      rows: flows.map((f) => {
        const link = g.world.trade[f.partnerId]!;
        const deal = f.partnerId === "rest" ? undefined : activeAgreements(g).find((a) => a.kind === "trade" && a.parties.includes(VERIDIA) && a.parties.includes(f.partnerId));
        return {
          partner: f.partnerId === "rest" ? "Rest of the world" : nation(g, f.partnerId),
          exports: f.exports, imports: f.imports, balance: f.balance, exportShare: link.exportWeight,
          terms: deal ? `${Math.round(deal.terms.tariffCut * 100)}% tariff cut` : f.partnerId !== "rest" && sanctioning(g, f.partnerId, VERIDIA) ? "They sanction us" : f.partnerId !== "rest" && sanctioning(g, VERIDIA, f.partnerId) ? "We sanction them" : null,
        };
      }),
      exports: flows.reduce((s, f) => s + f.exports, 0),
      imports: flows.reduce((s, f) => s + f.imports, 0),
      balance: flows.reduce((s, f) => s + f.exports - f.imports, 0),
    },
    agreements: { live: live.map((a) => agreementRow(g, a)), past: mine.filter((a) => !live.includes(a)).slice(-8).reverse().map((a) => agreementRow(g, a)) },
    organisations: config.world.organizations.map((o) => ({ name: o.name, kind: ORGANISATION_KIND_LABELS[o.kind], members: organisationMembers(g, o.id).map((m) => nation(g, m)), veridiaMember: isOrganisationMember(g, o.id, VERIDIA) })),
    disputes: g.world.disputes.filter((d) => d.resolvedTurn === null).map((d) => ({ between: d.countryIds.map((c) => nation(g, c)).join(" and "), issue: d.issue, intensity: d.intensity, since: date(g, d.startTurn) })),
    conflicts: g.world.conflicts.filter((c) => c.endedTurn === null).map((c) => ({ between: c.countryIds.map((x) => nation(g, x)).join(" and "), intensity: c.intensity, since: date(g, c.startTurn) })),
    healthEmergency: h && h.endedTurn === null ? `An international health emergency since ${date(g, h.startTurn)} (severity ${Math.round(h.severity * 100)}%)` : null,
    developments,
  };
}

/** All countries including Veridia, for a picker. */
export const countryIdsWithVeridia = (g: GameState): CountryId[] => allCountryIds(g);
