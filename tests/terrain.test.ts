/**
 * The land of Veridia (src/presentation/terrain.ts): the same every time; land above the sea and the sea below it;
 * the Highlands the high country; the river rising in the Highlands reservoir, running through Centralia and
 * Riverland and never uphill to the sea; lakes level and on land; each capital in its own state, ports on the coast
 * and river towns on the river; nothing growing in the water or the towns; and the land following the economy.
 */
import { describe, expect, it } from "vitest";
import { BIOMES, buildTerrain, heightAt, mapOutlines, terrainFacts, type Terrain, type TerrainFacts } from "../src/presentation/index.js";
import { newGame } from "./helpers.js";

const facts = terrainFacts(newGame());
const land = buildTerrain(facts);
const UNIT = 0.01;
const toMap = (x: number, z: number): [number, number] => [x / UNIT + 500, z / UNIT + 380];

function inside([x, y]: [number, number], poly: ReadonlyArray<readonly [number, number]>): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const outlines = mapOutlines();
const stateOf = (x: number, z: number) => Object.keys(outlines).find((id) => inside(toMap(x, z), outlines[id]!)) ?? null;

/** Facts with one state's figures changed. */
const tweak = (id: string, change: Partial<TerrainFacts["states"][number]>): TerrainFacts =>
  ({ states: facts.states.map((s) => (s.id === id ? { ...s, ...change } : s)) });

describe("the land of Veridia", () => {
  it("is the same every time", () => {
    expect(buildTerrain(facts)).toEqual(land);
  });

  it("stands above the sea on land and below it offshore", () => {
    let wrong = 0;
    land.states.forEach((s, n) => {
      const h = land.heights[n]!;
      if (s >= 0 && h < -0.015) wrong++;
      if (s < 0 && h > 0.001) wrong++;
      if (s < 0) expect(BIOMES[land.biomes[n]!]).toBe("seabed");
    });
    expect(wrong).toBe(0);
  });

  it("makes the Highlands the high country", () => {
    const mean = (id: string) => {
      const i = land.stateIds.indexOf(id);
      const hs = [...land.heights].filter((_, n) => land.states[n] === i);
      return hs.reduce((a, b) => a + b, 0) / hs.length;
    };
    const highlands = mean("highlands");
    for (const id of land.stateIds) if (id !== "highlands") expect(highlands, id).toBeGreaterThan(mean(id) * 2);
    expect(mean("southland")).toBeLessThan(mean("westland"));
  });

  it("runs the river from the Highlands reservoir through Centralia and Riverland, downhill to the sea", () => {
    const pts = land.river.points;
    const passes = new Set(pts.map(([x, , z]) => stateOf(x, z)));
    expect(stateOf(pts[0]![0], pts[0]![2])).toBe("highlands");
    for (const id of ["highlands", "centralia", "riverland"]) expect(passes.has(id), id).toBe(true);
    expect(stateOf(pts.at(-1)![0], pts.at(-1)![2])).toBeNull();
    for (let k = 1; k < pts.length; k++) expect(pts[k]![1]).toBeLessThanOrEqual(pts[k - 1]![1]);
    expect(pts[0]![1]).toBeCloseTo(land.lakes[0]!.level, 6);
    // The water lies in its channel: the land under the river is below its surface.
    for (const [x, y, z] of pts) if (y > 0.002) expect(heightAt(land, x, z)).toBeLessThan(y + 0.002);
  });

  it("keeps lakes level and on land", () => {
    for (const lake of land.lakes) {
      expect(lake.level).toBeGreaterThan(0);
      for (const [x, z] of lake.outline) {
        expect(stateOf(x, z)).not.toBeNull();
        expect(heightAt(land, x, z)).toBeGreaterThanOrEqual(lake.level - 0.03);
      }
    }
  });

  it("puts each capital in its own state, ports on the coast and river towns on the river", () => {
    const riverDist = (x: number, z: number) => Math.min(...land.river.points.map(([rx, , rz]) => Math.hypot(rx - x, rz - z)));
    for (const c of land.cities) {
      expect(stateOf(c.x, c.z), c.stateId).toBe(c.stateId);
      expect(c.buildings.length).toBeGreaterThan(5);
      for (const [x, , z] of c.buildings) expect(stateOf(x, z), `${c.stateId} building`).not.toBeNull();
      if (c.port) {
        expect(c.piers.length).toBeGreaterThan(0);
        for (const p of c.piers) expect(stateOf(p.x, p.z), `${c.stateId} pier`).toBeNull();
      }
    }
    const city = (id: string) => land.cities.find((c) => c.stateId === id)!;
    expect(city("northland").port && city("coastland").port).toBe(true);
    expect(riverDist(city("centralia").x, city("centralia").z)).toBeLessThan(0.25);
    expect(riverDist(city("riverland").x, city("riverland").z)).toBeLessThan(0.25);
  });

  it("grows nothing in the water or the towns", () => {
    const nearTown = (x: number, z: number) => land.cities.some((c) => Math.hypot(c.x - x, c.z - z) < 0.04);
    for (const [x, y, z] of land.trees) {
      expect(stateOf(x, z)).not.toBeNull();
      expect(y).toBeGreaterThan(0);
      expect(nearTown(x, z)).toBe(false);
      for (const lake of land.lakes) expect(inside([x, z], lake.outline)).toBe(false);
    }
    for (const f of land.fields) {
      expect(stateOf(f.x, f.z)).not.toBeNull();
      expect(nearTown(f.x, f.z)).toBe(false);
    }
  });

  it("follows the economy: farmland with farming, towns with people, forest thinning with technology", () => {
    const count = (t: Terrain, id: string, of: "fields" | "trees") => (of === "fields" ? t.fields.map((f) => [f.x, f.z]) : t.trees.map(([x, , z]) => [x, z])).filter(([x, z]) => stateOf(x!, z!) === id).length;
    expect(count(land, "southland", "fields")).toBeGreaterThan(count(land, "centralia", "fields"));

    const farming = buildTerrain(tweak("centralia", { agriculture: 0.15 }));
    expect(count(farming, "centralia", "fields")).toBeGreaterThan(count(land, "centralia", "fields"));
    const town = (t: Terrain) => t.cities.find((c) => c.stateId === "highlands")!.buildings.length;
    const grown = buildTerrain(tweak("highlands", { population: facts.states.find((s) => s.id === "highlands")!.population * 3 }));
    expect(town(grown)).toBeGreaterThan(town(land));
    const wired = buildTerrain(tweak("westland", { technology: 0.2 }));
    expect(count(wired, "westland", "trees")).toBeLessThan(count(land, "westland", "trees"));
  });
});
