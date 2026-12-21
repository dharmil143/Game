"use client";
/**
 * The map of Veridia in relief. Each state is its outline raised to the height the layer gives it (map3dView), in
 * the fill the SVG uses; changing layer eases the heights and colours across (snapped when reduced motion is on).
 * Capitals, crisis rings and election markers stand on each state's top. Clicking a state selects it, as the SVG's
 * links do; dragging turns the camera within bounds. Display only: every height, colour and word arrives from the
 * presentation layer. Frames are drawn on demand, so a still map costs nothing.
 *
 * Labels are ordinary elements in this component's tree, laid over the canvas and moved each frame to where their
 * state's top projects (not drei's <Html>, which renders each label in a React root of its own).
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useRouter } from "next/navigation";
import * as THREE from "three";
import type { Map3DState, Map3DView, MapState, MapView } from "../../../../presentation/index";
import { fillOf } from "../VeridiaMap";
import { prefersReducedMotion, resolveColour } from "./colours";

type Palette = Record<"well" | "sea" | "shore" | "ink" | "accent" | "warn" | "no", string>;
/** Each state's height as drawn this frame, shared by the slabs (which write it) and the labels (which read it). */
type Heights = Record<string, { v: number }>;

function palette(): Palette {
  return {
    well: resolveColour("var(--color-well)"),
    sea: resolveColour("color-mix(in oklab, var(--s1) 14%, var(--color-well))"),
    shore: resolveColour("color-mix(in oklab, var(--s1) 35%, var(--color-well))"),
    ink: resolveColour("var(--color-ink)"),
    accent: resolveColour("var(--color-accent)"),
    warn: resolveColour("var(--color-warn)"),
    no: resolveColour("var(--color-no)"),
  };
}

/** Eases `current` toward `target`; true while still moving. */
function ease(current: { v: number }, target: number, dt: number, snap: boolean): boolean {
  if (snap || Math.abs(target - current.v) < 0.0005) {
    current.v = target;
    return false;
  }
  current.v += (target - current.v) * (1 - Math.exp(-dt * 7));
  return true;
}

/** How much a selected state stands proud of its layer height. */
const LIFT = 0.06;

/** One state: an extruded slab one unit deep, scaled to its height, with its border and markers on top. */
function StateSlab({ shape, info, colour, colours, heights, selected, hovered, snap, onHover, onSelect }: {
  shape: Map3DState;
  info: MapState;
  colour: string;
  colours: Palette;
  heights: Heights;
  selected: boolean;
  hovered: boolean;
  snap: boolean;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
}) {
  const geometry = useMemo(() => {
    // Shape coordinates are (x, −z): the slab is then turned −90° about x, which takes (x, y, depth) to (x, depth, −y).
    const s = new THREE.Shape(shape.outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 1 });
  }, [shape.outline]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const border = useMemo(() => [...shape.outline, shape.outline[0]!].map(([x, z]) => [x, 0, z] as [number, number, number]), [shape.outline]);

  const slab = useRef<THREE.Mesh>(null);
  const top = useRef<THREE.Group>(null);
  const material = useRef<THREE.MeshStandardMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);
  const goal = shape.height + (selected ? LIFT : 0);
  heights[shape.id] ??= { v: goal };
  const height = heights[shape.id]!;
  const target = useMemo(() => new THREE.Color(colour), [colour]);

  useFrame((state, dt) => {
    const moving = ease(height, goal, dt, snap);
    if (slab.current) slab.current.scale.z = Math.max(0.001, height.v);
    if (top.current) top.current.position.y = height.v + 0.002;
    let tinting = false;
    if (material.current) {
      const m = material.current;
      if (snap) m.color.copy(target);
      else {
        m.color.lerp(target, 1 - Math.exp(-dt * 7));
        tinting = Math.abs(m.color.r - target.r) + Math.abs(m.color.g - target.g) + Math.abs(m.color.b - target.b) > 0.002;
      }
      m.emissive.copy(m.color);
      m.emissiveIntensity = hovered ? 0.18 : 0;
    }
    const pulsing = !!ring.current && !snap;
    if (ring.current && pulsing) ring.current.scale.setScalar(1 + 0.12 * Math.sin(state.clock.elapsedTime * 3));
    if (moving || tinting || pulsing) state.invalidate();
  });

  return (
    <group>
      <mesh
        ref={slab}
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={[1, 1, Math.max(0.001, height.v)]}
        castShadow
        receiveShadow
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); onHover(shape.id); }}
        onPointerOut={() => onHover(null)}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (e.delta < 6) onSelect(shape.id); }}
      >
        <meshStandardMaterial ref={material} color={colour} roughness={0.85} metalness={0.05} />
      </mesh>
      <group ref={top} position={[0, height.v + 0.002, 0]}>
        <Line points={border} color={selected ? colours.accent : colours.well} lineWidth={selected ? 3 : 1.25} />
        <group position={[shape.label[0], 0, shape.label[1]]}>
          <mesh position={[0, 0.05, 0]} castShadow>
            <cylinderGeometry args={[0.06, 0.06, 0.1, 20]} />
            <meshStandardMaterial color={info.yourBranch ? colours.accent : colours.ink} emissive={info.yourBranch ? colours.accent : colours.ink} emissiveIntensity={0.25} roughness={0.5} />
          </mesh>
          {info.crisis && (
            <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
              <torusGeometry args={[0.2, 0.022, 8, 40]} />
              <meshBasicMaterial color={info.crisis.severe ? colours.no : colours.warn} />
            </mesh>
          )}
          {info.electionSoon && (
            <mesh position={[0.22, 0.14, 0]} castShadow>
              <octahedronGeometry args={[0.07]} />
              <meshStandardMaterial color={colours.accent} emissive={colours.accent} emissiveIntensity={0.3} roughness={0.35} metalness={0.4} />
            </mesh>
          )}
        </group>
      </group>
    </group>
  );
}

