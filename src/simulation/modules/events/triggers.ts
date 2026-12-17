/**
 * Emergent events: measured conditions → pressure → a seeded draw.
 *
 *   pressure p = clamp((metric − threshold) / (full − threshold), 0, 1)
 *   P(event this quarter) = chance₀ + (chance₁ − chance₀) × p   when p > 0, else 0
 *   initial severity = clamp(base + perPressure × p + ε, 0.1, 1),  ε ~ N(0, 0.04)
 *   initial attention = clamp(30 + 60 × severity × newsworthiness, 0, 100)
 *
 * Each candidate draws from a stream keyed by (event, place), so no event's
 * chance depends on another's. An event cannot recur in the same place while
 * it is unresolved or within its cooldown. Candidates are then admitted by
 * pressure (highest first), up to `maxActive` unresolved crises in all and
 * `maxPerJurisdiction` per government. A major event (a debt crisis) is considered first and may exceed both by one.
 *
 * The same metrics feed the lifecycle (crises.ts): while the conditions that
 * caused a crisis persist, it escalates.
 */
import { atWar } from "../international/world.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { EVENT_DEFINITIONS, type EventDefinition, type Trigger } from "../../config/events.js";
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys, sum } from "../../core/math.js";
import {
  FEDERAL,
  VERIDIA,
  type Crisis,
  type GameEvent,
  type GameState,
  type JurisdictionId,
  type PartyId,
  type Politician,
  type PoliticianId,
  type StateId,
} from "../../model/types.js";
import {
  federalDebtToGdp,
  gdpWeights,
  governmentOf,
  jurisdictionIds,
  lastElectionShare,
  legislatureOf,
  nationalUnemployment,
  partiesOf,
  statesIn,
  statesOf,
  supportIn,
} from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { stateConfigOf } from "../economy/update.js";
import { rebelsIn } from "../parliament/voting.js";
import { interestGrievance } from "../interests/interests.js";

const C = PARAMS.crises;

/** Where an event can happen, and who it concerns. */
export interface Place {
  key: string;
  jurisdictionId: JurisdictionId;
  stateIds: StateId[];
  subjectPartyId: PartyId | null;
  politicianId: PoliticianId | null;
  governmentId: string | null;
}

export interface Reading {
  value: number;
  subjectPartyId?: PartyId | null;
  politicianId?: PoliticianId | null;
}

/** Candidate places for an event definition. */
export function placesFor(game: GameState, def: EventDefinition): Place[] {
  const all = statesOf(game).map((s) => s.id);
  const base = { subjectPartyId: null, politicianId: null, governmentId: null };
  switch (def.scope) {
    case "national":
      return [{ key: "national", jurisdictionId: FEDERAL, stateIds: all, ...base }];
    case "state":
      return all.map((id) => ({ key: id, jurisdictionId: id, stateIds: [id], ...base }));
    case "government":
      return jurisdictionIds(game).flatMap((j) => {
        const gov = governmentOf(game, j);
        if (gov?.status !== "active") return [];
        return [{ key: j, jurisdictionId: j, stateIds: statesIn(game, j).map((s) => s.id), ...base, subjectPartyId: gov.leadPartyId, governmentId: gov.id }];
      });
    case "party":
      return partiesOf(game).flatMap((p) => {
        const j = p.scope === "national" ? FEDERAL : p.homeStateId;
        if (!j || (legislatureOf(game, j).seats[p.id] ?? 0) === 0) return [];
        return [{ key: p.id, jurisdictionId: j, stateIds: statesIn(game, j).map((s) => s.id), ...base, subjectPartyId: p.id, politicianId: p.leaderId }];
      });
  }
}

function history(game: GameState, back: number) {
  return game.history[game.history.length - back]?.indicators;
}

function nationalGrowth2(game: GameState): number {
  return (game.economy.realGrowth + (history(game, 1)?.realGrowth ?? game.economy.realGrowth)) / 2;
}

