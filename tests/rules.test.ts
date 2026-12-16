import { describe, expect, it } from "vitest";
import {
  canActOn,
  checkInvariants,
  POLICY_AREAS,
  POWERS,
  partyStatus,
  processTurn,
  processTurns,
  npcActions,
  validateActions,
  type Action,
} from "../src/simulation/index.js";
import { canonical, newGame } from "./helpers.js";

const statusOf = (outcomes: ReturnType<typeof validateActions>) => outcomes.map((o) => o.status);

describe("separation of federal and state powers", () => {
  it("assigns every policy area to exactly one level", () => {
    for (const area of POLICY_AREAS) expect(["federal", "state", "shared"]).toContain(POWERS[area]);
  });

  it("lets each level act only within its powers", () => {
    expect(canActOn("federal", "defense")).toBe(true);
    expect(canActOn("state", "defense")).toBe(false);
    expect(canActOn("state", "statePolice")).toBe(true);
    expect(canActOn("federal", "statePolice")).toBe(false);
    expect(canActOn("federal", "healthcare")).toBe(true);
    expect(canActOn("state", "healthcare")).toBe(true);
    expect(canActOn("federal", "monetaryPolicy")).toBe(false); // independent central bank
  });

  it("rejects a state government acting on a federal power and vice versa", () => {
    const game = newGame();
    const stateLead = game.states.centralia!.government!.leadPartyId;
    const fedLead = game.federal.government!.leadPartyId;
    const outcomes = validateActions(game, [
      { type: "setPriority", partyId: stateLead, jurisdictionId: "centralia", area: "defense" },
      { type: "setPriority", partyId: fedLead, jurisdictionId: "federal", area: "statePolice" },
    ]);
    expect(statusOf(outcomes)).toEqual(["rejected", "rejected"]);
  });
});

describe("action validation", () => {
  const game = newGame();

  it("only lets the lead party of a government steer it", () => {
    const outcomes = validateActions(game, [
      { type: "adjustBudget", partyId: "cu", jurisdictionId: "federal", spendingChange: -0.5, taxChange: 0 },
    ]);
    expect(outcomes[0]).toMatchObject({ status: "rejected" });
  });

  it("enforces the per-quarter action limit in each jurisdiction", () => {
    // Each state branch has its own small limit...
    const three: Action[] = [1, 2, 3].map(() => ({ type: "campaign", partyId: "lib", stateId: "northland", amount: 1000 }));
    expect(statusOf(validateActions(game, three))).toEqual(["applied", "applied", "rejected"]);
    // ...so campaigns in different states do not compete with each other or with federal business.
    const spread: Action[] = ["northland", "eastland", "westland", "riverland", "southland"].map((stateId) => ({
      type: "campaign", partyId: "lib", stateId, amount: 1000,
    }));
    expect(statusOf(validateActions(game, spread))).toEqual(["applied", "applied", "applied", "applied", "applied"]);
    // Federal and party-wide business shares the national limit.
    const federal: Action[] = [
      { type: "fundraise", partyId: "lib" },
      { type: "askQuestion", partyId: "lib", jurisdictionId: "federal", area: "healthcare" },
      { type: "scrutinizeSpending", partyId: "lib", jurisdictionId: "federal" },
      { type: "appointShadowCabinet", partyId: "lib", jurisdictionId: "federal", appointments: null },
      { type: "tableMotion", partyId: "lib", jurisdictionId: "federal", kind: "inquiry", area: "healthcare" },
    ];
    expect(statusOf(validateActions(game, federal))).toEqual(["applied", "applied", "applied", "applied", "rejected"]);
  });

  it("rejects campaigns the party cannot pay for", () => {
    // Below the campaign spending limit, so only the money matters.
    const poor = structuredClone(game);
    const lib = poor.parties.lib!;
    lib.cash = 1_000_000;
    for (const b of Object.values(lib.branches)) b.cash = 0;
    const cash = lib.cash;
    const outcomes = validateActions(poor, [
      { type: "campaign", partyId: "lib", stateId: "northland", amount: cash * 0.75 },
      { type: "campaign", partyId: "lib", stateId: "eastland", amount: cash * 0.5 },
    ]);
    expect(statusOf(outcomes)).toEqual(["applied", "rejected"]);
  });

  it("rejects malformed input", () => {
    const outcomes = validateActions(game, [{ type: "campaign", partyId: "lib", stateId: "northland", amount: -5 }]);
    expect(outcomes[0]?.status).toBe("rejected");
  });

  it("stops regional parties campaigning outside their home state", () => {
    const outcomes = validateActions(game, [{ type: "campaign", partyId: "hrl", stateId: "centralia", amount: 1000 }]);
    expect(outcomes[0]?.status).toBe("rejected");
  });

  it("does not let the player act for another party", () => {
    const { record } = processTurn(game, [{ type: "fundraise", partyId: "sdp" }]);
    expect(record.actions.find((o) => o.action.partyId === "sdp" && o.status === "rejected")).toBeDefined();
  });
});

