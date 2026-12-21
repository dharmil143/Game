/**
 * The chamber in 3D (src/presentation/chamber3d.ts): one seat per member of every legislature, each party holding
 * exactly its own seats in one run of benches, government on the Speaker's right and the largest opposition party
 * facing the lead party, no two seats on top of each other, and the same layout every time. The layout reads only
 * chamberView, so parties that split or merge are just different blocks: tested with made-up chambers too.
 */
import { describe, expect, it } from "vitest";
import { chamber3dView, chamberOrder, chamberView, benchRows, divisionStage, type ChamberView, type DivisionView, type SeatBlock } from "../src/presentation/index.js";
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

describe("a division in the chamber", () => {
  const chamber = chamberView(newGame(), "federal");
  const party = (b: SeatBlock, whip: "yes" | "no" | "abstain", yes: number, no: number, abstain: number) =>
    ({ partyId: b.partyId, party: b.shortName, slot: b.slot, whip, yes, no, abstain, rebels: yes + no + abstain - { yes, no, abstain }[whip], isPlayer: b.isPlayer });
  // Government parties vote aye with a few rebels; the opposition votes no, one party splitting three ways.
  const parties = chamber.blocks.map((b, i) =>
    b.side !== "opposition" ? party(b, "yes", b.seats - 2, 1, 1)
    : i % 2 ? party(b, "no", 0, b.seats, 0)
    : party(b, "no", 2, b.seats - 3, 1));
  const sum = (k: "yes" | "no" | "abstain") => parties.reduce((s, p) => s + p[k], 0);
  const division: DivisionView = { yes: sum("yes"), no: sum("no"), abstain: sum("abstain"), passed: sum("yes") > sum("no"), parties };

  it("casts each party's votes from its own members, the same every time", () => {
    const stage = divisionStage(chamber, division, "bill-1");
    for (const p of parties) {
      const mine = stage.view.seats.map((s, i) => (s.partyId === p.partyId ? stage.votes[i] : null)).filter((v) => v !== null);
      expect(mine.filter((v) => v === "yes"), p.party).toHaveLength(p.yes);
      expect(mine.filter((v) => v === "no"), p.party).toHaveLength(p.no);
      expect(mine.filter((v) => v === "abstain"), p.party).toHaveLength(p.abstain);
    }
    expect(divisionStage(chamber, division, "bill-1")).toEqual(stage);
    // Which members rebel depends on the division, not on chance. (The fixture has parties with several possible
    // arrangements of their rebels; a division where every party votes as one would look the same under any key.)
    expect(divisionStage(chamber, division, "bill-2").votes).not.toEqual(stage.votes);
  });

  it("sends ayes to the Speaker's right, noes to the left, each to a place of their own behind the chair", () => {
    const stage = divisionStage(chamber, division, "bill-1");
    const taken = new Set<string>();
    stage.votes.forEach((v, i) => {
      const at = stage.lobbies[i];
      if (v === "yes" || v === "no") {
        expect(at).not.toBeNull();
        expect(Math.sign(at![0])).toBe(v === "yes" ? 1 : -1);
        expect(at![1]).toBeGreaterThan(stage.view.speaker[1]);
        expect(at![1]).toBeLessThanOrEqual(stage.maxZ);
        expect(taken.has(at!.join(","))).toBe(false);
        taken.add(at!.join(","));
      } else expect(at).toBeNull();
    });
    expect(taken.size).toBe(division.yes + division.no);
  });

  it("seats a vote taken before the house changed with the members who cast it", () => {
    const gone = { partyId: "merged-away", party: "OLD", slot: 6, whip: "no" as const, yes: 0, no: 7, abstain: 0, rebels: 0, isPlayer: false };
    const before: DivisionView = { ...division, no: division.no + 7, parties: [...parties, gone] };
    const stage = divisionStage(chamber, before, "old-bill");
    expect(stage.view.seats).toHaveLength(division.yes + division.no + division.abstain + 7);
    expect(stage.view.seats.filter((s) => s.partyId === "merged-away")).toHaveLength(7);
    expect(stage.chamber.blocks.find((b) => b.partyId === "merged-away")?.side).toBe("opposition");
  });

  it("steps every member down onto the floor of the house, in front of their own bench", () => {
    const view = chamber3dView(chamber);
    for (const s of view.seats) {
      // Inside the front bench's line: on the arms (z > 0) nearer the middle than the bench; on the curve, nearer its centre.
      expect(Math.abs(s.aisle[0])).toBeLessThan(view.radius);
      if (s.z > 0) {
        expect(Math.abs(s.aisle[0]), `seat at ${s.x},${s.z}`).toBeLessThan(Math.abs(s.x));
        expect(Math.sign(s.aisle[0])).toBe(Math.sign(s.x));
      } else {
        expect(Math.hypot(...s.aisle), `seat at ${s.x},${s.z}`).toBeLessThan(Math.hypot(s.x, s.z));
        expect(Math.hypot(...s.aisle)).toBeLessThan(view.radius);
      }
    }
  });

  it("seats the division with the lead party nearest the Speaker and the largest opposition party opposite", () => {
    const stage = divisionStage(chamber, division, "bill-1");
    const front = (id: string) => stage.view.seats.filter((s) => s.partyId === id && s.row === 0).sort((a, b) => b.z - a.z)[0]!;
    const lead = stage.chamber.blocks.find((b) => b.side === "lead")!;
    const largest = stage.chamber.blocks.filter((b) => b.side === "opposition").sort((a, b) => b.seats - a.seats)[0]!;
    expect(lead).toBeDefined();
    const [l, o] = [front(lead.partyId), front(largest.partyId)];
    expect(l.x).toBeGreaterThan(0);
    expect(o.x).toBeLessThan(0);
    // Both hold the front bench seat nearest the Speaker on their side.
    expect(l.z).toBe(Math.max(...stage.view.seats.filter((s) => s.row === 0 && s.x > 0).map((s) => s.z)));
    expect(o.z).toBe(Math.max(...stage.view.seats.filter((s) => s.row === 0 && s.x < 0).map((s) => s.z)));
  });
});
