import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  conductVote,
  noConfidenceStance,
  processTurn,
  type GameState,
} from "../src/simulation/index.js";
import { createBudgetBill } from "../src/simulation/modules/parliament/bills.js";
import { canonical, installFederal, newGame, setFederalSeats } from "./helpers.js";

/**
 * SDP minority government (80 seats) with Green support (15): 95 of 200.
 * The other four parties hold 105 between them.
 */
function minorityGovernment(player = "lib"): GameState {
  const game = newGame("test-seed", { kind: "existing", partyId: player });
  setFederalSeats(game, { sdp: 80, cu: 60, lib: 25, green: 15, wp: 10, nrp: 10 });
  installFederal(game, "sdp", [], ["green"]);
  return game;
}

/** Make the opposition want the government gone: a deeply unpopular government with poor relations. */
function unpopular(game: GameState): GameState {
  game.federal.approval = 15;
  for (const p of ["cu", "lib", "nrp", "wp"]) {
    game.parties[p]!.relations.sdp = -45;
    game.parties.sdp!.relations[p] = -45;
  }
  return game;
}

const fellOn = (events: { kind: string }[]) => events.find((e) => e.kind === "governmentFell") as { reason?: string } | undefined;

describe("no-confidence motions", () => {
  it("are tabled in one quarter and voted on in the next", () => {
    const game = unpopular(minorityGovernment());
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "noConfidence", area: null }]);
    const motion = Object.values(r1.state.motions).find((m) => m.partyId === "lib" && m.kind === "noConfidence")!;
    expect(motion.status).toBe("tabled");
    expect(r1.state.federal.government?.status).toBe("active");
    const r2 = processTurn(r1.state, []);
    expect(r2.state.motions[motion.id]!.status).not.toBe("tabled");
  });

  it("bring down a minority government that has lost the house", () => {
    const game = unpopular(minorityGovernment());
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "noConfidence", area: null }]);
    const r2 = processTurn(r1.state, [
      ...Object.values(r1.state.motions).filter((m) => m.status === "tabled" && m.partyId === "lib")
        .map((m) => ({ type: "setWhip" as const, partyId: "lib", target: { kind: "motion" as const, motionId: m.id }, choice: "yes" as const })),
    ]);
    const vote = r2.record.events.find((e) => e.kind === "motionVote");
    expect(vote?.kind === "motionVote" && vote.result.yes).toBeGreaterThanOrEqual(101);
    expect(fellOn(r2.record.events)?.reason).toBe("noConfidence");
    expect(r2.state.federal.government?.status).toBe("caretaker");
    expect(r2.state.federal.formation).not.toBeNull();
    expect(checkInvariants(r2.state)).toEqual([]);
  });

  it("leave a falling government unable to introduce bills that quarter", () => {
    // The player leads the unpopular minority government; the opposition moves no confidence.
    const game = unpopular(minorityGovernment("sdp"));
    const motion = { id: "motion-test", kind: "noConfidence" as const, jurisdictionId: "federal", partyId: "cu", area: null,
      governmentId: game.federal.government!.id, tabledTurn: game.turn, status: "tabled" as const, vote: null, reportTurn: null };
    game.motions[motion.id] = motion;
    const r = processTurn(game, [{ type: "introduceBill", partyId: "sdp", jurisdictionId: "federal", templateId: "hospital-investment" }]);
    expect(fellOn(r.record.events)?.reason).toBe("noConfidence");
    const bill = Object.values(r.state.bills).find((b) => b.sponsorPartyId === "sdp" && b.templateId === "hospital-investment")!;
    expect(bill.status).toBe("lapsed");
    expect(r.record.events.some((e) => e.kind === "billIntroduced" && e.billId === bill.id)).toBe(false);
    expect(checkInvariants(r.state)).toEqual([]);
  });

  it("fail against a government with a secure majority", () => {
    // The opening SDP–WP government with Green confidence and supply.
    const game = newGame();
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "noConfidence", area: null }]);
    const r2 = processTurn(r1.state, []);
    const motion = Object.values(r2.state.motions).find((m) => m.partyId === "lib" && m.kind === "noConfidence")!;
    expect(motion.status).toBe("defeated");
    expect(r2.state.federal.government?.status).toBe("active");
  });

  it("need an absolute majority, not just more yes than no", () => {
    const game = unpopular(minorityGovernment());
    const stance = noConfidenceStance(game, "federal");
    const result = conductVote(game, "federal", stance, { turn: 1, rule: "absolute", dissent: false, whips: { cu: "abstain" } });
    // Without CU's 60 seats the opposition cannot reach 101, however the rest vote.
    expect(result.yes).toBeLessThan(101);
    expect(result.passed).toBe(false);
  });

  it("are not random: the same state gives the same outcome", () => {
    const run = () => {
      const game = unpopular(minorityGovernment());
      const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "noConfidence", area: null }]);
      return processTurn(r1.state, []).state;
    };
    expect(canonical(run())).toBe(canonical(run()));
  });

  it("governing parties cannot move no confidence in themselves", () => {
    const r = processTurn(newGame("test-seed", { kind: "existing", partyId: "wp" }), [
      { type: "tableMotion", partyId: "wp", jurisdictionId: "federal", kind: "noConfidence", area: null },
    ]);
    expect(r.record.actions.find((a) => a.action.partyId === "wp")).toMatchObject({ status: "rejected" });
  });
});