describe("the player's party follows the same rules as NPC parties", () => {
  it("evolves identically whichever party the human controls", () => {
    // With the NPC logic playing every party, which party is flagged as the
    // player must make no difference at all.
    // 18 quarters covers the first federal election and the coalition talks after it.
    const asSdp = processTurns(newGame("parity", { kind: "existing", partyId: "sdp" }), 18, () => [], { autopilot: true });
    const asCu = processTurns(newGame("parity", { kind: "existing", partyId: "cu" }), 18, () => [], { autopilot: true });
    expect(canonical({ ...asCu, playerPartyId: "" })).toBe(canonical({ ...asSdp, playerPartyId: "" }));
  });

  it("gives a human who plays exactly as the NPC would the same result as autopilot", () => {
    // Outside coalition talks (where humans answer offers in person), submitting the
    // NPC's own choices for the player's party must change nothing.
    // The comparison stops at the first offer made to the party: answering in person is the one human difference.
    let manual = newGame("parity", { kind: "existing", partyId: "lib" });
    let auto = manual;
    let compared = 0;
    for (let q = 0; q < 8; q++) {
      const choices = npcActions(manual, true).filter((a) => a.partyId === "lib");
      const step = processTurn(manual, choices);
      // An offer made to the human waits a quarter for an answer; an NPC answers at once.
      if (step.record.events.some((e) => e.kind === "offerMade" && e.awaiting.includes("lib"))) break;
      manual = step.state;
      auto = processTurn(auto, [], { autopilot: true }).state;
      compared += 1;
      expect(canonical(manual)).toBe(canonical(auto));
    }
    expect(compared).toBeGreaterThanOrEqual(4);
  });

  it("validates a player action exactly like the same NPC action", () => {
    const asPlayer = newGame("v", { kind: "existing", partyId: "cu" });
    const asNpc = newGame("v", { kind: "existing", partyId: "lib" });
    const action: Action = { type: "setPriority", partyId: "cu", jurisdictionId: "federal", area: "defense" };
    expect(validateActions(asPlayer, [action])).toEqual(validateActions(asNpc, [action]));
  });

  it("starts a newly founded party with no representation or special status", () => {
    const game = newGame("founder", {
      kind: "new",
      party: {
        id: "civic", name: "Civic Renewal", shortName: "CIV", scope: "national", homeStateId: null,
        ideology: { economic: 0.05, social: -0.1 }, priorities: ["education", "economicDevelopment"], fiscalStance: 0,
      },
    });
    expect(checkInvariants(game)).toEqual([]);
    expect(game.playerPartyId).toBe("civic");
    expect(partyStatus(game, "civic", "federal")).toBe("unrepresented");
    expect(game.federal.parliament.seats.civic).toBe(0);
    for (const s of Object.values(game.states)) expect(s.support.civic).toBeGreaterThan(0);
    const later = processTurns(game, 16, () => [], { autopilot: true });
    expect(checkInvariants(later)).toEqual([]);
  });
});

describe("party status is independent at each level", () => {
  it("can be in federal government and state opposition at the same time", () => {
    const game = newGame();
    const fedLead = game.federal.government!.leadPartyId;
    expect(partyStatus(game, fedLead, "federal")).toBe("governing");
    const stateStatuses = Object.keys(game.states).map((s) => partyStatus(game, fedLead, s));
    expect(stateStatuses).toContain("governing");
    expect(stateStatuses.some((s) => s === "opposition" || s === "officialOpposition")).toBe(true);
  });
});
