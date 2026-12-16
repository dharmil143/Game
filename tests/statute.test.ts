/**
 * Phase 3: laws can be repealed and replaced, acts are only as good as the
 * administration that carries them out, and the annual budget is a package.
 */
import { describe, expect, it } from "vitest";
import {
  billMerit,
  checkInvariants,
  createBill,
  createBudgetBill,
  createRepealBill,
  getScenario,
  implementationCapacity,
  inForceIn,
  packageProblem,
  packageStance,
  policyImpulse,
  policyStage,
  processTurn,
  repealProblem,
  statesOf,
  stretchedRamp,
  validateActions,
  type Action,
  type EnactedPolicy,
  type GameState,
} from "../src/simulation/index.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { applyPolicyEffects } from "../src/simulation/modules/policies/effects.js";
import { enactPolicy } from "../src/simulation/modules/parliament/legislation.js";
import { installFederal, newGame, setFederalSeats } from "./helpers.js";

const config = getScenario(newGame("statute-0").scenarioId);
const governing = (seed = "statute") => newGame(seed, { kind: "existing", partyId: "sdp" });

/** A federal act from a template, enacted now (as if voted this quarter). */
function withAct(game: GameState, templateId: string): EnactedPolicy {
  const bill = createBill(game, "federal", "sdp", templateId, game.turn - 1);
  bill.status = "enacted";
  game.bills[bill.id] = bill;
  const policy = enactPolicy(game, config, bill, game.turn);
  game.policies.push(policy);
  return policy;
}

/** Run only the policy phase for the next quarter. */
function policyStep(game: GameState): GameState {
  const ctx = createTurnContext(game, config);
  applyPolicyEffects(ctx);
  return ctx.next;
}

/** A federal parliament the SDP controls alone, so its bills pass. */
function sdpMajority(seed: string): GameState {
  const game = governing(seed);
  setFederalSeats(game, { sdp: 110, cu: 50, lib: 20, green: 10, wp: 5, nrp: 5 });
  installFederal(game, "sdp");
  return game;
}

/** Play quarters with the given actions in the first one, nothing after. */
function play(game: GameState, first: Action[], quarters: number): GameState {
  let g = processTurn(game, first).state;
  for (let i = 1; i < quarters; i++) g = processTurn(g, []).state;
  return g;
}

