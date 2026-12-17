/**
 * News and the media. Nothing here is stored: every article is generated from
 * the events recorded in the turn history (and the crisis records they point
 * to), so the news can never contradict what happened. Templates are fixed;
 * a story's wording is chosen by a hash of its subject, not at random.
 *
 * Articles are written only when something happens (an event starts, turns,
 * gets a response, is attacked or defended, ends), never once per quarter for
 * a running story, and identical headlines within a quarter are merged.
 *
 * Media profile of a crisis (derived):
 *   coverage   from attention: front page ≥ 70, prominent ≥ 45, inside pages ≥ 20, otherwise fading
 *   salience   population-weighted share of voters for whom its area is a priority
 *   sentiment  from the handling verdict: praised > 0.3, criticised < −0.3, otherwise mixed
 */
import { eventDefinition, RESPONSES } from "../../config/events.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { hashString } from "../../core/rng.js";
import { turnToDate } from "../../core/calendar.js";
import { getScenario } from "../../config/index.js";
import { FEDERAL, VERIDIA, type AgreementKind, type Crisis, type GameEvent, type GameState, type GovernmentEndReason, type JurisdictionId } from "../../model/types.js";
import { areaSalience, demographicsOf, governmentOf } from "../../selectors.js";
import { findCrisis, severityLabel } from "./crises.js";

const FALL_REASONS: Record<GovernmentEndReason, string> = {
  election: "Its term ended at the election.",
  noConfidence: "It lost a vote of no confidence.",
  lostConfidenceVote: "It lost a confidence vote it had called.",
  budgetDefeat: "Parliament rejected its budget.",
  replaced: "It was replaced by a new government without an election.",
};

export interface NewsItem {
  turn: number;
  date: string;
  headline: string;
  summary: string;
  jurisdictionId: JurisdictionId | null;
  crisisId: string | null;
  /** Front-page weight (higher first). */
  weight: number;
  /** Foreign and international news. */
  international?: true;
}

function variant<T>(options: readonly T[], ...keys: Array<string | number>): T {
  return options[hashString(keys.join("|")) % options.length] as T;
}

function placeName(game: GameState, j: JurisdictionId): string {
  return j === FEDERAL ? "Veridia" : (game.states[j]?.name ?? j);
}

function crisisPlace(game: GameState, c: Crisis): string {
  if (c.stateIds.length === 1) return game.states[c.stateIds[0] ?? ""]?.name ?? placeName(game, c.jurisdictionId);
  return placeName(game, c.jurisdictionId);
}

function shortName(game: GameState, partyId: string | null): string {
  return partyId ? (game.parties[partyId]?.shortName ?? partyId) : "";
}

function person(game: GameState, id: string | null): string {
  return id ? (game.politicians[id]?.name ?? "a minister") : "a minister";
}

function governmentName(game: GameState, j: JurisdictionId): string {
  const gov = governmentOf(game, j);
  const level = j === FEDERAL ? "federal" : `${placeName(game, j)}`;
  return gov ? `the ${shortName(game, gov.leadPartyId)}-led ${level} government` : `the ${level} government`;
}

function startHeadline(game: GameState, c: Crisis): string {
  const place = crisisPlace(game, c);
  switch (c.definitionId) {
    case "corruption-scandal":
      return variant([`Corruption claims engulf ${person(game, c.politicianId)}`, `${shortName(game, c.subjectPartyId)} minister ${person(game, c.politicianId)} accused of trading favours`], c.id);
    case "minister-resignation":
      return `${person(game, c.politicianId)} resigns from the ${place === "Veridia" ? "federal" : place} cabinet`;
    case "coalition-dispute":
      return variant([`${shortName(game, c.subjectPartyId)} breaks ranks with its coalition partners`, `Coalition rift: ${shortName(game, c.subjectPartyId)} attacks government direction`], c.id);
    case "leadership-crisis":
      return `${shortName(game, c.subjectPartyId)} MPs turn on ${person(game, c.politicianId)}`;
    case "major-investment":
      return `Major investment brings jobs to ${place}`;
    default:
      return variant([`${c.title} hits ${place}`, `${place}: ${c.title.toLowerCase()} declared`, `${c.title} grips ${place}`], c.id);
  }
}

