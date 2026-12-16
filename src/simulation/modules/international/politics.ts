/**
 * Foreign politics: simplified, autonomous and appropriate to each system.
 * No foreign country runs Veridia's parliamentary simulation.
 *
 * Each quarter, for every foreign country:
 *   stability' = s + reversion·(base(type) − s) + (g < g* ? stabilityGrowth2 : 0.3)·(g − g*) (at most −3·stabilityGrowth2)
 *                − stabilityInflation·max(0, π − 8) − stabilityConflict·war intensity
 *                − stabilitySanctions·sanction weight + stabilityAid·[aid received] + ε
 *   the leading ruling group's public standing moves with the economy:
 *     Δshare = supportGrowth·(g − g*) − supportInflation·max(0, π − π*) − supportUnemployment·max(0, u − u*)
 *              − incumbentFatigue + supportReversion·(opening share − share)
 * Scheduled politics by government type:
 *   parliamentary democracy, constitutional monarchy: elections every term; seats by
 *     largest remainder; the largest group governs, with the closest partners until it has a majority.
 *   presidential republic: two-round presidential election between the two strongest groups.
 *   authoritarian republic: managed elections (the ruling group keeps power with
 *     managedShare), unless unrest has set in.
 *   one-party state: a party congress every term; a weak economy or a weak wing hands
 *     power to the other wing; long-serving leaders are replaced.
 *   absolute monarchy: succession with a small quarterly hazard.
 * Instability: below unrestStability there are protests; a democratic coalition may
 * collapse (early election in two quarters). Below breakdownStability an autocracy
 * may fall (breakdownHazard × depth): democratisation with chance `democratisation`,
 * otherwise a takeover by the most hawkish group. Very weak democracies (stability
 * below 18) face a third of that hazard of a coup. Every draw is keyed by country and turn.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ForeignCountryConfig } from "../../config/schema.js";
import { clamp, largestRemainder, must, normalize, sortedKeys } from "../../core/math.js";
import type { ForeignChange, ForeignCountry, GameState, GovernmentType } from "../../model/types.js";
import type { TurnContext } from "../../turn/context.js";
import { atWar, countryConfig, foreignIds, isDemocratic } from "./world.js";

const W = PARAMS.world;

const DEFAULT_TERMS: Record<GovernmentType, number | null> = {
  parliamentaryDemocracy: 16, constitutionalMonarchy: 16, presidentialRepublic: 20,
  authoritarianRepublic: 24, oneParty: 20, absoluteMonarchy: null,
};

export function termOf(cfg: ForeignCountryConfig, type: GovernmentType): number | null {
  return type === cfg.governmentType ? cfg.termQuarters : DEFAULT_TERMS[type];
}

const TITLES: Partial<Record<GovernmentType, string>> = { absoluteMonarchy: "King", oneParty: "Chairman" };

function newLeader(ctx: TurnContext, cfg: ForeignCountryConfig, type: GovernmentType, current: string): string {
  const rng = ctx.rng("world", "leader", cfg.id);
  for (let i = 0; i < 6; i++) {
    const name = [TITLES[type], rng.pick(cfg.names.given), rng.pick(cfg.names.family)].filter(Boolean).join(" ");
    if (name !== current) return name;
  }
  return `${current} II`;
}

function groupOf(cfg: ForeignCountryConfig, id: string) {
  return must(Object.fromEntries(cfg.groups.map((g) => [g.id, g])), id, "group");
}

function distance(cfg: ForeignCountryConfig, a: string, b: string): number {
  const x = groupOf(cfg, a).ideology;
  const y = groupOf(cfg, b).ideology;
  return Math.hypot(x.economic - y.economic, x.social - y.social);
}

function emit(ctx: TurnContext, c: ForeignCountry, change: ForeignChange, detail: string, shares?: Record<string, number>): void {
  ctx.events.push({ kind: "foreignPolitics", turn: ctx.turn, countryId: c.id, change, groupId: c.rulingGroupIds[0] ?? "", leader: c.leader, detail, ...(shares ? { shares } : {}) });
}

function changeLeader(ctx: TurnContext, cfg: ForeignCountryConfig, c: ForeignCountry): void {
  c.leader = newLeader(ctx, cfg, c.governmentType, c.leader);
  c.leaderSince = ctx.turn;
}

/** Vote shares at an election: public standing plus keyed noise. */
function votes(ctx: TurnContext, c: ForeignCountry): Record<string, number> {
  const raw: Record<string, number> = {};
  for (const g of sortedKeys(c.groupShares)) raw[g] = Math.max(0.01, (c.groupShares[g] ?? 0) + ctx.rng("world", "election", c.id, g).normal(0, W.electionNoise));
  return normalize(raw);
}

