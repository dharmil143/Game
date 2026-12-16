import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  conductVote,
  createBill,
  processTurn,
  rebelsIn,
  type Action,
  type GameState,
} from "../src/simulation/index.js";
import { createTurnContext } from "../src/simulation/turn/context.js";
import { applyPolicyEffects } from "../src/simulation/modules/policies/effects.js";
import { amendedBill, amendmentStance } from "../src/simulation/modules/parliament/bills.js";
import { getScenario } from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

/** A game in which the player leads the federal government (SDP). */
const governing = () => newGame("test-seed", { kind: "existing", partyId: "sdp" });

function billOf(game: GameState, templateId: string) {
  return Object.values(game.bills).find((b) => b.templateId === templateId && b.sponsorPartyId === "sdp");
}

describe("party-level voting", () => {
  const game = newGame();

  it("counts every seat once", () => {
    const r = conductVote(game, "federal", () => 1, { turn: 1, rule: "relative", dissent: true });
    expect(r.yes + r.no + r.abstain).toBe(200);
    expect(r.passed).toBe(true);
  });

  it("follows explicit whip instructions", () => {
    const r = conductVote(game, "federal", () => 1, { turn: 1, rule: "relative", dissent: false, whips: { sdp: "no" } });
    expect(r.byParty.find((v) => v.partyId === "sdp")).toMatchObject({ whip: "no", no: 65, yes: 0 });
  });

  it("abstains when a party is close to indifferent", () => {
    const r = conductVote(game, "federal", () => 0.01, { turn: 1, rule: "relative", dissent: true });
    expect(r.abstain).toBe(200);
    expect(r.passed).toBe(false);
  });

  it("distinguishes a relative majority from an absolute one", () => {
    // Only SDP (65) and LIB (42) vote yes; everyone else abstains.
    const stance = (p: { id: string }) => (p.id === "sdp" || p.id === "lib" ? 1 : 0);
    expect(conductVote(game, "federal", stance, { turn: 1, rule: "relative", dissent: false }).passed).toBe(true);
    expect(conductVote(game, "federal", stance, { turn: 1, rule: "absolute", dissent: false }).passed).toBe(true);
    const sdpOnly = (p: { id: string }) => (p.id === "sdp" ? 1 : 0);
    expect(conductVote(game, "federal", sdpOnly, { turn: 1, rule: "relative", dissent: false }).passed).toBe(true);
    expect(conductVote(game, "federal", sdpOnly, { turn: 1, rule: "absolute", dissent: false }).passed).toBe(false);
  });

  it("produces rebels when a faction disagrees with its whip, more so with weak discipline", () => {
    // The party's own position says yes; its factions are judged by their own ideology.
    const stance = (p: { ideology: { economic: number } }, ideology: { economic: number }) => (ideology.economic < -0.3 ? -1 : 1);
    const rebelsAt = (discipline: number) => {
      const g = newGame();
      for (const p of Object.values(g.parties)) p.discipline = discipline;
      return conductVote(g, "federal", stance, { turn: 1, rule: "relative", dissent: true }).byParty.reduce((s, v) => s + rebelsIn(v), 0);
    };
    expect(rebelsAt(1)).toBe(0);
    expect(rebelsAt(0.5)).toBeGreaterThan(rebelsAt(0.9));
  });

  it("has no dissent in confidence-style votes", () => {
    const g = newGame();
    for (const p of Object.values(g.parties)) p.discipline = 0;
    const r = conductVote(g, "federal", (_p, i) => (i.economic < 0 ? -1 : 1), { turn: 1, rule: "relative", dissent: false });
    expect(r.byParty.every((v) => rebelsIn(v) === 0)).toBe(true);
  });

  it("is deterministic", () => {
    const stance = (_p: unknown, i: { economic: number }) => i.economic;
    expect(conductVote(game, "federal", stance, { turn: 1, rule: "relative", dissent: true }))
      .toEqual(conductVote(game, "federal", stance, { turn: 1, rule: "relative", dissent: true }));
  });
});