function article(game: GameState, e: GameEvent, turn: number): Omit<NewsItem, "turn" | "date"> | null {
  switch (e.kind) {
    case "crisisStarted": {
      const c = findCrisis(game, e.crisisId);
      if (!c) return null;
      const def = eventDefinition(c.definitionId);
      return {
        headline: startHeadline(game, c),
        summary: `${def?.description ?? c.title} Severity: ${severityLabel(e.severity)}. All eyes are on ${governmentName(game, c.jurisdictionId)}.`,
        jurisdictionId: c.jurisdictionId, crisisId: c.id, weight: 60 + 40 * e.severity,
      };
    }
    case "crisisChanged": {
      const c = findCrisis(game, e.crisisId);
      if (!c) return null;
      const place = crisisPlace(game, c);
      const worse = e.to === "escalating";
      return {
        headline: worse ? variant([`${c.title} in ${place} worsens`, `${place} ${c.title.toLowerCase()} deepens`], c.id, turn) : `${c.title} in ${place} begins to ease`,
        summary: `The ${c.title.toLowerCase()} is now ${severityLabel(e.severity)}${worse ? " and growing" : " and easing"}.`,
        jurisdictionId: c.jurisdictionId, crisisId: c.id, weight: worse ? 50 + 30 * e.severity : 25,
      };
    }
    case "crisisResponse": {
      const c = findCrisis(game, e.crisisId);
      if (!c) return null;
      const r = RESPONSES[e.response];
      const who = `${shortName(game, e.partyId)} ${e.jurisdictionId === FEDERAL ? "federal" : placeName(game, e.jurisdictionId)} government`;
      const lower = c.title.toLowerCase();
      const headline =
        e.result === "tabled" ? `Emergency ${lower} bill goes to parliament`
        : e.result === "passed" ? `Parliament passes emergency ${lower} measures`
        : e.result === "defeated" ? `Parliament rejects emergency ${lower} measures`
        : e.response === "requestAssistance" ? `${placeName(game, e.jurisdictionId)} asks for federal help with ${lower}`
        : e.response === "federalAssistance" ? `Federal aid for ${crisisPlace(game, c)} ${lower}`
        : `${who} announces ${r.title.toLowerCase()} over ${lower}`;
      return {
        headline,
        summary: e.response === "requestAssistance"
          ? `The ${who} says it cannot cope alone. Ignoring the request would cost the federal government.`
          : `${capitalise(who)}: ${r.description}`,
        jurisdictionId: c.jurisdictionId, crisisId: c.id, weight: e.result === "defeated" ? 55 : 35,
      };
    }
    case "crisisOpposition": {
      const c = findCrisis(game, e.crisisId);
      if (!c) return null;
      const party = shortName(game, e.partyId);
      const lower = c.title.toLowerCase();
      const headline =
        e.move === "support" ? `${party} backs the government on ${lower}`
        : e.move === "alternative" ? `${party} sets out its own plan for the ${lower}`
        : e.impact > 0.1 ? (e.move === "challengeSpending" ? `${party}: ${lower} response "badly underfunded"` : variant([`${party} savages government over ${lower}`, `${party} accuses government of failing on ${lower}`], c.id, turn, e.partyId))
        : `${party} attack over ${lower} falls flat`;
      return {
        headline,
        summary: e.impact > 0.1 ? "The criticism struck a chord with voters." : e.impact < -0.05 ? "Voters were unconvinced." : "The intervention made little impression.",
        jurisdictionId: c.jurisdictionId, crisisId: c.id, weight: 20 + 40 * Math.abs(e.impact),
      };
    }
    case "crisisResolved": {
      const c = findCrisis(game, e.crisisId);
      if (!c) return null;
      return {
        headline: `${c.title} in ${crisisPlace(game, c)} is over`,
        summary: `${capitalise(e.outcome)}.`,
        jurisdictionId: c.jurisdictionId, crisisId: c.id, weight: 30,
      };
    }
    case "ministerResigned":
      return {
        headline: `${person(game, e.politicianId)} quits the cabinet`,
        summary: `The ${shortName(game, e.partyId)} minister resigned as the scandal grew.`,
        jurisdictionId: e.jurisdictionId, crisisId: e.crisisId, weight: 70,
      };
    case "governmentFell":
      return {
        headline: `${placeName(game, e.jurisdictionId)} government falls`,
        summary: FALL_REASONS[e.reason],
        jurisdictionId: e.jurisdictionId, crisisId: null, weight: 90,
      };
    case "governmentFormed":
      return {
        headline: `New ${e.jurisdictionId === FEDERAL ? "federal" : placeName(game, e.jurisdictionId)} government: ${[e.leadPartyId, ...e.partyIds.filter((p) => p !== e.leadPartyId)].map((p) => shortName(game, p)).join(" + ")}`,
        summary: `A ${e.governmentKind} government takes office.`,
        jurisdictionId: e.jurisdictionId, crisisId: null, weight: 80,
      };
    case "leaderChanged":
      return {
        headline: `${person(game, e.politicianId)} becomes ${shortName(game, e.partyId)} leader`,
        summary: "The party has changed its leader.",
        jurisdictionId: null, crisisId: null, weight: 60,
      };
    default:
      return worldArticle(game, e);
  }
}