function parliamentaryElection(ctx: TurnContext, cfg: ForeignCountryConfig, c: ForeignCountry): void {
  const shares = votes(ctx, c);
  const seats = largestRemainder(shares, W.foreignSeats);
  const order = sortedKeys(seats).sort((a, b) => (seats[b] ?? 0) - (seats[a] ?? 0) || (a < b ? -1 : 1));
  const lead = order[0]!;
  const ruling = [lead];
  let total = seats[lead] ?? 0;
  const partners = order.slice(1).sort((a, b) => distance(cfg, lead, a) - distance(cfg, lead, b) || (a < b ? -1 : 1));
  for (const p of partners) {
    if (total > W.foreignSeats / 2) break;
    ruling.push(p);
    total += seats[p] ?? 0;
  }
  const changed = ruling[0] !== c.rulingGroupIds[0];
  c.rulingGroupIds = ruling;
  if (changed || ctx.turn - c.leaderSince >= 32) changeLeader(ctx, cfg, c);
  const names = ruling.map((g) => groupOf(cfg, g).name).join(" + ");
  emit(ctx, c, "election", `${changed ? "A change of government" : "The government is returned"}: ${names} (${Math.round((shares[lead] ?? 0) * 100)}% for the largest group)`, shares);
}

function presidentialElection(ctx: TurnContext, cfg: ForeignCountryConfig, c: ForeignCountry): void {
  const shares = votes(ctx, c);
  const order = sortedKeys(shares).sort((a, b) => (shares[b] ?? 0) - (shares[a] ?? 0) || (a < b ? -1 : 1));
  const [first, second] = order;
  const winner = second && (shares[second] ?? 0) > (shares[first!] ?? 0) ? second : first!;
  const changed = winner !== c.rulingGroupIds[0];
  c.rulingGroupIds = [winner];
  if (changed || ctx.turn - c.leaderSince >= 32) changeLeader(ctx, cfg, c);
  emit(ctx, c, "election", `${changed ? "The opposition wins the presidency" : "The ruling party keeps the presidency"}: ${groupOf(cfg, winner).name}`, shares);
}

function scheduled(ctx: TurnContext, cfg: ForeignCountryConfig, c: ForeignCountry): void {
  switch (c.governmentType) {
    case "parliamentaryDemocracy":
    case "constitutionalMonarchy":
      parliamentaryElection(ctx, cfg, c);
      break;
    case "presidentialRepublic":
      presidentialElection(ctx, cfg, c);
      break;
    case "authoritarianRepublic": {
      if (c.stability < W.unrestStability) {
        c.stability -= 5;
        emit(ctx, c, "unrest", "A managed election sets off protests over the result");
      } else {
        const lead = c.rulingGroupIds[0]!;
        emit(ctx, c, "election", `${groupOf(cfg, lead).name} claims ${Math.round(W.managedShare * 100)}% in a managed election`, { [lead]: W.managedShare });
      }
      break;
    }
    case "oneParty": {
      const lead = c.rulingGroupIds[0]!;
      const rival = sortedKeys(c.groupShares).filter((g) => g !== lead).sort((a, b) => (c.groupShares[b] ?? 0) - (c.groupShares[a] ?? 0) || (a < b ? -1 : 1))[0];
      const weak = c.economy.growth < cfg.potentialGrowth - 1 || (c.groupShares[lead] ?? 0) < 0.45;
      if (rival && weak) {
        c.rulingGroupIds = [rival];
        changeLeader(ctx, cfg, c);
        emit(ctx, c, "congress", `The party congress turns to the ${groupOf(cfg, rival).name}`);
      } else if (ctx.turn - c.leaderSince >= 40) {
        changeLeader(ctx, cfg, c);
        emit(ctx, c, "congress", "The party congress installs a new leadership");
      } else emit(ctx, c, "congress", "The party congress reaffirms the leadership");
      break;
    }
    case "absoluteMonarchy":
      break;
  }
  const term = termOf(cfg, c.governmentType);
  c.nextElectionTurn = term === null ? null : ctx.turn + term;
}

