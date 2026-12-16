import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  createBill,
  fiscalImpact,
  getScenario,
  inForceIn,
  nationalGdp,
  policyImpulse,
  policyStage,
  policyStrength,
  processTurn,
  validateActions,
  type EnactedPolicy,
  type GameEvent,
  type GameState,
} from "../src/simulation/index.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { applyPolicyEffects } from "../src/simulation/modules/policies/effects.js";
import { enactPolicy } from "../src/simulation/modules/parliament/legislation.js";
import { newGame } from "./helpers.js";

const governing = () => newGame("test-seed", { kind: "existing", partyId: "sdp" });

/** A game holding a single federal policy introduced this quarter and enacted the next, as parliament does. */
function withPolicy(templateId: string): { game: GameState; policy: EnactedPolicy } {
  const game = governing();
  const bill = createBill(game, "federal", "sdp", templateId, game.turn);
  bill.status = "enacted";
  game.bills[bill.id] = bill;
  const policy = enactPolicy(game, getScenario(game.scenarioId), bill, game.turn + 1);
  game.policies = [policy];
  return { game, policy };
}

/** Run only the policy phase for quarter `turn` (on a copy). */
function policyPhaseAt(game: GameState, turn: number) {
  const g = structuredClone(game);
  g.turn = turn - 1;
  const ctx = createTurnContext(g, getScenario(g.scenarioId));
  applyPolicyEffects(ctx);
  return ctx;
}

describe("policy timeline", () => {
  it("follows enactment → preparation → implementation → effects", () => {
    const { game, policy } = withPolicy("industrial-fund");
    const t0 = policy.enactedTurn;
    expect(policy.startTurn).toBe(t0 + 2);
    expect(policyStage(policy, t0 + 1)).toBe("preparation");
    expect(policyStage(policy, t0 + 2)).toBe("phasingIn");
    // No effect is felt before implementation has run for a quarter.
    for (const t of [t0, t0 + 1, t0 + 2]) {
      expect(policyStrength(policy, t)).toBe(0);
      expect(policyImpulse(game, "centralia", t).targets.investment).toBe(0);
    }
    expect(policyStrength(policy, t0 + 3)).toBeGreaterThan(0);
    expect(policyImpulse(game, "centralia", t0 + 3).targets.investment).toBeGreaterThan(0);
    // It phases in, then holds full strength until the programme ends.
    expect(policyStrength(policy, policy.startTurn + policy.effects.rampQuarters)).toBe(1);
    expect(policyStage(policy, policy.startTurn + policy.effects.durationQuarters! - 1)).toBe("inForce");
    expect(policyStage(policy, policy.startTurn + policy.effects.durationQuarters!)).toBe("expired");
  });

  it("makes its budget change once, at implementation, and announces each milestone", () => {
    const { game, policy } = withPolicy("hospital-investment");
    const health = (g: GameState) => g.federal.budget.spending.health ?? 0;
    const before = policyPhaseAt(game, policy.startTurn - 1);
    expect(health(before.next)).toBe(health(game));
    const start = policyPhaseAt(game, policy.startTurn);
    expect(health(start.next) - health(game)).toBeCloseTo((policy.effects.spending.health ?? 0) / 100, 12);
    expect(start.events.map((e: GameEvent) => e.kind)).toContain("policyMilestone");
    const later = policyPhaseAt(start.next, policy.startTurn + 1);
    expect(health(later.next)).toBe(health(start.next));
    const full = policyPhaseAt(start.next, policy.startTurn + policy.effects.rampQuarters);
    expect(full.events).toContainEqual(expect.objectContaining({ kind: "policyMilestone", stage: "inForce" }));
  });

  it("reverses a temporary programme's budget changes when it ends", () => {
    const { game, policy } = withPolicy("farm-support");
    const d = policy.effects.durationQuarters!;
    const industry = (g: GameState) => g.federal.budget.spending.industry ?? 0;
    const started = policyPhaseAt(game, policy.startTurn).next;
    expect(industry(started)).toBeGreaterThan(industry(game));
    expect(policyStage(policy, policy.startTurn + d - 1)).toBe("inForce");
    const ended = policyPhaseAt(started, policy.startTurn + d);
    expect(industry(ended.next)).toBeCloseTo(industry(game), 12);
    expect(ended.events).toContainEqual(expect.objectContaining({ kind: "policyMilestone", stage: "expired" }));
    expect(policyStrength(policy, policy.startTurn + d)).toBe(0);
    expect(inForceIn(ended.next, "federal", "farm-support", policy.startTurn + d)).toBe(false);
  });

  it("accrues fiscal cost only while the policy is being implemented", () => {
    const { game, policy } = withPolicy("hospital-investment");
    const annual = fiscalImpact(game, "federal", policy.effects);
    expect(annual).toBeGreaterThan(0);
    expect(annual / nationalGdp(game)).toBeCloseTo(((policy.effects.spending.health ?? 0) - 0) / 100, 6);
    const prep = policyPhaseAt(game, policy.startTurn - 1);
    expect(prep.next.policies[0]!.cumulativeCost).toBe(0);
    const start = policyPhaseAt(game, policy.startTurn);
    expect(start.next.policies[0]!.cumulativeCost).toBeCloseTo(annual / 4, 0);
  });

  it("prices tax cuts as a cost and tax rises as revenue", () => {
    const game = governing();
    const cut = { category: "taxation", spending: {}, taxes: { incomeTax: -1 }, targets: {}, sectors: {}, services: {}, rampQuarters: 0, durationQuarters: null } as const;
    expect(fiscalImpact(game, "federal", cut)).toBeGreaterThan(0);
    expect(fiscalImpact(game, "federal", { ...cut, taxes: { incomeTax: 1 } })).toBeLessThan(0);
  });
});

describe("legislating policy through parliament", () => {
  it("passes a bill, finances it and records it with its starting conditions", () => {
    const g1 = processTurn(governing(), [{ type: "introduceBill", partyId: "sdp", jurisdictionId: "federal", templateId: "hospital-investment" }]).state;
    const g2 = processTurn(g1, []).state;
    const policy = g2.policies.find((p) => g2.bills[p.billId]?.templateId === "hospital-investment" && p.jurisdictionId === "federal");
    expect(policy).toBeDefined();
    expect(policy!.enactedTurn).toBe(g2.turn);
    expect(policy!.atEnactment.serviceQuality).not.toBeNull();
    expect(checkInvariants(g2)).toEqual([]);
    // It is law now, so it cannot be introduced again while in force.
    const again = validateActions(g2, [{ type: "introduceBill", partyId: "sdp", jurisdictionId: "federal", templateId: "hospital-investment" }]);
    expect(again[0]?.status).toBe("rejected");
  });

  it("lets the opposition propose alternatives but not change spending or taxes", () => {
    const g = newGame("test-seed", { kind: "existing", partyId: "cu" });
    const out = validateActions(g, [
      { type: "introduceBill", partyId: "cu", jurisdictionId: "federal", templateId: "tax-relief" },
      { type: "adjustSpending", partyId: "cu", jurisdictionId: "federal", department: "defence", change: 0.5 },
      { type: "adjustTax", partyId: "cu", jurisdictionId: "federal", tax: "corporateTax", change: -1 },
    ]);
    const statusOf = (type: string) => out.find((o) => o.action.type === type)?.status;
    expect(statusOf("introduceBill")).toBe("applied");
    expect(statusOf("adjustSpending")).toBe("rejected");
    expect(statusOf("adjustTax")).toBe("rejected");
  });
});