// --- International news (Milestone 7) ----------------------------------------------------

function nation(game: GameState, id: string): string {
  return id === VERIDIA ? "Veridia" : (getScenario(game.scenarioId).world.countries.find((c) => c.id === id)?.name ?? id);
}

function groupName(game: GameState, countryId: string, groupId: string): string {
  return getScenario(game.scenarioId).world.countries.find((c) => c.id === countryId)?.groups.find((g) => g.id === groupId)?.name ?? groupId;
}

const AGREEMENT_NAMES: Record<AgreementKind, string> = { trade: "trade agreement", partnership: "strategic partnership", treaty: "treaty", membership: "membership" };

function agreementTitle(game: GameState, id: string): { title: string; involvesVeridia: boolean } {
  const ag = game.world.agreements.find((x) => x.id === id);
  if (!ag) return { title: "an agreement", involvesVeridia: false };
  const involvesVeridia = ag.parties.includes(VERIDIA);
  if (ag.organizationId) {
    const org = getScenario(game.scenarioId).world.organizations.find((o) => o.id === ag.organizationId);
    return { title: `${nation(game, ag.parties[0] ?? "")}'s membership of the ${org?.name ?? ag.organizationId}`, involvesVeridia };
  }
  return { title: `${ag.parties.map((p) => nation(game, p)).join("–")} ${AGREEMENT_NAMES[ag.kind]}`, involvesVeridia };
}

