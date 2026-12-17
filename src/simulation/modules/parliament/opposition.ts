/**
 * Scrutiny of government: parliamentary questions, spending scrutiny,
 * criticism campaigns, debates and inquiry reports.
 *
 * Each activity has an *impact* I. Positive I damages the government; negative
 * I means the attack backfired. Every impact rests on two things only: how the
 * government is actually performing, and the relative skill of the people
 * involved, weighted by how much the public cares about the area.
 *
 *   performance(area) ∈ [−1, 1]
 *     indicator areas: mean (index − 50)/25 over the jurisdiction's states + 2 × last quarter's change
 *     economic areas:  (growth − trend)/2 − (unemployment − natural rate)/3
 *     foreign affairs: Veridia's diplomatic record (international/world.ts foreignAffairsPerformance)
 *     other areas:     0 (no indicator: only the people involved decide the exchange; using
 *                      approval here would let falling approval feed ever more successful attacks)
 *   weight      = 0.5 + 3 × salience(area)
 *   skill(x)    = (competence + charisma)/2
 *   question    I = weight × fresh/√n × (−0.6 × performance + 0.8 × (skill(spokesperson) − skill(minister))/100)
 *               fresh = staleQuestion when the party asked about the same area there last quarter, else 1
 *   Questions in one legislature share the public's attention: n is the number asked
 *   there in the quarter (parties predict with last quarter's number, expectedQuestions).
 *   scrutiny    I = −0.6 × fiscalPerformance + 0.8 × skill gap (shadow vs actual finance minister)/100,
 *               fiscalPerformance = (limit − deficit/GDP)/limit
 *   criticism   I = weight × (−performance) × criticismEffect × sqrt(dollars per resident)
 *   inquiry     I = weight × (−performance)
 * Consequences: if I > 0 the government loses approval and the party gains
 * credibility and support; if I < 0 the party loses credibility and the
 * government gains a little approval.
 */
import { foreignAffairsPerformance } from "../international/world.js";
import { PARAMS } from "../../config/parameters.js";
import { canActOn, portfolioForArea } from "../../config/powers.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must } from "../../core/math.js";
import type {
  State, Bill, GameState, JurisdictionId, PartyId, PolicyArea, Politician } from "../../model/types.js";
import {
  areaSalience,
  demographicsOf,
  gdpOf,
  governmentOf,
  legislatureOf,
  levelOf,
  nationalGdp,
  nationalUnemployment,
  officialOpposition,
  nationalWeight,
  populationOf,
  prioritiesIn,
  statesIn,
} from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { addApproval, addSupport } from "../../turn/context.js";
import { headIdFor } from "../coalition/agreement.js";
import { AREA_TO_SERVICE } from "../services/update.js";

const O = PARAMS.opposition;
const ECONOMIC_AREAS: ReadonlySet<PolicyArea> = new Set(["nationalTaxation", "economicDevelopment", "laborStandards", "interstateCommerce"]);

export function areaPerformance(game: GameState, prev: GameState, j: JurisdictionId, area: PolicyArea): number {
  if (area === "foreignAffairs" && j === "federal") return foreignAffairsPerformance(game);
  const service = AREA_TO_SERVICE[area];
  const states = statesIn(game, j);
  if (service) {
    const quality = (st: State) => st.services[service].quality;
    const level = states.reduce((s, st) => s + (quality(st) - 50) / 25, 0) / states.length;
    const change = states.reduce((s, st) => s + quality(st) - quality(prev.states[st.id] ?? st), 0) / states.length;
    return clamp(level + 2 * change, -1, 1);
  }
  if (ECONOMIC_AREAS.has(area)) {
    const growth = j === "federal" ? game.economy.realGrowth : must(game.states, j).economy.realGrowth;
    const gap = j === "federal"
      ? nationalUnemployment(game) - PARAMS.economy.nairu
      : must(game.states, j).economy.unemployment - must(game.states, j).economy.naturalUnemployment;
    return clamp((growth - PARAMS.economy.trendGrowth) / 2 - gap / 3, -1, 1);
  }
  return 0;
}

export function deficitRatio(game: GameState, j: JurisdictionId): number {
  return j === "federal"
    ? (game.federal.budget.accounts.deficit * 4) / nationalGdp(game)
    : (must(game.states, j).budget.accounts.deficit * 4) / gdpOf(game, j);
}

export function fiscalPerformance(game: GameState, j: JurisdictionId): number {
  const limit = j === "federal" ? O.federalDeficitLimit : O.stateDeficitLimit;
  return clamp((limit - deficitRatio(game, j)) / limit, -1, 1);
}

