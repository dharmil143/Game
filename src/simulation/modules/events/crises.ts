/**
 * The crisis lifecycle: responses, opposition moves, severity, attention,
 * the public's verdict, and the impacts on the economy, services and politics.
 *
 * Lifecycle: TRIGGERED (its first quarter) → ACTIVE → ESCALATING / STABILIZING → RESOLVED.
 * Each quarter, for crisis c with severity s, attention A and handling h:
 *
 *   mitigation   m = min(maxMitigation, 1 − Π_r (1 − fit_r × mitigation_r))   over responses in effect
 *   severity     s' = clamp(s + escalation × p − decay × (1 + responseBoost × m) + ε, 0, 1)
 *                     p: pressure of the trigger conditions now (they persist → it escalates)
 *   status       Δs > 0.015 escalating, Δs < −0.015 stabilizing, otherwise active;
 *                resolved when s' < resolvedBelow, the government or partner it concerns
 *                is gone, the leader it concerns is replaced, or it has run maxQuarters
 *   handling     h' = h + k_h (target − h),  target = clamp(handlingResponse × m_committed − s, −1, 1)
 *                (m_committed counts decisions taken, even before they work; no target when no response fits)
 *   attention    A' = A + k_A (100 s × newsworthiness / (1 + age / halfLife)
 *                              + developmentAttention × developments + oppositionAttention × moves − A)
 *
 * Impacts while running (not in the triggered quarter), with effective severity
 * e = s × (1 − m): the definition's targets and sector effects feed the
 * economy alongside policy impulses; service effects are pressure on quality.
 *
 * Political effects (opinion/update.ts adds them to the group responses):
 *   group g in an affected state, for the government responsible:
 *     approvalEffect × (A / 100) × relevance_g × (h − blame × s)
 *     relevance_g = 0.5 + 3 × (group's priority on the crisis's area, normalised); 1 without an area
 *   political events about a party touch a government's approval only if that party is in it;
 *   the federation is credited for helping a state, and blamed for ignoring its request.
 * Scandals cost the party concerned support and credibility (a state scandal
 * also costs it scandalSpillover as much in the other states); leadership crises
 * cost faction satisfaction and discipline; poorly handled crises and coalition
 * disputes strain partners (coalition/stability.ts).
 *
 * Responses that spend change the budget once (applyBudgetChanges) and are
 * reversed once, when the crisis ends. Federal assistance is a targeted grant
 * (grants.ts), counted once as a federal transfer and once as state income.
 */
import { eventDefinition, RESPONSES, type EventDefinition } from "../../config/events.js";
import { PARAMS } from "../../config/parameters.js";
import { canFund } from "../../config/powers.js";
import type { DemographicGroup } from "../../config/schema.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import {
  FEDERAL,
  POLICY_TARGETS,
  SECTORS,
  type Crisis,
  type CrisisMove,
  type CrisisResponse,
  type DepartmentId,
  type GameState,
  type JurisdictionId,
  type Motion,
  type PartyId,
  type PolicyTarget,
  type ResponseId,
  type SectorId,
  type ServiceId,
} from "../../model/types.js";
import { gdpOf, governmentOf, legislatureOf, levelOf, statesIn } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { addApproval, addSupport } from "../../turn/context.js";
import { headIdFor, ministerPool } from "../coalition/agreement.js";
import { applyBudgetChanges, budgetOf, totalSpendingRatio } from "../economy/fiscal.js";
import { applyImpact, areaWeight, deficitRatio, skill, spokesperson } from "../parliament/opposition.js";
import { pressureAt, startCrisis, type Place } from "./triggers.js";

const C = PARAMS.crises;

export function definitionOf(c: Crisis): EventDefinition {
  const def = eventDefinition(c.definitionId);
  if (!def) throw new Error(`unknown event ${c.definitionId}`);
  return def;
}

export function isRunning(c: Crisis): boolean {
  return c.status === "active" || c.status === "escalating" || c.status === "stabilizing";
}

