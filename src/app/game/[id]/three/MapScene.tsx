"use client";
/**
 * The map of Veridia as a landscape. The land (buildTerrain, run here from the facts the server sends) carries the
 * layer as a tint over each state, as the flat map's fills; on a scale layer a pillar beside each capital stands as
 * tall as the reading (map3dView). The river, lakes, forests, farmland, towns and ports are drawn from the same
 * terrain. Changing layer eases the tints and pillars across (snapped when reduced motion is on). Pointing at the
 * land finds the state under it; clicking selects it, as the SVG's links do. Display only: every height, colour
 * and word arrives from the presentation layer. Frames are drawn on demand, so a still map costs nothing.
 *
 * Labels are ordinary elements in this component's tree, laid over the canvas and moved each frame to where their
 * capital projects (not drei's <Html>, which renders each label in a React root of its own).
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useRouter } from "next/navigation";
import * as THREE from "three";
import type { Map3DView, MapState, MapView } from "../../../../presentation/index";
import { BIOMES, buildTerrain, heightAt, type Terrain, type TerrainFacts } from "../../../../presentation/terrain";
import { fillOf } from "../VeridiaMap";
import { prefersReducedMotion, resolveColour } from "./colours";
import { LetPageScroll, Lighting } from "./lighting";

type Palette = Record<"well" | "ink" | "accent" | "warn" | "no" | "water" | "seabed" | "tree" | "town" | "pier" | "field1" | "field2" | "field3", string>;

function palette(): Palette {
  return {
    well: resolveColour("var(--color-well)"),
    ink: resolveColour("var(--color-ink)"),
    accent: resolveColour("var(--color-accent)"),
    warn: resolveColour("var(--color-warn)"),
    no: resolveColour("var(--color-no)"),
    water: resolveColour("var(--terrain-water)"),
    seabed: resolveColour("var(--terrain-seabed)"),
    tree: resolveColour("var(--terrain-tree)"),
    town: resolveColour("var(--terrain-town)"),
    pier: resolveColour("var(--terrain-pier)"),
    field1: resolveColour("var(--terrain-field-1)"),
    field2: resolveColour("var(--terrain-field-2)"),
    field3: resolveColour("var(--terrain-field-3)"),
  };
}

/** How strongly a layer tints the land: enough to read the layer, not so much the land disappears. */
const TINT = { shown: 0.55, lit: 0.68, none: 0 };
const PILLAR_RADIUS = 0.055;
/** Pillars stand beside the town, east of it. */
const PILLAR_OFFSET = 0.13;

/** Eases `current` toward `target`; true while still moving. */
function ease(current: { v: number }, target: number, dt: number, snap: boolean): boolean {
  if (snap || Math.abs(target - current.v) < 0.0005) {
    current.v = target;
    return false;
  }
  current.v += (target - current.v) * (1 - Math.exp(-dt * 7));
  return true;
}

