/**
 * The land of Veridia for the 3D map: a heightfield with its biomes, the river, the lakes, forests, farmland and the
 * capitals with their ports, in scene units (as map3d.ts: x east, z south, 0.01 per unit of the 2D drawing).
 *
 * Fixed geography is placed by hand below, like the map's borders: the mountain ranges, the river's course, the
 * lakes and each capital's site. What grows on the land comes from the live economy (`TerrainFacts`): farmland
 * from agriculture's share of a state's output, forest thinned by technology's share, a capital's size from its
 * state's population and its towers' height from technology. Scatter and noise are hashes of position, never
 * random, and a feature appears when its hash is under a threshold, so a larger share only adds to the land.
 *
 * Elevation, at a point p of the drawing, d its signed distance to the coast (positive on land):
 *
 *   land    h = 0.03 + 0.07 · s(d / 150) + 0.035 · fbm(p / 90)                    s: smoothstep on [0, 1]
 *              + Σ ranges H · exp(−(dist(p, spine) / W)²) · (0.7 + 0.6 · ridge(p))
 *   coast   h → mix(−0.012, h, s(d / 20)) within 20 of the shore (beaches)
 *   sea     h = −0.02 − 0.12 · s(−d / 40)       (full depth before the grid's edge, so the shelf meets the deep)
 *
 * then lakes are flattened to their level (banks kept above it), each capital's ground is levelled, and the river
 * is cut in, through the towns it passes. Its surface runs downhill from the reservoir: the running minimum of the
 * land along it, never below the sea, so it never climbs. Biomes: sand on the shore, rock where steep or above
 * ROCK, snow above SNOW, forest floor under trees, grass elsewhere. The engine never reads any of this; it is drawn, not simulated.
 */
import { jitter, mapCoastline, mapOutlines, roughen, type MapPoint } from "./mapShapes.js";

/** What the land is made from: a few numbers per state, taken from the game each quarter. */
export interface TerrainFacts {
  states: Array<{ id: string; agriculture: number; technology: number; population: number }>;
}

export const BIOMES = ["sand", "grass", "forest", "rock", "snow", "seabed"] as const;
export type Biome = (typeof BIOMES)[number];

export interface Terrain {
  /** Grid of COLS × ROWS vertices, row-major; vertex (i, j) stands at x = x0 + i · cell, z = z0 + j · cell. */
  cols: number;
  rows: number;
  x0: number;
  z0: number;
  cell: number;
  heights: Float32Array;
  /** Index into BIOMES, per vertex. */
  biomes: Uint8Array;
  /** Index into stateIds per vertex, or −1 for the sea. */
  states: Int8Array;
  stateIds: string[];
  river: { points: Array<[number, number, number]>; widths: number[] };
  lakes: Array<{ outline: Array<[number, number]>; level: number }>;
  /** [x, y, z, scale] each. */
  trees: Array<[number, number, number, number]>;
  /** A field: centre, size, turn about the vertical, and which of three tones. */
  fields: Array<{ x: number; y: number; z: number; w: number; d: number; turn: number; tone: 0 | 1 | 2 }>;
  cities: Array<{
    stateId: string;
    x: number;
    y: number;
    z: number;
    port: boolean;
    /** [x, y, z, width, depth, height]: y is the ground under the building. */
    buildings: Array<[number, number, number, number, number, number]>;
    /** Piers into the sea: centre, length, turn. */
    piers: Array<{ x: number; z: number; length: number; turn: number }>;
    /** The top of the tallest building, for markers and labels to stand on. */
    top: number;
  }>;
}

// --- Fixed geography (map units) ---------------------------------------------------------------------

const UNIT = 0.01;
const CENTRE: MapPoint = [500, 380];
const toScene = (x: number, y: number): [number, number] => [(x - CENTRE[0]) * UNIT, (y - CENTRE[1]) * UNIT];

