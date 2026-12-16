import { describe, expect, it } from "vitest";
import { coalitionSeats, formCoalition } from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

const centre = { economic: 0, social: 0 };
const neutral = (ideology = centre, relations: Record<string, number> = {}) => ({ ideology, relations });

describe("coalition formation", () => {
  it("sums coalition seats correctly", () => {
    expect(coalitionSeats({ a: 65, b: 42, c: 38 }, ["a", "b"])).toBe(107);
    expect(coalitionSeats({ a: 65 }, ["a", "missing"])).toBe(65);
  });

  it("lets a party with a majority govern alone", () => {
    const r = formCoalition({ a: 110, b: 90 }, 101, { a: neutral(), b: neutral() });
    expect(r).toMatchObject({ partyIds: ["a"], kind: "majority", seats: 110 });
  });

  it("forms minimal winning coalitions only", () => {
    const r = formCoalition({ a: 80, b: 30, c: 30, d: 60 }, 101, { a: neutral(), b: neutral(), c: neutral(), d: neutral() });
    expect(r.seats).toBeGreaterThanOrEqual(101);
    for (const p of r.partyIds.slice(1)) {
      expect(r.seats - ({ a: 80, b: 30, c: 30, d: 60 } as Record<string, number>)[p]!).toBeLessThan(101);
    }
  });

  it("respects vetoes between parties", () => {
    const parties = {
      a: neutral(centre, { b: -80 }),
      b: neutral(centre, { a: -80 }),
      c: neutral(),
    };
    const r = formCoalition({ a: 90, b: 60, c: 50 }, 101, parties);
    expect(r.partyIds).toEqual(["a", "c"]);
  });

  it("falls back to a minority government of the largest party", () => {
    const far = { economic: 1, social: 1 };
    const r = formCoalition({ a: 90, b: 60, c: 50 }, 101, {
      a: neutral(centre),
      b: neutral({ economic: -1, social: -1 }),
      c: neutral(far),
    });
    // b and c are too far from a and from each other: nobody can build a majority.
    expect(r).toMatchObject({ partyIds: ["a"], kind: "minority", seats: 90 });
  });

  it("gives the opening federal government a parliamentary majority (with its support parties)", () => {
    const game = newGame();
    const gov = game.federal.government!;
    const seats = coalitionSeats(game.federal.parliament.seats, [...gov.partyIds, ...gov.supportPartyIds]);
    expect(gov.kind).toBe("majority");
    expect(seats).toBeGreaterThanOrEqual(101);
    expect(gov.leadPartyId).toBe("sdp");
  });
});
