/**
 * The map of Veridia's geometry, with no engine imports, so a browser component can use it: the junctions and
 * borders, each state's outline, the coastline and the label points, in the 2D drawing's coordinates (x 0..1000
 * east, y 0..760 south). How the shapes are built is described in map.ts, which re-exports all of this.
 */

export type MapPoint = readonly [number, number];

/** The drawing's coordinate box: x 0..1000, y 0..760, north up. */
export const MAP_VIEWBOX = "0 0 1000 760";

/** Junctions: where three or more states meet, or a border meets the coast. */
const J = {
  wn: [176, 132], ne: [768, 86], eco: [934, 512], cor: [700, 694], rs: [410, 716], sw: [92, 548],
  hnw: [300, 214], he: [492, 250], hs: [338, 410], nec: [660, 262], four: [712, 468], rsc: [492, 566], swc: [282, 500],
} as const satisfies Record<string, MapPoint>;

/** Each border: from a junction, through hand-placed bends, to a junction. Coast lines bend more. */
const EDGES: Record<string, { from: keyof typeof J; to: keyof typeof J; via: MapPoint[]; coast?: true }> = {
  coastN: { from: "wn", to: "ne", via: [[262, 74], [400, 50], [470, 86], [540, 62], [640, 40]], coast: true },
  coastE: { from: "ne", to: "eco", via: [[860, 128], [904, 232], [962, 330], [928, 430]], coast: true },
  coastCo: { from: "eco", to: "cor", via: [[958, 590], [990, 668], [936, 712], [868, 700], [790, 736]], coast: true },
  coastR: { from: "cor", to: "rs", via: [[600, 742], [504, 700]], coast: true },
  coastS: { from: "rs", to: "sw", via: [[300, 742], [190, 692], [110, 620]], coast: true },
  coastW: { from: "sw", to: "wn", via: [[44, 470], [84, 420], [36, 360], [70, 300], [112, 222]], coast: true },
  northWest: { from: "wn", to: "hnw", via: [[240, 180]] },
  northHighlands: { from: "hnw", to: "he", via: [[384, 196]] },
  northCentre: { from: "he", to: "nec", via: [[580, 238]] },
  northEast: { from: "nec", to: "ne", via: [[720, 180]] },
  highlandsWest: { from: "hs", to: "hnw", via: [[282, 318]] },
  highlandsCentre: { from: "he", to: "hs", via: [[452, 348]] },
  westCentre: { from: "hs", to: "swc", via: [[300, 458]] },
  westSouth: { from: "swc", to: "sw", via: [[190, 520]] },
  eastCentre: { from: "nec", to: "four", via: [[702, 362]] },
  eastCoast: { from: "four", to: "eco", via: [[820, 500]] },
  coastRiver: { from: "cor", to: "four", via: [[712, 580]] },
  centreRiver: { from: "four", to: "rsc", via: [[600, 540]] },
  centreSouth: { from: "rsc", to: "swc", via: [[390, 542]] },
  southRiver: { from: "rs", to: "rsc", via: [[460, 640]] },
};

/** Each state's outline: its borders in order, true where the border is traced backwards. */
const RINGS: Record<string, Array<[string, boolean]>> = {
  northland: [["coastN", false], ["northEast", true], ["northCentre", true], ["northHighlands", true], ["northWest", true]],
  eastland: [["coastE", false], ["eastCoast", true], ["eastCentre", true], ["northEast", false]],
  coastland: [["coastCo", false], ["coastRiver", false], ["eastCoast", false]],
  riverland: [["coastR", false], ["southRiver", false], ["centreRiver", true], ["coastRiver", true]],
  southland: [["coastS", false], ["westSouth", true], ["centreSouth", true], ["southRiver", true]],
  westland: [["coastW", false], ["northWest", false], ["highlandsWest", true], ["westCentre", false], ["westSouth", false]],
  centralia: [["northCentre", false], ["eastCentre", false], ["centreRiver", false], ["centreSouth", false], ["westCentre", true], ["highlandsCentre", true]],
  highlands: [["northHighlands", false], ["highlandsCentre", false], ["highlandsWest", false]],
};

/** Where each state's name and capital sit. */
const LABELS: Record<string, MapPoint> = {
  northland: [470, 136], eastland: [826, 300], coastland: [856, 616], riverland: [590, 646],
  southland: [262, 626], westland: [168, 386], centralia: [540, 420], highlands: [398, 300],
};

/** A small deterministic generator from a key (mulberry32 over an FNV hash of the key): the same numbers every time. */
export function jitter(key: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Midpoint displacement: split every segment `depth` times, nudging each midpoint sideways by up to `rough` of its length. */
export function roughen(points: MapPoint[], key: string, rough: number, depth = 4): MapPoint[] {
  const next = jitter(key);
  let line = points;
  for (let d = 0; d < depth; d++) {
    const out: MapPoint[] = [line[0]!];
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1]!;
      const [bx, by] = line[i]!;
      const dx = bx - ax, dy = by - ay;
      const shift = (next() - 0.5) * 2 * rough;
      out.push([(ax + bx) / 2 - dy * shift, (ay + by) / 2 + dx * shift], line[i]!);
    }
    line = out;
    rough *= 0.6;
  }
  return line.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as const);
}

const edgePoints: Record<string, MapPoint[]> = Object.fromEntries(Object.entries(EDGES).map(([id, e]) =>
  [id, roughen([J[e.from], ...e.via, J[e.to]], id, e.coast ? 0.2 : 0.13)]));

function ringPoints(ring: Array<[string, boolean]>): MapPoint[] {
  const out: MapPoint[] = [];
  for (const [id, back] of ring) {
    const pts = back ? [...edgePoints[id]!].reverse() : edgePoints[id]!;
    out.push(...(out.length ? pts.slice(1) : pts));
  }
  return out;
}

export const pathOf = (pts: MapPoint[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join("L")}Z`;

/** The borders each state traces, for checking the drawing against the scenario's neighbours. */
export function mapBorders(): Record<string, Array<{ border: string; coast: boolean }>> {
  return Object.fromEntries(Object.entries(RINGS).map(([s, ring]) => [s, ring.map(([id]) => ({ border: id, coast: EDGES[id]!.coast === true }))]));
}

/** Each state's outline as points, closed (the last point is the first). */
export function mapOutlines(): Record<string, MapPoint[]> {
  return Object.fromEntries(Object.entries(RINGS).map(([s, ring]) => [s, ringPoints(ring)]));
}

const COAST = ["coastN", "coastE", "coastCo", "coastR", "coastS", "coastW"];

/** The coastline as points, closed (the last point is the first). */
export function mapCoastline(): MapPoint[] {
  return COAST.flatMap((id, i) => (i ? edgePoints[id]!.slice(1) : edgePoints[id]!));
}

/** Where each state's name and capital marker sit. */
export function mapLabelPoints(): Record<string, MapPoint> {
  return { ...LABELS };
}