describe("confidence votes", () => {
  it("can be called by the government, and winning one steadies partners", () => {
    const game = newGame("test-seed", { kind: "existing", partyId: "sdp" });
    const before = game.federal.government!.partnerSatisfaction.wp!;
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "sdp", jurisdictionId: "federal", kind: "confidence", area: null }]);
    const r2 = processTurn(r1.state, []);
    const motion = Object.values(r2.state.motions).find((m) => m.kind === "confidence")!;
    expect(motion.status).toBe("passed");
    expect(r2.state.federal.government?.status).toBe("active");
    const record = r2.state.governmentHistory.find((h) => h.governmentId === game.federal.government!.id);
    expect(record?.changes.some((c) => c.description.includes("confidence"))).toBe(true);
    // Winning adds 5 to partner satisfaction; the quarterly update then moves it by less than that.
    expect(r2.state.federal.government!.partnerSatisfaction.wp).toBeGreaterThan(r1.state.federal.government!.partnerSatisfaction.wp! - 5);
    expect(before).toBeGreaterThan(0);
  });

  it("bring the government down when lost", () => {
    const game = unpopular(minorityGovernment("sdp"));
    game.federal.government!.partnerSatisfaction.green = 5; // the support party has had enough
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "sdp", jurisdictionId: "federal", kind: "confidence", area: null }]);
    // Isolate the government's own motion from any no-confidence motion the opposition tabled alongside it.
    const tabled = structuredClone(r1.state);
    for (const m of Object.values(tabled.motions)) if (m.kind === "noConfidence" && m.status === "tabled") delete tabled.motions[m.id];
    const r2 = processTurn(tabled, []);
    // The Greens withdraw confidence and supply at once; the vote the government called is then lost.
    expect(r1.record.events).toContainEqual(expect.objectContaining({ kind: "coalitionWithdrawal", partyId: "green" }));
    expect(r1.state.federal.government?.status).toBe("active");
    expect(fellOn(r2.record.events)?.reason).toBe("lostConfidenceVote");
  });
});

