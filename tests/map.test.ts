/**
 * The map of Veridia (src/presentation/map.ts): the drawing agrees with the scenario's geography. Two states share
 * a border on the map if and only if they are neighbours, every state is drawn, outlines close, no two borders
 * cross, each label sits inside its own state, and every layer reads the game without showing an engine id.
 */
import { describe, expect, it } from "vitest";
import { getScenario } from "../src/simulation/index.js";
import { MAP3D_UNIT, MAP_LAYERS, RELIEF, map3dView, mapBorders, mapOutlines, mapView, reliefOf, type MapPoint } from "../src/presentation/index.js";
import { newGame } from "./helpers.js";

const scenario = getScenario("veridia");

function inside([x, y]: MapPoint, poly: MapPoint[]): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i]!, [xj, yj] = poly[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

const cross = (o: MapPoint, a: MapPoint, b: MapPoint) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const same = (a: MapPoint, b: MapPoint) => a[0] === b[0] && a[1] === b[1];
function properlyCross(a: MapPoint, b: MapPoint, c: MapPoint, d: MapPoint): boolean {
  if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false;
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

describe("the map of Veridia", () => {
  const borders = mapBorders();
  const outlines = mapOutlines();

  it("draws every state in the scenario", () => {
    expect(Object.keys(outlines).sort()).toEqual(scenario.states.map((s) => s.id).sort());
  });

  it("shares a border between two states exactly when they are neighbours", () => {
    const users = new Map<string, string[]>();
    for (const [s, list] of Object.entries(borders)) for (const b of list) users.set(b.border, [...(users.get(b.border) ?? []), s]);
    const drawn = new Set<string>();
    for (const [border, states] of users) {
      const coast = Object.values(borders).flat().find((b) => b.border === border)!.coast;
      expect(states.length, border).toBe(coast ? 1 : 2);
      if (!coast) drawn.add([...states].sort().join("|"));
    }
    const declared = new Set(scenario.states.flatMap((s) => s.neighbours.map((n) => [s.id, n].sort().join("|"))));
    expect([...drawn].sort()).toEqual([...declared].sort());
  });

  it("closes every outline", () => {
    for (const [s, pts] of Object.entries(outlines)) expect(same(pts[0]!, pts[pts.length - 1]!), s).toBe(true);
  });

  it("never lets two borders cross", () => {
    const segs: Array<[MapPoint, MapPoint, string]> = [];
    for (const [s, pts] of Object.entries(outlines)) for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1]!, pts[i]!, s]);
    const crossings: string[] = [];
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const [a, b, s] = segs[i]!, [c, d, t] = segs[j]!;
      if (properlyCross(a, b, c, d)) crossings.push(`${s} × ${t} at ${a.join(",")}`);
    }
    expect(crossings).toEqual([]);
  });

  it("puts each state's label inside that state and no other", () => {
    const view = mapView(newGame());
    for (const s of view.states) {
      const homes = Object.entries(outlines).filter(([, pts]) => inside(s.label, pts)).map(([id]) => id);
      expect(homes, s.id).toEqual([s.id]);
    }
  });

  it("reads every layer in plain words, the same every time", () => {
    const g = newGame();
    const ids = new Set(Object.keys(g.parties));
    for (const { id } of MAP_LAYERS) {
      const view = mapView(g, id);
      expect(view.states).toHaveLength(8);
      for (const s of view.states) {
        for (const word of s.caption.split(/[\s,+]+/)) expect(ids.has(word), `${id}: ${s.caption}`).toBe(false);
        if (s.fill.kind === "scale") expect(s.fill.value).toBeGreaterThanOrEqual(0);
        if (s.fill.kind === "scale") expect(s.fill.value).toBeLessThanOrEqual(1);
      }
      expect(mapView(g, id)).toEqual(view);
    }
  });
});

describe("the map in relief", () => {
  const g = newGame();
  const outlines = mapOutlines();

  it("raises every state on its own outline, centred and scaled", () => {
    for (const { id } of MAP_LAYERS) {
      const relief = map3dView(mapView(g, id));
      expect(relief.states.map((s) => s.id).sort()).toEqual(Object.keys(outlines).sort());
      for (const s of relief.states) {
        const flat = outlines[s.id]!;
        expect(s.outline, s.id).toHaveLength(flat.length - 1);
        s.outline.forEach(([x, z], i) => {
          expect(x).toBeCloseTo((flat[i]![0] - 500) * MAP3D_UNIT, 2);
          expect(z).toBeCloseTo((flat[i]![1] - 380) * MAP3D_UNIT, 2);
        });
        expect(Math.abs(s.label[0])).toBeLessThan(relief.width / 2);
        expect(Math.abs(s.label[1])).toBeLessThan(relief.depth / 2);
      }
      expect(map3dView(mapView(g, id))).toEqual(relief);
    }
  });

  it("stands each state as high as its fill says, within bounds", () => {
    expect(reliefOf({ kind: "none" })).toBe(RELIEF.base);
    expect(reliefOf({ kind: "party", slot: 3 })).toBe(RELIEF.party);
    expect(reliefOf({ kind: "scale", value: 0, tone: "bad" })).toBe(RELIEF.base);
    expect(reliefOf({ kind: "scale", value: 1, tone: "bad" })).toBeCloseTo(RELIEF.top, 9);
    expect(reliefOf({ kind: "scale", value: 0.3, tone: "bad" })).toBeLessThan(reliefOf({ kind: "scale", value: 0.6, tone: "bad" }));
    const economy = mapView(g, "economy");
    const relief = map3dView(economy);
    for (const s of economy.states) {
      const h = relief.states.find((r) => r.id === s.id)!.height;
      expect(h).toBeGreaterThanOrEqual(RELIEF.base);
      expect(h).toBeLessThanOrEqual(RELIEF.top + 1e-9);
    }
  });
});
