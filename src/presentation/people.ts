/**
 * Choosing people: ministers for the posts the coalition agreement gives the player's party (reshuffles), and a
 * shadow cabinet against the ministers. The candidates and the price of dropping a minister come from the engine
 * (ministerPool, appointmentProblem, droppedCost); this file lays them out for a picker.
 */
import {
  appointmentProblem,
  droppedCost,
  governmentOf,
  levelOf,
  ministerPool,
  skill,
  portfoliosFor,
  type GameState,
  type JurisdictionId,
  type Politician,
} from "../simulation/index.js";
import { person, short } from "./format.js";

export interface PersonRow {
  id: string;
  name: string;
  faction: string;
  /** All 0..100. Skill is what questions and scrutiny weigh against the minister's (competence and charisma). */
  skill: number;
  competence: number;
  experience: number;
  performance: number;
  popularity: number;
  loyalty: number;
  /** Their current post in this cabinet or shadow cabinet, if any. */
  holds: string | null;
}

const row = (g: GameState, p: Politician, holds: string | null): PersonRow => ({
  id: p.id,
  name: p.name,
  faction: g.parties[p.partyId]?.factions.find((f) => f.id === p.factionId)?.name ?? "",
  skill: Math.round(skill(p)),
  competence: Math.round(p.competence),
  experience: Math.round(p.experience),
  performance: Math.round(p.performance),
  popularity: Math.round(p.popularity),
  loyalty: Math.round(p.loyalty),
  holds,
});

export interface ReshufflePost {
  portfolio: string;
  minister: PersonRow;
  /** Who could take the post, best first, with the engine's reason when one cannot. */
  candidates: Array<PersonRow & { problem: string | null }>;
  /** What dropping the sitting minister would cost (if they get no other post). */
  dropCost: string | null;
}

/** The player's party's posts in a government, with candidates. Empty when the party holds no post there. */
export function reshuffleView(g: GameState, j: JurisdictionId): ReshufflePost[] {
  const me = g.playerPartyId;
  const gov = governmentOf(g, j);
  if (!gov || gov.status !== "active" || !gov.partyIds.includes(me)) return [];
  const holds = new Map(gov.cabinet.map((c) => [c.politicianId, c.portfolio]));
  const pool = ministerPool(g, me, j).filter((p) => p.id !== gov.headId);
  return gov.cabinet.slice(1).filter((c) => gov.agreement.portfolios[c.portfolio] === me).map((c) => {
    const sitting = g.politicians[c.politicianId]!;
    const cost = droppedCost(g, c.politicianId);
    const words = [cost.credibility > 0.05 ? `${cost.credibility.toFixed(1)} credibility` : "", cost.faction > 0.05 ? `${Math.round(cost.faction)} mood in their faction` : ""].filter(Boolean);
    return {
      portfolio: c.portfolio,
      minister: row(g, sitting, c.portfolio),
      candidates: pool.filter((p) => p.id !== c.politicianId).slice(0, 8).map((p) => ({ ...row(g, p, holds.get(p.id) ?? null), problem: appointmentProblem(g, me, j, c.portfolio, p.id) })),
      dropCost: words.length ? words.join(" and ") : null,
    };
  });
}

export interface ShadowPost {
  portfolio: string;
  /** The current spokesperson, if any. */
  current: string | null;
  minister: { name: string; party: string; skill: number; performance: number; experience: number } | null;
}

export interface ShadowEditor {
  posts: ShadowPost[];
  pool: PersonRow[];
}

/** Everything the shadow cabinet editor needs for one legislature. */
export function shadowEditor(g: GameState, j: JurisdictionId): ShadowEditor {
  const me = g.playerPartyId;
  const gov = governmentOf(g, j);
  const current = g.parties[me]?.shadowCabinets[j] ?? {};
  const assigned = new Map(Object.entries(current).map(([post, id]) => [id, post]));
  return {
    posts: portfoliosFor(levelOf(j)).map((portfolio) => {
      const m = gov?.cabinet.find((c) => c.portfolio === portfolio);
      const mp = m ? g.politicians[m.politicianId] : undefined;
      return {
        portfolio,
        current: current[portfolio] ?? null,
        minister: m && mp ? { name: person(g, m.politicianId), party: short(g, m.partyId), skill: Math.round(skill(mp)), performance: Math.round(mp.performance), experience: Math.round(mp.experience) } : null,
      };
    }),
    pool: ministerPool(g, me, j).map((p) => row(g, p, assigned.get(p.id) ?? null)),
  };
}
