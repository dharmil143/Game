"use client";
/**
 * A legislature's chamber in 3D: the horseshoe of benches chamber3dView lays out, one member per seat in their
 * party's colour, the Speaker's chair at the open end and the table of the house between the front benches. The
 * player's own benches are brass. Pointing at a member or their bench names the party in the caption; the table
 * below the scene says the same in full. Given a division, the house divides on cue: members walk to the aye lobby
 * on the Speaker's right and the no lobby on the left (divisionStage says who goes where). Benches and members are
 * instanced (two draw calls however large the house), and frames are drawn on demand. Display only: the layout
 * arrives from the presentation layer.
 */
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { Chamber3DView, ChamberSeat, ChamberView } from "../../../../presentation/index";
import { STAGE_WORDS, seatBlockCaption } from "../../../../presentation/stage3d";
import { prefersReducedMotion, resolveColour } from "./colours";

const BENCH = { width: 0.36, depth: 0.34, height: 0.12 };
const MEMBER = { radius: 0.095, length: 0.14 };

type Palette = Record<"well" | "floor" | "carpet" | "wood" | "brass" | "ink" | "aye" | "no", string>;

function palette(): Palette {
  return {
    well: resolveColour("var(--color-well)"),
    floor: resolveColour("var(--color-paper-2)"),
    carpet: resolveColour("var(--color-chamber)"),
    wood: resolveColour("color-mix(in oklab, var(--color-accent-deep) 35%, var(--color-paper-3))"),
    brass: resolveColour("var(--color-accent-deep)"),
    ink: resolveColour("var(--color-ink)"),
    aye: resolveColour("var(--color-aye-soft)"),
    no: resolveColour("var(--color-no-soft)"),
  };
}

const UP = new THREE.Vector3(0, 1, 0);
const seatMatrix = (m: THREE.Matrix4, s: ChamberSeat, lift: number, scaleY = 1) =>
  m.compose(new THREE.Vector3(s.x, lift, s.z), new THREE.Quaternion().setFromAxisAngle(UP, s.yaw), new THREE.Vector3(1, scaleY, 1));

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

/** A division to act out: each seat's vote and lobby place (from divisionStage), and how far behind the chair it reaches. */
export interface DivisionPlay {
  votes: Array<"yes" | "no" | "abstain" | null>;
  lobbies: Array<readonly [number, number] | null>;
  maxZ: number;
}

/** Seconds for the whole house to divide, and the share of it over which members set off (front of the U first). */
const DIVIDE = { seconds: 5, stagger: 0.35, stepDown: 0.2 };
const smooth = (t: number) => t * t * (3 - 2 * t);
const STANDING = MEMBER.radius + MEMBER.length / 2;

/**
 * The members, one per filled seat, in party colours; the hovered party is lit. When `run` changes to a positive
 * count the house divides: each member steps down to the floor in front of their bench, then walks to their place in
 * the lobby, the front of the U setting off first; abstainers stay seated and dim. `run` back to 0 seats everyone.
 * Reduced motion goes straight to the end.
 */