/** An autocracy falls: democratisation, or a takeover by the most hawkish other group. */
function breakdown(ctx: TurnContext, cfg: ForeignCountryConfig, c: ForeignCountry): void {
  const others = cfg.groups.filter((g) => !c.rulingGroupIds.includes(g.id));
  if (others.length === 0) return;
  const democratic = isDemocratic(c.governmentType);
  if (!democratic && ctx.rng("world", "breakdown-kind", c.id).next() < W.democratisation) {
    const leader = [...others].sort((a, b) => b.openness - a.openness || (a.id < b.id ? -1 : 1))[0]!;
    const type: GovernmentType = c.governmentType === "absoluteMonarchy" ? "constitutionalMonarchy" : "presidentialRepublic";
    c.governmentType = type;
    c.rulingGroupIds = [leader.id];
    c.nextElectionTurn = ctx.turn + 4;
    changeLeader(ctx, cfg, c);
    c.stability = 45;
    emit(ctx, c, "revolution", `Mass protests bring down the regime; the ${leader.name} lead a transition to elections`);
  } else {
    const leader = [...others].sort((a, b) => b.hawkishness - a.hawkishness || (a.id < b.id ? -1 : 1))[0]!;
    const type: GovernmentType = c.governmentType === "oneParty" ? "oneParty" : "authoritarianRepublic";
    c.governmentType = type;
    c.rulingGroupIds = [leader.id];
    const term = termOf(cfg, type);
    c.nextElectionTurn = term === null ? null : ctx.turn + term;
    changeLeader(ctx, cfg, c);
    c.stability = 45;
    emit(ctx, c, "coup", `The ${leader.name} seize power`);
  }
}

function aidReceived(game: GameState, id: string): boolean {
  return game.world.aid.some((a) => a.recipient === id && a.startTurn <= game.turn && game.turn <= a.endTurn);
}

function sanctionWeight(game: GameState, target: string): number {
  return Math.min(1, game.world.sanctions.filter((s) => s.endTurn === null && s.target === target).length * 0.5);
}

export function updateForeignPolitics(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const id of foreignIds(prev)) {
    const cfg = countryConfig(ctx.config, id);
    const before = must(prev.world.countries, id);
    const c = must(ctx.next.world.countries, id);
    const e = c.economy;
    const gap = e.growth - cfg.potentialGrowth;
    c.stability = clamp(
      before.stability + W.stabilityReversion * (W.stabilityBase[c.governmentType] - before.stability) + Math.max(-W.stabilityGrowth2 * 3, (gap < 0 ? W.stabilityGrowth2 : 0.3) * gap) -
        W.stabilityInflation * Math.max(0, e.inflation - 8) - W.stabilityConflict * atWar(prev, id) - W.stabilitySanctions * sanctionWeight(prev, id) +
        (aidReceived(prev, id) ? W.stabilityAid : 0) + ctx.rng("world", "stability", id).normal(0, 1),
      0, 100,
    );

    const lead = c.rulingGroupIds[0]!;
    const opening = cfg.groups.find((g) => g.id === lead)?.share ?? 0.3;
    const delta = W.supportGrowth * gap - W.supportInflation * Math.max(0, e.inflation - cfg.inflationTarget) -
      W.supportUnemployment * Math.max(0, e.unemployment - cfg.naturalUnemployment) - W.incumbentFatigue + W.supportReversion * (opening - (before.groupShares[lead] ?? 0));
    const shares = { ...before.groupShares, [lead]: clamp((before.groupShares[lead] ?? 0) + delta, 0.05, 0.9) };
    // Opposition groups' standing reverts towards the opening balance too.
    for (const g of cfg.groups) if (g.id !== lead) shares[g.id] = (shares[g.id] ?? 0) + W.supportReversion * (g.share - (shares[g.id] ?? 0));
    c.groupShares = normalize(shares);

    if (c.nextElectionTurn !== null && c.nextElectionTurn <= ctx.turn) scheduled(ctx, cfg, c);
    else if (c.governmentType === "absoluteMonarchy" && ctx.rng("world", "succession", id).next() < W.successionHazard) {
      changeLeader(ctx, cfg, c);
      emit(ctx, c, "leader", "A new monarch takes the throne");
    }

    if (before.stability >= W.unrestStability && c.stability < W.unrestStability) emit(ctx, c, "unrest", "Protests spread as confidence in the government falls");
    const democratic = isDemocratic(c.governmentType);
    if (democratic && c.rulingGroupIds.length > 1 && c.stability < W.unrestStability && c.nextElectionTurn !== null && c.nextElectionTurn > ctx.turn + 2 &&
      ctx.rng("world", "collapse", id).next() < W.coalitionCollapse) {
      c.nextElectionTurn = ctx.turn + 2;
      emit(ctx, c, "coalitionCollapse", "The governing coalition collapses; an early election is called");
    }
    const threshold = democratic ? 18 : W.breakdownStability;
    const hazard = W.breakdownHazard * Math.max(0, threshold - c.stability) / threshold * (democratic ? 1 / 3 : 1);
    if (hazard > 0 && ctx.rng("world", "breakdown", id).next() < hazard) breakdown(ctx, cfg, c);
  }
}
