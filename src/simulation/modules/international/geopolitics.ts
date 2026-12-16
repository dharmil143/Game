/**
 * Geopolitical developments: disputes, conflicts, international health
 * emergencies and commodity price news. High level only: a conflict is two
 * countries and an intensity, never units or battles.
 *
 * Disputes (each quarter):
 *   intensity' = i + disputeDrift·(mean hawkishness − 0.5) − 0.01·relations/50 + ε(0.02)
 *   ≥ 0.6 for the first time: escalated; below 0.03: it fades (resolved).
 *   New disputes: neighbours (or rivals in one region) with relations below −30
 *   and a territorial or regional interest, chance disputeOnset a quarter.
 * Conflicts:
 *   onset: a dispute above conflictIntensity, chance
 *     conflictHazard·(i − threshold)/(1 − threshold)·max hawkishness (× 0.2 between two democracies)
 *   intensity' = i − conflictDecay + 0.05·(mean hawkishness − 0.5) + ε(0.04); ends below 0.1,
 *   leaving the dispute at 0.4.
 * Health emergencies: chance healthHazard a quarter when none is running
 *   (an external hazard, like a state's flood exposure); severity decays by healthDecay a quarter
 *   and the emergency ends below 0.1.
 * Commodity news: a price index crossing 130 (spike) or 75 (slump).
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must } from "../../core/math.js";
import { hashString } from "../../core/rng.js";
import { COMMODITIES, type CountryId, type GameState, type WorldChange } from "../../model/types.js";
import type { TurnContext } from "../../turn/context.js";
import { activeConflict, activeDispute, allCountryIds, profileOf, relationOf, sameNeighbourhood } from "./world.js";

const W = PARAMS.world;

const ISSUES = ["a border crossing", "river water rights", "fishing grounds", "an airspace incident", "the treatment of a minority", "a disputed island", "pipeline transit fees"];

function develop(ctx: TurnContext, change: WorldChange, countryIds: CountryId[], refId: string, detail: string): void {
  ctx.events.push({ kind: "worldDevelopment", turn: ctx.turn, change, countryIds, refId, detail });
}

function updateDisputes(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const d of ctx.next.world.disputes) {
    if (d.resolvedTurn !== null) continue;
    const before = prev.world.disputes.find((x) => x.id === d.id);
    const [a, b] = d.countryIds;
    const hawk = (profileOf(prev, ctx.config, a).hawkishness + profileOf(prev, ctx.config, b).hawkishness) / 2;
    const r = relationOf(prev, a, b).relations;
    // Talks this quarter may already have lowered `d.intensity`; drift is added to it.
    d.intensity = clamp(d.intensity + W.disputeDrift * (hawk - 0.5) - (0.01 * r) / 50 + ctx.rng("world", "dispute", d.id).normal(0, 0.02), 0, 1);
    if (before && before.intensity < 0.6 && d.intensity >= 0.6) develop(ctx, "disputeEscalated", [a, b], d.id, `the dispute over ${d.issue} escalates`);
    if (d.intensity < 0.03 && !activeConflict(prev, a, b)) {
      d.resolvedTurn = ctx.turn;
      develop(ctx, "disputeResolved", [a, b], d.id, `the dispute over ${d.issue} fades`);
    }
  }
  const ids = allCountryIds(prev);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]!;
      const b = ids[j]!;
      if (activeDispute(prev, a, b) || relationOf(prev, a, b).relations > -30) continue;
      const pa = profileOf(prev, ctx.config, a);
      const pb = profileOf(prev, ctx.config, b);
      const interested = [pa, pb].some((p) => p.interests.includes("territory") || p.interests.includes("regionalInfluence"));
      if (!interested || !sameNeighbourhood(pa, pb)) continue;
      if (ctx.rng("world", "dispute-onset", a, b).next() >= W.disputeOnset) continue;
      const issue = ISSUES[hashString(`${a}|${b}|${ctx.turn}`) % ISSUES.length]!;
      const id = `dispute-${ctx.turn}-${a}-${b}`;
      ctx.next.world.disputes.push({ id, countryIds: [a, b], issue, startTurn: ctx.turn, intensity: 0.3, resolvedTurn: null });
      develop(ctx, "disputeStarted", [a, b], id, `a dispute opens over ${issue}`);
    }
  }
}

function updateConflicts(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const c of ctx.next.world.conflicts) {
    if (c.endedTurn !== null) continue;
    const [a, b] = c.countryIds;
    const hawk = (profileOf(prev, ctx.config, a).hawkishness + profileOf(prev, ctx.config, b).hawkishness) / 2;
    c.intensity = clamp(c.intensity - W.conflictDecay + 0.05 * (hawk - 0.5) + ctx.rng("world", "conflict", c.id).normal(0, 0.04), 0, 1);
    if (c.intensity < 0.1) {
      c.endedTurn = ctx.turn;
      const d = ctx.next.world.disputes.find((x) => x.id === c.disputeId);
      if (d && d.resolvedTurn === null) d.intensity = Math.min(d.intensity, 0.4);
      develop(ctx, "conflictEnded", [a, b], c.id, "a ceasefire ends the fighting");
    }
  }
  for (const d of prev.world.disputes) {
    if (d.resolvedTurn !== null || d.intensity < W.conflictIntensity) continue;
    const [a, b] = d.countryIds;
    if (activeConflict(prev, a, b)) continue;
    const pa = profileOf(prev, ctx.config, a);
    const pb = profileOf(prev, ctx.config, b);
    const chance = W.conflictHazard * ((d.intensity - W.conflictIntensity) / (1 - W.conflictIntensity)) * Math.max(pa.hawkishness, pb.hawkishness) *
      (pa.democratic && pb.democratic ? 0.2 : 1);
    if (ctx.rng("world", "conflict-onset", d.id).next() >= chance) continue;
    const id = `conflict-${ctx.turn}-${a}-${b}`;
    ctx.next.world.conflicts.push({ id, countryIds: [a, b], disputeId: d.id, startTurn: ctx.turn, intensity: clamp(0.6 * d.intensity, 0.3, 1), endedTurn: null });
    develop(ctx, "conflictStarted", [a, b], id, `fighting breaks out over ${d.issue}`);
  }
}

function updateHealth(ctx: TurnContext): void {
  const h = ctx.next.world.healthEmergency;
  if (h && h.endedTurn === null) {
    h.severity *= 1 - W.healthDecay;
    if (h.severity < 0.1) {
      h.endedTurn = ctx.turn;
      develop(ctx, "healthEmergencyOver", [], `health-${h.startTurn}`, "the international health emergency is declared over");
    }
    return;
  }
  const rng = ctx.rng("world", "health");
  if (rng.next() >= W.healthHazard) return;
  ctx.next.world.healthEmergency = { startTurn: ctx.turn, severity: 0.5 + 0.4 * rng.next(), endedTurn: null };
  develop(ctx, "healthEmergency", [], `health-${ctx.turn}`, "a new disease spreads across borders");
}

function commodityNews(ctx: TurnContext): void {
  for (const k of COMMODITIES) {
    const before = ctx.prev.world.commodities[k];
    const now = must(ctx.next.world.commodities, k);
    if (before < 130 && now >= 130) develop(ctx, "commoditySpike", [], k, `${k} prices surge to ${Math.round(now - 100)}% above their usual level`);
    if (before > 75 && now <= 75) develop(ctx, "commoditySlump", [], k, `${k} prices slump to ${Math.round(100 - now)}% below their usual level`);
  }
}

export function updateGeopolitics(ctx: TurnContext): void {
  updateDisputes(ctx);
  updateConflicts(ctx);
  updateHealth(ctx);
  commodityNews(ctx);
}
