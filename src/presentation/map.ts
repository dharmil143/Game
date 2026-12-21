/**
 * The map of Veridia: the eight states and a layer of game data drawn over them, as plain data for any front end.
 *
 * Shapes are built from shared borders. Each border is one line between two junctions, traced by the two states it
 * divides (one forwards, one backwards), so neighbouring states meet exactly and two states share a border on the
 * map if and only if they are neighbours in the scenario (tests/map.test.ts checks both ways). Two quirks of the
 * scenario's geography are drawn as they are: the Highlands is an inland plateau (it touches only Northland,
 * Westland and Centralia), and Centralia, Eastland, Coastland and Riverland meet at a single point, since Centralia
 * does not border Coastland and Eastland does not border Riverland.
 *
 * Borders are roughened by midpoint displacement from a hash of the border's id: the same every time, never random.
 * The shapes are view data: the engine never reads them. Derived from the game state; nothing is stored.
 */
import { contestsState, pollIn, statesOf, type GameState, type StateId } from "../simulation/index.js";
import { partyList, pct, short, statusLabel } from "./format.js";
import { partySlot } from "./labels.js";
import { stateRows } from "./overview.js";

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

/** A small deterministic generator for one border's bends (mulberry32 over a hash of the id). */
function jitter(key: string): () => number {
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
function roughen(points: MapPoint[], key: string, rough: number, depth = 4): MapPoint[] {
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

const pathOf = (pts: MapPoint[]) => `M${pts.map(([x, y]) => `${x} ${y}`).join("L")}Z`;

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

// --- Layers -----------------------------------------------------------------------------------------

export type MapLayer = "government" | "you" | "economy" | "crises";

export const MAP_LAYERS: ReadonlyArray<{ id: MapLayer; label: string }> = [
  { id: "government", label: "Who governs" },
  { id: "you", label: "Your vote" },
  { id: "economy", label: "Unemployment" },
  { id: "crises", label: "Crises" },
];

export const isMapLayer = (v: string | undefined): v is MapLayer => MAP_LAYERS.some((l) => l.id === v);

/** How a state is filled: in a party's colour, along a scale (0..1, brass for your strength, red for trouble), or not at all. */
export type MapFill = { kind: "party"; slot: number } | { kind: "scale"; value: number; tone: "brass" | "bad" } | { kind: "none" };

export interface MapState {
  id: StateId;
  name: string;
  capital: string;
  /** SVG path of the outline, in MAP_VIEWBOX coordinates. */
  d: string;
  label: MapPoint;
  fill: MapFill;
  /** This layer's reading in a few words: "CU + WP", "Your vote 22.5%". */
  caption: string;
  /** The facts for a side panel, whatever the layer. */
  facts: Array<{ label: string; value: string }>;
  yourBranch: boolean;
  youGovern: boolean;
  /** "Election in 2 quarters" when one is a year away or less. */
  electionSoon: string | null;
  /** The worst running crisis touching the state. */
  crisis: { title: string; severe: boolean } | null;
}

export interface MapView {
  viewBox: string;
  /** The coastline, for drawing the shallows around the country. */
  coast: string;
  layer: MapLayer;
  states: MapState[];
  legend: { kind: "parties"; items: Array<{ slot: number; name: string; you: boolean }> } | { kind: "scale"; tone: "brass" | "bad"; low: string; high: string; title: string };
}

const quarters = (n: number) => (n === 1 ? "1 quarter" : `${n} quarters`);

/** The map with one layer of data. */
export function mapView(g: GameState, layer: MapLayer = "government"): MapView {
  const you = g.parties[g.playerPartyId]!;
  const rows = Object.fromEntries(stateRows(g).map((r) => [r.id, r]));
  const states = statesOf(g).filter((s) => RINGS[s.id]);
  const running = g.crises.filter((c) => c.status !== "resolved");
  const unemployment = states.map((s) => s.economy.unemployment);
  const [uLow, uHigh] = [Math.min(...unemployment), Math.max(...unemployment)];
  const POLL_TOP = 0.4;

  const list: MapState[] = states.map((s) => {
    const gov = s.government;
    const contests = contestsState(you, s.id);
    const poll = contests ? pollIn(g, you.id, s.id) : null;
    const crises = running.filter((c) => c.stateIds.includes(s.id)).sort((a, b) => b.severity - a.severity || (a.id < b.id ? -1 : 1));
    const worst = crises[0];
    const away = s.nextElectionTurn - g.turn;
    const row = rows[s.id]!;

    let fill: MapFill;
    let caption: string;
    if (layer === "government") {
      fill = gov ? { kind: "party", slot: partySlot(g, gov.leadPartyId) } : { kind: "none" };
      caption = gov ? `${partyList(g, gov.partyIds)}${gov.status === "caretaker" ? ", caretaker" : ""}` : "No government";
    } else if (layer === "you") {
      fill = poll === null ? { kind: "none" } : { kind: "scale", value: Math.min(1, poll / POLL_TOP), tone: "brass" };
      caption = poll === null ? "No branch here" : `Your vote ${pct(poll * 100)}`;
    } else if (layer === "economy") {
      fill = { kind: "scale", value: uHigh > uLow ? (s.economy.unemployment - uLow) / (uHigh - uLow) : 0.5, tone: "bad" };
      caption = `Unemployment ${pct(s.economy.unemployment)}`;
    } else {
      fill = worst ? { kind: "scale", value: Math.max(0.15, worst.severity), tone: "bad" } : { kind: "none" };
      caption = crises.length === 0 ? "No crisis" : crises.length === 1 ? "1 crisis" : `${crises.length} crises`;
    }

    return {
      id: s.id, name: s.name, capital: s.capital, d: pathOf(ringPoints(RINGS[s.id]!)), label: LABELS[s.id]!, fill, caption,
      facts: [
        { label: "Capital", value: s.capital },
        { label: "Government", value: row.government },
        { label: "Chief Minister", value: row.chiefMinister },
        { label: "Your role", value: capitalise(statusLabel(g, you.id, s.id)) },
        { label: "Your vote", value: poll === null ? "No branch here" : pct(poll * 100) },
        { label: "Unemployment", value: row.unemployment },
        { label: "Approval of the government", value: row.approval },
        { label: "Next election", value: row.nextElection },
        { label: "Crises", value: crises.length === 0 ? "None" : crises.map((c) => c.title).join(", ") },
      ],
      yourBranch: contests,
      youGovern: !!gov && (gov.partyIds.includes(you.id) || gov.supportPartyIds.includes(you.id)),
      electionSoon: away <= 0 ? "Election due" : away <= 4 ? `Election in ${quarters(away)}` : null,
      crisis: worst ? { title: worst.title, severe: worst.severity >= 0.6 || worst.status === "escalating" } : null,
    };
  });

  const leads = [...new Set(states.map((s) => s.government?.leadPartyId).filter((p): p is string => !!p))].sort();
  const legend: MapView["legend"] =
    layer === "government" ? { kind: "parties", items: leads.map((p) => ({ slot: partySlot(g, p), name: short(g, p), you: p === you.id })) }
    : layer === "you" ? { kind: "scale", tone: "brass", title: "Your vote", low: "0%", high: `${pct(POLL_TOP * 100, 0)} or more` }
    : layer === "economy" ? { kind: "scale", tone: "bad", title: "Unemployment", low: pct(uLow), high: pct(uHigh) }
    : { kind: "scale", tone: "bad", title: "Worst crisis", low: "Minor", high: "Severe" };

  return { viewBox: MAP_VIEWBOX, coast: pathOf(mapCoastline()), layer, states: list, legend };
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