/** Read a trigger's metric at a place. `events` are this quarter's events so far. */
export function readMetric(game: GameState, config: ScenarioConfig, events: readonly GameEvent[], trigger: Trigger, place: Place): Reading {
  const state = game.states[place.key];
  const gov = governmentOf(game, place.jurisdictionId);
  switch (trigger.metric) {
    case "inflation4": {
      const past = [1, 2, 3].map((b) => history(game, b)?.inflation ?? game.economy.inflation);
      return { value: (game.economy.inflation + sum(past)) / 4 };
    }
    case "unemploymentRise4":
      return { value: nationalUnemployment(game) - (history(game, 4)?.unemployment ?? game.history[0]?.indicators.unemployment ?? nationalUnemployment(game)) };
    case "growth2":
      return { value: nationalGrowth2(game) };
    case "debt":
      return { value: federalDebtToGdp(game) * 100 };
    case "financialStress":
      return { value: Math.max(0, game.economy.policyRate - 6) + Math.max(0, federalDebtToGdp(game) - 0.9) * 10 + Math.max(0, -nationalGrowth2(game)) / 2 };
    case "worldGrowth":
      return { value: game.economy.worldGrowth };
    case "energyStress": {
      const w = gdpWeights(game);
      return { value: -sum(statesOf(game).map((s) => must(w, s.id) * s.economy.sectors.energy.growth)) };
    }
    case "external":
      return { value: 1 };
    case "energyPrice":
      return { value: game.world.commodities.energy - 100 };
    case "tradeRestriction": {
      const lost = sum(Object.values(game.world.trade).map((l) => l.exportWeight * Math.max(0, 1 - l.exportAccess)));
      const fresh = events.filter((e) => e.kind === "diplomacy" && e.move === "sanctions" && e.target === VERIDIA).length;
      return { value: 100 * lost + 10 * fresh };
    }
    case "regionalConflict": {
      const close = (id: string) => id === VERIDIA || config.world.countries.find((c) => c.id === id)?.neighbour || (game.world.trade[id]?.exportWeight ?? 0) >= 0.1;
      return { value: Math.max(0, ...game.world.conflicts.filter((c) => c.endedTurn === null && c.countryIds.some(close)).map((c) => c.intensity)) };
    }
    case "worldHealth": {
      const h = game.world.healthEmergency;
      return { value: h && h.endedTurn === null ? h.severity : 0 };
    }
    case "refugeePressure":
      return {
        value: Math.max(0, ...config.world.countries.filter((c) => c.neighbour).map((c) => {
          const country = game.world.countries[c.id];
          return country ? atWar(game, c.id) + Math.max(0, 35 - country.stability) / 35 : 0;
        })),
      };
    case "diplomaticTension": {
      let value = 0;
      for (const e of events) {
        if (e.kind === "diplomacy" && e.target === VERIDIA) value += e.move === "sanctions" ? 1 : e.move === "recall" ? 0.6 : 0;
        if (e.kind === "agreementUpdate" && e.status === "withdrawn" && !e.detail.startsWith("Veridia")) {
          const ag = game.world.agreements.find((x) => x.id === e.agreementId);
          if (ag?.parties.includes(VERIDIA)) value += 0.5;
        }
        if (e.kind === "worldDevelopment" && e.change === "disputeEscalated" && e.countryIds.includes(VERIDIA)) value += 1;
      }
      return { value };
    }
    case "interestGrievance":
      return { value: place.jurisdictionId === FEDERAL && trigger.interest ? interestGrievance(game, trigger.interest) : 0 };
    case "strikeRisk":
      return state
        ? { value: Math.max(0, state.economy.unemployment - state.economy.naturalUnemployment) / 2 + Math.max(0, game.economy.inflation - 4) / 2 }
        : { value: 0 };
    case "serviceQuality":
      return state && trigger.service ? { value: state.services[trigger.service].quality } : { value: Number.NaN };
    case "sectorGrowth": {
      if (!state || !trigger.sector) return { value: Number.NaN };
      const sector = state.economy.sectors[trigger.sector];
      return { value: sector.share >= 0.1 ? sector.growth : Number.NaN };
    }
    case "investmentBoom":
      return state ? { value: (state.economy.demand.investment - config.country.demand.investment) * 100 } : { value: Number.NaN };
    case "hazard":
      return state && trigger.hazard ? { value: stateConfigOf(config, state.id).hazards[trigger.hazard] } : { value: Number.NaN };
    case "lowIntegrity": {
      if (gov?.status !== "active") return { value: Number.NaN };
      const ministers = gov.cabinet
        .map((c) => game.politicians[c.politicianId])
        .filter((p): p is Politician => p !== undefined && p.id !== gov.headId)
        .sort((a, b) => a.integrity - b.integrity || (a.id < b.id ? -1 : 1));
      const worst = ministers[0];
      return worst ? { value: 60 - worst.integrity, subjectPartyId: worst.partyId, politicianId: worst.id } : { value: Number.NaN };
    }
    case "partnerDiscontent": {
      if (gov?.status !== "active") return { value: Number.NaN };
      const partners = gov.partyIds.slice(1).sort((a, b) => (gov.partnerSatisfaction[a] ?? 60) - (gov.partnerSatisfaction[b] ?? 60) || (a < b ? -1 : 1));
      const worst = partners[0];
      return worst ? { value: 45 - (gov.partnerSatisfaction[worst] ?? 60), subjectPartyId: worst } : { value: Number.NaN };
    }
    case "rebellion": {
      if (gov?.status !== "active") return { value: Number.NaN };
      let value = 0;
      for (const e of events) {
        if (e.kind !== "billVote") continue;
        const bill = game.bills[e.billId];
        if (bill?.jurisdictionId !== place.jurisdictionId) continue;
        for (const v of e.result.byParty) if (gov.partyIds.includes(v.partyId)) value += rebelsIn(v);
        if (bill.kind === "government" && !e.result.passed) value += 10;
      }
      return { value };
    }
    case "marketStress":
      return { value: 50 - game.economy.marketConfidence };
    case "inquiryFindings": {
      const reports = events.filter((e) => e.kind === "parliamentaryActivity" && e.activity === "inquiryReport" && e.jurisdictionId === place.jurisdictionId);
      return { value: Math.max(0, ...reports.map((e) => (e.kind === "parliamentaryActivity" ? e.impact : 0))) };
    }
    case "pollSlump":
      return place.subjectPartyId
        ? { value: (lastElectionShare(game, place.subjectPartyId, place.jurisdictionId) - supportIn(game, place.subjectPartyId, place.jurisdictionId)) * 100 }
        : { value: Number.NaN };
  }
}

