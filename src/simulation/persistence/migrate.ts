/**
 * Save migrations. A save from an older schema is brought up to date step by step before it is checked, so a
 * player's games survive engine changes. Each step takes the parsed JSON of version n and returns version n + 1;
 * steps only add or reshape fields, never invent history.
 *
 *   13 → 14  Governments gain `demands` (partners' demands outside renegotiation), empty for a sitting government.
 *            A party official who was also drafted into a cabinet (possible before ministers excluded officials)
 *            gives up the party post; the ministry is kept.
 *            Bills gain the status "withdrawn" and federal elections a per-state breakdown (`byState`); both are
 *            new values or optional fields, so old saves need nothing for them.
 *   14 → 15  Factions gain `unrest` (quarters spent very unhappy), 0: an old save has no record of it, so a split
 *            needs a fresh run of unhappy quarters. The game gains `formerParties` and `mergerOffers`, both empty.
 */
import { SCHEMA_VERSION } from "../model/types.js";

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** One step per version: MIGRATIONS[n] turns version n into n + 1. */
const MIGRATIONS: Record<number, (data: Json) => void> = {
  14: (data) => {
    if (isObject(data.parties)) {
      for (const party of Object.values(data.parties)) {
        if (!isObject(party) || !Array.isArray(party.factions)) continue;
        for (const f of party.factions) if (isObject(f) && typeof f.unrest !== "number") f.unrest = 0;
      }
    }
    if (!isObject(data.formerParties)) data.formerParties = {};
    if (!Array.isArray(data.mergerOffers)) data.mergerOffers = [];
  },
  13: (data) => {
    const governments: unknown[] = [];
    if (isObject(data.federal)) governments.push(data.federal.government);
    if (isObject(data.states)) for (const s of Object.values(data.states)) if (isObject(s)) governments.push(s.government);
    for (const g of governments) if (isObject(g) && !Array.isArray(g.demands)) g.demands = [];
    const ministers = new Set<unknown>();
    for (const g of governments) if (isObject(g) && Array.isArray(g.cabinet)) for (const c of g.cabinet) if (isObject(c)) ministers.add(c.politicianId);
    if (isObject(data.parties)) {
      for (const party of Object.values(data.parties)) {
        if (!isObject(party) || !isObject(party.officials)) continue;
        for (const [post, id] of Object.entries(party.officials)) if (id && ministers.has(id)) delete party.officials[post];
      }
    }
  },
};

/** The oldest schema a save can be migrated from. */
export const OLDEST_SUPPORTED = Math.min(...Object.keys(MIGRATIONS).map(Number));

/**
 * Bring parsed save data to the current schema in place. Returns the version it started at, or an error message
 * when the version is unknown or newer than this engine.
 */
export function migrateSave(data: Json): { from: number } | { error: string } {
  const from = data.schemaVersion;
  if (typeof from !== "number" || !Number.isInteger(from)) return { error: `found ${String(from)}, expected ${SCHEMA_VERSION}` };
  if (from > SCHEMA_VERSION) return { error: `found ${from}, but this game only reads up to ${SCHEMA_VERSION} (the save is from a newer version)` };
  if (from < OLDEST_SUPPORTED) return { error: `found ${from}, but saves older than ${OLDEST_SUPPORTED} cannot be upgraded` };
  for (let v = from; v < SCHEMA_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) return { error: `no upgrade from version ${v}` };
    step(data);
    data.schemaVersion = v + 1;
  }
  return { from };
}