/** Foreign and international events; trivial moves (tariff steps, routine congresses, foreign renewals) are not news. */
function worldArticle(game: GameState, e: GameEvent): Omit<NewsItem, "turn" | "date"> | null {
  const base = { jurisdictionId: null, crisisId: null, international: true as const };
  switch (e.kind) {
    case "foreignPolitics": {
      const country = nation(game, e.countryId);
      const group = groupName(game, e.countryId, e.groupId);
      switch (e.change) {
        case "election":
          return { ...base, headline: variant([`${country} votes: ${group} ${e.detail.startsWith("A change") || e.detail.startsWith("The opposition") ? "take power" : "stay in office"}`, `Election in ${country}: ${e.leader} to lead`], e.countryId, e.turn), summary: `${e.detail}.`, weight: 45 };
        case "coup":
          return { ...base, headline: `Coup in ${country}: ${group} seize power`, summary: `${e.detail}. ${e.leader} now leads the country.`, weight: 75 };
        case "revolution":
          return { ...base, headline: `Regime falls in ${country}`, summary: `${e.detail}. ${e.leader} heads the transition.`, weight: 75 };
        case "coalitionCollapse":
          return { ...base, headline: `${country}'s government collapses`, summary: `${e.detail}.`, weight: 35 };
        case "unrest":
          return { ...base, headline: variant([`Unrest grows in ${country}`, `Protests in ${country}`], e.countryId, e.turn), summary: `${e.detail}.`, weight: 35 };
        case "leader":
          return { ...base, headline: `${e.leader} takes power in ${country}`, summary: `${e.detail}.`, weight: 40 };
        case "congress":
          return e.detail.includes("reaffirms") ? null : { ...base, headline: `${country}'s ruling party changes course`, summary: `${e.detail}; ${e.leader} takes over.`, weight: 45 };
      }
      return null;
    }
    case "diplomacy": {
      if (e.move === "tariff") return null;
      const by = nation(game, e.by);
      const target = nation(game, e.target);
      const veridia = e.by === VERIDIA || e.target === VERIDIA;
      const headline: Record<Exclude<typeof e.move, "tariff">, string> = {
        sanctions: `${by} imposes sanctions on ${target}`,
        liftSanctions: `${by} lifts sanctions on ${target}`,
        recall: `${by} recalls its ambassador from ${target}`,
        restore: `${by} returns its ambassador to ${target}`,
        aid: `${by} sends aid to ${target}`,
        talks: `${by} and ${target} hold talks`,
      };
      if (!veridia && (e.move === "talks" || e.move === "aid" || e.move === "restore")) return null;
      return { ...base, headline: headline[e.move], summary: `${by} ${e.detail}.`, weight: veridia ? 65 : 30 };
    }
    case "agreementUpdate": {
      const { title, involvesVeridia } = agreementTitle(game, e.agreementId);
      if (!involvesVeridia && e.status !== "signed" && e.status !== "withdrawn") return null;
      if (e.status === "renewed" && !involvesVeridia) return null;
      const verbs: Record<typeof e.status, string> = {
        proposed: "proposed", offered: "offered", signed: "signed", rejected: "rejected", ratificationFailed: "rejected by parliament",
        renewed: "renewed", expired: "lapses", withdrawn: "abandoned", lapsed: "lapses unanswered",
      };
      return { ...base, headline: `${capitalise(title)} ${verbs[e.status]}`, summary: `${capitalise(e.detail)}.`, weight: involvesVeridia ? (e.status === "signed" || e.status === "ratificationFailed" ? 70 : 45) : 25 };
    }
    case "worldDevelopment": {
      const names = e.countryIds.map((c) => nation(game, c)).join(" and ");
      const veridia = e.countryIds.includes(VERIDIA);
      const headlines: Record<typeof e.change, string> = {
        disputeStarted: `${names} at odds`,
        disputeEscalated: `Tensions rise between ${names}`,
        disputeResolved: `${names} settle their dispute`,
        conflictStarted: `Fighting between ${names}`,
        conflictEnded: `Ceasefire between ${names}`,
        healthEmergency: "Global health emergency declared",
        healthEmergencyOver: "Global health emergency ends",
        commoditySpike: `World ${e.refId} prices surge`,
        commoditySlump: `World ${e.refId} prices slump`,
      };
      const weight = e.change === "conflictStarted" || e.change === "healthEmergency" ? 80 : veridia ? 60 : 35;
      return { ...base, headline: headlines[e.change], summary: `${capitalise(names ? `${names}: ${e.detail}` : e.detail)}.`, weight };
    }
    default:
      return null;
  }
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** News articles about one quarter, most important first. */
export function newsOf(game: GameState, turn: number): NewsItem[] {
  const record = game.history[turn]?.turn === turn ? game.history[turn] : game.history.find((r) => r.turn === turn);
  if (!record) return [];
  const date = turnToDate(turn, game.startYear).label;
  const seen = new Set<string>();
  const out: NewsItem[] = [];
  for (const e of record.events) {
    const a = article(game, e, turn);
    if (!a || seen.has(a.headline)) continue;
    seen.add(a.headline);
    out.push({ turn, date, ...a });
  }
  return out.sort((x, y) => y.weight - x.weight || (x.headline < y.headline ? -1 : 1));
}

/** News of the last `quarters` quarters, newest first. */
export function recentNews(game: GameState, quarters = 4): NewsItem[] {
  const out: NewsItem[] = [];
  for (let t = game.turn; t > game.turn - quarters && t >= 0; t--) out.push(...newsOf(game, t));
  return out;
}

export interface MediaProfile {
  coverage: "front page" | "prominent" | "inside pages" | "fading";
  salience: number;
  sentiment: "praised" | "mixed" | "criticised";
  regions: string[];
}

export function mediaProfile(game: GameState, config: ScenarioConfig, c: Crisis): MediaProfile {
  const area = eventDefinition(c.definitionId)?.area ?? null;
  return {
    coverage: c.attention >= 70 ? "front page" : c.attention >= 45 ? "prominent" : c.attention >= 20 ? "inside pages" : "fading",
    salience: area ? areaSalience(demographicsOf(game, c.jurisdictionId), config.groups, area) : 0,
    sentiment: c.handling > 0.3 ? "praised" : c.handling < -0.3 ? "criticised" : "mixed",
    regions: c.stateIds.map((id) => game.states[id]?.name ?? id),
  };
}

/** A short political report: the stories that matter most now, and how each government is judged. */
export function politicalReport(game: GameState, config: ScenarioConfig): string[] {
  const running = game.crises.filter((c) => c.status !== "resolved").sort((a, b) => b.attention - a.attention || (a.id < b.id ? -1 : 1));
  if (running.length === 0) return ["No crisis dominates the news. Politics is about the economy and parliament."];
  return running.slice(0, 4).map((c) => {
    const m = mediaProfile(game, config, c);
    const responses = c.responses.filter((r) => r.passed !== false).map((r) => RESPONSES[r.responseId].title.toLowerCase());
    const critics = [...new Set(c.opposition.filter((o) => o.move !== "support").map((o) => shortName(game, o.partyId)))];
    return `${c.title} (${crisisPlace(game, c)}, ${severityLabel(c.severity)}, ${m.coverage}): handling ${m.sentiment}` +
      `${responses.length ? `; response: ${responses.join(", ")}` : "; no response yet"}` +
      `${critics.length ? `; pressed by ${critics.join(", ")}` : ""}.`;
  });
}
