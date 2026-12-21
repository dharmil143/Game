/**
 * The chamber in 3D (src/presentation/chamber3d.ts): one seat per member of every legislature, each party holding
 * exactly its own seats in one run of benches, government on the Speaker's right and the largest opposition party
 * facing the lead party, no two seats on top of each other, and the same layout every time. The layout reads only
 * chamberView, so parties that split or merge are just different blocks: tested with made-up chambers too.
 */
import { describe, expect, it } from "vitest";
import { chamber3dView, chamberOrder, chamberView, benchRows, type ChamberView, type SeatBlock } from "../src/presentation/index.js";
import { newGame, setFederalSeats } from "./helpers.js";

function check(c: ChamberView): void {
  const view = chamber3dView(c);
  expect(view.seats, c.title).toHaveLength(Math.max(c.totalSeats, c.blocks.reduce((s, b) => s + b.seats, 0)));
  for (const b of c.blocks) expect(view.seats.filter((s) => s.partyId === b.partyId), `${c.title} ${b.shortName}`).toHaveLength(b.seats);
  expect(view.rows).toBe(benchRows(view.seats.length));

  // No two seats closer than a bench's width.
  for (let i = 0; i < view.seats.length; i++) for (let j = i + 1; j < view.seats.length; j++) {
    const a = view.seats[i]!, b = view.seats[j]!;
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), `${c.title} seats ${i} and ${j}`).toBeGreaterThan(0.3);
  }
  // Every seat within the stated extent, behind the Speaker's chair.
  for (const s of view.seats) {
    expect(Math.abs(s.x)).toBeLessThanOrEqual(view.halfWidth);
    expect(s.z).toBeGreaterThanOrEqual(view.minZ);
    expect(s.z).toBeLessThan(view.speaker[1]);
  }
  expect(chamber3dView(c)).toEqual(view);
}

describe("the chamber in 3D", () => {
  it("seats every member of every legislature", () => {
    const g = newGame();
    for (const j of chamberOrder(g)) check(chamberView(g, j));
  });

  it("puts the lead party nearest the Speaker on the right and the largest opposition party facing it", () => {
    const g = newGame();
    setFederalSeats(g, { lib: 62, cu: 45, sdp: 48, green: 20, wp: 15, nrp: 10 });
    const c = chamberView(g, "federal");
    const view = chamber3dView(c);
    const front = (id: string) => view.seats.filter((s) => s.partyId === id && s.row === 0).sort((a, b) => b.z - a.z)[0]!;
    const lead = c.blocks.find((b) => b.side === "lead");
    if (lead) {
      expect(front(lead.partyId).x).toBeGreaterThan(0);
      const opposition = c.blocks.filter((b) => b.side === "opposition").sort((a, b) => b.seats - a.seats)[0]!;
      expect(front(opposition.partyId).x).toBeLessThan(0);
      expect(front(opposition.partyId).z).toBeCloseTo(front(lead.partyId).z, 0);
    }
  });

  it("follows whatever parties sit in the chamber", () => {
    const block = (partyId: string, seats: number, side: SeatBlock["side"], slot: number): SeatBlock =>
      ({ partyId, shortName: partyId.toUpperCase(), name: partyId, seats, slot, side, role: side, isPlayer: false });
    const base = chamberView(newGame(), "federal");
    // A breakaway takes seats from the lead party; then two opposition parties merge; then the house is part empty.
    const split: ChamberView = { ...base, totalSeats: 101, blocks: [block("a", 40, "lead", 1), block("b", 11, "partner", 2), block("c", 30, "opposition", 3), block("new", 12, "opposition", 7), block("d", 8, "opposition", 4)] };
    const merged: ChamberView = { ...split, blocks: [block("a", 40, "lead", 1), block("b", 11, "partner", 2), block("c+d", 50, "opposition", 3)] };
    const vacancies: ChamberView = { ...merged, totalSeats: 105 };
    for (const c of [split, merged, vacancies]) check(c);
    expect(chamber3dView(vacancies).seats.filter((s) => s.partyId === null)).toHaveLength(4);
    check({ ...base, totalSeats: 1, blocks: [block("solo", 1, "lead", 1)] });
    check({ ...base, totalSeats: 0, blocks: [] });
  });
});