export function pressureOf(trigger: Trigger, value: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp((value - trigger.threshold) / (trigger.full - trigger.threshold), 0, 1);
}

export function chanceOf(trigger: Trigger, pressure: number): number {
  return pressure > 0 ? trigger.chance[0] + (trigger.chance[1] - trigger.chance[0]) * pressure : 0;
}

/** Pressure of a definition's trigger at a place now (0 if it has no trigger). */
export function pressureAt(game: GameState, config: ScenarioConfig, events: readonly GameEvent[], def: EventDefinition, place: Place): number {
  return def.trigger ? pressureOf(def.trigger, readMetric(game, config, events, def.trigger, place).value) : 0;
}

export function unresolved(game: GameState): Crisis[] {
  return game.crises.filter((c) => c.status !== "resolved");
}

/** Whether the event may not happen at this place now: running there already, or within its cooldown. */
export function blocked(game: GameState, def: EventDefinition, key: string, turn: number): boolean {
  return game.crises.some((c) => {
    if (c.definitionId !== def.id || placeKey(c) !== key) return false;
    if (c.status !== "resolved") return true;
    return turn < Math.max(c.startTurn, c.resolvedTurn ?? c.startTurn) + def.cooldown;
  });
}

/** The place key of a crisis (matches `Place.key`). */
export function placeKey(c: Crisis): string {
  return c.id.slice(c.definitionId.length + 1, c.id.lastIndexOf("-"));
}

export function crisisIdFor(defId: string, key: string, turn: number): string {
  return `${defId}-${key}-${turn}`;
}