/** The land: one mesh, its vertex colours the biome mixed with each state's tint. */
function Land({ terrain, tints, hovered, selected, snap, onPoint, onPick }: {
  terrain: Terrain;
  /** Each state's tint colour, or null for none. */
  tints: Record<string, string | null>;
  hovered: string | null;
  selected: string | null;
  snap: boolean;
  onPoint: (id: string | null) => void;
  onPick: (id: string) => void;
}) {
  const geometry = useMemo(() => {
    const { cols, rows, x0, z0, cell, heights } = terrain;
    const pos = new Float32Array(cols * rows * 3);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const n = j * cols + i;
      pos[n * 3] = x0 + i * cell;
      pos[n * 3 + 1] = heights[n]!;
      pos[n * 3 + 2] = z0 + j * cell;
    }
    const index: number[] = [];
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      index.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cols * rows * 3), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }, [terrain]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const base = useMemo(() => {
    const colours = BIOMES.map((b) => new THREE.Color(resolveColour(`var(--terrain-${b})`)));
    const out = new Float32Array(terrain.biomes.length * 3);
    terrain.biomes.forEach((b, n) => { const c = colours[b]!; out[n * 3] = c.r; out[n * 3 + 1] = c.g; out[n * 3 + 2] = c.b; });
    return out;
  }, [terrain]);

  // Each state's tint as drawn this frame, easing toward its target.
  const current = useRef(terrain.stateIds.map(() => ({ colour: new THREE.Color(), alpha: { v: 0 } })));
  const targets = useMemo(() => terrain.stateIds.map((id) => {
    const tint = tints[id] ?? null;
    const lit = id === hovered || id === selected;
    return { colour: new THREE.Color(tint ?? "#000"), alpha: tint ? (lit ? TINT.lit : TINT.shown) : TINT.none, lift: lit ? 0.12 : 0 };
  }), [terrain, tints, hovered, selected]);
  const dirty = useRef(true);
  const { invalidate } = useThree();
  useEffect(() => { dirty.current = true; invalidate(); }, [targets, base, invalidate]);

  useFrame((state, dt) => {
    if (!dirty.current) return;
    let moving = false;
    current.current.forEach((c, s) => {
      const t = targets[s]!;
      if (c.alpha.v === 0 || snap) c.colour.copy(t.colour);
      else {
        c.colour.lerp(t.colour, 1 - Math.exp(-dt * 7));
        if (Math.abs(c.colour.r - t.colour.r) + Math.abs(c.colour.g - t.colour.g) + Math.abs(c.colour.b - t.colour.b) > 0.002) moving = true;
      }
      if (ease(c.alpha, t.alpha, dt, snap)) moving = true;
    });
    const attr = geometry.getAttribute("color") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const white = new THREE.Color(1, 1, 1);
    const lifted = current.current.map((c, s) => c.colour.clone().lerp(white, targets[s]!.lift));
    for (let n = 0; n < terrain.states.length; n++) {
      const s = terrain.states[n]!;
      const r = base[n * 3]!, g = base[n * 3 + 1]!, b = base[n * 3 + 2]!;
      if (s < 0) { arr[n * 3] = r; arr[n * 3 + 1] = g; arr[n * 3 + 2] = b; continue; }
      const a = current.current[s]!.alpha.v, c = lifted[s]!;
      arr[n * 3] = r + (c.r - r) * a;
      arr[n * 3 + 1] = g + (c.g - g) * a;
      arr[n * 3 + 2] = b + (c.b - b) * a;
    }
    attr.needsUpdate = true;
    dirty.current = moving;
    if (moving) state.invalidate();
  });

  /** The state under a point of the land: the nearest grid vertex's. */
  const stateAt = (p: THREE.Vector3) => {
    const i = Math.round((p.x - terrain.x0) / terrain.cell), j = Math.round((p.z - terrain.z0) / terrain.cell);
    if (i < 0 || j < 0 || i >= terrain.cols || j >= terrain.rows) return null;
    const s = terrain.states[j * terrain.cols + i]!;
    return s >= 0 ? terrain.stateIds[s]! : null;
  };

  return (
    <mesh
      geometry={geometry}
      castShadow
      receiveShadow
      onPointerMove={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onPoint(stateAt(e.point)); }}
      onPointerOut={() => onPoint(null)}
      onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); const id = stateAt(e.point); if (id && e.delta < 6) onPick(id); }}
    >
      <meshStandardMaterial vertexColors roughness={0.92} metalness={0} />
    </mesh>
  );
}

