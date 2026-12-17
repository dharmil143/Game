/**
 * Action predictions: one engine call for every action a front end can offer, built from the functions the turn
 * itself uses, as plain data.
 */
import { describe, expect, it } from "vitest";
import {
  availableActions,
  billVote,
  getScenario,
  partiesOf,
  predictAction,
  processTurn,
  regimeMood,
  visitSupport,
  type Action,
  type GameState,
} from "../src/simulation/index.js";
import { breathe, installFederal, newGame } from "./helpers.js";

const fresh = (seed = "predict") => newGame(seed, { kind: "existing", partyId: "sdp" });

/** Action types the engine has no forecast for. */
const UNFORECAST = new Set(["withdrawFromGovernment", "appointShadowCabinet", "appointOfficial", "withdrawAgreement"]);

describe("action predictions", () => {
  it("predicts every option the catalogue offers, agreeing with its verdict, as plain data", async () => {
    const types = new Set<string>();
    let game: GameState = fresh();
    for (let q = 0; q < 12; q++) {
      if (q % 4 === 0) {
        for (const party of partiesOf(game)) {
          for (const o of availableActions(game, party.id)) {
            const p = predictAction(game, o.action);
            expect(p.type).toBe(o.action.type);
            expect(p.problem).toBe(o.problem);
            expect(JSON.parse(JSON.stringify(p))).toEqual(p);
            if (!o.problem) {
              types.add(o.action.type);
              if (!UNFORECAST.has(o.action.type)) expect(p.certainty, o.action.type).not.toBe("none");
              for (const e of p.effects) expect(Number.isFinite(e.value), `${o.key} ${e.measure}`).toBe(true);
            }
          }
        }
      }
      game = processTurn(game, [], { autopilot: true }).state;
      await breathe();
    }
    expect(types.size).toBeGreaterThan(25);
  }, 240_000);

  it("is exact where the engine applies exactly the prediction", () => {
    const game = fresh("predict-exact");
    const party = game.parties.sdp!;
    const fundraise: Action = { type: "fundraise", partyId: "sdp" };
    const state = Object.keys(party.branches).sort()[0]!;
    const organize: Action = { type: "organize", partyId: "sdp", stateId: state, kind: "engagement", amount: 50_000 };
    const raised = predictAction(game, fundraise).effects.find((e) => e.measure === "cash")!.value;
    const spent = predictAction(game, organize).effects.find((e) => e.measure === "cash")!.value;
    const ledger = processTurn(game, [fundraise, organize]).record.partyFinances.sdp!;
    expect(ledger.fundraising).toBeCloseTo(raised, 4);
    expect(ledger.organising).toBeCloseTo(-spent, 4);
  });

  it("uses the engine's own formulas for a leader's visit and the whip regime", () => {
    const game = fresh("predict-formulas");
    const party = game.parties.sdp!;
    const state = Object.keys(party.branches).sort()[0]!;
    const visit = predictAction(game, { type: "organize", partyId: "sdp", stateId: state, kind: "visit", amount: 1 });
    expect(visit.effects.find((e) => e.measure === "support")!.value).toBeCloseTo(visitSupport(game, "sdp"), 6);
    const regime = party.whipRegime === "strict" ? "free" : "strict";
    const whip = predictAction(game, { type: "setDiscipline", partyId: "sdp", regime });
    for (const f of party.factions) {
      const predicted = whip.effects.find((e) => e.measure === "factionMood" && e.target === f.id)?.value ?? 0;
      expect(predicted).toBeCloseTo(regimeMood(game, party, f, regime) - regimeMood(game, party, f, party.whipRegime), 6);
    }
  });

  it("predicts the vote a bill will face with the turn's own rule, and how a whip changes it", () => {
    const game = fresh("predict-votes");
    installFederal(game, "sdp");
    const option = availableActions(game, "sdp", { available: true }).find((o) => o.action.type === "introduceBill" && o.jurisdictionId === "federal")!;
    const introduce = option.action as Extract<Action, { type: "introduceBill" }>;
    const bill = predictAction(game, introduce);
    expect(bill.votes).toHaveLength(1);
    expect(bill.votes[0]!.subject).toBe("bill");
    expect(bill.votes[0]!.yes + bill.votes[0]!.no + bill.votes[0]!.abstain).toBe(game.federal.parliament.totalSeats);
    // Once introduced, the bill is decided next quarter by billVote; a whip on it moves the prediction the right way.
    const after = processTurn(game, [introduce]).state;
    const pending = Object.values(after.bills).find((b) => b.status === "introduced" && b.sponsorPartyId === "sdp" && b.templateId === introduce.templateId)!;
    expect(pending).toBeDefined();
    const whip = (choice: "yes" | "no") => predictAction(after, { type: "setWhip", partyId: "lib", target: { kind: "bill", billId: pending.id }, choice }).votes[0]!;
    expect(whip("yes").yes).toBeGreaterThanOrEqual(whip("no").yes);
    expect(whip("yes").yes).toBe(billVote(after, getScenario(after.scenarioId), pending, after.turn + 1, { lib: "yes" }).yes);
  });
});
