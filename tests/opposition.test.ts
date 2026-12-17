import { describe, expect, it } from "vitest";
import {
  areaPerformance,
  getScenario,
  nationalGdp,
  nationalSupport,
  officialOpposition,
  processTurn,
  processTurns,
  questionImpact,
  scrutinyImpact,
  type Action,
  type GameState,
} from "../src/simulation/index.js";
import { installFederal, newGame, setFederalSeats } from "./helpers.js";

const groups = getScenario("veridia").groups;

function withHealth(level: number): GameState {
  const game = newGame();
  for (const s of Object.values(game.states)) s.services.health.quality = level;
  game.parties.lib!.standingOrders.questions = false; // compare a hand-asked question with none
  return game;
}

const ask: Action = { type: "askQuestion", partyId: "lib", jurisdictionId: "federal", area: "healthcare" };

describe("the opposition", () => {
  it("has an official opposition leader: the largest party outside government", () => {
    const game = newGame();
    expect(officialOpposition(game.federal.parliament, game.federal.government)).toBe("lib");
  });

  it("can appoint a shadow cabinet; governing parties cannot", () => {
    const r = processTurn(newGame(), [{ type: "appointShadowCabinet", partyId: "lib", jurisdictionId: "federal", appointments: null }]);
    const shadow = r.state.parties.lib!.shadowCabinets.federal!;
    expect(Object.keys(shadow).length).toBeGreaterThan(5);
    for (const id of Object.values(shadow)) expect(r.state.politicians[id]?.partyId).toBe("lib");

    const g = newGame("test-seed", { kind: "existing", partyId: "sdp" });
    const r2 = processTurn(g, [{ type: "appointShadowCabinet", partyId: "sdp", jurisdictionId: "federal", appointments: null }]);
    expect(r2.record.actions.find((a) => a.action.partyId === "sdp")).toMatchObject({ status: "rejected" });
  });

  it("governing parties cannot ask opposition questions", () => {
    const g = newGame("test-seed", { kind: "existing", partyId: "sdp" });
    const r = processTurn(g, [{ ...ask, partyId: "sdp" } as Action]);
    expect(r.record.actions.find((a) => a.action.partyId === "sdp")).toMatchObject({ status: "rejected" });
  });
});

describe("parliamentary questions", () => {
  it("land harder when the government is failing in the area", () => {
    const failing = withHealth(20);
    const thriving = withHealth(85);
    expect(areaPerformance(failing, failing, "federal", "healthcare")).toBeLessThan(0);
    expect(areaPerformance(thriving, thriving, "federal", "healthcare")).toBeGreaterThan(0);
    expect(questionImpact(failing, failing, groups, "lib", "federal", "healthcare"))
      .toBeGreaterThan(questionImpact(thriving, thriving, groups, "lib", "federal", "healthcare"));
  });

  it("damage a failing government and lift the questioner", () => {
    const game = withHealth(20);
    const quiet = processTurn(game, []).state;
    const r = processTurn(game, [ask]);
    const activity = r.record.events.find((e) => e.kind === "parliamentaryActivity" && e.partyId === "lib" && e.activity === "question");
    expect(activity && activity.kind === "parliamentaryActivity" && activity.impact).toBeGreaterThan(0);
    expect(r.state.parties.lib!.credibility).toBeGreaterThan(quiet.parties.lib!.credibility);
    expect(r.state.federal.approval).toBeLessThan(quiet.federal.approval);
    expect(nationalSupport(r.state).lib!).toBeGreaterThan(nationalSupport(quiet).lib!);
  });

  it("backfire against a government that is doing well", () => {
    const game = withHealth(90);
    const quiet = processTurn(game, []).state;
    const r = processTurn(game, [ask]);
    const activity = r.record.events.find((e) => e.kind === "parliamentaryActivity" && e.partyId === "lib" && e.activity === "question");
    expect(activity && activity.kind === "parliamentaryActivity" && activity.impact).toBeLessThan(0);
    expect(r.state.parties.lib!.credibility).toBeLessThan(quiet.parties.lib!.credibility);
    expect(r.state.federal.approval).toBeGreaterThanOrEqual(quiet.federal.approval);
  });

  it("depend on the skill of the shadow minister", () => {
    const game = withHealth(50);
    const weak = structuredClone(game);
    const strong = structuredClone(game);
    for (const [g, value] of [[weak, 10], [strong, 95]] as const) {
      for (const p of Object.values(g.politicians)) if (p.partyId === "lib") Object.assign(p, { competence: value, charisma: value });
    }
    expect(questionImpact(strong, strong, groups, "lib", "federal", "healthcare"))
      .toBeGreaterThan(questionImpact(weak, weak, groups, "lib", "federal", "healthcare"));
  });
});

