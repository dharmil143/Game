import { describe, expect, it } from "vitest";
import {
  BILL_TEMPLATES,
  canActOn,
  canFund,
  canLevy,
  checkInvariants,
  consolidatedSpending,
  getScenario,
  governmentOf,
  nationalDemand,
  nationalGdp,
  nationalSectorGdp,
  processTurn,
  revenueByTax,
  sectorGdp,
  SECTORS,
  statesOf,
  taxBase,
  taxRate,
  total,
  validateActions,
  type GameState,
} from "../src/simulation/index.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { updateServices } from "../src/simulation/modules/services/update.js";
import { groupResponse, type Conditions } from "../src/simulation/modules/opinion/groups.js";
import { withinFiscalPowers } from "../src/simulation/modules/economy/fiscal.js";
import { canonical, newGame } from "./helpers.js";

const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const governing = () => newGame("test-seed", { kind: "existing", partyId: "sdp" });
const played = (quarters: number, seed = "test-seed") => {
  let g = newGame(seed);
  for (let q = 0; q < quarters; q++) g = processTurn(g, [], { autopilot: true }).state;
  return g;
};

describe("national accounts", () => {
  const games = [newGame(), played(12)];

  it.each([0, 1])("holds GDP = C + I + G + X − M in every state and nationally (game %i)", (i) => {
    const g = games[i]!;
    for (const s of statesOf(g)) {
      const d = s.economy.demand;
      expect(d.consumption + d.investment + d.government + d.exports - d.imports).toBeCloseTo(1, 9);
    }
    const n = nationalDemand(g);
    expect(n.consumption + n.investment + n.government + n.exports - n.imports).toBeCloseTo(nationalGdp(g), 0);
  });

  it.each([0, 1])("sums sector output to state GDP and state GDP to national GDP (game %i)", (i) => {
    const g = games[i]!;
    for (const s of statesOf(g)) {
      expect(sumOf(SECTORS.map((k) => sectorGdp(s, k)))).toBeCloseTo(s.economy.gdp, 0);
      expect(sumOf(SECTORS.map((k) => s.economy.sectors[k].employment))).toBeCloseTo(1, 9);
    }
    expect(sumOf(SECTORS.map((k) => nationalSectorGdp(g, k)))).toBeCloseTo(nationalGdp(g), 0);
    expect(sumOf(statesOf(g).map((s) => s.economy.gdp))).toBeCloseTo(nationalGdp(g), 0);
  });

  it("gives states different economic structures", () => {
    const g = newGame();
    const farming = statesOf(g).map((s) => s.economy.sectors.agriculture.share);
    expect(Math.max(...farming)).toBeGreaterThan(3 * Math.min(...farming));
  });
});

describe("public finances", () => {
  const before = newGame();
  const after = processTurn(before, [], { autopilot: true }).state;

  it("raises revenue as rate × base for every tax", () => {
    for (const j of ["federal", "northland"]) {
      const byTax = revenueByTax(after, j);
      for (const [tax, v] of Object.entries(byTax)) {
        const budget = j === "federal" ? after.federal.budget : after.states[j]!.budget;
        expect(v).toBeCloseTo(taxRate(budget, tax as never) * taxBase(after, j, tax as never), 0);
      }
    }
  });

  it("keeps federal and state taxes apart", () => {
    expect(canLevy("federal", "incomeTax")).toBe(true);
    expect(canLevy("state", "incomeTax")).toBe(false);
    expect(canLevy("state", "salesTax")).toBe(true);
    expect(canLevy("federal", "salesTax")).toBe(false);
    expect(Object.keys(revenueByTax(after, "northland"))).not.toContain("incomeTax");
  });

  it("balances the accounts and moves debt by exactly the deficit", () => {
    const fa = after.federal.budget.accounts;
    expect(fa.deficit).toBeCloseTo(total(fa.spending) + fa.transfers + fa.abroad + fa.interest - total(fa.revenue), 3);
    expect(after.federal.budget.debt - before.federal.budget.debt).toBeCloseTo(fa.deficit, 0);
    for (const s of statesOf(after)) {
      const a = s.budget.accounts;
      expect(a.deficit).toBeCloseTo(total(a.spending) + a.interest - total(a.revenue) - a.transfers, 3);
      expect(s.budget.debt - before.states[s.id]!.budget.debt).toBeCloseTo(a.deficit, 0);
    }
  });

  it("pays out exactly the transfers the states receive, and counts them once", () => {
    const paid = after.federal.budget.accounts.transfers;
    const received = sumOf(statesOf(after).map((s) => s.budget.accounts.transfers));
    expect(received).toBeCloseTo(paid, 0);
    const fed = after.federal.budget.accounts;
    const gross = total(fed.spending) + fed.interest + fed.transfers + fed.abroad + sumOf(statesOf(after).map((s) => total(s.budget.accounts.spending) + s.budget.accounts.interest));
    expect(consolidatedSpending(after)).toBeCloseTo(gross - paid, 0);
  });

  it("excludes welfare and transfers from government purchases", () => {
    // Raising welfare by 1pp of GDP leaves G unchanged and raises consumption instead.
    const base = processTurn(governing(), []).state;
    const more = processTurn(governing(), [{ type: "adjustSpending", partyId: "sdp", jurisdictionId: "federal", department: "welfare", change: 1 }]).state;
    const G = (x: GameState) => sumOf(statesOf(x).map((s) => s.economy.demand.government * s.economy.gdp));
    const C = (x: GameState) => sumOf(statesOf(x).map((s) => s.economy.demand.consumption * s.economy.gdp));
    expect(G(more) / G(base)).toBeCloseTo(1, 6);
    expect(C(more)).toBeGreaterThan(C(base));
    expect(more.federal.budget.accounts.deficit).toBeGreaterThan(base.federal.budget.accounts.deficit);
  });
});

