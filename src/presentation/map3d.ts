/**
 * The 3D map's data for one layer, as plain numbers: each state's outline on the ground plane (for borders and for
 * finding the state under the pointer) and, on a scale layer, how tall a pillar stands at its capital. The land
 * itself is built by terrain.ts from `terrainFacts`, in the browser.
 *
 * Ground coordinates are the 2D drawing's, centred and scaled: x = (svgX − 500) · UNIT runs east, z = (svgY − 380)
 * · UNIT runs south, so north is away from a camera placed to the south. A pillar stands
 *
 *   PILLAR.base + (PILLAR.top − PILLAR.base) · value     on a scale layer (your vote, unemployment, a crisis)
 *
 * and not at all on "who governs" or where a state has no reading, so height and the tint say the same thing.
 * Derived from mapView; nothing is stored.
 */
import { statesOf, type GameState } from "../simulation/index.js";
import { mapCoastline, mapOutlines, type MapFill, type MapPoint, type MapView } from "./map.js";
import type { TerrainFacts } from "./terrain.js";

/** Scene units per unit of the 2D drawing: the country is 10 units wide. */
export const MAP3D_UNIT = 0.01;
const CENTRE: MapPoint = [500, 380];

/** Pillar heights in scene units. */
export const PILLAR = { base: 0.04, top: 0.7 } as const;

export interface Map3DState {
  id: string;
  /** The outline on the ground plane, [x, z], open (the last point is not repeated). */
  outline: Array<readonly [number, number]>;
  /** Height of the pillar at the capital in scene units, or null for none. */
  pillar: number | null;
}

export interface Map3DView {
  /** The country's extent: x from −width/2 to width/2, z from −depth/2 to depth/2. */
  width: number;
  depth: number;
  /** The coastline, [x, z], open. */
  coast: Array<readonly [number, number]>;
  states: Map3DState[];
}

const ground = ([x, y]: MapPoint): readonly [number, number] =>
  [Math.round((x - CENTRE[0]) * MAP3D_UNIT * 1000) / 1000, Math.round((y - CENTRE[1]) * MAP3D_UNIT * 1000) / 1000];

const open = (pts: MapPoint[]) => (pts.length > 1 && pts[0]![0] === pts.at(-1)![0] && pts[0]![1] === pts.at(-1)![1] ? pts.slice(0, -1) : pts);

/** How tall a state's pillar stands for its fill: only scale layers have pillars. */
export function pillarOf(fill: MapFill): number | null {
  return fill.kind === "scale" ? PILLAR.base + (PILLAR.top - PILLAR.base) * Math.min(1, Math.max(0, fill.value)) : null;
}

/** What the land is built from this quarter: each state's farming and technology shares and its population. */
export function terrainFacts(g: GameState): TerrainFacts {
  return {
    states: statesOf(g).map((s) => ({
      id: s.id,
      agriculture: s.economy.sectors.agriculture?.share ?? 0,
      technology: s.economy.sectors.technology?.share ?? 0,
      population: s.economy.population,
    })),
  };
}

/** The 3D map for one layer. */
export function map3dView(map: MapView): Map3DView {
  const outlines = mapOutlines();
  return {
    width: 1000 * MAP3D_UNIT,
    depth: 760 * MAP3D_UNIT,
    coast: open(mapCoastline()).map(ground),
    states: map.states.map((s) => ({
      id: s.id,
      outline: open(outlines[s.id]!).map(ground),
      pillar: pillarOf(s.fill),
    })),
  };
}