/** The sea, the river and the lakes. */
function Water({ terrain, colours }: { terrain: Terrain; colours: Palette }) {
  const river = useMemo(() => {
    const pts = terrain.river.points;
    const pos: number[] = [];
    pts.forEach((p, k) => {
      const a = pts[Math.max(0, k - 1)]!, b = pts[Math.min(pts.length - 1, k + 1)]!;
      const tx = b[0] - a[0], tz = b[2] - a[2], len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len, nz = tx / len, half = terrain.river.widths[k]! / 2;
      pos.push(p[0] + nx * half, p[1] + 0.002, p[2] + nz * half, p[0] - nx * half, p[1] + 0.002, p[2] - nz * half);
    });
    const index: number[] = [];
    for (let k = 0; k < pts.length - 1; k++) { const a = k * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }, [terrain]);
  const lakes = useMemo(() => terrain.lakes.map((l) => ({ shape: new THREE.Shape(l.outline.map(([x, z]) => new THREE.Vector2(x, -z))), level: l.level })), [terrain]);
  useEffect(() => () => river.dispose(), [river]);
  return (
    <>
      {/* The deep: level with the land's seabed at full depth, so the sea has no edge where the grid stops. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.14, 0]} raycast={() => null}>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color={colours.seabed} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={() => null}>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color={colours.water} transparent opacity={0.84} roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh geometry={river} receiveShadow raycast={() => null}>
        <meshStandardMaterial color={colours.water} roughness={0.35} metalness={0.1} side={THREE.DoubleSide} />
      </mesh>
      {lakes.map((l, k) => (
        <mesh key={k} rotation={[-Math.PI / 2, 0, 0]} position={[0, l.level + 0.002, 0]} receiveShadow raycast={() => null}>
          <shapeGeometry args={[l.shape]} />
          <meshStandardMaterial color={colours.water} roughness={0.35} metalness={0.1} />
        </mesh>
      ))}
    </>
  );
}

/** Instanced shapes from a list of matrices and colours. The pointer passes through them to the land. */
function Instances({ matrices, colours, children, cast = true }: { matrices: THREE.Matrix4[]; colours: THREE.Color[]; children: ReactNode; cast?: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    matrices.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, colours[i]!); });
    im.count = matrices.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [matrices, colours]);
  return (
    <instancedMesh key={matrices.length} ref={mesh} args={[undefined, undefined, Math.max(1, matrices.length)]} castShadow={cast} receiveShadow raycast={() => null}>
      {children}
    </instancedMesh>
  );
}

const UP = new THREE.Vector3(0, 1, 0);
const matrix = (x: number, y: number, z: number, turn: number, sx: number, sy: number, sz: number) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, turn), new THREE.Vector3(sx, sy, sz));

/** Forests, fields, towns and piers. */
function Features({ terrain, colours }: { terrain: Terrain; colours: Palette }) {
  const trees = useMemo(() => {
    const base = new THREE.Color(colours.tree);
    return {
      m: terrain.trees.map(([x, y, z, s]) => matrix(x, y + 0.045 * s, z, 0, s, s, s)),
      c: terrain.trees.map(([, , , s]) => base.clone().multiplyScalar(0.85 + 0.3 * (s - 0.75))),
    };
  }, [terrain, colours]);
  const fields = useMemo(() => {
    const tones = [colours.field1, colours.field2, colours.field3].map((c) => new THREE.Color(c));
    return { m: terrain.fields.map((f) => matrix(f.x, f.y + 0.003, f.z, f.turn, f.w, 1, f.d)), c: terrain.fields.map((f) => tones[f.tone]!) };
  }, [terrain, colours]);
  const buildings = useMemo(() => {
    const town = new THREE.Color(colours.town);
    const all = terrain.cities.flatMap((c) => c.buildings);
    return { m: all.map(([x, y, z, w, d, h]) => matrix(x, y + h / 2 - 0.004, z, 0, w, h + 0.008, d)), c: all.map((_, i) => town.clone().multiplyScalar(0.85 + (0.15 * ((i * 7) % 5)) / 4)) };
  }, [terrain, colours]);
  const piers = useMemo(() => {
    const pier = new THREE.Color(colours.pier);
    const all = terrain.cities.flatMap((c) => c.piers);
    return { m: all.map((p) => matrix(p.x, 0.006, p.z, p.turn, 0.014, 0.012, p.length)), c: all.map(() => pier) };
  }, [terrain, colours]);
  return (
    <>
      <Instances matrices={trees.m} colours={trees.c}><coneGeometry args={[0.028, 0.09, 6]} /><meshStandardMaterial roughness={0.9} /></Instances>
      <Instances matrices={fields.m} colours={fields.c} cast={false}><boxGeometry args={[1, 0.004, 1]} /><meshStandardMaterial roughness={1} /></Instances>
      <Instances matrices={buildings.m} colours={buildings.c}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial roughness={0.7} /></Instances>
      <Instances matrices={piers.m} colours={piers.c}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial roughness={0.8} /></Instances>
    </>
  );
}

/** One capital's markers: a pillar beside it on scale layers, a beacon (brass where you have a branch), a crisis
 * ring and an election marker. */