describe("constitutional limits on budgets", () => {
  it("lets states fund services but not welfare or defence", () => {
    expect(canFund("state", "health")).toBe(true);
    expect(canFund("state", "welfare")).toBe(false);
    expect(canFund("state", "defence")).toBe(false);
  });

  it("keeps every bill template within its jurisdiction's fiscal powers", () => {
    for (const t of BILL_TEMPLATES) {
      if (canActOn("federal", t.area)) expect(withinFiscalPowers("federal", t.effects), `${t.id} federally`).toBe(true);
      if (canActOn("state", t.area)) expect(withinFiscalPowers("northland", t.effects), `${t.id} in a state`).toBe(true);
    }
  });

  it("only lets the lead governing party change spending and taxes, within its powers", () => {
    const g = governing();
    const stateId = statesOf(g).find((s) => s.government?.status === "active")!.id;
    const stateLead = governmentOf(g, stateId)!.leadPartyId;
    const actions = [
      { type: "adjustSpending", partyId: "sdp", jurisdictionId: "federal", department: "health", change: 0.5 },
      { type: "adjustTax", partyId: "sdp", jurisdictionId: "federal", tax: "incomeTax", change: 1 },
      { type: "adjustSpending", partyId: "cu", jurisdictionId: "federal", department: "defence", change: 0.5 },
      { type: "adjustSpending", partyId: "wp", jurisdictionId: "federal", department: "welfare", change: 0.5 },
      { type: "adjustTax", partyId: stateLead, jurisdictionId: stateId, tax: "incomeTax", change: 1 },
      { type: "adjustSpending", partyId: stateLead, jurisdictionId: stateId, department: "defence", change: 0.2 },
      { type: "adjustTax", partyId: stateLead, jurisdictionId: stateId, tax: "salesTax", change: 1 },
    ] as const;
    const outcomes = validateActions(g, actions);
    const status = actions.map((a) => outcomes.find((o) => canonical(o.action) === canonical(a))?.status);
    expect(status).toEqual(["applied", "applied", "rejected", "rejected", "rejected", "rejected", "applied"]);
  });
});

describe("public services", () => {
  it("improve with funding, but only gradually", () => {
    const base = newGame();
    const funded = structuredClone(base);
    funded.federal.budget.spending.health = (funded.federal.budget.spending.health ?? 0) + 0.01;
    const step = (g: GameState) => {
      const ctx = createTurnContext(g, getScenario(g.scenarioId));
      updateServices(ctx);
      return ctx.next;
    };
    let a = base;
    let b = funded;
    const gaps: number[] = [];
    for (let q = 0; q < 12; q++) {
      a = step(a);
      b = step(b);
      gaps.push(sumOf(statesOf(b).map((s) => s.services.health.capacity)) - sumOf(statesOf(a).map((s) => s.services.health.capacity)));
    }
    expect(gaps[0]).toBeGreaterThan(0);
    // Capacity keeps building quarter after quarter: the effect after three years is several times the first quarter's.
    expect(gaps[11]!).toBeGreaterThan(3 * gaps[0]!);
    for (let q = 1; q < gaps.length; q++) expect(gaps[q]!).toBeGreaterThan(gaps[q - 1]!);
    const quality = (g: GameState) => sumOf(statesOf(g).map((s) => s.services.health.quality));
    expect(quality(b)).toBeGreaterThan(quality(a));
  });
});

describe("demographic responses", () => {
  const groups = getScenario("veridia").groups;
  const group = (id: string) => groups.find((g) => g.id === id)!;
  const neutral: Conditions = {
    growth: 2.5, unemploymentChange: 0, inflation: 0, householdTax: 0, corporateTax: 0, welfare: 0, investmentGap: 0,
    satisfactionChange: { health: 0, education: 0, infrastructure: 0, safety: 0, housing: 0, environment: 0 },
    sectorGap: { agriculture: 0, manufacturing: 0, technology: 0, construction: 0, services: 0, energy: 0 },
    inequalityChange: 0,
  };
  const response = (id: string, c: Partial<Conditions>) => groupResponse(group(id), { ...neutral, ...c }) - groupResponse(group(id), neutral);

  it("differ by group: business owners mind taxes, retirees mind pensions and health", () => {
    expect(response("small-business", { corporateTax: 1 })).toBeLessThan(response("retirees", { corporateTax: 1 }));
    expect(response("retirees", { welfare: 1 })).toBeGreaterThan(response("small-business", { welfare: 1 }));
    const health = { satisfactionChange: { ...neutral.satisfactionChange, health: 5 } };
    expect(response("retirees", health)).toBeGreaterThan(response("small-business", health));
    expect(response("rural-farmers", { sectorGap: { ...neutral.sectorGap, agriculture: 3 } })).toBeGreaterThan(0);
  });

  it("all dislike rising unemployment", () => {
    for (const g of groups) expect(groupResponse(g, { ...neutral, unemploymentChange: 1 })).toBeLessThan(groupResponse(g, neutral));
  });
});

describe("economic determinism", () => {
  it("reproduces the economy exactly from the same seed", () => {
    expect(canonical(played(10, "det").states)).toBe(canonical(played(10, "det").states));
    expect(canonical(played(10, "det").federal.budget)).toBe(canonical(played(10, "det").federal.budget));
  });

  it("keeps the economy invariants after a quarter", () => {
    expect(checkInvariants(played(1))).toEqual([]);
  });
});