export function severityLabel(s: number): "minor" | "serious" | "severe" | "critical" {
  return s >= C.critical ? "critical" : s >= C.severe ? "severe" : s >= C.serious ? "serious" : "minor";
}

export function findCrisis(game: GameState, id: string): Crisis | undefined {
  return game.crises.find((c) => c.id === id);
}

// --- Responses ---------------------------------------------------------------------

function fitOf(c: Crisis, r: ResponseId): number {
  return definitionOf(c).responses[r] ?? 0;
}

function combine(c: Crisis, responses: readonly CrisisResponse[]): number {
  const left = responses.reduce((acc, r) => acc * (1 - fitOf(c, r.responseId) * RESPONSES[r.responseId].mitigation), 1);
  return Math.min(C.maxMitigation, 1 - left);
}

/** Share of the crisis neutralised by responses working in `turn`. */
export function mitigation(c: Crisis, turn: number): number {
  return combine(c, c.responses.filter((r) => r.passed === true && turn >= r.effectiveTurn));
}

/** Mitigation the decisions taken so far will bring (what the public credits). */
export function committedMitigation(c: Crisis): number {
  return combine(c, c.responses.filter((r) => r.passed !== false));
}

/** Mitigation from responses that spend money (what "challenge inadequate spending" attacks). */
export function spendingMitigation(c: Crisis): number {
  return combine(c, c.responses.filter((r) => r.passed !== false && (Object.keys(r.spending).length > 0 || r.grant > 0)));
}

export function requestedAssistance(c: Crisis): CrisisResponse | undefined {
  return c.responses.find((r) => r.responseId === "requestAssistance");
}

function leads(game: GameState, partyId: PartyId, j: JurisdictionId): boolean {
  const gov = governmentOf(game, j);
  return gov?.leadPartyId === partyId && gov.status === "active";
}

/** Annual spending a response adds, pp of the responding jurisdiction's GDP, and the department. */
export function responseSpending(c: Crisis, response: ResponseId, j: JurisdictionId): { department: DepartmentId; pp: number } | null {
  const r = RESPONSES[response];
  if (!r.spending) return null;
  const department = r.department ?? definitionOf(c).department;
  const pp = r.spending[levelOf(j)];
  return department && pp > 0 ? { department, pp } : null;
}

/**
 * Whether a party may make a response, and as which government. Used by the
 * validator, the engine and the NPCs alike.
 */
export function responseProblem(game: GameState, partyId: PartyId, crisisId: string, response: ResponseId): { jurisdictionId: JurisdictionId } | string {
  const c = findCrisis(game, crisisId);
  if (!c) return `no crisis ${crisisId}`;
  if (c.status === "resolved") return "this crisis is over";
  const def = definitionOf(c);
  const r = RESPONSES[response];
  if (!def.responses[response]) return `${r.title.toLowerCase()} is not a response to ${def.title.toLowerCase()}`;
  if (c.responses.some((x) => x.responseId === response && x.passed !== false)) return `${r.title.toLowerCase()} is already under way`;
  let j: JurisdictionId;
  switch (r.by) {
    case "responsible":
      j = c.jurisdictionId;
      if (!leads(game, partyId, j)) return `only the party leading the ${j} government can respond`;
      break;
    case "state":
      j = c.jurisdictionId;
      if (j === FEDERAL) return "only a state asks for federal assistance";
      if (!leads(game, partyId, j)) return `only the party leading the ${j} government can ask`;
      break;
    case "federalForState":
      j = FEDERAL;
      if (c.jurisdictionId === FEDERAL) return "federal assistance is for a state's crisis";
      if (!leads(game, partyId, j)) return "only the party leading the federal government can grant assistance";
      if (!requestedAssistance(c) && c.severity < C.severe) return "the state has not asked for help and the crisis is not severe";
      break;
    case "partner": {
      const candidates = c.jurisdictionId === FEDERAL ? c.stateIds : [FEDERAL];
      const found = candidates.find((x) => leads(game, partyId, x));
      if (!found) return "coordination is for the other level of government";
      j = found;
      break;
    }
  }
  const spend = responseSpending(c, response, j);
  if (r.spending && !spend) return `a ${levelOf(j)} government cannot provide ${r.title.toLowerCase()}`;
  if (spend) {
    if (!canFund(levelOf(j), spend.department)) return `${spend.department} is not a ${levelOf(j)} responsibility`;
    if (totalSpendingRatio(budgetOf(game, j)) + spend.pp / 100 > PARAMS.actions.maxRatio) return "spending would exceed its legal maximum";
  }
  if (spend || r.grant > 0) {
    const limit = j === FEDERAL ? C.federalBorrowingLimit : C.stateBorrowingLimit;
    if (deficitRatio(game, j) > limit) return `no room to borrow: the deficit is above ${limit * 100}% of GDP`;
  }
  return { jurisdictionId: j };
}

