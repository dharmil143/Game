"use client";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";

/**
 * The light both 3D scenes share, set so a face looking straight up shows its CSS token colour, as the flat views
 * do. The canvases render without tone mapping (`flat`), so a material's colour reaches the screen unchanged when
 * the light falling on it sums to π:
 *
 *   diffuse = albedo / π · (SKY + SUN · cos θ)      θ: angle between the face and the sun
 *
 * With the sun at SUN_AT, cos θ for an upward face is 9 / |SUN_AT| ≈ 0.815, so SKY + 0.815 · SUN ≈ π. Walls and the
 * sides of members get less, which is all the shading the scenes need. Both lights are near-white so hues stay true.
 */
const SUN_AT: [number, number, number] = [-4, 9, 5];
const UP_COS = SUN_AT[1] / Math.hypot(...SUN_AT);
const SKY = 1.35;
const SUN = (Math.PI - SKY) / UP_COS;

/** `reach`: how far from the origin the scene extends (the sun's shadow camera covers that much either way).
 * `mirror` puts the sun on the other side, for a camera looking north. */
export function Lighting({ reach, mirror = false }: { reach: number; mirror?: boolean }) {
  const r = reach + 1;
  const sun: [number, number, number] = mirror ? [-SUN_AT[0], SUN_AT[1], -SUN_AT[2]] : SUN_AT;
  return (
    <>
      <hemisphereLight args={["#ffffff", "#0b1a16", SKY]} />
      <directionalLight
        position={sun}
        intensity={SUN}
        color="#fffaf2"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-r}
        shadow-camera-right={r}
        shadow-camera-top={r}
        shadow-camera-bottom={-r}
        shadow-camera-far={60}
        shadow-bias={-0.0005}
      />
    </>
  );
}

/**
 * Lets a finger scroll the page over a scene. OrbitControls turns touch scrolling off on its element, which on a
 * phone would trap the page under a canvas that fills the screen; this hands vertical drags back to the page, so one
 * finger scrolls up and down and turns the camera side to side. Place it after the controls.
 */
export function LetPageScroll() {
  const controls = useThree((s) => s.controls) as { domElement?: HTMLElement | null } | null;
  useEffect(() => {
    const el = controls?.domElement;
    if (el) el.style.touchAction = "pan-y";
  }, [controls]);
  return null;
}