function Members({ seats, colours, hovered, onHover, division, run, snap, onDone }: {
  seats: ChamberSeat[];
  colours: Palette;
  hovered: string | null;
  onHover: (partyId: string | null) => void;
  division: DivisionPlay | null;
  run: number;
  snap: boolean;
  onDone: () => void;
}) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  /** Seat indices of the members (vacant seats have none). */
  const filled = useMemo(() => seats.flatMap((s, i) => (s.partyId !== null ? [i] : [])), [seats]);
  const tones = useMemo(() => {
    const out: Record<number, THREE.Color> = {};
    for (const i of filled) out[seats[i]!.slot] ??= new THREE.Color(resolveColour(`var(--s${seats[i]!.slot})`));
    return out;
  }, [seats, filled]);
  const { invalidate } = useThree();
  const progress = useRef(0);
  const playing = useRef(false);

  const place = (m: THREE.Matrix4, at: number) => {
    const im = mesh.current!;
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    filled.forEach((seatIndex, i) => {
      const s = seats[seatIndex]!;
      const seatY = s.y + BENCH.height + STANDING;
      const lobby = division?.lobbies[seatIndex] ?? null;
      q.setFromAxisAngle(UP, s.yaw);
      if (!lobby || at <= 0) p.set(s.x, seatY, s.z);
      else {
        const delay = (seatIndex / Math.max(1, seats.length)) * DIVIDE.stagger;
        const u = Math.min(1, Math.max(0, (at * (1 + DIVIDE.stagger) - delay)));
        if (u < DIVIDE.stepDown) {
          const k = smooth(u / DIVIDE.stepDown);
          p.set(s.x + (s.aisle[0] - s.x) * k, seatY + (STANDING - seatY) * k + Math.sin(Math.PI * k) * 0.08, s.z + (s.aisle[1] - s.z) * k);
        } else {
          const k = smooth((u - DIVIDE.stepDown) / (1 - DIVIDE.stepDown));
          p.set(s.aisle[0] + (lobby[0] - s.aisle[0]) * k, STANDING + Math.abs(Math.sin(k * Math.PI * 9)) * 0.03, s.aisle[1] + (lobby[1] - s.aisle[1]) * k);
        }
      }
      im.setMatrixAt(i, m.compose(p, q, one));
    });
    im.instanceMatrix.needsUpdate = true;
  };

  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    im.count = filled.length;
    if (run > 0 && division) {
      progress.current = snap ? 1 : 0;
      playing.current = !snap;
      if (snap) onDone();
    } else {
      progress.current = 0;
      playing.current = false;
    }
    place(new THREE.Matrix4(), progress.current);
    im.computeBoundingSphere();
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filled, run, division, snap]);

  useFrame((state, dt) => {
    if (!playing.current || !mesh.current) return;
    progress.current = Math.min(1, progress.current + dt / DIVIDE.seconds);
    place(new THREE.Matrix4(), progress.current);
    if (progress.current >= 1) {
      playing.current = false;
      mesh.current.computeBoundingSphere();
      onDone();
    } else state.invalidate();
  });

  useLayoutEffect(() => {
    const im = mesh.current;
    if (!im) return;
    const c = new THREE.Color();
    const white = new THREE.Color(colours.ink);
    const divided = run > 0 && !!division;
    filled.forEach((seatIndex, i) => {
      const s = seats[seatIndex]!;
      c.copy(tones[s.slot]!);
      if (divided && division!.votes[seatIndex] === "abstain") c.multiplyScalar(0.35);
      if (hovered && s.partyId !== hovered) c.multiplyScalar(0.45);
      if (hovered && s.partyId === hovered) c.lerp(white, 0.18);
      im.setColorAt(i, c);
    });
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    invalidate();
  }, [seats, filled, tones, hovered, colours, invalidate, run, division]);

  const at = (e: ThreeEvent<PointerEvent>) => (e.instanceId === undefined ? null : seats[filled[e.instanceId]!]?.partyId ?? null);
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

/** Backs the camera off until the chamber (and the lobbies, up to `maxZ`) fits the canvas, and starts the fog
 * beyond it, so the floor fades out behind the chamber instead of ending. */
function FitCamera({ view, maxZ }: { view: Chamber3DView; maxZ: number }) {
  const { camera, size, controls, scene, invalidate } = useThree();
  // A layout effect: the camera and fog are set before the first frame is drawn, so it never shows unfogged.
  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    const centre = new THREE.Vector3(0, 0, (view.minZ + maxZ) / 2);
    const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
    const hHalf = Math.atan(Math.tan(vHalf) * (size.width / size.height));
    const margin = 0.6;
    const distance = Math.max((view.halfWidth + margin) / Math.tan(hHalf), (((maxZ - view.minZ) / 2) * VIEW.y + margin) / Math.tan(vHalf));
    camera.position.copy(VIEW).multiplyScalar(distance).add(centre);
    camera.lookAt(centre);
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = distance * 1.15;
      scene.fog.far = distance * 2.4;
    }
    const orbit = controls as unknown as { target: THREE.Vector3; minDistance: number; maxDistance: number; update: () => void } | null;
    if (orbit) {
      orbit.target.copy(centre);
      orbit.minDistance = distance * 0.5;
      orbit.maxDistance = distance * 1.4;
      orbit.update();
    }
    invalidate();
  }, [camera, size.width, size.height, view, maxZ, controls, scene, invalidate]);
  return null;
}

