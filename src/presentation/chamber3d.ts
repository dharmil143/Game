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
import type { ChamberView, DivisionView, SeatBlock, Side } from "./parliament.js";

export const CHAMBER3D = { spacing: 0.42, rowGap: 0.5, rowRise: 0.16, armRatio: 1.2, minRadius: 1 } as const;
/** How far in front of the front bench's line the floor of the house is walked. */
const AISLE = 0.42;

export interface ChamberSeat {
  x: number;
  y: number;
  z: number;
  /** Turn about the vertical axis so the seat faces the floor of the house. */
  yaw: number;
  /** 0 is the front bench. */
  row: number;
  /** The point on the floor of the house in front of this seat's bench, [x, z]: where its member steps down to. */
  aisle: readonly [number, number];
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
      aisle: [r3(p.x - p.nx * AISLE), r3(p.z - p.nz * AISLE)],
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

// --- Divisions ---------------------------------------------------------------------------------------

/**
 * A division, staged in the chamber: who votes which way, seat by seat, and where each member stands in the lobbies.
 *
 * The house is seated from the division itself (each party's ayes, noes and abstentions add up to the seats it held
 * when the vote was taken), with sides from the chamber as it stands now, so a vote taken before an election, a
 * split or a merger is still drawn with the members who cast it. Only members are seated: seats vacant at the time
 * were not part of the vote and are not drawn, so the house's size (and majority) here is the number who voted.
 * divisionChamber lists the opposition largest first, as chamberView does; chamber3dView then seats it smallest
 * first, which puts the largest opposition party opposite the lead party (tests/chamber3d.test.ts pins this). Within a party, which members defied the whip is
 * not recorded, so the rebels are picked by a hash of the division's key and the seat: the same every time, never
 * random. Members who vote aye go to the lobby on the Speaker's right (x > 0), noes to the left, both behind the
 * Speaker's chair, filling rows of LOBBY.columns from the chair outward in seat order (so parties keep together);
 * abstainers stay in their seats.
 */
export const LOBBY = { spacing: 0.3, gap: 0.7, centre: 0.35 } as const;

export type Vote = "yes" | "no" | "abstain";

export interface DivisionStage {
  /** The chamber as seated for this division. */
  chamber: ChamberView;
  view: Chamber3DView;
  /** Each seat's vote, in view.seats order (null for a vacant seat). */
  votes: Array<Vote | null>;
  /** Where each seat's member stands once the house has divided, [x, z] (null: stays seated). */
  lobbies: Array<readonly [number, number] | null>;
  /** How far behind the Speaker the lobbies reach, for fitting a camera. */
  maxZ: number;
  yes: number;
  no: number;
  abstain: number;
  passed: boolean;
  /** The result in a sentence: "Ayes 101, noes 95, 4 abstaining: carried." */
  summary: string;
}

/** FNV-1a over a string, as an unsigned 32-bit integer. */
function hash(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The chamber with each party holding the seats it voted with. */
export function divisionChamber(chamber: ChamberView, d: DivisionView): ChamberView {
  const now = new Map(chamber.blocks.map((b) => [b.partyId, b]));
  const order: Record<Side, number> = { lead: 0, partner: 1, support: 2, opposition: 3 };
  const blocks = d.parties
    .map((p): SeatBlock => {
      const seats = p.yes + p.no + p.abstain;
      const was = now.get(p.partyId);
      return was ? { ...was, seats } : { partyId: p.partyId, shortName: p.party, name: p.party, seats, slot: p.slot, side: "opposition", role: "Opposition", isPlayer: p.isPlayer };
    })
    .filter((b) => b.seats > 0)
    .sort((a, b) => order[a.side] - order[b.side] || b.seats - a.seats || (a.partyId < b.partyId ? -1 : 1));
  const total = blocks.reduce((s, b) => s + b.seats, 0);
  return { ...chamber, blocks, totalSeats: total, majority: Math.floor(total / 2) + 1 };
}

export function divisionStage(chamber: ChamberView, d: DivisionView, key: string): DivisionStage {
  const seated = divisionChamber(chamber, d);
  const view = chamber3dView(seated);
  const votes: Array<Vote | null> = view.seats.map(() => null);

  for (const p of d.parties) {
    const mine = view.seats.map((s, i) => [s, i] as const).filter(([s]) => s.partyId === p.partyId)
      .map(([, i]) => i)
      .sort((a, b) => hash(`${key}|${p.partyId}|${a}`) - hash(`${key}|${p.partyId}|${b}`) || a - b);
    // Rebels first in hash order, then everyone else with the whip.
    const plan: Vote[] = [];
    for (const v of ["yes", "no", "abstain"] as const) if (v !== p.whip) for (let i = 0; i < p[v]; i++) plan.push(v);
    for (let i = 0; i < p[p.whip]; i++) plan.push(p.whip);
    mine.forEach((seat, i) => { votes[seat] = plan[i] ?? p.whip; });
  }

  const columns = Math.max(4, Math.floor((view.halfWidth - LOBBY.centre) / LOBBY.spacing));
  const counters = { yes: 0, no: 0 };
  const lobbyZ = view.speaker[1] + LOBBY.gap;
  let maxZ = view.maxZ;
  const lobbies = votes.map((v): readonly [number, number] | null => {
    if (v !== "yes" && v !== "no") return null;
    const i = counters[v]++;
    const x = (LOBBY.centre + (i % columns) * LOBBY.spacing) * (v === "yes" ? 1 : -1);
    const z = lobbyZ + Math.floor(i / columns) * LOBBY.spacing;
    maxZ = Math.max(maxZ, z + 0.4);
    return [r3(x), r3(z)];
  });

  const summary = `Ayes ${d.yes}, noes ${d.no}${d.abstain ? `, ${d.abstain} abstaining` : ""}: ${d.passed ? "carried" : "defeated"}.`;
  return { chamber: seated, view, votes, lobbies, maxZ: r3(maxZ), yes: d.yes, no: d.no, abstain: d.abstain, passed: d.passed, summary };
}