function emergencyMotionId(j: JurisdictionId, turn: number, partyId: PartyId, crisisId: string): string {
  return `motion-${j}-${turn}-${partyId}-emergency-${crisisId}`;
}

function respond(ctx: TurnContext, partyId: PartyId, crisisId: string, response: ResponseId, developments: Set<string>): void {
  const check = responseProblem(ctx.next, partyId, crisisId, response);
  if (typeof check === "string") return;
  const c = findCrisis(ctx.next, crisisId);
  if (!c) return;
  const j = check.jurisdictionId;
  const r = RESPONSES[response];
  const spend = responseSpending(c, response, j);
  if (spend) applyBudgetChanges(budgetOf(ctx.next, j), { [spend.department]: spend.pp }, {});
  const legislation = response === "emergencyLegislation";
  c.responses.push({
    responseId: response, partyId, jurisdictionId: j, turn: ctx.turn,
    effectiveTurn: ctx.turn + r.delay,
    passed: legislation ? null : true,
    spending: spend ? { [spend.department]: spend.pp } : {},
    grant: r.grant,
    endedTurn: null,
  });
  if (legislation) {
    const gov = governmentOf(ctx.next, j);
    if (!gov) return;
    const id = emergencyMotionId(j, ctx.turn, partyId, c.id);
    const motion: Motion = {
      id, kind: "emergency", jurisdictionId: j, partyId, area: definitionOf(c).area,
      governmentId: gov.id, tabledTurn: ctx.turn, status: "tabled", vote: null, reportTurn: null, crisisId: c.id,
    };
    ctx.next.motions[id] = motion;
    ctx.events.push({ kind: "motionTabled", turn: ctx.turn, motionId: id });
  }
  ctx.events.push({ kind: "crisisResponse", turn: ctx.turn, crisisId: c.id, partyId, jurisdictionId: j, response, result: legislation ? "tabled" : "under way" });
  developments.add(c.id);
}

/** Parliament's verdict on emergency legislation (null: it lapsed with its government). */
export function emergencyVoteResult(ctx: TurnContext, motion: Motion, passed: boolean | null): void {
  const c = motion.crisisId ? findCrisis(ctx.next, motion.crisisId) : undefined;
  const r = c?.responses.find((x) => x.responseId === "emergencyLegislation" && x.passed === null);
  // A crisis that ended before the vote is not reopened: the legislation is moot.
  if (!c || !r || c.status === "resolved") return;
  r.passed = passed === true;
  if (passed === true) r.effectiveTurn = ctx.turn;
  if (passed === false) c.handling = clamp(c.handling - C.defeatedLegislation, -1, 1);
  if (passed !== null) {
    ctx.events.push({ kind: "crisisResponse", turn: ctx.turn, crisisId: c.id, partyId: r.partyId, jurisdictionId: r.jurisdictionId, response: "emergencyLegislation", result: passed ? "passed" : "defeated" });
  }
}

// --- Opposition ---------------------------------------------------------------------