/** The two lobbies' floors behind the Speaker's chair: aye on the right, no on the left. */
function Lobbies({ division, colours }: { division: DivisionPlay; colours: Palette }) {
  const extent = (sign: 1 | -1) => {
    const xs = division.lobbies.filter((l): l is readonly [number, number] => !!l && Math.sign(l[0]) === sign);
    if (!xs.length) return null;
    const [x0, x1] = [Math.min(...xs.map((l) => l[0])), Math.max(...xs.map((l) => l[0]))];
    const [z0, z1] = [Math.min(...xs.map((l) => l[1])), Math.max(...xs.map((l) => l[1]))];
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0 + 0.34, d: z1 - z0 + 0.34 };
  };
  return (
    <>
      {([[1, colours.aye], [-1, colours.no]] as const).map(([sign, colour]) => {
        const e = extent(sign);
        return e && (
          <mesh key={sign} rotation={[-Math.PI / 2, 0, 0]} position={[e.x, 0.004, e.z]} receiveShadow>
            <planeGeometry args={[e.w, e.d]} />
            <meshStandardMaterial color={colour} roughness={1} />
          </mesh>
        );
      })}
    </>
  );
}

/** The background, and fog in the same colour. FitCamera sets how far away the fog starts; a change of colour
 * keeps that distance. */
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

export default function ChamberScene({ chamber, view, division = null, run = 0, onDone, idle = STAGE_WORDS.chamber.idle }: {
  chamber: ChamberView;
  view: Chamber3DView;
  /** A division to act out when `run` is positive. */
  division?: DivisionPlay | null;
  run?: number;
  onDone?: () => void;
  /** The caption when nobody is pointed at. */
  idle?: string;
}) {
  const snap = useMemo(prefersReducedMotion, []);
  const maxZ = division ? Math.max(view.maxZ, division.maxZ) : view.maxZ;
  const colours = useMemo(palette, []);
  const [hovered, setHovered] = useState<string | null>(null);
  const block = chamber.blocks.find((b) => b.partyId === hovered) ?? null;
  const caption = block ? seatBlockCaption(block) : null;

  useEffect(() => () => { document.body.style.cursor = ""; }, []);
  const hover = (id: string | null) => {
    setHovered((was) => (was === id ? was : id));
    document.body.style.cursor = id ? "help" : "";
  };

  return (
    <>
      <Canvas frameloop="demand" shadows="percentage" dpr={[1, 2]} camera={{ position: [0, 8, -7], fov: 36, near: 0.1, far: 80 }} onPointerMissed={() => hover(null)}>
        <Backdrop colour={colours.well} />
        <hemisphereLight args={["#f4f1ea", "#0b1a16", 1.1]} />
        <directionalLight
          position={[3, 9, -4]}
          intensity={1.4}
          color="#fff3de"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-view.halfWidth - 1}
          shadow-camera-right={view.halfWidth + 1}
          shadow-camera-top={maxZ + 1}
          shadow-camera-bottom={view.minZ - 1}
          shadow-bias={-0.0005}
        />
        <Furniture view={view} colours={colours} />
        <Benches seats={view.seats} colours={colours} onHover={hover} />
        {division && <Lobbies division={division} colours={colours} />}
        <Members seats={view.seats} colours={colours} hovered={hovered} onHover={hover} division={division} run={run} snap={snap} onDone={() => onDone?.()} />
        <OrbitControls makeDefault enablePan={false} minPolarAngle={0.25} maxPolarAngle={1.25} minAzimuthAngle={Math.PI - 1} maxAzimuthAngle={-Math.PI + 1} enableDamping />
        <FitCamera view={view} maxZ={maxZ} />
      </Canvas>
      <p className="chamber3d-caption small" aria-hidden>
        {caption ? <><strong>{caption.party}</strong> {caption.detail}</> : idle}
      </p>
    </>
  );
}