function Capital({ city, info, pillar, colour, colours, heights, snap }: {
  city: Terrain["cities"][number];
  info: MapState;
  pillar: number | null;
  colour: string;
  colours: Palette;
  heights: Record<string, { v: number }>;
  snap: boolean;
}) {
  const column = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const height = (heights[city.stateId] ??= { v: pillar ?? 0 });
  const target = useMemo(() => new THREE.Color(colour), [colour]);
  useFrame((state, dt) => {
    const moving = ease(height, pillar ?? 0, dt, snap);
    if (column.current) {
      column.current.scale.y = Math.max(0.0001, height.v);
      column.current.position.y = city.y + height.v / 2;
      column.current.visible = height.v > 0.002;
    }
    if (material.current) material.current.color.lerp(target, snap ? 1 : 1 - Math.exp(-dt * 7));
    const pulsing = !!ring.current && !snap;
    if (ring.current && pulsing) ring.current.scale.setScalar(1 + 0.1 * Math.sin(state.clock.elapsedTime * 3));
    if (moving || pulsing) state.invalidate();
  });
  return (
    <group>
      <mesh ref={column} position={[city.x + PILLAR_OFFSET, city.y, city.z]} castShadow raycast={() => null}>
        <cylinderGeometry args={[PILLAR_RADIUS, PILLAR_RADIUS, 1, 24]} />
        <meshStandardMaterial ref={material} color={colour} emissive={colour} emissiveIntensity={0.25} roughness={0.45} />
      </mesh>
      <mesh position={[city.x, city.top + 0.03, city.z]} raycast={() => null}>
        <sphereGeometry args={[0.03, 16, 12]} />
        <meshStandardMaterial color={info.yourBranch ? colours.accent : colours.ink} emissive={info.yourBranch ? colours.accent : colours.ink} emissiveIntensity={0.4} />
      </mesh>
      {info.crisis && (
        <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[city.x, city.y + 0.012, city.z]} raycast={() => null}>
          <torusGeometry args={[0.2, 0.018, 8, 48]} />
          <meshBasicMaterial color={info.crisis.severe ? colours.no : colours.warn} />
        </mesh>
      )}
      {info.electionSoon && (
        <mesh position={[city.x - 0.09, city.top + 0.06, city.z]} castShadow raycast={() => null}>
          <octahedronGeometry args={[0.04]} />
          <meshStandardMaterial color={colours.accent} emissive={colours.accent} emissiveIntensity={0.3} roughness={0.35} metalness={0.4} />
        </mesh>
      )}
    </group>
  );
}

/** State borders laid over the land, brass for the chosen state. */
function Borders({ relief, terrain, selected, colours }: { relief: Map3DView; terrain: Terrain; selected: string | null; colours: Palette }) {
  const lines = useMemo(() => relief.states.map((s) => ({
    id: s.id,
    points: [...s.outline, s.outline[0]!].map(([x, z]) => [x, Math.max(0.004, heightAt(terrain, x, z)) + 0.008, z] as [number, number, number]),
  })), [relief, terrain]);
  return (
    <>
      {lines.map((l) => (
        <Line key={l.id} points={l.points} color={l.id === selected ? colours.accent : colours.well} lineWidth={l.id === selected ? 3 : 1.25} transparent opacity={l.id === selected ? 1 : 0.7} />
      ))}
    </>
  );
}