export function initialAttention(def: EventDefinition, severity: number): number {
  return clamp(30 + 60 * severity * def.newsworthiness, 0, 100);
}

/** Create a crisis in its first ("triggered") quarter and announce it. */
export function startCrisis(ctx: TurnContext, def: EventDefinition, place: Place, severity: number): Crisis {
  const s = clamp(severity, 0.1, 1);
  const crisis: Crisis = {
    id: crisisIdFor(def.id, place.key, ctx.turn),
    definitionId: def.id,
    category: def.category,
    title: def.title,
    jurisdictionId: place.jurisdictionId,
    stateIds: place.stateIds.slice().sort(),
    subjectPartyId: place.subjectPartyId,
    politicianId: place.politicianId,
    governmentId: place.governmentId,
    startTurn: ctx.turn,
    status: "triggered",
    severity: s,
    peakSeverity: s,
    attention: initialAttention(def, s),
    handling: 0,
    responses: [],
    opposition: [],
    trace: [],
    outputLost: 0,
    responseCost: 0,
    resolvedTurn: null,
    outcome: null,
  };
  crisis.trace.push({ turn: ctx.turn, severity: s, status: "triggered", attention: crisis.attention });
  ctx.next.crises.push(crisis);
  ctx.events.push({ kind: "crisisStarted", turn: ctx.turn, crisisId: crisis.id, severity: s });
  return crisis;
}

interface Candidate {
  def: EventDefinition;
  place: Place;
  pressure: number;
}

/** Events phase: new events emerge from this quarter's conditions. */
export function triggerEvents(ctx: TurnContext): void {
  const game = ctx.next;
  const candidates: Candidate[] = [];
  for (const def of EVENT_DEFINITIONS) {
    if (!def.trigger) continue;
    for (const place of placesFor(game, def)) {
      if (blocked(game, def, place.key, ctx.turn)) continue;
      const reading = readMetric(game, ctx.config, ctx.events, def.trigger, place);
      const pressure = pressureOf(def.trigger, reading.value);
      if (pressure <= 0) continue;
      if (ctx.rng("event", def.id, place.key).next() >= chanceOf(def.trigger, pressure)) continue;
      const subject = reading.subjectPartyId !== undefined ? { subjectPartyId: reading.subjectPartyId } : {};
      const politician = reading.politicianId !== undefined ? { politicianId: reading.politicianId } : {};
      candidates.push({ def, place: { ...place, ...subject, ...politician }, pressure });
    }
  }
  candidates.sort((a, b) => Number(b.def.major ?? false) - Number(a.def.major ?? false) || b.pressure - a.pressure || (a.def.id + a.place.key < b.def.id + b.place.key ? -1 : 1));

  const open = unresolved(game);
  const perJurisdiction: Record<string, number> = {};
  for (const c of open) perJurisdiction[c.jurisdictionId] = (perJurisdiction[c.jurisdictionId] ?? 0) + 1;
  let total = open.length;
  for (const cand of candidates) {
    const extra = cand.def.major ? 1 : 0;
    if (total >= C.maxActive + extra) continue;
    const j = cand.place.jurisdictionId;
    if ((perJurisdiction[j] ?? 0) >= C.maxPerJurisdiction + extra) continue;
    const severity = cand.def.severity.base + cand.def.severity.perPressure * cand.pressure +
      ctx.rng("event-severity", cand.def.id, cand.place.key).normal(0, 0.04);
    startCrisis(ctx, cand.def, cand.place, severity);
    perJurisdiction[j] = (perJurisdiction[j] ?? 0) + 1;
    total += 1;
  }
}

/** Unresolved crisis count per jurisdiction (for the CLI and tests). */
export function crisesByJurisdiction(game: GameState): Record<JurisdictionId, number> {
  const out: Record<JurisdictionId, number> = {};
  for (const c of unresolved(game)) out[c.jurisdictionId] = (out[c.jurisdictionId] ?? 0) + 1;
  return Object.fromEntries(sortedKeys(out).map((k) => [k, must(out, k)]));
}