/** Stands each label just above its capital marker, where that projects on screen, after the slabs have moved. */
function LabelTracker({ relief, heights, labels }: { relief: Map3DView; heights: Heights; labels: RefObject<Record<string, HTMLDivElement | null>> }) {
  const v = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    for (const s of relief.states) {
      const el = labels.current[s.id];
      if (!el) continue;
      v.set(s.label[0], (heights[s.id]?.v ?? s.height) + 0.16, s.label[1]).project(camera);
      const hidden = v.z > 1;
      el.style.visibility = hidden ? "hidden" : "visible";
      el.style.transform = `translate(-50%, calc(-100% - 4px)) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`;
    }
  });
  return null;
}

/** The sea, and the shallows along the coast. */
function Sea({ coast, colours }: { coast: Map3DView["coast"]; colours: Palette }) {
  const line = useMemo(() => [...coast, coast[0]!].map(([x, z]) => [x, 0.003, z] as [number, number, number]), [coast]);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
        <planeGeometry args={[60, 60]} />
        <meshStandardMaterial color={colours.sea} roughness={0.95} />
      </mesh>
      <Line points={line} color={colours.shore} lineWidth={10} transparent opacity={0.5} />
    </>
  );
}

function Lights() {
  return (
    <>
      <hemisphereLight args={["#f4f1ea", "#0b1a16", 1.1]} />
      <directionalLight
        position={[-4, 9, 5]}
        intensity={1.5}
        color="#fff3de"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={6}
        shadow-camera-bottom={-6}
        shadow-bias={-0.0005}
      />
    </>
  );
}

/** The background and fog, from the tokens. */
function Backdrop({ colour }: { colour: string }) {
  const { scene, invalidate } = useThree();
  useEffect(() => {
    scene.background = new THREE.Color(colour);
    scene.fog = new THREE.Fog(colour, 16, 30);
    invalidate();
  }, [scene, colour, invalidate]);
  return null;
}

/** The camera's direction from the centre of the country: from the south, about 55° up. */
const VIEW = new THREE.Vector3(0, 0.82, 0.57).normalize();

/** Backs the camera off until the whole country fits the canvas, whatever its shape, and bounds the zoom to suit. */
function FitCamera({ relief }: { relief: Map3DView }) {
  const { camera, size, controls, invalidate } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const margin = 0.5;
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * (size.width / size.height));
    // Width across the screen; depth foreshortened by the camera's tilt.
    const forWidth = (relief.width / 2 + margin) / Math.tan(hHalf);
    const forDepth = ((relief.depth / 2) * VIEW.y + margin) / Math.tan(vHalf);
    const distance = Math.max(forWidth, forDepth);
    camera.position.copy(VIEW).multiplyScalar(distance);
    camera.lookAt(0, 0, 0);
    const orbit = controls as unknown as { minDistance: number; maxDistance: number; update: () => void } | null;
    if (orbit) {
      orbit.minDistance = distance * 0.55;
      orbit.maxDistance = distance * 1.4;
      orbit.update();
    }
    invalidate();
  }, [camera, size.width, size.height, relief.width, relief.depth, controls, invalidate]);
  return null;
}

export default function MapScene({ map, relief, hrefs, selected }: { map: MapView; relief: Map3DView; hrefs: Record<string, string>; selected: string | null }) {
  const router = useRouter();
  const colours = useMemo(palette, []);
  const fills = useMemo(() => Object.fromEntries(map.states.map((s) => [s.id, resolveColour(fillOf(s.fill))])), [map]);
  const info = useMemo(() => Object.fromEntries(map.states.map((s) => [s.id, s])), [map]);
  const snap = useMemo(prefersReducedMotion, []);
  const heights = useRef<Heights>({}).current;
  const labels = useRef<Record<string, HTMLDivElement | null>>({});
  const [hovered, setHovered] = useState<string | null>(null);

  useEffect(() => () => { document.body.style.cursor = ""; }, []);
  const hover = (id: string | null) => {
    setHovered(id);
    document.body.style.cursor = id ? "pointer" : "";
  };

  return (
    <>
      <Canvas
        frameloop="demand"
        shadows="percentage"
        dpr={[1, 2]}
        camera={{ position: [0, 8, 7.4], fov: 36, near: 0.1, far: 80 }}
        onPointerMissed={() => hover(null)}
      >
        <Backdrop colour={colours.well} />
        <Lights />
        <Sea coast={relief.coast} colours={colours} />
        {relief.states.map((s) => (
          <StateSlab
            key={s.id}
            shape={s}
            info={info[s.id]!}
            colour={fills[s.id]!}
            colours={colours}
            heights={heights}
            selected={s.id === selected}
            hovered={s.id === hovered}
            snap={snap}
            onHover={hover}
            onSelect={(id) => router.push(hrefs[id]!, { scroll: false })}
          />
        ))}
        <LabelTracker relief={relief} heights={heights} labels={labels} />
        <OrbitControls makeDefault enablePan={false} minPolarAngle={0.2} maxPolarAngle={1.15} minAzimuthAngle={-0.9} maxAzimuthAngle={0.9} enableDamping />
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
