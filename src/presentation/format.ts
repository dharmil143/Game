/**
 * Plain-language formatting shared by every front end (the CLI now, a web UI later): money, names, places,
 * dates, bills and votes. Framework-free and read-only: it reads the game, never changes it, and holds no rules.
 */
import {
  countryName,
  findCrisis,
  getScenario,
  partyStatus,
  turnToDate,
  type Bill,
  type CountryId,
  type CrisisMove,
  type GameState,
  type JurisdictionId,
  type PartyStatus,
  type VoteResult,
} from "../simulation/index.js";

export const pct = (v: number, d = 1) => `${v.toFixed(d)}%`;
export const money = (v: number): string =>
  v < 0 ? `−${money(-v)}`
    : v >= 1e12 ? `$${(v / 1e12).toFixed(2)}T` : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString("en-US")}`;

export const signed = (v: number, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}`;

/** A party's short name; a party that merged away keeps its old name in past results. */
export const short = (g: GameState, id: string) => g.parties[id]?.shortName ?? g.formerParties?.[id]?.shortName ?? id;
/** A party's full name, current or former. */
export const partyName = (g: GameState, id: string) => g.parties[id]?.name ?? g.formerParties?.[id]?.name ?? id;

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

/** "SDP + LIB", or "—". */
export const partyList = (g: GameState, ids: readonly string[]) => ids.map((p) => short(g, p)).join(" + ") || "—";

/** "Q3 2028". */
export const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;

export function billLine(g: GameState, b: Bill): string {
  const fiscal = b.fiscalImpact === 0 ? "fiscally neutral" : `${b.fiscalImpact > 0 ? "costs" : "saves"} ${money(Math.abs(b.fiscalImpact))}/yr`;
  const start = b.kind === "budget" ? "" : `, implementation from ${date(g, b.implementationTurn)}`;
  return `${b.title} [${b.kind}, ${short(g, b.sponsorPartyId)}] — ${b.kind === "budget" ? b.area : `${b.effects.category}/${b.area}`}, ${fiscal}${start}`;
}

export function voteLine(g: GameState, r: VoteResult): string {
  const parts = r.byParty.map((v) => {
    const rebels = v.yes + v.no + v.abstain - v[v.whip];
    return `${short(g, v.partyId)} ${v.whip}${rebels ? ` (${rebels} rebel${rebels > 1 ? "s" : ""})` : ""}`;
  });
  return `${r.passed ? "CARRIED" : "DEFEATED"} ${r.yes}–${r.no}, ${r.abstain} abstained · ${parts.join(", ")}`;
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

export function programmeName(g: GameState, id: string): string {
  const p = g.programmes.find((x) => x.id === id);
  return p ? `federal ${p.department} programme` : id;
}
