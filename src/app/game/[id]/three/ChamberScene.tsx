"use client";
/**
 * A legislature's chamber in 3D: the horseshoe of benches chamber3dView lays out, one member per seat in their
 * party's colour, the Speaker's chair at the open end and the table of the house between the front benches. The
 * player's own benches are brass. Pointing at a member or their bench names the party in the caption; the table below the
 * scene says the same in full. Benches and members are instanced (two draw calls however large the house), and
 * frames are drawn on demand. Display only: the layout and words arrive from the presentation layer.
 */
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Chamber3DView, ChamberSeat, ChamberView } from "../../../../presentation/index";
import { resolveColour } from "./colours";

const BENCH = { width: 0.36, depth: 0.34, height: 0.12 };
const MEMBER = { radius: 0.095, length: 0.14 };

type Palette = Record<"well" | "floor" | "carpet" | "wood" | "brass" | "ink", string>;

function palette(): Palette {
  return {
    well: resolveColour("var(--color-well)"),
    floor: resolveColour("var(--color-paper-2)"),
    carpet: resolveColour("var(--color-chamber)"),
    wood: resolveColour("color-mix(in oklab, var(--color-accent-deep) 35%, var(--color-paper-3))"),
    brass: resolveColour("var(--color-accent-deep)"),
    ink: resolveColour("var(--color-ink)"),
  };
}

const seatMatrix = (m: THREE.Matrix4, s: ChamberSeat, lift: number, scaleY = 1) =>
  m.compose(new THREE.Vector3(s.x, lift, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw), new THREE.Vector3(1, scaleY, 1));

/** The benches: each a block standing from the floor to its row's height, brass where the player sits. Pointing at
 * a bench names its member's party, as pointing at the member does. */
function Benches({ seats, colours, onHover }: { seats: ChamberSeat[]; colours: Palette; onHover: (partyId: string | null) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    const wood = new THREE.Color(colours.wood), brass = new THREE.Color(colours.brass);
    seats.forEach((s, i) => {
      const height = BENCH.height + s.y;
      im.setMatrixAt(i, seatMatrix(m, s, height / 2, height / BENCH.height));
      im.setColorAt(i, s.isPlayer ? brass : wood);
    });
    im.count = seats.length;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }, [seats, colours]);
  return (
    <instancedMesh
      key={seats.length}
      ref={mesh}
      args={[undefined, undefined, Math.max(1, seats.length)]}
      castShadow
      receiveShadow
      onPointerMove={(e) => { e.stopPropagation(); onHover(e.instanceId === undefined ? null : seats[e.instanceId]?.partyId ?? null); }}
      onPointerOut={() => onHover(null)}
    >
      <boxGeometry args={[BENCH.width, BENCH.height, BENCH.depth]} />
      <meshStandardMaterial roughness={0.8} />
    </instancedMesh>
  );
}

/** The members, one per filled seat, in party colours; the hovered party is lit. */
function Members({ seats, colours, hovered, onHover }: { seats: ChamberSeat[]; colours: Palette; hovered: string | null; onHover: (partyId: string | null) => void }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const filled = useMemo(() => seats.filter((s) => s.partyId !== null), [seats]);
  const tones = useMemo(() => {
    const out: Record<number, THREE.Color> = {};
    for (const s of filled) out[s.slot] ??= new THREE.Color(resolveColour(`var(--s${s.slot})`));
    return out;
  }, [filled]);
  const { invalidate } = useThree();

  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const m = new THREE.Matrix4();
    filled.forEach((s, i) => im.setMatrixAt(i, seatMatrix(m, s, s.y + BENCH.height + MEMBER.radius + MEMBER.length / 2)));
    im.count = filled.length;
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  }, [filled]);

  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const c = new THREE.Color();
    const white = new THREE.Color(colours.ink);
    filled.forEach((s, i) => {
      c.copy(tones[s.slot]!);
      if (hovered && s.partyId !== hovered) c.multiplyScalar(0.45);
      if (hovered && s.partyId === hovered) c.lerp(white, 0.18);
      im.setColorAt(i, c);
    });
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    invalidate();
  }, [filled, tones, hovered, colours, invalidate]);

  const at = (e: ThreeEvent<PointerEvent>) => (e.instanceId === undefined ? null : filled[e.instanceId]?.partyId ?? null);
  return (
    <instancedMesh
      key={filled.length}
      ref={mesh}
      args={[undefined, undefined, Math.max(1, filled.length)]}
      castShadow
      onPointerMove={(e) => { e.stopPropagation(); onHover(at(e)); }}
      onPointerOut={() => onHover(null)}
    >
      <capsuleGeometry args={[MEMBER.radius, MEMBER.length, 4, 12]} />
      <meshStandardMaterial roughness={0.6} />
    </instancedMesh>
  );
}

