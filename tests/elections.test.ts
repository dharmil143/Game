import { describe, expect, it } from "vitest";
import { checkInvariants, dhondt, processTurns, statesOf } from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

describe("D'Hondt allocation", () => {
  it("matches a textbook example", () => {
    // 7 seats; votes A 100k, B 80k, C 30k, D 20k → A 3, B 3, C 1, D 0
    expect(dhondt({ a: 100_000, b: 80_000, c: 30_000, d: 20_000 }, 7)).toEqual({ a: 3, b: 3, c: 1, d: 0 });
  });

  it("excludes parties below the threshold", () => {
    const seats = dhondt({ a: 0.6, b: 0.36, c: 0.04 }, 50, 0.05);
    expect(seats.c).toBe(0);
    expect(seats.a! + seats.b!).toBe(50);
  });

  it("always allocates exactly the number of seats", () => {
    for (const n of [1, 11, 41, 91, 200]) {
      const seats = dhondt({ a: 0.31, b: 0.2, c: 0.19, d: 0.12, e: 0.1, f: 0.08 }, n);
      expect(Object.values(seats).reduce((x, y) => x + y, 0)).toBe(n);
    }
  });
});

describe("elections during play", () => {
  // 30 quarters covers the federal election (turn 12 and 28) and every state election at least once.
  const end = processTurns(newGame("elections"), 30, () => [], { autopilot: true });
  const held = end.history.flatMap((h) => h.events.filter((e) => e.kind === "electionHeld"));

  it("keeps every legislature at its full size", () => {
    expect(checkInvariants(end)).toEqual([]);
    for (const e of end.elections) {
      expect(Object.values(e.seats).reduce((x, y) => x + y, 0)).toBe(e.totalSeats);
    }
  });

  it("holds federal elections every 16 quarters", () => {
    expect(held.filter((e) => e.jurisdictionId === "federal").map((e) => e.turn)).toEqual([12, 28]);
    expect(end.federal.nextElectionTurn).toBe(44);
  });

  it("runs state elections on their own independent calendars", () => {
    for (const s of statesOf(end)) {
      const turns = held.filter((e) => e.jurisdictionId === s.id).map((e) => e.turn);
      expect(turns.length).toBeGreaterThan(0);
      expect(turns).not.toContain(12);
    }
    const highlands = held.filter((e) => e.jurisdictionId === "highlands").map((e) => e.turn);
    expect(highlands).toEqual([2, 22]); // 20-quarter term
  });

  it("produces vote shares that sum to one", () => {
    for (const e of end.elections) {
      expect(Object.values(e.votes).reduce((x, y) => x + y, 0)).toBeCloseTo(1, 9);
    }
  });
});