/** Stands each label above its capital (or its pillar, if taller), where that projects on screen. */
function LabelTracker({ terrain, heights, labels }: { terrain: Terrain; heights: Record<string, { v: number }>; labels: RefObject<Record<string, HTMLDivElement | null>> }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const c of terrain.cities) {
      const el = labels.current[c.stateId];
      if (!el) continue;
      v.set(c.x, Math.max(c.top + 0.08, c.y + (heights[c.stateId]?.v ?? 0) + 0.03), c.z).project(camera);
      el.style.visibility = v.z > 1 ? "hidden" : "visible";
      el.style.transform = `translate(-50%, calc(-100% - 4px)) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    }
  });
  return null;
}

/** The background, and fog in the same colour (FitCamera sets how far away it starts). */
function Backdrop({ colour }: { colour: string }) {
  const { scene, invalidate } = useThree();
  useLayoutEffect(() => {
    scene.background = new THREE.Color(colour);
    if (scene.fog instanceof THREE.Fog) scene.fog.color.set(colour);
    else scene.fog = new THREE.Fog(colour, 100, 200);
    invalidate();
  }, [scene, colour, invalidate]);
  return null;
}

/** The camera's direction from the centre of the country: from the south, about 55° up. */
const VIEW = new THREE.Vector3(0, 0.82, 0.57).normalize();

/** Backs the camera off until the whole country fits the canvas, bounds the zoom to suit, and starts the fog beyond
 * the country. A layout effect, so all of it is set before the first frame. */
function FitCamera({ relief }: { relief: Map3DView }) {
  const { camera, size, controls, scene, invalidate } = useThree();
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const margin = 0.5;
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * (size.width / size.height));
    const forWidth = (relief.width / 2 + margin) / Math.tan(hHalf);
    const forDepth = ((relief.depth / 2) * VIEW.y + margin) / Math.tan(vHalf);
    const distance = Math.max(forWidth, forDepth);
    camera.position.copy(VIEW).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = distance * 1.2;
      scene.fog.far = distance * 2.4;
    }
    const orbit = controls as unknown as { minDistance: number; maxDistance: number; update: () => void } | null;
    if (orbit) {
      orbit.minDistance = distance * 0.4;
      orbit.maxDistance = distance * 1.4;
      orbit.update();
    }
    invalidate();
  }, [camera, size.width, size.height, relief.width, relief.depth, controls, scene, invalidate]);
  return null;
}

export default function MapScene({ map, relief, facts, hrefs, selected }: { map: MapView; relief: Map3DView; facts: TerrainFacts; hrefs: Record<string, string>; selected: string | null }) {
  const router = useRouter();
  const colours = useMemo(palette, []);
  // The land is rebuilt only when the economy it is drawn from changes, not on every layer or selection.
  const factsKey = JSON.stringify(facts);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const terrain = useMemo(() => buildTerrain(facts), [factsKey]);
  const tints = useMemo(() => Object.fromEntries(map.states.map((s) => [s.id, s.fill.kind === "none" ? null : resolveColour(fillOf(s.fill))])), [map]);
  const info = useMemo(() => Object.fromEntries(map.states.map((s) => [s.id, s])), [map]);
  const pillars = useMemo(() => Object.fromEntries(relief.states.map((s) => [s.id, s.pillar])), [relief]);
  // Pillars in the layer's own colour at full strength (brass for your vote, red for trouble), not the muted tint.
  const pillarColours = useMemo(() => Object.fromEntries(map.states.map((s) => [s.id, s.fill.kind === "scale" ? (s.fill.tone === "brass" ? colours.accent : colours.no) : colours.ink])), [map, colours]);
  const snap = useMemo(prefersReducedMotion, []);
  const heights = useRef<Record<string, { v: number }>>({}).current;
  const labels = useRef<Record<string, HTMLDivElement | null>>({});
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => () => { document.body.style.cursor = ""; }, []);
  const point = (id: string | null) => {
    setHovered((was) => (was === id ? was : id));
    document.body.style.cursor = id ? "pointer" : "";
  };

  return (
    <>
      <Canvas frameloop="demand" flat shadows="percentage" dpr={[1, 2]} camera={{ position: [0, 8, 7.4], fov: 36, near: 0.1, far: 80 }} onPointerMissed={() => point(null)}>
        <Backdrop colour={colours.well} />
        <Lighting reach={Math.hypot(relief.width, relief.depth) / 2} />
        <Land terrain={terrain} tints={tints} hovered={hovered} selected={selected} snap={snap} onPoint={point} onPick={(id) => router.push(hrefs[id]!, { scroll: false })} />
        <Water terrain={terrain} colours={colours} />
        <Features terrain={terrain} colours={colours} />
        <Borders relief={relief} terrain={terrain} selected={selected} colours={colours} />
        {terrain.cities.map((c) => info[c.stateId] && (
          <Capital key={c.stateId} city={c} info={info[c.stateId]!} pillar={pillars[c.stateId] ?? null} colour={pillarColours[c.stateId]!} colours={colours} heights={heights} snap={snap} />
        ))}
        <LabelTracker terrain={terrain} heights={heights} labels={labels} />
        <OrbitControls makeDefault enablePan={false} minPolarAngle={0.2} maxPolarAngle={1.2} minAzimuthAngle={-0.9} maxAzimuthAngle={0.9} enableDamping />
        <LetPageScroll />
        <FitCamera relief={relief} />
      </Canvas>
      <div className="map3d-labels" aria-hidden>
        {map.states.map((s) => (
          <div key={s.id} ref={(el) => { labels.current[s.id] = el; }} className={`map3d-label${s.id === selected ? " selected" : ""}${s.id === hovered ? " hovered" : ""}`}>
            <span className="state-name">{s.name}</span>
            <span className="state-caption">{s.caption}</span>
          </div>
        ))}
      </div>
    </>
  );
}
