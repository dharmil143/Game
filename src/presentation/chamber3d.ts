/**
 * A legislature's chamber in 3D, as plain numbers for a front end: one seat per member, laid out on a horseshoe of
 * benches, in scene units. Derived from chamberView alone, so it follows whatever parties sit there (splits and
 * mergers included); nothing is stored and the layout is the same every time.
 *
 * The benches run along a U whose open end faces the Speaker. Walking the U from the Speaker's right:
 *
 *   right arm   z from ARM down to 0, at x = r                 (outward normal +x)
 *   the curve   (r cos φ, −r sin φ) for φ from 0 to π           (outward normal (cos φ, −sin φ))
 *   left arm    z from 0 up to ARM, at x = −r                  (outward normal −x)
 *
 * with columns every SPACING along it and ROWS benches deep, row i set i · ROW_GAP outward and i · ROW_RISE up.
 * Proportions: ARM = 1.2 r, so the U's length L = columns · SPACING = 2 · ARM + π r gives r = L / (2.4 + π).
 * Seats fill column by column, front bench first, in this order: the government side as chamberView lists it
 * (lead party, partners, support), then any vacant seats on the curve, then the opposition smallest first, so the
 * lead party sits nearest the Speaker on the right and the largest opposition party faces it on the left.
 */
import type { ChamberView, Side } from "./parliament.js";

export const CHAMBER3D = { spacing: 0.42, rowGap: 0.5, rowRise: 0.16, armRatio: 1.2, minRadius: 1 } as const;

export interface ChamberSeat {
  x: number;
  y: number;
  z: number;
  /** Turn about the vertical axis so the seat faces the floor of the house. */
  yaw: number;
  /** 0 is the front bench. */
  row: number;
  /** Null for a vacant seat. */
  partyId: string | null;
  slot: number;
  side: Side | null;
  isPlayer: boolean;
}

export interface Chamber3DView {
  seats: ChamberSeat[];
  rows: number;
  /** Radius of the front bench's curve, and the length of each arm. */
  radius: number;
  arm: number;
  /** Where the Speaker's chair stands, [x, z], and the table of the house. */
  speaker: readonly [number, number];
  table: readonly [number, number];
  /** The chamber's extent on the floor, for fitting a camera: x within ±halfWidth, z from minZ to maxZ. */
  halfWidth: number;
  minZ: number;
  maxZ: number;
}

/** Benches deep for a chamber of this size. */
export function benchRows(total: number): number {
  return total <= 50 ? 3 : total <= 100 ? 4 : 5;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export function chamber3dView(c: ChamberView): Chamber3DView {
  const { spacing, rowGap, rowRise, armRatio, minRadius } = CHAMBER3D;
  const government = c.blocks.filter((b) => b.side !== "opposition");
  const opposition = c.blocks.filter((b) => b.side === "opposition").slice().reverse();
  const filled = c.blocks.reduce((s, b) => s + b.seats, 0);
  const vacant = Math.max(0, c.totalSeats - filled);

  type Member = Pick<ChamberSeat, "partyId" | "slot" | "side" | "isPlayer">;
  const members: Member[] = [];
  for (const b of government) for (let i = 0; i < b.seats; i++) members.push({ partyId: b.partyId, slot: b.slot, side: b.side, isPlayer: b.isPlayer });
  for (let i = 0; i < vacant; i++) members.push({ partyId: null, slot: 0, side: null, isPlayer: false });
  for (const b of opposition) for (let i = 0; i < b.seats; i++) members.push({ partyId: b.partyId, slot: b.slot, side: b.side, isPlayer: b.isPlayer });

  const rows = benchRows(members.length);
  const columns = Math.max(1, Math.ceil(members.length / rows));
  const length = columns * spacing;
  const radius = Math.max(minRadius, length / (2 * armRatio + Math.PI));
  const arm = Math.max(0, (length - Math.PI * radius) / 2);

  /** A point on the front bench's line, and the outward normal there, `t` along from the Speaker's right. */
  const along = (t: number): { x: number; z: number; nx: number; nz: number } => {
    if (t < arm) return { x: radius, z: arm - t, nx: 1, nz: 0 };
    const u = t - arm;
    if (u < Math.PI * radius) {
      const phi = u / radius;
      return { x: radius * Math.cos(phi), z: -radius * Math.sin(phi), nx: Math.cos(phi), nz: -Math.sin(phi) };
    }
    return { x: -radius, z: u - Math.PI * radius, nx: -1, nz: 0 };
  };

  const seats: ChamberSeat[] = members.map((m, k) => {
    const column = Math.floor(k / rows);
    const row = k % rows;
    const p = along((column + 0.5) * (length / columns));
    return {
      x: r3(p.x + p.nx * row * rowGap),
      y: r3(row * rowRise),
      z: r3(p.z + p.nz * row * rowGap),
      yaw: r3(Math.atan2(-p.nx, -p.nz)),
      row,
      ...m,
    };
  });

  const outer = radius + (rows - 1) * rowGap + 0.4;
  return {
    seats,
    rows,
    radius: r3(radius),
    arm: r3(arm),
    speaker: [0, r3(arm + 0.9)],
    table: [0, r3(arm / 2)],
    halfWidth: r3(outer),
    minZ: r3(-outer),
    maxZ: r3(arm + 1.4),
  };
}