/** Whether a party may take a stand on a crisis: in opposition (or supporting from outside) where the crisis is. */
export function crisisMoveProblem(game: GameState, partyId: PartyId, crisisId: string, move: CrisisMove): string | null {
  const c = findCrisis(game, crisisId);
  if (!c) return `no crisis ${crisisId}`;
  if (c.status === "resolved") return "this crisis is over";
  const j = c.jurisdictionId;
  if ((legislatureOf(game, j).seats[partyId] ?? 0) === 0) return `no seats in the ${j} legislature`;
  const gov = governmentOf(game, j);
  if (!gov || gov.status !== "active") return `there is no active ${j} government to hold to account`;
  if (gov.partyIds.includes(partyId)) return "governing parties answer for the crisis; they do not oppose";
  if (move === "challengeSpending" && !definitionOf(c).department) return "this crisis is not about spending";
  return null;
}

/**
 * Impact of an opposition move (> 0 damages the government, < 0 backfires or helps it):
 *   criticise          a × w × (criticism × (−h − 0.1) + 0.5 × skill gap)
 *   challengeSpending  a × w × criticism × (0.6 s − 1.5 m_spending − 0.15)
 *   alternative        a × w × 0.5 × (−h)
 *   support            −0.5 a × w
 * a = attention / 100, w = 0.5 + 3 × salience of the crisis's area (1 without one).
 * Criticising a well-handled crisis backfires; nothing rewards the opposition by default.
 */
export function crisisMoveImpact(game: GameState, groups: TurnContext["config"]["groups"], c: Crisis, partyId: PartyId, move: CrisisMove): number {
  const def = definitionOf(c);
  const j = c.jurisdictionId;
  const a = c.attention / 100;
  const w = def.area ? areaWeight(game, groups, j, def.area) : 1;
  const gov = governmentOf(game, j);
  const mine = def.area ? spokesperson(game, partyId, j, def.area) : game.politicians[headIdFor(game, partyId, j) ?? ""];
  const theirs = game.politicians[gov?.headId ?? ""];
  const gap = (skill(mine) - skill(theirs)) / 100;
  switch (move) {
    case "criticise":
      return a * w * (C.criticism * (-c.handling - 0.1) + 0.5 * gap);
    case "challengeSpending":
      return a * w * C.criticism * (0.6 * c.severity - 1.5 * spendingMitigation(c) - 0.15);
    case "alternative":
      return a * w * 0.5 * -c.handling;
    case "support":
      return -0.5 * a * w;
  }
}

function oppose(ctx: TurnContext, partyId: PartyId, crisisId: string, move: CrisisMove, moves: Map<string, number>): void {
  const c = findCrisis(ctx.next, crisisId);
  const before = findCrisis(ctx.prev as GameState, crisisId);
  if (!c || !before || crisisMoveProblem(ctx.next, partyId, crisisId, move)) return;
  // Judged on the situation the party spoke to: the start of the quarter (moves and responses are simultaneous).
  const impact = crisisMoveImpact(ctx.prev as GameState, ctx.config.groups, before, partyId, move);
  const party = must(ctx.next.parties, partyId);
  const area = definitionOf(c).area;
  const a = c.attention / 100;
  if (move === "support") {
    addApproval(ctx, c.jurisdictionId, -impact);
    party.credibility = clamp(party.credibility + C.supportCredibility * a * (c.handling >= 0 ? 1 : -1), 0, 100);
    const lead = governmentOf(ctx.next, c.jurisdictionId)?.leadPartyId;
    if (lead) party.relations[lead] = clamp((party.relations[lead] ?? 0) + 3, -100, 100);
  } else {
    applyImpact(ctx, c.jurisdictionId, partyId, impact, 1, "criticism", area, "", false);
    if (move === "alternative") {
      party.credibility = clamp(party.credibility + C.alternativeCredibility * a * (c.handling < 0.2 ? 1 : 0.3), 0, 100);
    }
  }
  c.opposition.push({ partyId, move, turn: ctx.turn, impact });
  moves.set(c.id, (moves.get(c.id) ?? 0) + (move === "support" ? -0.5 : 1));
  ctx.events.push({ kind: "crisisOpposition", turn: ctx.turn, crisisId: c.id, partyId, move, impact });
}