describe("repeal", () => {
  it("ends an act and reverses its budget changes once", () => {
    let g = governing();
    const act = withAct(g, "tax-relief");
    const before = g.federal.budget.taxRates.incomeTax;
    while (g.turn < act.startTurn) g = policyStep(g);
    expect(g.federal.budget.taxRates.incomeTax).toBeCloseTo(before - 0.01, 9);
    // Repealed two quarters later.
    const stored = g.policies.find((p) => p.billId === act.billId)!;
    stored.endTurn = g.turn + 2;
    while (g.turn < stored.endTurn) g = policyStep(g);
    expect(g.federal.budget.taxRates.incomeTax).toBeCloseTo(before, 9);
    for (let i = 0; i < 3; i++) g = policyStep(g);
    expect(g.federal.budget.taxRates.incomeTax).toBeCloseTo(before, 9);
    const after = g.policies.find((p) => p.billId === act.billId)!;
    expect(policyStage(after, g.turn)).toBe("repealed");
    expect(inForceIn(g, "federal", "tax-relief", g.turn + 1)).toBe(false);
    expect(policyImpulse(g, statesOf(g)[0]!.id, g.turn).targets.employment).toBe(0);
  });

  it("an act repealed before it starts never touches the budget", () => {
    let g = governing();
    const act = withAct(g, "social-security");
    const before = g.federal.budget.spending.welfare;
    act.endTurn = act.startTurn;
    for (let i = 0; i < 6; i++) g = policyStep(g);
    expect(g.federal.budget.spending.welfare).toBeCloseTo(before!, 12);
  });

  it("goes through parliament: introduced, voted the next quarter, and the act ends after the repeal lag", () => {
    const g0 = sdpMajority("statute-repeal");
    const act = withAct(g0, "labour-flexibility");
    const g = play(g0, [{ type: "introduceRepeal", partyId: "sdp", jurisdictionId: "federal", policyId: act.billId }], 4);
    const repeal = Object.values(g.bills).find((b) => b.repeals === act.billId)!;
    expect(repeal.status).toBe("enacted");
    const stored = g.policies.find((p) => p.billId === act.billId)!;
    expect(stored.endTurn).toBe(repeal.implementationTurn);
    expect(stored.endedBy).toBe(repeal.id);
  });

  it("is judged inversely to the act: who likes the act opposes its repeal", () => {
    const g = governing();
    const act = withAct(g, "fair-wages");
    const repeal = createRepealBill(g, "federal", "cu", act.billId, g.turn + 1);
    const actBill = g.bills[act.billId]!;
    for (const id of ["sdp", "cu"]) {
      const party = g.parties[id]!;
      const forAct = billMerit(g, config, actBill)(party, party.ideology);
      const forRepeal = billMerit(g, config, repeal)(party, party.ideology);
      expect(Math.sign(forRepeal)).toBe(-Math.sign(forAct));
    }
  });

  it("is refused for appropriations, unknown acts, repeat motions and junior partners", () => {
    const g = governing();
    const act = withAct(g, "fair-wages");
    expect(repealProblem(g, "sdp", "federal", "no-such-act")).toMatch(/no act/);
    expect(repealProblem(g, "sdp", "federal", act.billId)).toBeNull();
    const pending = createRepealBill(g, "federal", "sdp", act.billId, g.turn);
    g.bills[pending.id] = pending;
    expect(repealProblem(g, "cu", "federal", act.billId)).toMatch(/already before parliament/);
    const budget = createBudgetBill(g, "federal", g.turn, { spendingChange: 0.2, taxChange: 0, focus: null });
    budget.status = "enacted";
    g.bills[budget.id] = budget;
    g.policies.push(enactPolicy(g, config, budget, g.turn));
    expect(repealProblem(g, "sdp", "federal", budget.id)).toMatch(/appropriation/);
    const junior = g.federal.government!.partyIds.find((p) => p !== g.federal.government!.leadPartyId);
    if (junior) expect(repealProblem(g, junior, "federal", act.billId)).toMatch(/junior/);
  });
});

describe("replacement", () => {
  it("an opposing act replaces the one in force when it starts", () => {
    const g0 = sdpMajority("statute-replace");
    const old = withAct(g0, "tax-relief");
    let g = g0;
    while (g.turn < old.startTurn) g = processTurn(g, []).state;
    const rate = g.federal.budget.taxRates.incomeTax;
    g = play(g, [{ type: "introduceBill", partyId: "sdp", jurisdictionId: "federal", templateId: "tax-fairness" }], 5);
    const bill = Object.values(g.bills).find((b) => b.templateId === "tax-fairness" && b.sponsorPartyId === "sdp")!;
    expect(bill.status).toBe("enacted");
    const stored = g.policies.find((p) => p.billId === old.billId)!;
    expect(stored.endTurn).toBe(bill.implementationTurn);
    expect(stored.endedBy).toBe(bill.id);
    expect(inForceIn(g, "federal", "tax-relief", g.turn + 1)).toBe(false);
    // Relief reversed (+1) and fairness applied (+0.5): budget decisions in between aside, the rate rose by 1.5 points.
    expect(g.federal.budget.taxRates.incomeTax - rate).toBeCloseTo(0.015, 2);
  });
});

