import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  federalDebtToGdp,
  gdpPerCapita,
  getScenario,
  nationalGdp,
  nationalPopulation,
  nationalSupport,
  nationalUnemployment,
  statesOf,
} from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

describe("initial world", () => {
  const game = newGame();
  const config = getScenario("veridia");

  it("is internally consistent", () => {
    expect(checkInvariants(game)).toEqual([]);
  });

  it("state populations sum exactly to the national population", () => {
    expect(nationalPopulation(game)).toBe(32_500_000);
    for (const s of statesOf(game)) expect(Number.isInteger(s.economy.population)).toBe(true);
  });

  it("state GDPs reconcile with national GDP", () => {
    expect(nationalGdp(game)).toBeCloseTo(285e9, -1);
    expect(gdpPerCapita(game)).toBeCloseTo(8769.2, 0);
  });

  it("matches the national headline indicators", () => {
    expect(nationalUnemployment(game)).toBeCloseTo(7.2, 9);
    expect(game.economy.inflation).toBe(4.1);
    expect(federalDebtToGdp(game)).toBeCloseTo(0.62, 9);
    expect(game.federal.approval).toBe(48);
  });

  it("has eight distinct states rather than identical copies", () => {
    const states = statesOf(game);
    expect(states.map((s) => s.name).sort()).toEqual(
      ["Centralia", "Coastland", "Eastland", "Highlands", "Northland", "Riverland", "Southland", "Westland"],
    );
    const perCapita = new Set(states.map((s) => Math.round(s.economy.gdp / s.economy.population)));
    const unemployment = new Set(states.map((s) => s.economy.unemployment.toFixed(2)));
    expect(perCapita.size).toBe(8);
    expect(unemployment.size).toBe(8);
  });

  it("seats the configured 200-member federal parliament", () => {
    expect(game.federal.parliament.seats).toMatchObject({ sdp: 65, lib: 42, cu: 38, green: 22, wp: 18, nrp: 15 });
    expect(game.federal.parliament.majority).toBe(101);
  });

  it("matches configured national support among national parties", () => {
    // Configured shares are shares of the national parties' vote. Regional parties take their home-state
    // vote unevenly from the national parties, so the match is to within half a point.
    const support = nationalSupport(game);
    const national = config.parties.filter((x) => x.scope === "national");
    const total = national.reduce((s, p) => s + (support[p.id] ?? 0), 0);
    for (const p of national) expect((support[p.id] ?? 0) / total).toBeCloseTo(p.initialNationalSupport, 2);
  });

  it("preserves the configured opening federal seat distribution exactly", () => {
    for (const p of config.parties) expect(game.federal.parliament.seats[p.id]).toBe(p.initialFederalSeats);
  });

  it("gives every legislature a government", () => {
    expect(game.federal.government).not.toBeNull();
    for (const s of statesOf(game)) expect(s.government).not.toBeNull();
  });

  it("limits regional parties to their home state", () => {
    for (const s of statesOf(game)) {
      expect("hrl" in s.support).toBe(s.id === "highlands");
      expect("cpa" in s.support).toBe(s.id === "coastland");
    }
  });

  it("lets federal and state governments be led by different parties", () => {
    const stateLeads = new Set(statesOf(game).map((s) => s.government?.leadPartyId));
    expect(stateLeads.size).toBeGreaterThan(1);
  });

  it("rejects an invalid scenario", async () => {
    const { validateScenario } = await import("../src/simulation/config/schema.js");
    const broken = structuredClone(config);
    const first = broken.parties[0];
    if (first) first.initialFederalSeats += 1;
    expect(() => validateScenario(broken)).toThrow(/seats total 201/);
  });
});