// --- Impacts ------------------------------------------------------------------------

/** Effective severity of a running crisis this quarter. */
export function effectiveSeverity(c: Crisis, turn: number): number {
  return isRunning(c) ? c.severity * (1 - mitigation(c, turn)) : 0;
}

export interface CrisisImpulse {
  targets: Record<PolicyTarget, number>;
  sectors: Record<SectorId, number>;
}

export function crisisImpulse(game: GameState, stateId: string, turn: number): CrisisImpulse {
  const out: CrisisImpulse = {
    targets: Object.fromEntries(POLICY_TARGETS.map((k) => [k, 0])) as Record<PolicyTarget, number>,
    sectors: Object.fromEntries(SECTORS.map((k) => [k, 0])) as Record<SectorId, number>,
  };
  for (const c of game.crises) {
    if (!c.stateIds.includes(stateId)) continue;
    const e = effectiveSeverity(c, turn);
    if (e === 0) continue;
    const impacts = definitionOf(c).impacts;
    for (const k of POLICY_TARGETS) out.targets[k] += e * (impacts.targets?.[k] ?? 0);
    for (const k of SECTORS) out.sectors[k] += e * (impacts.sectors?.[k] ?? 0);
  }
  return out;
}

/** Add crises to a policy impulse (same units). */
export function withCrises<T extends { targets: Record<PolicyTarget, number>; sectors: Record<SectorId, number> }>(impulse: T, crisis: CrisisImpulse): T {
  const out = structuredClone(impulse);
  for (const k of POLICY_TARGETS) out.targets[k] += crisis.targets[k];
  for (const k of SECTORS) out.sectors[k] += crisis.sectors[k];
  return out;
}

/** Pressure on a service's quality from running crises in a state, points. */
export function crisisServicePressure(game: GameState, stateId: string, service: ServiceId, turn: number): number {
  let out = 0;
  for (const c of game.crises) {
    if (!c.stateIds.includes(stateId)) continue;
    out += effectiveSeverity(c, turn) * (definitionOf(c).impacts.services?.[service] ?? 0);
  }
  return out;
}

// --- Political effects ------------------------------------------------------------------

/** How much a group cares about a crisis's area, relative to an average area (1). */
export function relevance(group: DemographicGroup, c: Crisis): number {
  const area = definitionOf(c).area;
  if (!area) return 1;
  const total = sum(Object.values(group.priorities).map((v) => v ?? 0));
  return 0.5 + 3 * (total > 0 ? (group.priorities[area] ?? 0) / total : 0);
}

/** The public's verdict on the government responsible, before weighting: h − blame × s (0 if it is not about this government). */
export function verdict(game: GameState, c: Crisis): number {
  const def = definitionOf(c);
  if (def.category === "political" && c.subjectPartyId) {
    const gov = governmentOf(game, c.jurisdictionId);
    if (!gov?.partyIds.includes(c.subjectPartyId)) return 0;
    if (c.definitionId === "leadership-crisis" && gov.leadPartyId !== c.subjectPartyId) return 0;
  }
  return c.handling - def.blame * c.severity;
}

/** The federation's part in a state's crisis: credit for helping, blame for ignoring a request. */
export function federalVerdict(c: Crisis, turn: number): number {
  if (c.jurisdictionId === FEDERAL) return 0;
  const helped = c.responses.filter((r) => r.jurisdictionId === FEDERAL && r.passed !== false);
  if (helped.length > 0) return 0.5 * combine(c, helped) / RESPONSES.federalAssistance.mitigation;
  const request = requestedAssistance(c);
  return request && turn - request.turn > C.requestGrace ? -C.ignoredRequest * 2 : 0;
}

/**
 * Approval points each demographic group in a state gives or takes from a
 * government (federal or the state's) because of crises, weighted by the
 * group's share of the state.
 */