export function skill(p: Politician | undefined): number {
  return p ? (p.competence + p.charisma) / 2 : 50;
}

/** Who speaks for a party on an area: its shadow minister, else its leader in the jurisdiction. */
export function spokesperson(game: GameState, partyId: PartyId, j: JurisdictionId, area: PolicyArea): Politician | undefined {
  const shadow = game.parties[partyId]?.shadowCabinets[j]?.[portfolioForArea(levelOf(j), area)];
  return game.politicians[shadow ?? headIdFor(game, partyId, j) ?? ""];
}

export function ministerFor(game: GameState, j: JurisdictionId, area: PolicyArea): Politician | undefined {
  const gov = governmentOf(game, j);
  if (!gov) return undefined;
  const portfolio = portfolioForArea(levelOf(j), area);
  return game.politicians[gov.cabinet.find((c) => c.portfolio === portfolio)?.politicianId ?? gov.headId];
}

export function areaWeight(game: GameState, groups: TurnContext["config"]["groups"], j: JurisdictionId, area: PolicyArea): number {
  return 0.5 + 3 * areaSalience(demographicsOf(game, j), groups, area);
}

/** Whether the party asked about this area in this legislature last quarter (a stale line of attack). */
function askedLastQuarter(game: GameState, partyId: PartyId, j: JurisdictionId, area: PolicyArea): boolean {
  return game.history.at(-1)?.actions.some((o) => o.status === "applied" && o.action.type === "askQuestion" &&
    o.action.partyId === partyId && o.action.jurisdictionId === j && o.action.area === area) ?? false;
}

/**
 * Questions asked in a legislature last quarter: what parties expect this quarter's
 * crowd to be, since they decide at the same time and cannot see each other's moves.
 */
export function expectedQuestions(game: GameState, j: JurisdictionId): number {
  const n = game.history.at(-1)?.actions.filter((o) => o.status === "applied" && o.action.type === "askQuestion" && o.action.jurisdictionId === j).length ?? 0;
  return Math.max(1, n);
}

/**
 * The line of questioning that hurts the government most in a legislature: the government's priorities, the
 * party's own and the big services, by questionImpact against the expected crowd. Used by NPCs, standing orders
 * and the CLI alike.
 */
export function bestQuestionArea(game: GameState, config: ScenarioConfig, partyId: PartyId, j: JurisdictionId): { area: PolicyArea; impact: number } | null {
  const gov = governmentOf(game, j);
  const lvl = levelOf(j);
  const areas = [...new Set([...(gov?.agreement.priorities ?? []), ...prioritiesIn(game, partyId, j), "healthcare", "education", "economicDevelopment"] as PolicyArea[])]
    .filter((a) => canActOn(lvl, a));
  let best: { area: PolicyArea; impact: number } | null = null;
  for (const area of areas) {
    const impact = questionImpact(game, game, config.groups, partyId, j, area, expectedQuestions(game, j));
    if (!best || impact > best.impact) best = { area, impact };
  }
  return best;
}

/** `asked` is the number of questions in the legislature that quarter (the engine's count; NPCs and the CLI pass `expectedQuestions`). */
export function questionImpact(game: GameState, prev: GameState, groups: TurnContext["config"]["groups"], partyId: PartyId, j: JurisdictionId, area: PolicyArea, asked = 1): number {
  const gap = (skill(spokesperson(game, partyId, j, area)) - skill(ministerFor(game, j, area))) / 100;
  const fresh = askedLastQuarter(game, partyId, j, area) ? O.staleQuestion : 1;
  return (fresh / Math.sqrt(Math.max(1, asked))) * areaWeight(game, groups, j, area) * (-0.6 * areaPerformance(game, prev, j, area) + 0.8 * gap);
}

export function scrutinyImpact(game: GameState, partyId: PartyId, j: JurisdictionId): number {
  const area: PolicyArea = j === "federal" ? "nationalTaxation" : "economicDevelopment";
  const gap = (skill(spokesperson(game, partyId, j, area)) - skill(ministerFor(game, j, area))) / 100;
  return -0.6 * fiscalPerformance(game, j) + 0.8 * gap;
}

export function criticismImpact(game: GameState, prev: GameState, groups: TurnContext["config"]["groups"], j: JurisdictionId, area: PolicyArea, amount: number): number {
  const reach = Math.sqrt(amount / populationOf(game, j));
  return areaWeight(game, groups, j, area) * -areaPerformance(game, prev, j, area) * O.criticismEffect * reach;
}

