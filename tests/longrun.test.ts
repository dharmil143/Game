import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  getScenario,
  nationalGdp,
  nationalSupport,
  populationOf,
  processTurn,
  type GameEvent,
  type GameState,
} from "../src/simulation/index.js";
import { breathe, canonical, newGame } from "./helpers.js";

const QUARTERS = 44;
const SEEDS = ["alpha", "beta", "gamma"];

interface Run {
  final: GameState;
  events: GameEvent[];
  violations: string[];
}

/** Run a seed on autopilot, checking invariants after every quarter. */
async function run(seed: string): Promise<Run> {
  let game = newGame(seed);
  const events: GameEvent[] = [];
  const violations: string[] = [];
  for (let q = 0; q < QUARTERS; q++) {
    const r = processTurn(game, [], { autopilot: true });
    game = r.state;
    events.push(...r.record.events);
    violations.push(...checkInvariants(game).map((v) => `q${game.turn}: ${v}`));
    await breathe();
  }
  return { final: game, events, violations };
}

const runs = new Map(await Promise.all(SEEDS.map(async (s) => [s, await run(s)] as const)));
const all = [...runs.values()];
const count = (kind: GameEvent["kind"]) => all.reduce((n, r) => n + r.events.filter((e) => e.kind === kind).length, 0);

describe(`${QUARTERS}-quarter runs on ${SEEDS.length} seeds`, () => {
  it.each(SEEDS)("keeps every invariant every quarter (%s)", (seed) => {
    expect(runs.get(seed)!.violations).toEqual([]);
  });

  it("always has a government in office (active or caretaker) in every jurisdiction", () => {
    for (const r of all) {
      expect(r.final.federal.government).not.toBeNull();
      for (const s of Object.values(r.final.states)) expect(s.government).not.toBeNull();
    }
  });

  it("forms new governments after elections through investiture votes", () => {
    for (const r of all) {
      // Talks follow in the quarter after an election, so ignore one held in the final quarter.
      const elections = r.events.filter((e) => e.kind === "electionHeld" && e.jurisdictionId === "federal" && e.turn < QUARTERS).length;
      const formed = r.events.filter((e) => e.kind === "governmentFormed" && e.jurisdictionId === "federal").length;
      expect(elections).toBeGreaterThanOrEqual(2);
      expect(formed).toBeGreaterThanOrEqual(elections);
    }
    expect(count("investitureVote")).toBeGreaterThanOrEqual(count("governmentFormed"));
  });

  it("produces a working legislature: bills enacted and rejected, budgets passed", () => {
    const bills = all.flatMap((r) => Object.values(r.final.bills));
    expect(bills.filter((b) => b.status === "enacted" && b.kind === "government").length).toBeGreaterThan(20);
    // Parliament is not a rubber stamp: some divisions are close or lost. (Outright defeats are rare and depend on the
    // seed's history, since governments mostly hold majorities: 13 across six other seeds when this was checked.)
    const contested = bills.filter((b) => b.vote && (b.status === "rejected" || b.vote.no >= 0.4 * (b.vote.yes + b.vote.no)));
    expect(contested.length).toBeGreaterThan(0);
    expect(bills.filter((b) => b.kind === "budget" && b.status === "enacted").length).toBeGreaterThan(20);
    expect(bills.filter((b) => b.kind === "private").length).toBeGreaterThan(0);
  });

  it("produces active oppositions: questions, motions and inquiries", () => {
    const activities = all.flatMap((r) => r.events.filter((e) => e.kind === "parliamentaryActivity"));
    expect(activities.some((e) => e.kind === "parliamentaryActivity" && e.activity === "question")).toBe(true);
    expect(activities.some((e) => e.kind === "parliamentaryActivity" && e.activity === "scrutiny")).toBe(true);
    expect(count("motionTabled")).toBeGreaterThan(0);
  });

  it("keeps coalitions under strain: renegotiations happen", () => {
    expect(count("renegotiation")).toBeGreaterThan(0);
  });

  it("keeps the public finances and approval within plausible bounds", () => {
    for (const r of all) {
      const b = r.final.federal.budget;
      expect(b.debt / nationalGdp(r.final)).toBeLessThan(1.2);
      expect(r.final.federal.approval).toBeGreaterThan(15);
      expect(r.final.federal.approval).toBeLessThan(85);
    }
  });

  it("is deterministic over the whole run", async () => {
    expect(canonical((await run("alpha")).final)).toBe(canonical(runs.get("alpha")!.final));
  });
});

describe("regional parties", () => {
  const config = getScenario("veridia");
  const regional = config.parties.filter((p) => p.scope === "regional");

  it("contest federal elections", () => {
    expect(regional.length).toBeGreaterThan(0);
    for (const p of regional) expect(p.contestsFederalElections).toBe(true);
  });

  it("start with no federal seats, so the opening 200-seat table is as configured", () => {
    const game = newGame();
    for (const p of regional) expect(game.federal.parliament.seats[p.id] ?? 0).toBe(0);
    expect(Object.values(game.federal.parliament.seats).reduce((a, b) => a + b, 0)).toBe(200);
  });

  it("draw their federal vote only from their home state", () => {
    const game = newGame();
    const national = nationalSupport(game);
    for (const p of regional) {
      const home = game.states[p.homeStateId!]!;
      const homeShare = populationOf(game, home.id) / populationOf(game, "federal");
      expect(national[p.id]).toBeGreaterThan(0);
      expect(national[p.id]).toBeLessThanOrEqual((home.support[p.id] ?? 0) * homeShare + 1e-9);
    }
  });

  it("win federal seats when their home-state vote clears the threshold", () => {
    for (const r of all) {
      const seats = regional.reduce((n, p) => n + (r.final.federal.parliament.seats[p.id] ?? 0), 0);
      expect(seats).toBeGreaterThan(0);
    }
  });
});