export function crisisGroupResponses(game: GameState, groups: readonly DemographicGroup[], stateId: string, level: "federal" | "state", turn: number): Record<string, number> {
  const out: Record<string, number> = {};
  const state = must(game.states, stateId);
  for (const c of game.crises) {
    if (c.status === "resolved" || !c.stateIds.includes(stateId)) continue;
    let v = 0;
    if (level === "state") v = c.jurisdictionId === stateId ? verdict(game, c) : 0;
    else v = c.jurisdictionId === FEDERAL ? verdict(game, c) : federalVerdict(c, turn);
    if (v === 0) continue;
    const weight = C.approvalEffect * (c.attention / 100) * v;
    for (const g of groups) out[g.id] = (out[g.id] ?? 0) + (state.demographics[g.id] ?? 0) * weight * relevance(g, c);
  }
  return out;
}

/** Partner satisfaction lost this quarter to crises in a jurisdiction (coalition/stability.ts). */
export function crisisStrain(game: GameState, j: JurisdictionId, partyId: PartyId): number {
  let out = 0;
  for (const c of game.crises) {
    if (c.status === "resolved" || c.jurisdictionId !== j) continue;
    out += C.coalitionStrain * c.severity * Math.max(0, -c.handling);
    if (c.definitionId === "coalition-dispute" && c.subjectPartyId === partyId) out += C.disputeStrain * c.severity;
  }
  return out;
}

/** Effects of scandals and leadership crises on the party concerned, each quarter. */
export function partyEffects(ctx: TurnContext, c: Crisis): void {
  if (!c.subjectPartyId) return;
  const party = ctx.next.parties[c.subjectPartyId];
  if (!party) return;
  const weight = c.severity * (0.5 + c.attention / 200);
  if (c.definitionId === "corruption-scandal" || c.definitionId === "government-misconduct" || c.definitionId === "minister-resignation") {
    addSupport(ctx, c.stateIds, party.id, -C.scandalSupport * weight);
    // A state scandal reaches the party elsewhere, more faintly.
    if (c.jurisdictionId !== FEDERAL) {
      const elsewhere = sortedKeys(ctx.next.states).filter((id) => !c.stateIds.includes(id));
      addSupport(ctx, elsewhere, party.id, -C.scandalSupport * weight * PARAMS.states.scandalSpillover);
    }
    party.credibility = clamp(party.credibility - C.scandalCredibility * weight, 0, 100);
  } else if (c.definitionId === "leadership-crisis") {
    addSupport(ctx, c.stateIds, party.id, -0.5 * C.scandalSupport * weight);
    party.discipline = clamp(party.discipline - C.leadershipDiscipline * weight, 0.3, 1);
    for (const f of party.factions) f.satisfaction = clamp(f.satisfaction - C.leadershipFaction * weight, 0, 100);
  }
}

// --- Lifecycle ----------------------------------------------------------------------

function placeOf(c: Crisis): Place {
  return {
    key: c.id.slice(c.definitionId.length + 1, c.id.lastIndexOf("-")),
    jurisdictionId: c.jurisdictionId, stateIds: c.stateIds, subjectPartyId: c.subjectPartyId,
    politicianId: c.politicianId, governmentId: c.governmentId,
  };
}

/** A reason the crisis has ended regardless of severity, or null. */
function closure(game: GameState, c: Crisis): string | null {
  const gov = governmentOf(game, c.jurisdictionId);
  if (c.governmentId && gov?.id !== c.governmentId) return "the government it concerned has left office";
  if (c.definitionId === "coalition-dispute" && c.subjectPartyId && !gov?.partyIds.includes(c.subjectPartyId)) return "the partner left the coalition";
  if (c.definitionId === "debt-crisis" && game.economy.marketConfidence >= PARAMS.markets.calm - 5) return "markets have calmed";
  if (c.definitionId === "leadership-crisis" && c.subjectPartyId && game.parties[c.subjectPartyId]?.leaderId !== c.politicianId) return "the leader was replaced";
  return null;
}

function inCabinet(game: GameState, c: Crisis): boolean {
  const gov = governmentOf(game, c.jurisdictionId);
  return !!c.politicianId && !!gov?.cabinet.some((p) => p.politicianId === c.politicianId);
}