describe("credibility", () => {
  it("lifts a party's vote intention", () => {
    const low = newGame();
    const high = newGame();
    low.parties.lib!.credibility = 20;
    high.parties.lib!.credibility = 90;
    const support = (g: GameState) => nationalSupport(processTurn(g, [], { autopilot: true }).state).lib!;
    expect(support(high)).toBeGreaterThan(support(low));
  });

  it("fades back towards its resting level", () => {
    const g = newGame();
    g.parties.lib!.credibility = 95;
    const after = processTurns(g, 8, () => [], { autopilot: true }).parties.lib!.credibility;
    expect(after).toBeLessThan(80);
  });
});

describe("spending scrutiny", () => {
  it("bites when the deficit is large", () => {
    const tight = newGame();
    const loose = newGame();
    // Scrutiny looks at the realised deficit: 5% of GDP a year.
    loose.federal.budget.accounts.deficit = (0.05 * nationalGdp(loose)) / 4;
    expect(scrutinyImpact(loose, "lib", "federal")).toBeGreaterThan(scrutinyImpact(tight, "lib", "federal"));
  });
});

describe("criticism campaigns", () => {
  it("cost money", () => {
    const game = withHealth(20);
    const quiet = processTurn(game, []).state;
    const r = processTurn(game, [{ type: "criticismCampaign", partyId: "lib", jurisdictionId: "federal", area: "healthcare", amount: 500_000 }]);
    expect(r.state.parties.lib!.cash).toBeLessThan(quiet.parties.lib!.cash);
    expect(r.state.federal.approval).toBeLessThan(quiet.federal.approval);
  });

  it("cannot spend money the party does not have", () => {
    const game = newGame();
    const r = processTurn(game, [{ type: "criticismCampaign", partyId: "lib", jurisdictionId: "federal", area: "healthcare", amount: game.parties.lib!.cash + 1 }]);
    expect(r.record.actions.find((a) => a.action.partyId === "lib")).toMatchObject({ status: "rejected" });
  });
});

describe("inquiries", () => {
  it("are blocked by a government that controls the house", () => {
    const game = withHealth(15);
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "inquiry", area: "healthcare" }]);
    const motion = Object.values(r1.state.motions).find((m) => m.partyId === "lib" && m.kind === "inquiry")!;
    expect(processTurn(r1.state, []).state.motions[motion.id]!.status).toBe("defeated");
  });

  it("are established when the opposition has the numbers, and report later", () => {
    let game = withHealth(15);
    setFederalSeats(game, { sdp: 80, cu: 60, lib: 25, green: 15, wp: 10, nrp: 10 });
    installFederal(game, "sdp", [], ["green"]);
    const r1 = processTurn(game, [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "inquiry", area: "healthcare" }]);
    const motion = Object.values(r1.state.motions).find((m) => m.partyId === "lib" && m.kind === "inquiry")!;
    expect(motion.status).toBe("tabled");
    game = r1.state;
    const r2 = processTurn(game, [{ type: "setWhip", partyId: "lib", target: { kind: "motion", motionId: motion.id }, choice: "yes" }]);
    const voted = r2.state.motions[motion.id]!;
    // Health is in crisis, so the opposition parties (105 seats) back the inquiry.
    expect(voted.status).toBe("passed");
    {
      expect(voted.reportTurn).toBe(r2.state.turn + 2);
      let g = r2.state;
      let reported = false;
      for (let i = 0; i < 2; i++) {
        const r = processTurn(g, []);
        g = r.state;
        reported ||= r.record.events.some((e) => e.kind === "parliamentaryActivity" && e.activity === "inquiryReport" && e.partyId === "lib");
      }
      expect(reported).toBe(true);
    }
  });

  it("need a policy area", () => {
    const r = processTurn(newGame(), [{ type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "inquiry", area: null }]);
    expect(r.record.actions.find((a) => a.action.partyId === "lib")).toMatchObject({ status: "rejected" });
  });
});