describe("implementation capacity", () => {
  it("falls with a weak minister, a crowded agenda and a smaller administration", () => {
    const g = governing();
    const minister = Object.keys(g.politicians).sort()[0]!;
    g.politicians[minister]!.competence = 90;
    const strong = implementationCapacity(g, config, "federal", minister, g.turn).capacity;
    g.politicians[minister]!.competence = 10;
    const weak = implementationCapacity(g, config, "federal", minister, g.turn).capacity;
    expect(weak).toBeLessThan(strong);
    const busy = structuredClone(g);
    for (const t of ["hospital-investment", "schools-skills", "affordable-housing", "public-transport", "clean-energy", "social-security"]) withAct(busy, t);
    expect(implementationCapacity(busy, config, "federal", minister, busy.turn).capacity).toBeLessThan(weak);
    const lean = structuredClone(g);
    lean.federal.budget.spending.administration = (lean.federal.budget.spending.administration ?? 0) / 2;
    expect(implementationCapacity(lean, config, "federal", minister, lean.turn).capacity).toBeLessThan(weak);
  });

  it("scales an act's benefits and stretches its phase-in, but not its cost", () => {
    const g = governing();
    const act = withAct(g, "schools-skills");
    expect(act.delivery).toBeGreaterThan(0);
    expect(act.delivery).toBeLessThanOrEqual(1);
    expect(stretchedRamp(8, 0.5)).toBeGreaterThan(8);
    expect(stretchedRamp(8, 1)).toBe(8);
    expect(act.effects.spending.education).toBe(g.bills[act.billId]!.effects.spending.education);
  });
});

describe("budget package", () => {
  const budgetQuarter = (seed: string) => {
    let g = sdpMajority(seed);
    while ((g.turn + 1) % 4 !== 3) g = processTurn(g, []).state;
    return g;
  };

  it("may be set only by the lead party, in the quarter the budget is presented", () => {
    const g = budgetQuarter("statute-pkg-1");
    const pkg = { spendingChange: 0.3, taxChange: 0, focus: "health" as const };
    expect(packageProblem(g, "sdp", "federal", pkg)).toBeNull();
    expect(packageProblem(g, "cu", "federal", pkg)).toMatch(/only the party leading/);
    const early = processTurn(g, []).state;
    expect(packageProblem(early, "sdp", "federal", pkg)).toMatch(/fourth quarter/);
    expect(packageProblem(g, "sdp", "federal", { spendingChange: 0, taxChange: 0, focus: null })).toMatch(/empty/);
  });

  it("is carried by the appropriation bill and changes the budget after it passes", () => {
    const g0 = budgetQuarter("statute-pkg-2");
    const before = g0.federal.budget.spending.health;
    const g = play(g0, [{ type: "setBudgetPackage", partyId: "sdp", jurisdictionId: "federal", package: { spendingChange: 0.3, taxChange: 0, focus: "health" } }], 3);
    const budget = Object.values(g.bills).find((b) => b.kind === "budget" && b.introducedTurn === g0.turn + 1 && b.jurisdictionId === "federal")!;
    expect(budget.budgetPackage).toEqual({ spendingChange: 0.3, taxChange: 0, focus: "health" });
    expect(budget.status).toBe("enacted");
    expect(g.federal.budget.spending.health).toBeGreaterThan(before! + 0.002);
    expect(checkInvariants(g)).toEqual([]);
  });

  it("is judged against each party's fiscal stance, and a neutral budget changes nothing", () => {
    const g = governing();
    const left = Object.values(g.parties).sort((a, b) => a.manifesto.fiscalStance - b.manifesto.fiscalStance)[0]!;
    const right = Object.values(g.parties).sort((a, b) => b.manifesto.fiscalStance - a.manifesto.fiscalStance)[0]!;
    const expansion = { spendingChange: 0.4, taxChange: 0.1, focus: null };
    expect(packageStance(left, null)).toBe(0);
    expect(packageStance(left, expansion)).toBeGreaterThan(packageStance(right, expansion));
    const cut = { spendingChange: -0.4, taxChange: -0.2, focus: null };
    expect(packageStance(right, cut)).toBeGreaterThan(packageStance(left, cut));
  });

  it("is validated as an action", () => {
    const g = budgetQuarter("statute-pkg-3");
    const outcomes = validateActions(g, [
      { type: "setBudgetPackage", partyId: "sdp", jurisdictionId: "federal", package: { spendingChange: 0.2, taxChange: 0, focus: null } },
      { type: "setBudgetPackage", partyId: "sdp", jurisdictionId: "federal", package: { spendingChange: -0.2, taxChange: 0, focus: null } },
    ]);
    expect(outcomes.map((o) => o.status)).toEqual(["applied", "rejected"]);
  });
});