/** The minister concerned leaves the cabinet; the best available colleague from the same party takes over. */
function resign(ctx: TurnContext, c: Crisis, developments: Set<string>): void {
  const gov = governmentOf(ctx.next, c.jurisdictionId);
  const post = gov?.cabinet.find((p) => p.politicianId === c.politicianId);
  if (!gov || !post || post.politicianId === gov.headId) return;
  const used = new Set(gov.cabinet.map((p) => p.politicianId));
  const replacement = ministerPool(ctx.next, post.partyId, c.jurisdictionId).find((p) => !used.has(p.id));
  gov.cabinet = replacement
    ? gov.cabinet.map((p) => (p === post ? { ...p, politicianId: replacement.id } : p))
    : gov.cabinet.filter((p) => p !== post);
  ctx.events.push({ kind: "ministerResigned", turn: ctx.turn, jurisdictionId: c.jurisdictionId, politicianId: post.politicianId, partyId: post.partyId, crisisId: c.id });
  c.severity *= 0.5;
  developments.add(c.id);
  // The follow-on story may exceed the crisis cap by one, never more.
  const def = eventDefinition("minister-resignation");
  if (def && ctx.next.crises.filter((x) => x.status !== "resolved").length <= C.maxActive) {
    const place = { ...placeOf(c), key: `${c.jurisdictionId}-${post.politicianId}`, subjectPartyId: post.partyId };
    startCrisis(ctx, def, place, def.severity.base);
  }
}

function outcomeOf(c: Crisis, reason: string | null, def: EventDefinition): string {
  if (reason) return reason;
  if (def.blame < 0) return "completed";
  if (!Object.keys(def.responses).length) return "the story has run its course";
  if (c.handling > 0.3) return "contained; the response was judged a success";
  if (c.handling < -0.3) return "over, but the handling was widely criticised";
  return "subsided";
}

/** Stop a crisis's spending and grants (each exactly once). */
function endResponses(ctx: TurnContext, c: Crisis): void {
  for (const r of c.responses) {
    if (r.endedTurn !== null) continue;
    r.endedTurn = ctx.turn;
    const negated: Partial<Record<DepartmentId, number>> = {};
    for (const [d, v] of Object.entries(r.spending) as Array<[DepartmentId, number]>) negated[d] = -v;
    if (Object.keys(negated).length > 0 && r.passed !== false) applyBudgetChanges(budgetOf(ctx.next, r.jurisdictionId), negated, {});
  }
}

function resolve(ctx: TurnContext, c: Crisis, outcome: string): void {
  c.status = "resolved";
  c.resolvedTurn = ctx.turn;
  c.outcome = outcome;
  c.attention = c.attention / 2;
  endResponses(ctx, c);
  ctx.events.push({ kind: "crisisResolved", turn: ctx.turn, crisisId: c.id, outcome });
}

function costs(ctx: TurnContext, c: Crisis): void {
  const e = effectiveSeverity(c, ctx.turn);
  const impacts = definitionOf(c).impacts;
  for (const id of c.stateIds) {
    const s = must(ctx.next.states, id);
    const demand = (impacts.targets?.consumption ?? 0) + (impacts.targets?.investment ?? 0) + (impacts.targets?.exports ?? 0);
    const sectors = sum(SECTORS.map((k) => (impacts.sectors?.[k] ?? 0) * s.economy.sectors[k].share));
    c.outputLost += Math.max(0, -(demand + sectors)) * e * s.economy.gdp / 400;
  }
  for (const r of c.responses) {
    if (r.endedTurn !== null || r.passed === false) continue;
    const pp = sum(Object.values(r.spending).map((v) => v ?? 0));
    if (pp > 0) c.responseCost += (pp / 100) * gdpOf(ctx.next, r.jurisdictionId) / 4;
    if (r.grant > 0 && ctx.turn >= r.effectiveTurn) c.responseCost += sum(c.stateIds.map((id) => r.grant * must(ctx.next.states, id).economy.gdp)) / 4;
  }
}