/** Mountain ranges: a spine, its height in scene units and its half-width in map units. */
const RANGES: Array<{ spine: MapPoint[]; height: number; width: number }> = [
  { spine: [[326, 268], [392, 290], [446, 300]], height: 0.34, width: 36 }, // the Highlands
  { spine: [[340, 296], [312, 352]], height: 0.22, width: 26 }, // its western spur
  { spine: [[232, 236], [252, 318], [272, 396]], height: 0.2, width: 42 }, // Westland's foothills
  { spine: [[236, 150], [330, 172]], height: 0.17, width: 34 }, // the Northland fells
  { spine: [[832, 160], [868, 262], [852, 362]], height: 0.14, width: 38 }, // Eastland's coastal hills
];

/** Lakes: centre and radius in map units. The first is the reservoir the river rises from. */
const LAKES: Array<{ at: MapPoint; radius: number; key: string }> = [
  { at: [430, 330], radius: 18, key: "lake-highlands" },
  { at: [212, 432], radius: 14, key: "lake-westland" },
];

/** The river, from the Highlands reservoir past Veridia City and Ostford to the sea. */
const RIVER_COURSE: MapPoint[] = [[436, 344], [462, 374], [494, 414], [512, 442], [542, 490], [564, 546], [580, 600], [588, 632], [586, 690], [578, 748]];

/** Each capital's site; ports stand by the coast, river towns on the river. */
const CITIES: Record<string, { at: MapPoint; port?: true }> = {
  northland: { at: [472, 110], port: true }, // Port Kessel
  eastland: { at: [796, 300] }, // Amberley
  southland: { at: [262, 628] }, // Mirela
  westland: { at: [150, 410] }, // Calder
  centralia: { at: [528, 432] }, // Veridia City, on the river
  highlands: { at: [372, 352] }, // Tor Aven
  coastland: { at: [892, 676], port: true }, // Bellhaven
  riverland: { at: [600, 628] }, // Ostford, on the river
};

export const TERRAIN_GRID = { step: 6, cols: 168, rows: 128 } as const;
const ROCK = 0.36;
const SNOW = 0.44;
const TREELINE = 0.34;

// --- Geometry helpers ----------------------------------------------------------------------------------

/** Distance from p to a polyline, and where along it (segment index plus fraction) the nearest point lies. */
function lineDist(px: number, py: number, line: readonly MapPoint[]): { d: number; at: number } {
  let best = Infinity, at = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!;
    const ax = a[0], ay = a[1], dx = b[0] - ax, dy = b[1] - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const ex = px - (ax + t * dx), ey = py - (ay + t * dy);
    const d2 = ex * ex + ey * ey;
    if (d2 < best) { best = d2; at = i - 1 + t; }
  }
  return { d: Math.sqrt(best), at };
}

/** A polygon as flat coordinate arrays (indexing, not destructuring, in the hot loop) with its bounding box. */
interface Poly { xs: Float64Array; ys: Float64Array; minX: number; maxX: number; minY: number; maxY: number }
const poly = (pts: readonly MapPoint[]): Poly => ({
  xs: Float64Array.from(pts, (p) => p[0]), ys: Float64Array.from(pts, (p) => p[1]), minX: Math.min(...pts.map((p) => p[0])), maxX: Math.max(...pts.map((p) => p[0])), minY: Math.min(...pts.map((p) => p[1])), maxY: Math.max(...pts.map((p) => p[1])),
});

function inside(x: number, y: number, p: Poly): boolean {
  if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) return false;
  let hit = false;
  const xs = p.xs, ys = p.ys;
  for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
    const yi = ys[i]!, yj = ys[j]!;
    if (yi > y !== yj > y && x < ((xs[j]! - xs[i]!) * (y - yi)) / (yj - yi) + xs[i]!) hit = !hit;
  }
  return hit;
}

/** A hash of a lattice point to [0, 1). */
function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => { const c = Math.max(0, Math.min(1, t)); return c * c * (3 - 2 * c); };

/** Value noise in [0, 1). */
function noise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = smooth(x - ix), fy = smooth(y - iy);
  const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed), c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Four octaves of noise, in [0, 1). */
function fbm(x: number, y: number, seed: number): number {
  let sum = 0, amp = 0.5, f = 1;
  for (let o = 0; o < 4; o++) { sum += amp * noise(x * f, y * f, seed + o); amp /= 2; f *= 2; }
  return sum / 0.9375;
}

/** Ridged noise: sharp crests, in [0, 1]. */
const ridge = (x: number, y: number) => 1 - Math.abs(2 * fbm(x / 70, y / 70, 31) - 1);

