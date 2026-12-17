/**
 * Standing orders: routine campaigning and question time, set once, carried out every quarter without action
 * slots, through the same validation, spending and history as any other action.
 */
import { describe, expect, it } from "vitest";
import {
  actionCost,
  checkInvariants,
  partiesOf,
  PARAMS,
  processTurn,
  processTurns,
  validateActions,
  type Action,
  type StandingOrders,
} from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

const fresh = () => newGame("standing", { kind: "existing", partyId: "sdp" });
const standing = (actions: readonly { action: Action; status: string }[], partyId: string) =>
  actions.filter((o) => o.action.partyId === partyId && (o.action.type === "campaign" || o.action.type === "askQuestion") && o.action.standing);

describe("standing orders", () => {
  it("every party starts with a campaign plan and question time, and carries them out without slots", () => {
    const game = fresh();
    for (const p of partiesOf(game)) {
      expect(p.standingOrders.campaign?.share).toBe(PARAMS.standing.defaultShare);
      expect(p.standingOrders.questions).toBe(true);
    }
    const r = processTurn(game, [], { autopilot: true });
    const done = r.record.actions.filter((o) => (o.action.type === "campaign" || o.action.type === "askQuestion") && o.action.standing);
    expect(done.some((o) => o.action.type === "campaign")).toBe(true);
    expect(done.some((o) => o.action.type === "askQuestion")).toBe(true);
    expect(done.every((o) => o.status === "applied" && actionCost(o.action) === 0)).toBe(true);
    expect(checkInvariants(r.state)).toEqual([]);
  });

  it("leaves every slot free for the player's own choices", () => {
    const game = fresh();
    const mine: Action[] = [
      { type: "fundraise", partyId: "lib" },
      { type: "courtInterest", partyId: "lib", interestId: "business" },
      { type: "setDiscipline", partyId: "lib", regime: "strict" },
      { type: "scrutinizeSpending", partyId: "lib", jurisdictionId: "federal" },
    ];
    const r = processTurn({ ...game, playerPartyId: "lib" }, mine);
    for (const a of mine) expect(r.record.actions.find((o) => o.action === a || o.action.type === a.type && o.action.partyId === "lib")?.status).toBe("applied");
    expect(standing(r.record.actions, "lib").length).toBeGreaterThan(0);
  });

  it("cannot be claimed by a submitted action: the flag is stripped and the action costs a slot", () => {
    const game = fresh();
    const fake: Action = { type: "campaign", partyId: "sdp", stateId: "eastland", amount: 10_000, standing: true };
    const r = processTurn(game, [fake]);
    const own = r.record.actions.find((o) => o.action.partyId === "sdp" && o.action.type === "campaign" && o.action.amount === 10_000);
    expect(own?.status).toBe("applied");
    expect(own && own.action.type === "campaign" && own.action.standing).toBeFalsy();
  });

  it("change from the next quarter, and stop when switched off", () => {
    const game = fresh();
    const off: StandingOrders = { campaign: null, questions: false };
    const set: Action = { type: "setStandingOrders", partyId: "sdp", orders: off };
    expect(actionCost(set)).toBe(0);
    const first = processTurn(game, [set]);
    expect(first.state.parties.sdp!.standingOrders).toEqual(off);
    expect(standing(first.record.actions, "sdp").length).toBeGreaterThan(0); // this quarter still ran the old orders
    const second = processTurn(first.state, []);
    expect(standing(second.record.actions, "sdp")).toEqual([]);
  });

  it("spend the plan's share above the reserve in the chosen state only", () => {
    const game = fresh();
    game.parties.sdp!.standingOrders = { campaign: { share: 0.1, reserve: 0, stateIds: ["highlands"], branches: false }, questions: false };
    const cash = game.parties.sdp!.cash;
    const r = processTurn(game, []);
    const done = standing(r.record.actions, "sdp");
    expect(done).toHaveLength(1);
    const a = done[0]!.action;
    expect(a.type === "campaign" && a.stateId).toBe("highlands");
    expect(a.type === "campaign" && a.amount).toBeLessThanOrEqual(Math.floor(0.1 * cash));
  });

  it("size the plan to what the party's own actions leave, so they never clash", () => {
    const game = fresh();
    const party = game.parties.sdp!;
    party.standingOrders = { campaign: { share: 0.5, reserve: 100_000, stateIds: null, branches: true }, questions: false };
    // Spend most of the national cash by hand in the plan's likely target and elsewhere.
    const mine: Action[] = Object.keys(party.branches).slice(0, 3).map((stateId) => ({ type: "campaign", partyId: "sdp", stateId, amount: Math.floor(party.cash / 4) }));
    const r = processTurn(game, mine);
    const sdp = r.record.actions.filter((o) => o.action.partyId === "sdp" && o.action.type === "campaign");
    expect(sdp.filter((o) => o.status === "rejected")).toEqual([]);
    expect(r.state.parties.sdp!.cash).toBeGreaterThanOrEqual(0);
    const spentNationally = game.parties.sdp!.cash - r.state.parties.sdp!.cash;
    expect(spentNationally).toBeLessThanOrEqual(game.parties.sdp!.cash); // never past zero
  });

  it("are checked for consistency on every state and on load", () => {
    const game = fresh();
    expect(checkInvariants(game)).toEqual([]);
    game.parties.nrp!.standingOrders = { campaign: { share: 0.9, reserve: -1, stateIds: ["atlantis", "atlantis"], branches: true }, questions: true };
    const problems = checkInvariants(game).filter((p) => p.startsWith("nrp: standing"));
    expect(problems.length).toBe(5); // share, reserve, listed twice, and the unknown state for each entry
  });

  it("reject plans outside the rules", () => {
    const game = fresh();
    const bad = (orders: StandingOrders) => validateActions(game, [{ type: "setStandingOrders", partyId: "sdp", orders }])[0]!;
    expect(bad({ campaign: { share: 0.9, reserve: 0, stateIds: null, branches: true }, questions: true }).status).toBe("rejected");
    expect(bad({ campaign: { share: 0.2, reserve: 0, stateIds: [], branches: true }, questions: true }).status).toBe("rejected");
    expect(bad({ campaign: { share: 0.2, reserve: 0, stateIds: ["atlantis"], branches: true }, questions: true }).status).toBe("rejected");
    expect(bad({ campaign: null, questions: true }).status).toBe("applied");
  });

  it("keep NPC parties campaigning and asking as before, with the plan following their temperament", () => {
    const end = processTurns(fresh(), 8, () => [], { autopilot: true });
    const records = end.history.slice(1);
    const campaigns = records.flatMap((r) => r.actions).filter((o) => o.action.type === "campaign" && o.status === "applied");
    const questions = records.flatMap((r) => r.actions).filter((o) => o.action.type === "askQuestion" && o.status === "applied");
    expect(campaigns.length).toBeGreaterThan(8);
    expect(questions.length).toBeGreaterThan(8);
    expect(records.flatMap((r) => r.actions).filter((o) => o.status === "rejected" && (o.action.type === "campaign" || o.action.type === "askQuestion"))).toEqual([]);
  });
});
