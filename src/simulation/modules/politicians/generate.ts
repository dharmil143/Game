/**
 * Politician generation. Each party gets a federal pool (national parties only)
 * and a pool in every state it contests. Leaders are the strongest members of
 * the relevant pool. Draws come from a stream keyed by party, so adding a party
 * never changes the politicians of another.
 */
import { clamp, round } from "../../core/math.js";
import { streamFor, type Rng } from "../../core/rng.js";
import type { Faction, Party, Politician, PoliticianId, StateId } from "../../model/types.js";

const FIRST_NAMES = [
  "Adrian", "Alena", "Bram", "Celia", "Dario", "Edda", "Emil", "Freya", "Gavin", "Hana",
  "Ilias", "Ines", "Jonas", "Kira", "Leon", "Lidia", "Marek", "Mira", "Nikolai", "Nora",
  "Oskar", "Petra", "Quentin", "Rosa", "Stefan", "Talia", "Ulric", "Vera", "Wendel", "Yara",
  "Anton", "Beatrix", "Casimir", "Dora", "Elias", "Greta", "Henrik", "Iris", "Lukas", "Sabine",
];

const SURNAMES = [
  "Albrecht", "Varga", "Castellan", "Draven", "Ostrander", "Falk", "Gerritsen", "Halloran", "Ivers", "Janek",
  "Kessler", "Lindqvist", "Moravec", "Novak", "Orsini", "Petrova", "Quist", "Rasmussen", "Sandor", "Thorne",
  "Ulmann", "Valdis", "Weller", "Zoric", "Brandt", "Corvin", "Dahl", "Emeric", "Fontaine", "Holm",
  "Kovacs", "Lorenz", "Marlow", "Nyberg", "Okafor", "Pruett", "Rennick", "Strand", "Tamas", "Voss",
];

export const FEDERAL_POOL_SIZE = 14;
export const STATE_POOL_SIZE = 9;

export type PartyShape = Pick<Party, "id" | "scope" | "homeStateId" | "factions">;

export interface PartyPoliticians {
  politicians: Politician[];
  leaderId: PoliticianId;
  deputyLeaderId: PoliticianId;
  stateLeaderIds: Record<StateId, PoliticianId>;
}

function pickFaction(rng: Rng, factions: readonly Faction[]): string {
  let roll = rng.next();
  for (const f of factions) {
    roll -= f.strength;
    if (roll < 0) return f.id;
  }
  const last = factions[factions.length - 1];
  if (!last) throw new Error("Party has no factions");
  return last.id;
}

function trait(rng: Rng): number {
  return round(clamp(rng.normal(55, 12), 20, 95), 0);
}

function makePolitician(
  rng: Rng,
  party: PartyShape,
  index: number,
  level: Politician["level"],
  homeStateId: StateId,
  entry: { turn: number; minAge: number; maxAge: number } = { turn: 0, minAge: 32, maxAge: 70 },
): Politician {
  const name = `${rng.pick(FIRST_NAMES)} ${rng.pick(SURNAMES)}`;
  const age = rng.int(entry.minAge, entry.maxAge);
  const competence = trait(rng);
  const charisma = trait(rng);
  const integrity = trait(rng);
  const ambition = trait(rng);
  const factionId = pickFaction(rng, party.factions);
  return {
    id: `${party.id}-${index}`,
    name,
    partyId: party.id,
    homeStateId,
    level,
    age,
    competence,
    charisma,
    integrity,
    ambition,
    factionId,
    // Careers start from age and charisma; influence and loyalty are set from roles (careers.ts).
    // No extra draws: existing politicians keep the traits they had before careers were added.
    experience: round(clamp((age - 30) * 1.2 + (competence - 55) * 0.3, 5, 80), 0),
    popularity: round(25 + 0.5 * charisma, 0),
    influence: 30,
    loyalty: 60,
    performance: 50,
    enteredTurn: entry.turn,
    retiredTurn: null,
  };
}

/**
 * A newcomer who takes the place of a politician who left: same party, level
 * and state, younger and less experienced. Keyed by party and index, so it
 * does not depend on what else happened this quarter.
 */
export function recruitPolitician(seed: string, party: PartyShape, index: number, level: Politician["level"], homeStateId: StateId, turn: number): Politician {
  const rng = streamFor(seed, "recruit", party.id, index);
  const p = makePolitician(rng, party, index, level, homeStateId, { turn, minAge: 30, maxAge: 48 });
  return { ...p, experience: Math.min(p.experience, 25), popularity: Math.min(p.popularity, 45), influence: 10 };
}

/** Leadership strength used to rank politicians for leadership and cabinet posts. */
export function standing(p: Politician): number {
  return p.competence + p.charisma;
}

function byStanding(a: Politician, b: Politician): number {
  return standing(b) - standing(a) || (a.id < b.id ? -1 : 1);
}

function topTwo(pool: Politician[], what: string): [Politician, Politician] {
  const [first, second] = [...pool].sort(byStanding);
  if (!first || !second) throw new Error(`Pool for ${what} needs at least two politicians`);
  return [first, second];
}

export function generatePartyPoliticians(seed: string, party: PartyShape, stateIds: readonly StateId[]): PartyPoliticians {
  const rng = streamFor(seed, "politicians", party.id);
  const politicians: Politician[] = [];
  let index = 0;

  const federalPool: Politician[] = [];
  if (party.scope === "national") {
    for (let i = 0; i < FEDERAL_POOL_SIZE; i++) {
      federalPool.push(makePolitician(rng, party, index++, "federal", rng.pick(stateIds)));
    }
  }

  const contested = party.scope === "national" ? stateIds : stateIds.filter((s) => s === party.homeStateId);
  const stateLeaderIds: Record<StateId, PoliticianId> = {};
  const statePools: Record<StateId, Politician[]> = {};
  for (const stateId of contested) {
    const pool: Politician[] = [];
    for (let i = 0; i < STATE_POOL_SIZE; i++) pool.push(makePolitician(rng, party, index++, "state", stateId));
    statePools[stateId] = pool;
    stateLeaderIds[stateId] = topTwo(pool, `${party.id}/${stateId}`)[0].id;
    politicians.push(...pool);
  }
  politicians.unshift(...federalPool);

  // Regional parties are led from their home state.
  const leadershipPool = party.scope === "national" ? federalPool : (statePools[party.homeStateId ?? ""] ?? []);
  const [leader, deputy] = topTwo(leadershipPool, `${party.id} leadership`);
  return { politicians, leaderId: leader.id, deputyLeaderId: deputy.id, stateLeaderIds };
}