describe("the legislative process", () => {
  const introduce: Action = { type: "introduceBill", partyId: "sdp", jurisdictionId: "federal", templateId: "hospital-investment" };

  it("introduces a bill with all its particulars", () => {
    const g = processTurn(governing(), [introduce]).state;
    const bill = billOf(g, "hospital-investment")!;
    expect(bill.status).toBe("introduced");
    expect(bill.kind).toBe("government");
    expect(bill.responsibleId).toBeTruthy();
    expect(bill.benefits.length).toBeGreaterThan(0);
    expect(bill.disadvantages.length).toBeGreaterThan(0);
    expect(bill.fiscalImpact).toBeGreaterThan(0);
    expect(bill.implementationTurn).toBeGreaterThan(g.turn + 1);
  });

  it("debates, amends and votes the next quarter, passing through every stage", () => {
    const g1 = processTurn(governing(), [introduce]).state;
    const g2 = processTurn(g1, []).state;
    const bill = billOf(g2, "hospital-investment")!;
    expect(bill.statusHistory.map((h) => h.status)).toEqual(["draft", "introduced", "debate", "amendments", "vote", bill.status]);
    expect(["enacted", "rejected"]).toContain(bill.status);
    expect(bill.vote).not.toBeNull();
    expect(checkInvariants(g2)).toEqual([]);
  });

  it("delays consequences: an enacted bill takes effect at its implementation quarter", () => {
    const g1 = processTurn(governing(), [introduce]).state;
    const g2 = processTurn(g1, []).state;
    const bill = billOf(g2, "hospital-investment")!;
    expect(bill.status).toBe("enacted");
    const policy = g2.policies.find((p) => p.billId === bill.id)!;
    expect(policy.startTurn).toBe(bill.implementationTurn);
    expect(policy.startTurn).toBeGreaterThan(g2.turn);

    const effectAt = (turnOffset: number) => {
      const game = structuredClone(g2);
      game.turn = policy.startTurn - 2 + turnOffset; // the context processes quarter game.turn + 1
      game.policies = [policy]; // isolate this bill from others the NPCs enacted
      const ctx = createTurnContext(game, getScenario(game.scenarioId), new Set());
      const before = ctx.next.federal.budget.spendingRatio;
      const health = Object.values(ctx.next.states).map((s) => s.indicators.health);
      applyPolicyEffects(ctx);
      return {
        spending: ctx.next.federal.budget.spendingRatio - before,
        health: Object.values(ctx.next.states).map((s, i) => s.indicators.health - (health[i] ?? 0)),
      };
    };
    // The quarter before implementation: nothing.
    const early = effectAt(0);
    expect(early.spending).toBe(0);
    expect(early.health.every((d) => d === 0)).toBe(true);
    // The implementation quarter: the spending change and the first indicator gain.
    const start = effectAt(1);
    expect(start.spending).toBeCloseTo(bill.effects.spendingChange / 100, 10);
    expect(start.health.every((d) => d > 0)).toBe(true);
    // Later quarters: indicator gains continue, the fiscal change is not repeated.
    const later = effectAt(2);
    expect(later.spending).toBe(0);
    expect(later.health.every((d) => d > 0)).toBe(true);
  });

  it("only lets the lead governing party introduce government bills", () => {
    // WP is SDP's junior partner.
    const r = processTurn(governing(), [{ ...introduce, partyId: "wp" } as Action], { autopilot: true });
    expect(r.record.actions.find((a) => a.action.partyId === "wp" && a.action.type === "introduceBill" && a.action.templateId === "hospital-investment")?.status)
      .toBe("rejected");
  });

  it("lets opposition parties introduce private members' bills", () => {
    const g = processTurn(newGame(), [{ type: "introduceBill", partyId: "lib", jurisdictionId: "federal", templateId: "tax-relief" }]).state;
    const bill = Object.values(g.bills).find((b) => b.sponsorPartyId === "lib" && b.templateId === "tax-relief");
    expect(bill?.kind).toBe("private");
  });

  it("rejects bills outside the jurisdiction's powers", () => {
    const r = processTurn(governing(), [{ ...introduce, templateId: "community-safety" } as Action]);
    const outcome = r.record.actions.find((a) => a.action.partyId === "sdp" && a.action.type === "introduceBill" && a.action.templateId === "community-safety");
    expect(outcome).toMatchObject({ status: "rejected", reason: expect.stringMatching(/not a federal power/) });
  });

  it("votes amendments before the final vote", () => {
    const g1 = processTurn(governing(), [introduce]).state;
    const bill = billOf(g1, "hospital-investment")!;
    const r = processTurn(g1, [{ type: "proposeAmendment", partyId: "sdp", billId: bill.id, kind: "delay" }]);
    const amendment = r.record.events.find((e) => e.kind === "amendmentVote" && e.billId === bill.id && e.partyId === "sdp");
    expect(amendment).toBeDefined();
    const decided = r.state.bills[bill.id]!;
    expect(decided.amendments).toContainEqual(expect.objectContaining({ partyId: "sdp", kind: "delay" }));
    if (decided.amendments.find((a) => a.partyId === "sdp")?.passed) {
      expect(decided.implementationTurn).toBeGreaterThan(bill.implementationTurn);
    }
  });

  it("applies each kind of amendment at most once", () => {
    // Every opposition party moves the same "scale down": only the first can change the bill.
    const g = newGame("test-seed", { kind: "existing", partyId: "sdp" });
    const bill = createBill(g, "federal", "sdp", "hospital-investment", g.turn);
    g.bills[bill.id] = bill;
    const r = processTurn(g, [], { autopilot: true });
    const votes = r.record.events.filter((e) => e.kind === "amendmentVote" && e.billId === bill.id && e.amendment === "scaleDown");
    const decided = r.state.bills[bill.id]!;
    expect(decided.amendments.filter((a) => a.kind === "scaleDown" && a.passed).length).toBeLessThanOrEqual(1);
    expect(votes.length).toBe(decided.amendments.filter((a) => a.kind === "scaleDown").length);
    if (decided.amendments.some((a) => a.passed)) expect(decided.effects.spendingChange).toBeCloseTo(bill.effects.spendingChange / 2, 10);
  });

  it("has the sponsor defend its bill against others' amendments", () => {
    const g = newGame("test-seed", { kind: "existing", partyId: "sdp" });
    const bill = createBill(g, "federal", "sdp", "defence-modernisation", g.turn);
    const stance = amendmentStance(g, getScenario(g.scenarioId), bill, amendedBill(g, bill, "scaleDown"), "lib");
    // SDP dislikes a right-wing bill, yet as its sponsor it opposes watering it down.
    expect(stance(g.parties.sdp!, g.parties.sdp!.ideology)).toBeLessThan(0);
  });

  it("applies the player's whip instructions", () => {
    const g1 = processTurn(governing(), [introduce]).state;
    const bill = billOf(g1, "hospital-investment")!;
    const r = processTurn(g1, [{ type: "setWhip", partyId: "sdp", target: { kind: "bill", billId: bill.id }, choice: "abstain" }]);
    expect(r.state.bills[bill.id]!.vote!.byParty.find((v) => v.partyId === "sdp")?.whip).toBe("abstain");
  });

  it("does not penalise a party's credibility for opposing a government bill", () => {
    // CU (the player, perfectly disciplined) votes against an SDP government bill.
    const g = newGame("test-seed", { kind: "existing", partyId: "cu" });
    g.parties.cu!.discipline = 1;
    const bill = createBill(g, "federal", "sdp", "hospital-investment", g.turn);
    g.bills[bill.id] = bill;
    const whip = (choice: "yes" | "no") => processTurn(g, [{ type: "setWhip", partyId: "cu", target: { kind: "bill", billId: bill.id }, choice }]);
    const against = whip("no");
    const vote = against.state.bills[bill.id]!.vote!.byParty.find((v) => v.partyId === "cu")!;
    expect(vote).toMatchObject({ whip: "no", no: g.federal.parliament.seats.cu });
    // Voting against costs no credibility compared with voting for.
    expect(against.state.parties.cu!.credibility).toBe(whip("yes").state.parties.cu!.credibility);
  });

  it("costs credibility when a party's MPs rebel", () => {
    const g = newGame("test-seed", { kind: "existing", partyId: "cu" });
    g.parties.cu!.discipline = 0.3;
    const bill = createBill(g, "federal", "sdp", "hospital-investment", g.turn);
    g.bills[bill.id] = bill;
    const before = g.parties.cu!.credibility;
    // Whipping yes on a left-wing bill against the party's own factions.
    const r = processTurn(g, [{ type: "setWhip", partyId: "cu", target: { kind: "bill", billId: bill.id }, choice: "yes" }]);
    const vote = r.state.bills[bill.id]!.vote!.byParty.find((v) => v.partyId === "cu")!;
    expect(rebelsIn(vote)).toBeGreaterThan(0);
    expect(r.record.events).toContainEqual(expect.objectContaining({ kind: "rebellion", partyId: "cu" }));
    expect(r.state.parties.cu!.credibility).toBeLessThan(before);
  });

  it("presents a budget each year; the budget follows confidence", () => {
    let g = governing();
    let budget;
    for (let i = 0; i < 5 && !budget; i++) {
      g = processTurn(g, [], { autopilot: true }).state;
      budget = Object.values(g.bills).find((b) => b.kind === "budget" && b.status !== "introduced");
    }
    expect(budget).toBeDefined();
    expect(budget!.status).toBe("enacted");
  });

  it("creates bills deterministically from the same state", () => {
    const g = governing();
    expect(createBill(g, "federal", "sdp", "clean-energy", 1)).toEqual(createBill(g, "federal", "sdp", "clean-energy", 1));
  });
});
