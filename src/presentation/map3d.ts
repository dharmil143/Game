/**
 * The map of Veridia in relief, as plain numbers for a 3D front end: each state's outline on the ground plane and
 * how high it stands, with the coast and the label points, all in scene units.
 *
 * Ground coordinates are the 2D drawing's, centred and scaled: x = (svgX − 500) · UNIT runs east, z = (svgY − 380)
 * · UNIT runs south, so north is away from a camera placed to the south. Heights are read from the layer's fill:
 *
 *   relief(fill) = BASE                          no data (no government, no branch, no crisis)
 *                = PARTY                         a party's colour (who governs: every governed state the same)
 *                = BASE + (TOP − BASE) · value   a scale (your vote, unemployment, the worst crisis)
 *
 * so on a scale layer height and colour say the same thing. Derived from mapView; nothing is stored, and the
 * shapes are the same every time.
 */
import { mapCoastline, mapLabelPoints, mapOutlines, type MapFill, type MapPoint, type MapView } from "./map.js";

/** Scene units per unit of the 2D drawing: the country is 10 units wide. */
export const MAP3D_UNIT = 0.01;
const CENTRE: MapPoint = [500, 380];

/** Heights in scene units. */
export const RELIEF = { base: 0.06, party: 0.18, top: 0.5 } as const;

export interface Map3DState {
  id: string;
  /** The outline on the ground plane, [x, z], open (the last point is not repeated). */
  outline: Array<readonly [number, number]>;
  /** Where the name and capital marker stand, [x, z]. */
  label: readonly [number, number];
  /** Height of the state's top in scene units. */
  height: number;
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

/** How high a state stands for its fill. */
export function reliefOf(fill: MapFill): number {
  if (fill.kind === "party") return RELIEF.party;
  if (fill.kind === "scale") return RELIEF.base + (RELIEF.top - RELIEF.base) * Math.min(1, Math.max(0, fill.value));
  return RELIEF.base;
}

/** The relief for one layer of the map. */
export function map3dView(map: MapView): Map3DView {
  const outlines = mapOutlines();
  const labels = mapLabelPoints();
  return {
    width: 1000 * MAP3D_UNIT,
    depth: 760 * MAP3D_UNIT,
    coast: open(mapCoastline()).map(ground),
    states: map.states.map((s) => ({
      id: s.id,
      outline: open(outlines[s.id]!).map(ground),
      label: ground(labels[s.id]!),
      height: reliefOf(s.fill),
    })),
  };
}