// --- The land ----------------------------------------------------------------------------------------

export function buildTerrain(facts: TerrainFacts): Terrain {
  const { step, cols, rows } = TERRAIN_GRID;
  const coast = mapCoastline();
  const coastPoly = poly(coast);
  const outlines = mapOutlines();
  const stateIds = Object.keys(outlines).sort();
  const statePolys = stateIds.map((id) => poly(outlines[id]!));
  const fact = Object.fromEntries(facts.states.map((s) => [s.id, s]));
  const maxPopulation = Math.max(1, ...facts.states.map((s) => s.population));

  const N = cols * rows;
  const at = (i: number, j: number) => j * cols + i;
  /** Bilinear reading of a per-vertex grid at a point of the drawing. */
  const reader = (g: Float32Array) => (x: number, y: number) => {
    const gi = Math.max(0, Math.min(cols - 1.001, x / step)), gj = Math.max(0, Math.min(rows - 1.001, y / step));
    const i = Math.floor(gi), j = Math.floor(gj), fx = gi - i, fy = gj - j;
    const a = g[at(i, j)]!, b = g[at(i + 1, j)]!, c = g[at(i, j + 1)]!, e = g[at(i + 1, j + 1)]!;
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
  };

  // 0. Measured once per vertex: land or sea, the state, the signed distance to the coast, how hilly.
  // The coast distance is exact on the cells along the shore and carried inland and out to sea by a chamfer
  // transform (within a few per cent of the true distance), which keeps the whole build to a fraction of a second.
  const states = new Int8Array(N);
  const land = new Uint8Array(N);
  const hill = new Float32Array(N);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = i * step, y = j * step, n = at(i, j);
    land[n] = inside(x, y, coastPoly) ? 1 : 0;
    states[n] = land[n] ? statePolys.findIndex((p) => inside(x, y, p)) : -1;
    let h = 0;
    for (const r of RANGES) h = Math.max(h, Math.exp(-((lineDist(x, y, r.spine).d / r.width) ** 2)) * (r.height / 0.34));
    hill[n] = h;
  }
  const dist = new Float32Array(N).fill(Infinity);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = at(i, j);
    const edge = (i > 0 && land[n - 1] !== land[n]) || (i < cols - 1 && land[n + 1] !== land[n]) || (j > 0 && land[n - cols] !== land[n]) || (j < rows - 1 && land[n + cols] !== land[n]);
    if (edge) dist[n] = lineDist(i * step, j * step, coast).d;
  }
  const diag = step * Math.SQRT2;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = at(i, j);
    let d = dist[n]!;
    if (i > 0) d = Math.min(d, dist[n - 1]! + step);
    if (j > 0) d = Math.min(d, dist[n - cols]! + step, i > 0 ? dist[n - cols - 1]! + diag : Infinity, i < cols - 1 ? dist[n - cols + 1]! + diag : Infinity);
    dist[n] = d;
  }
  for (let j = rows - 1; j >= 0; j--) for (let i = cols - 1; i >= 0; i--) {
    const n = at(i, j);
    let d = dist[n]!;
    if (i < cols - 1) d = Math.min(d, dist[n + 1]! + step);
    if (j < rows - 1) d = Math.min(d, dist[n + cols]! + step, i < cols - 1 ? dist[n + cols + 1]! + diag : Infinity, i > 0 ? dist[n + cols - 1]! + diag : Infinity);
    dist[n] = d;
  }
  const shore = new Float32Array(N);
  for (let n = 0; n < N; n++) shore[n] = land[n] ? dist[n]! : -dist[n]!;
  const coastDist = reader(shore);
  const hilliness = reader(hill);
  const stateAt = (x: number, y: number) => states[at(Math.max(0, Math.min(cols - 1, Math.round(x / step))), Math.max(0, Math.min(rows - 1, Math.round(y / step))))]!;

  const lakes = LAKES.map((l) => {
    const ring: MapPoint[] = [];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      ring.push([l.at[0] + Math.cos(a) * l.radius, l.at[1] + Math.sin(a) * l.radius]);
    }
    ring.push(ring[0]!);
    return { ...l, ring: roughen(ring, l.key, 0.08, 2) };
  });
  const lakePolys = lakes.map((l) => poly(l.ring));
  const river = roughen(RIVER_COURSE, "river", 0.07, 3);

  const cities = stateIds.map((id) => {
    const site = CITIES[id]!;
    const pop = fact[id]?.population ?? 0;
    const count = Math.round(6 + 54 * (pop / maxPopulation));
    return { id, site, count, radius: 4.2 * Math.sqrt(count) + 4 };
  });

  // 1. Elevation before lakes, river and towns.
  const raw = (x: number, y: number, d: number): number => {
    if (d < 0) return -0.02 - 0.12 * smooth(-d / 40) + 0.006 * (noise(x / 40, y / 40, 7) - 0.5);
    let h = 0.03 + 0.07 * smooth(d / 150) + 0.035 * fbm(x / 90, y / 90, 3);
    const r = ridge(x, y);
    for (const range of RANGES) h += range.height * Math.exp(-((lineDist(x, y, range.spine).d / range.width) ** 2)) * (0.7 + 0.6 * r);
    if (d < 20) h = -0.012 + (h + 0.012) * smooth(d / 20);
    return h;
  };

  const heights = new Float32Array(N);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) heights[at(i, j)] = raw(i * step, j * step, shore[at(i, j)]!);
  const sample = reader(heights);

  // 2. Lakes: level at the lowest of their shore, bed below, banks above.
  const lakeLevels = lakes.map((l) => Math.min(...l.ring.map(([x, y]) => sample(x, y))) - 0.004);
  // 3. The river: surface from the reservoir's level, never climbing, then cut into the land.
  const surface: number[] = [];
  for (const [x, y] of river) surface.push(Math.max(0, Math.min(surface.at(-1) ?? lakeLevels[0]!, sample(x, y) - 0.012)));
  const riverWidth = (k: number) => 3 + 5 * (k / (river.length - 1));
  const cityGround = cities.map((c) => Math.max(0.02, sample(c.site.at[0], c.site.at[1])));
  const riverDist = new Float32Array(N);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = i * step, y = j * step, n = at(i, j);
    let h = heights[n]!;
    lakes.forEach((l, k) => {
      const dl = Math.hypot(x - l.at[0], y - l.at[1]);
      if (inside(x, y, lakePolys[k]!)) h = lakeLevels[k]! - 0.02;
      else if (dl < l.radius * 1.6) h = Math.max(h, lakeLevels[k]! + 0.004 + 0.03 * smooth((dl - l.radius) / (l.radius * 0.6)));
    });
    for (const [ci, c] of cities.entries()) {
      const dc = Math.hypot(x - c.site.at[0], y - c.site.at[1]);
      if (dc < c.radius * 1.4) {
        const ground = cityGround[ci]!;
        h += (ground - h) * smooth((c.radius * 1.4 - dc) / (c.radius * 0.7)) * (shore[n]! > 0 ? 1 : 0);
      }
    }
    const r = lineDist(x, y, river);
    riverDist[n] = r.d;
    const k = Math.min(river.length - 1, Math.round(r.at));
    // A flat bed at least a grid cell and a half across (so the land between vertices stays under the water),
    // then banks rising over three widths.
    const bed = Math.max(riverWidth(k), step * 1.5);
    if (r.d < bed * 4) h = Math.min(h, surface[k]! - 0.008 + 0.07 * smooth((r.d - bed) / (bed * 3)));
    heights[n] = h;
  }

  // 4. Biomes need slope, and forest floor needs the trees, so trees come first.
  const clump = (x: number, y: number) => smooth((fbm(x / 55, y / 55, 11) - 0.47) / 0.16);
  const riverAt = reader(riverDist);
  const nearWater = (x: number, y: number, margin: number) =>
    riverAt(x, y) < margin + 6 || lakes.some((l) => Math.hypot(x - l.at[0], y - l.at[1]) < l.radius * 1.3 + margin);
  const nearCity = (x: number, y: number, margin: number) => cities.some((c) => Math.hypot(x - c.site.at[0], y - c.site.at[1]) < c.radius + margin);
  const slopeAt = (x: number, y: number) => Math.hypot(sample(x + step, y) - sample(x - step, y), sample(x, y + step) - sample(x, y - step)) / (2 * step * UNIT);

  /** The farm-noise threshold: farmland covers more of a state the larger agriculture's share. */
  const farmCover = (id: string) => Math.min(0.62, 0.22 + 1.7 * (fact[id]?.agriculture ?? 0));
  const forestCover = (id: string) => Math.max(0.15, Math.min(0.6, 0.55 - 2 * (fact[id]?.technology ?? 0)));

  // Farmland lies in contiguous zones where the farm noise is under a threshold that rises with agriculture's
  // share, as a patchwork on a grid turned to each state's own angle; forests gather where the forest noise is high.
  const farmNoise = (x: number, y: number) => fbm(x / 75, y / 75, 21);
  const farmLand = (x: number, y: number, id: string) =>
    farmNoise(x, y) < farmCover(id) && hilliness(x, y) <= 0.3 && sample(x, y) <= 0.2 && slopeAt(x, y) <= 0.35;
  const fields: Terrain["fields"] = [];
  const FIELD = 12;
  stateIds.forEach((id, s) => {
    const o = statePolys[s]!;
    const turn = hash2(s, 0, 54) * (Math.PI / 2);
    const cos = Math.cos(turn), sin = Math.sin(turn);
    const cx = (o.minX + o.maxX) / 2, cy = (o.minY + o.maxY) / 2;
    const reach = Math.ceil(Math.hypot(o.maxX - o.minX, o.maxY - o.minY) / 2 / FIELD);
    for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) {
      const x = cx + (u * cos - v * sin) * FIELD, y = cy + (u * sin + v * cos) * FIELD;
      if (stateAt(x, y) !== s || coastDist(x, y) < 14 || nearWater(x, y, 6) || nearCity(x, y, 4)) continue;
      if (!farmLand(x, y, id) || hash2(u + 500, v + 500, 53 + s) < 0.08) continue;
      const [sx, sz] = toScene(x, y);
      fields.push({ x: sx, y: sample(x, y), z: sz, w: FIELD * 0.9 * UNIT, d: FIELD * (0.75 + 0.15 * hash2(u + 500, v + 500, 56)) * UNIT, turn: -turn, tone: Math.floor(hash2(u + 500, v + 500, 57) * 3) as 0 | 1 | 2 });
    }
  });
  const fieldNear = (x: number, y: number) => {
    const s = stateAt(x, y);
    return s >= 0 && farmLand(x, y, stateIds[s]!);
  };

  const trees: Terrain["trees"] = [];
  const TREE = 8;
  for (let gy = 0; gy * TREE < 760; gy++) for (let gx = 0; gx * TREE < 1000; gx++) {
    const x = gx * TREE + 6 * (hash2(gx, gy, 61) - 0.5), y = gy * TREE + 6 * (hash2(gx, gy, 62) - 0.5);
    const s = stateAt(x, y);
    if (s < 0 || coastDist(x, y) < 10 || nearWater(x, y, 4) || nearCity(x, y, 6) || fieldNear(x, y)) continue;
    const h = sample(x, y);
    if (h > TREELINE || slopeAt(x, y) > 0.9) continue;
    const p = forestCover(stateIds[s]!) * (0.7 + 0.7 * hilliness(x, y)) * clump(x, y);
    if (hash2(gx, gy, 63) >= p) continue;
    const [sx, sz] = toScene(x, y);
    trees.push([sx, h, sz, 0.75 + 0.5 * hash2(gx, gy, 64)]);
  }

  // 5. Biomes.
  const biomes = new Uint8Array(cols * rows);
  const treeCells = new Set(trees.map(([x, , z]) => `${Math.round((x / UNIT + CENTRE[0]) / step)},${Math.round((z / UNIT + CENTRE[1]) / step)}`));
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const n = at(i, j), h = heights[n]!;
    const x = i * step, y = j * step;
    let b: Biome;
    if (shore[n]! < 0) b = "seabed";
    else if (shore[n]! < 9 && h < 0.03) b = "sand";
    else if (h > SNOW + 0.04 * (noise(x / 25, y / 25, 81) - 0.5)) b = "snow";
    else if (h > ROCK || slopeAt(x, y) > 1.1) b = "rock";
    else if (treeCells.has(`${i},${j}`)) b = "forest";
    else b = "grass";
    biomes[n] = BIOMES.indexOf(b);
  }

  // 6. Capitals: buildings on a spiral out from the centre, piers from the nearest shore for ports.
  const cityList: Terrain["cities"] = cities.map((c) => {
    const tech = fact[c.id]?.technology ?? 0;
    const buildings: Terrain["cities"][number]["buildings"] = [];
    const seed = jitter(`city-${c.id}`);
    const spin = seed() * Math.PI * 2;
    let top = 0;
    for (let k = 0; k < c.count; k++) {
      const r = 4.2 * Math.sqrt(k + 0.5);
      const a = spin + k * 2.39996;
      const x = c.site.at[0] + Math.cos(a) * r, y = c.site.at[1] + Math.sin(a) * r;
      const g = sample(x, y);
      if (coastDist(x, y) < 3 || lakePolys.some((p) => inside(x, y, p)) || riverAt(x, y) < 4) continue;
      const tall = (0.025 + 0.06 * hash2(k, c.count, 71)) * (1 + 4 * tech) * (1 - 0.6 * Math.min(1, r / c.radius));
      const [sx, sz] = toScene(x, y);
      buildings.push([sx, g, sz, (2.6 + 1.4 * hash2(k, 1, 72)) * UNIT, (2.6 + 1.4 * hash2(k, 2, 73)) * UNIT, tall]);
      top = Math.max(top, g + tall);
    }
    const piers: Terrain["cities"][number]["piers"] = [];
    if (c.site.port) {
      const nearest = (x: number, y: number) => {
        let near: MapPoint = coast[0]!, best = Infinity;
        for (const p of coast) { const d = Math.hypot(p[0] - x, p[1] - y); if (d < best) { best = d; near = p; } }
        return near;
      };
      // Seawards from the town, then three piers, each out from its own nearest point of the shore.
      const shoreline = nearest(c.site.at[0], c.site.at[1]);
      const len = Math.hypot(shoreline[0] - c.site.at[0], shoreline[1] - c.site.at[1]) || 1;
      const nx = (shoreline[0] - c.site.at[0]) / len, ny = (shoreline[1] - c.site.at[1]) / len;
      for (const offset of [-8, 0, 8]) {
        const base = nearest(c.site.at[0] - ny * offset, c.site.at[1] + nx * offset);
        const [sx, sz] = toScene(base[0] + nx * 9, base[1] + ny * 9);
        piers.push({ x: sx, z: sz, length: 16 * UNIT, turn: Math.atan2(nx, ny) });
      }
    }
    const [x, z] = toScene(c.site.at[0], c.site.at[1]);
    const ground = sample(c.site.at[0], c.site.at[1]);
    return { stateId: c.id, x, y: ground, z, port: !!c.site.port, buildings, piers, top: Math.max(top, ground + 0.03) };
  });

  const riverPoints = river.map(([x, y], k): [number, number, number] => { const [sx, sz] = toScene(x, y); return [sx, Math.max(0.001, surface[k]!), sz]; });
  const [x0, z0] = toScene(0, 0);
  return {
    cols, rows, x0, z0, cell: step * UNIT, heights, biomes, states, stateIds,
    river: { points: riverPoints, widths: river.map((_, k) => riverWidth(k) * UNIT * 2) },
    lakes: lakes.map((l, k) => ({ outline: l.ring.slice(0, -1).map(([x, y]) => toScene(x, y)), level: lakeLevels[k]! })),
    trees, fields, cities: cityList,
  };
}

/** The land's height at a scene point, between grid vertices. */
export function heightAt(t: Terrain, x: number, z: number): number {
  const gi = Math.max(0, Math.min(t.cols - 1.001, (x - t.x0) / t.cell)), gj = Math.max(0, Math.min(t.rows - 1.001, (z - t.z0) / t.cell));
  const i = Math.floor(gi), j = Math.floor(gj), fx = gi - i, fy = gj - j;
  const h = (a: number, b: number) => t.heights[b * t.cols + a]!;
  const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), e = h(i + 1, j + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
}
