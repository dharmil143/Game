/**
 * The world at the start: foreign countries from configuration, every pair's
 * relations (configured pairs, otherwise neutral), Veridia's trade links from
 * the configured shares, commodity prices at 100, and the opening disputes.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { sum } from "../../core/math.js";
import { COMMODITIES, VERIDIA, type TradeLink, type World } from "../../model/types.js";
import { pairKey } from "./world.js";

export function initialWorld(config: ScenarioConfig): World {
  const w = config.world;
  const countries: World["countries"] = {};
  for (const c of w.countries) {
    countries[c.id] = {
      id: c.id,
      governmentType: c.governmentType,
      rulingGroupIds: [...c.rulingGroupIds],
      leader: c.leader,
      leaderSince: 0,
      nextElectionTurn: c.nextElectionTurn,
      groupShares: Object.fromEntries(c.groups.map((g) => [g.id, g.share])),
      stability: c.stability,
      military: c.military,
      tariff: c.tariff,
      economy: { population: c.population, gdp: c.gdp, growth: c.growth, inflation: c.inflation, unemployment: c.unemployment },
    };
  }

  const ids = [VERIDIA, ...w.countries.map((c) => c.id)].sort();
  const relations: World["relations"] = {};
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) relations[pairKey(ids[i]!, ids[j]!)] = { relations: 0, trust: 50 };
  }
  for (const r of w.relations) relations[pairKey(r.a, r.b)] = { relations: r.relations, trust: r.trust };

  const link = (exportWeight: number, importWeight: number): TradeLink => ({ exportWeight, importWeight, exportAccess: 1, importAccess: 1 });
  const trade: World["trade"] = {};
  for (const c of w.countries) trade[c.id] = link(c.trade.exportShare, c.trade.importShare);
  trade.rest = link(1 - sum(w.countries.map((c) => c.trade.exportShare)), 1 - sum(w.countries.map((c) => c.trade.importShare)));

  return {
    countries,
    relations,
    trade,
    commodities: Object.fromEntries(COMMODITIES.map((k) => [k, 100])) as World["commodities"],
    cycle: 0,
    restGrowth: PARAMS.demand.worldTrend,
    organizations: Object.fromEntries(w.organizations.map((o) => [o.id, [...o.members].sort()])),
    agreements: [],
    sanctions: [],
    recalls: [],
    aid: [],
    disputes: w.disputes.map((d, i) => ({
      id: `dispute-${i + 1}`, countryIds: [...d.countries].sort() as [string, string], issue: d.issue, startTurn: 0, intensity: d.intensity, resolvedTurn: null,
    })),
    conflicts: [],
    healthEmergency: null,
    talks: {},
  };
}