function progress(ctx: TurnContext, c: Crisis, developments: Set<string>, moves: Map<string, number>): void {
  const def = definitionOf(c);
  const turn = ctx.turn;
  const age = turn - c.startTurn;
  const before = c.status;
  const ended = closure(ctx.next, c);

  // Severity: persisting conditions escalate it; decay and responses calm it.
  const p = def.id === "corruption-scandal"
    ? (inCabinet(ctx.next, c) && !c.responses.some((r) => r.responseId === "investigation") ? 0.5 : 0)
    : pressureAt(ctx.next, ctx.config, ctx.events, def, placeOf(c));
  const m = mitigation(c, turn);
  const delta = def.escalation * p - def.decay * (1 + C.responseBoost * m) + ctx.rng("crisis", c.id).normal(0, 0.02);
  c.severity = clamp(c.severity + delta, 0, 1);

  // A scandal forces a resignation when an investigation finds against the minister, or when it grows too big.
  if (def.id === "corruption-scandal" && inCabinet(ctx.next, c)) {
    const pol = c.politicianId ? ctx.next.politicians[c.politicianId] : undefined;
    const found = c.responses.some((r) => r.responseId === "investigation" && r.effectiveTurn === turn) && (pol?.integrity ?? 100) < 45;
    if (found || c.severity >= C.resignationSeverity) resign(ctx, c, developments);
  }
  c.peakSeverity = Math.max(c.peakSeverity, c.severity);

  if (ended || c.severity < C.resolvedBelow || age >= def.maxQuarters) {
    costs(ctx, c);
    resolve(ctx, c, outcomeOf(c, ended ?? (c.severity >= C.resolvedBelow ? "faded from the headlines, unresolved" : null), def));
    c.trace.push({ turn, severity: c.severity, status: c.status, attention: c.attention });
    return;
  }
  c.status = delta > 0.015 ? "escalating" : delta < -0.015 ? "stabilizing" : "active";
  if (c.status !== before && (c.status === "escalating" || c.status === "stabilizing")) {
    ctx.events.push({ kind: "crisisChanged", turn, crisisId: c.id, from: before, to: c.status, severity: c.severity });
    if (c.status === "escalating") developments.add(c.id);
  }

  if (Object.keys(def.responses).length > 0 && age >= 1) {
    const target = clamp(C.handlingResponse * committedMitigation(c) - c.severity, -1, 1);
    c.handling = clamp(c.handling + C.handlingAdjustment * (target - c.handling), -1, 1);
  }
  const fresh = (100 * c.severity * def.newsworthiness) / (1 + age / C.attentionHalfLife);
  const target = fresh + (developments.has(c.id) ? C.developmentAttention : 0) + C.oppositionAttention * (moves.get(c.id) ?? 0);
  c.attention = clamp(c.attention + C.attentionAdjustment * (target - c.attention), 0, 100);
  costs(ctx, c);
  partyEffects(ctx, c);
  c.trace.push({ turn, severity: c.severity, status: c.status, attention: c.attention });
}

/**
 * Crises phase (after parliament, before the economy): this quarter's
 * responses and opposition moves, then every crisis that began before this
 * quarter moves on.
 */
export function processCrises(ctx: TurnContext): void {
  const developments = new Set<string>();
  const moves = new Map<string, number>();
  for (const a of ctx.accepted) if (a.type === "respondToCrisis") respond(ctx, a.partyId, a.crisisId, a.response, developments);
  for (const a of ctx.accepted) if (a.type === "crisisOpposition") oppose(ctx, a.partyId, a.crisisId, a.move, moves);
  for (const c of ctx.next.crises.slice()) {
    if (c.status === "resolved" || c.startTurn >= ctx.turn) continue;
    progress(ctx, c, developments, moves);
  }
}

/** New crises' first-quarter effects on the parties concerned (the events phase creates them after `processCrises`). */
export function firstQuarterEffects(ctx: TurnContext): void {
  for (const c of ctx.next.crises) if (c.startTurn === ctx.turn) partyEffects(ctx, c);
}