describe("supply", () => {
  it("is granted to a government the house tolerates", () => {
    const game = newGame();
    const bill = createBudgetBill(game, "federal", game.turn);
    game.bills[bill.id] = bill;
    const r = processTurn(game, [], { autopilot: true });
    expect(r.state.bills[bill.id]!.status).toBe("enacted");
  });

  it("is refused to a government that has lost the house, which then falls", () => {
    const game = unpopular(minorityGovernment());
    const bill = createBudgetBill(game, "federal", game.turn);
    game.bills[bill.id] = bill;
    const r = processTurn(game, [], { autopilot: true });
    expect(r.state.bills[bill.id]!.status).toBe("rejected");
    expect(fellOn(r.record.events)?.reason).toBe("budgetDefeat");
    expect(r.state.federal.government?.status).toBe("caretaker");
    expect(r.state.governmentHistory.find((h) => h.governmentId === game.federal.government!.id)?.endReason).toBe("budgetDefeat");
    expect(checkInvariants(r.state)).toEqual([]);
  });
});

describe("coalition stability", () => {
  it("an unhappy junior partner withdraws, leaving a weaker government", () => {
    const game = newGame();
    const gov = game.federal.government!;
    expect(gov.partyIds).toEqual(["sdp", "wp"]);
    gov.partnerSatisfaction.wp = 10;
    const r = processTurn(game, [], { autopilot: true });
    expect(r.record.events).toContainEqual(expect.objectContaining({ kind: "coalitionWithdrawal", partyId: "wp" }));
    const after = r.state.federal.government!;
    expect(after.partyIds).toEqual(["sdp"]);
    expect(after.cabinet.every((c) => c.partyId === "sdp")).toBe(true);
    expect(r.state.parties.wp!.credibility).toBeLessThan(game.parties.wp!.credibility);
    expect(r.state.governmentHistory.find((h) => h.governmentId === gov.id)?.changes.length).toBeGreaterThan(0);
    expect(checkInvariants(r.state)).toEqual([]);
  });

  it("a contented partner stays", () => {
    const game = newGame();
    game.federal.government!.partnerSatisfaction.wp = 80;
    const r = processTurn(game, [], { autopilot: true });
    expect(r.record.events.some((e) => e.kind === "coalitionWithdrawal" && e.jurisdictionId === "federal")).toBe(false);
  });

  it("the lead party renegotiates with a restless partner before it walks out", () => {
    const game = newGame();
    game.federal.government!.partnerSatisfaction.wp = 32;
    game.federal.government!.agreement.signedTurn = -4; // renegotiation is possible once a year
    const r = processTurn(game, [], { autopilot: true });
    const renegotiated = r.record.events.some((e) => e.kind === "renegotiation" && e.jurisdictionId === "federal");
    expect(renegotiated).toBe(true);
    expect(r.state.federal.government!.partnerSatisfaction.wp).toBeGreaterThan(32);
  });

  it("NPC partners never withdraw on the player's behalf", () => {
    const game = newGame("test-seed", { kind: "existing", partyId: "wp" });
    game.federal.government!.partnerSatisfaction.wp = 5;
    const r = processTurn(game, []);
    expect(r.state.federal.government!.partyIds).toContain("wp");
    // ...but the player may withdraw.
    const r2 = processTurn(game, [{ type: "withdrawFromGovernment", partyId: "wp", jurisdictionId: "federal" }]);
    expect(r2.state.federal.government!.partyIds).not.toContain("wp");
  });

  it("the lead party cannot withdraw from its own government", () => {
    const r = processTurn(newGame("test-seed", { kind: "existing", partyId: "sdp" }), [
      { type: "withdrawFromGovernment", partyId: "sdp", jurisdictionId: "federal" },
    ]);
    expect(r.record.actions.find((a) => a.action.partyId === "sdp")).toMatchObject({ status: "rejected" });
  });

  it("satisfaction falls when the partner bleeds support", () => {
    const run = (wpSupportShift: number) => {
      const game = newGame();
      for (const s of Object.values(game.states)) {
        const delta = Math.min(wpSupportShift, s.support.wp ?? 0);
        s.support.wp = (s.support.wp ?? 0) - delta;
        s.support.sdp = (s.support.sdp ?? 0) + delta;
      }
      return processTurn(game, [], { autopilot: true }).state.federal.government?.partnerSatisfaction.wp ?? 0;
    };
    expect(run(0.04)).toBeLessThan(run(0));
  });
});