/** The floor of the house, the Speaker's chair and the table. */
function Furniture({ view, colours }: { view: Chamber3DView; colours: Palette }) {
  const [sx, sz] = view.speaker;
  const [tx, tz] = view.table;
  const tableLength = Math.max(0.8, view.arm * 0.7);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, (view.minZ + view.maxZ) / 2]} receiveShadow>
        <planeGeometry args={[80, 80]} />
        <meshStandardMaterial color={colours.floor} roughness={0.95} />
      </mesh>
      {/* The carpet between the benches. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, view.arm / 2 + 0.25]} receiveShadow>
        <planeGeometry args={[Math.max(0.6, view.radius * 2 - BENCH.depth - 0.2), view.arm + 1.3]} />
        <meshStandardMaterial color={colours.carpet} roughness={1} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
        <circleGeometry args={[Math.max(0.3, view.radius - BENCH.depth / 2 - 0.1), 48, Math.PI, Math.PI]} />
        <meshStandardMaterial color={colours.carpet} roughness={1} />
      </mesh>
      <mesh position={[tx, 0.16, tz]} castShadow receiveShadow>
        <boxGeometry args={[0.6, 0.32, tableLength]} />
        <meshStandardMaterial color={colours.wood} roughness={0.7} />
      </mesh>
      <group position={[sx, 0, sz]}>
        <mesh position={[0, 0.2, 0]} castShadow>
          <boxGeometry args={[0.5, 0.4, 0.45]} />
          <meshStandardMaterial color={colours.wood} roughness={0.7} />
        </mesh>
        <mesh position={[0, 0.55, 0.2]} castShadow>
          <boxGeometry args={[0.56, 1.1, 0.08]} />
          <meshStandardMaterial color={colours.brass} roughness={0.4} metalness={0.5} />
        </mesh>
      </group>
    </>
  );
}

/** Seen from the gallery behind the curve, so the government benches are on the left, as in the seat strip. */
const VIEW = new THREE.Vector3(0, 0.78, -0.62).normalize();

function FitCamera({ view }: { view: Chamber3DView }) {
  const { camera, size, controls, invalidate } = useThree();
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const centre = new THREE.Vector3(0, 0, (view.minZ + view.maxZ) / 2);
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * (size.width / size.height));
    const margin = 0.6;
    const distance = Math.max((view.halfWidth + margin) / Math.tan(hHalf), (((view.maxZ - view.minZ) / 2) * VIEW.y + margin) / Math.tan(vHalf));
    camera.position.copy(VIEW).multiplyScalar(distance).add(centre);
    camera.lookAt(centre);
    const orbit = controls as unknown as { target: THREE.Vector3; minDistance: number; maxDistance: number; update: () => void } | null;
    if (orbit) {
      orbit.target.copy(centre);
      orbit.minDistance = distance * 0.5;
      orbit.maxDistance = distance * 1.4;
      orbit.update();
    }
    invalidate();
  }, [camera, size.width, size.height, view, controls, invalidate]);
  return null;
}

/** The background, and fog from about the chamber's far side so the floor fades instead of ending. */
function Backdrop({ colour, far }: { colour: string; far: number }) {
  const { scene, invalidate } = useThree();
  useEffect(() => {
    scene.background = new THREE.Color(colour);
    scene.fog = new THREE.Fog(colour, far * 0.9, far * 1.8);
    invalidate();
  }, [scene, colour, far, invalidate]);
  return null;
}

export default function ChamberScene({ chamber, view }: { chamber: ChamberView; view: Chamber3DView }) {
  const colours = useMemo(palette, []);
  const [hovered, setHovered] = useState<string | null>(null);
  const block = chamber.blocks.find((b) => b.partyId === hovered) ?? null;

  useEffect(() => () => { document.body.style.cursor = ""; }, []);
  const hover = (id: string | null) => {
    setHovered((was) => (was === id ? was : id));
    document.body.style.cursor = id ? "help" : "";
  };

  return (
    <>
      <Canvas frameloop="demand" shadows="percentage" dpr={[1, 2]} camera={{ position: [0, 8, -7], fov: 36, near: 0.1, far: 80 }} onPointerMissed={() => hover(null)}>
        <Backdrop colour={colours.well} far={Math.max(8, view.halfWidth * 2.6)} />
        <hemisphereLight args={["#f4f1ea", "#0b1a16", 1.1]} />
        <directionalLight
          position={[3, 9, -4]}
          intensity={1.4}
          color="#fff3de"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-view.halfWidth - 1}
          shadow-camera-right={view.halfWidth + 1}
          shadow-camera-top={view.maxZ + 1}
          shadow-camera-bottom={view.minZ - 1}
          shadow-bias={-0.0005}
        />
        <Furniture view={view} colours={colours} />
        <Benches seats={view.seats} colours={colours} onHover={hover} />
        <Members seats={view.seats} colours={colours} hovered={hovered} onHover={hover} />
        <OrbitControls makeDefault enablePan={false} minPolarAngle={0.25} maxPolarAngle={1.25} minAzimuthAngle={Math.PI - 1} maxAzimuthAngle={-Math.PI + 1} enableDamping />
        <FitCamera view={view} />
      </Canvas>
      <p className="chamber3d-caption small" aria-hidden>
        {block ? <><strong>{block.shortName}</strong> {block.name}: {block.seats} {block.seats === 1 ? "seat" : "seats"}, {block.role.toLowerCase()}{block.isPlayer ? " (you)" : ""}</> : "Point at a member to see their party. Drag to look around."}
      </p>
    </>
  );
}