/**
 * What an activity's impact does: approval points for the government (−approvalScale × I when it lands, +0.5|I| when
 * it backfires), the party's credibility (scaled by the jurisdiction's national weight), and log-odds of support in
 * each of the jurisdiction's states (supportPerImpact × I, only when it lands).
 */
export function impactEffects(game: GameState, j: JurisdictionId, impact: number, approvalScale: number): { approval: number; credibility: number; support: number } {
  const weight = nationalWeight(game, j);
  return impact > 0
    ? { approval: -approvalScale * impact, credibility: O.questionCredibility * impact * weight, support: O.supportPerImpact * impact }
    : { approval: 0.5 * Math.abs(impact), credibility: -O.backfireCredibility * Math.abs(impact) * weight, support: 0 };
}

/** Apply an activity's impact to the government, the party and public opinion. */
export function applyImpact(
  ctx: TurnContext,
  j: JurisdictionId,
  partyId: PartyId,
  impact: number,
  approvalScale: number,
  activity: "question" | "scrutiny" | "criticism" | "debate" | "inquiryReport" | "motionCarried",
  area: PolicyArea | null,
  summary: string,
  /** Record a parliamentaryActivity event (crisis moves record their own). */
  emit = true,
): void {
  const party = must(ctx.next.parties, partyId);
  const stateIds = statesIn(ctx.next, j).map((s) => s.id);
  const e = impactEffects(ctx.next, j, impact, approvalScale);
  addApproval(ctx, j, e.approval);
  party.credibility = clamp(party.credibility + e.credibility, 0, 100);
  if (impact > 0) addSupport(ctx, stateIds, partyId, e.support);
  if (emit) ctx.events.push({ kind: "parliamentaryActivity", turn: ctx.turn, jurisdictionId: j, partyId, activity, area, impact, summary });
}

/** Questions, scrutiny and criticism campaigns submitted this quarter. */
export function processScrutiny(ctx: TurnContext): void {
  const groups = ctx.config.groups;
  const asked = new Map<JurisdictionId, number>();
  for (const a of ctx.accepted) if (a.type === "askQuestion") asked.set(a.jurisdictionId, (asked.get(a.jurisdictionId) ?? 0) + 1);
  for (const a of ctx.accepted) {
    if (a.type === "askQuestion") {
      const minister = ministerFor(ctx.next, a.jurisdictionId, a.area);
      // History is read from the frozen snapshot: next.history has not been appended to yet.
      const impact = questionImpact(ctx.next, ctx.prev, groups, a.partyId, a.jurisdictionId, a.area, asked.get(a.jurisdictionId) ?? 1);
      applyImpact(ctx, a.jurisdictionId, a.partyId, impact, O.questionApproval, "question", a.area,
        `${impact > 0 ? "landed blows on" : "was rebuffed by"} ${minister?.name ?? "the government"} over ${a.area}`);
    } else if (a.type === "scrutinizeSpending") {
      const impact = scrutinyImpact(ctx.next, a.partyId, a.jurisdictionId);
      applyImpact(ctx, a.jurisdictionId, a.partyId, impact, O.questionApproval, "scrutiny", null,
        impact > 0 ? `exposed the deficit (${(deficitRatio(ctx.next, a.jurisdictionId) * 100).toFixed(1)}% of GDP)` : "found little to criticise in the public finances");
    } else if (a.type === "criticismCampaign") {
      const impact = criticismImpact(ctx.next, ctx.prev, groups, a.jurisdictionId, a.area, a.amount);
      applyImpact(ctx, a.jurisdictionId, a.partyId, impact, 1, "criticism", a.area,
        impact > 0 ? `ran a damaging campaign on ${a.area}` : `campaign on ${a.area} fell flat: the government is doing well there`);
    }
  }
}

/** Debate before a vote: the responsible minister against the official opposition's spokesperson. */
export function debate(ctx: TurnContext, bill: Bill): void {
  const j = bill.jurisdictionId;
  const gov = governmentOf(ctx.next, j);
  const opp = officialOpposition(legislatureOf(ctx.next, j), gov);
  if (!gov || !opp || bill.kind === "private") return;
  const gap = (skill(spokesperson(ctx.next, opp, j, bill.area)) - skill(ctx.next.politicians[bill.responsibleId])) / 100;
  const impact = 0.5 * areaWeight(ctx.next, ctx.config.groups, j, bill.area) * gap;
  applyImpact(ctx, j, opp, impact, 1, "debate", bill.area,
    `${impact > 0 ? "won" : "lost"} the debate on the ${bill.title}`);
}
