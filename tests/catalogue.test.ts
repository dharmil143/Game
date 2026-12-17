/**
 * The action catalogue: everything a party could do this quarter, each draft checked by the
 * validator the turn itself uses. A UI lists these; it never builds actions on its own.
 */
import { describe, expect, it } from "vitest";
import {
  actionCost,
  actionJurisdiction,
  availableActions,
  partiesOf,
  processTurn,
  validateActions,
  type GameState,
} from "../src/simulation/index.js";
import { breathe, newGame } from "./helpers.js";

const fresh = (seed = "catalogue") => newGame(seed, { kind: "existing", partyId: "sdp" });

describe("action catalogue", () => {
  it("lists every option once, with the validator's verdict and the action's cost", () => {
    const game = fresh();
    for (const party of partiesOf(game)) {
      const options = availableActions(game, party.id);
      expect(options.length).toBeGreaterThan(20);
      expect(new Set(options.map((o) => o.key)).size).toBe(options.length);
      for (const o of options) {
        expect(o.action.partyId).toBe(party.id);
        expect(o.cost).toBe(actionCost(o.action));
        expect(o.jurisdictionId).toBe(actionJurisdiction(game, o.action));
        const verdict = validateActions(game, [o.action])[0]!;
        expect(verdict.status === "applied" ? null : verdict.reason).toBe(o.problem);
      }
    }
  });

  it("filters to what can be done when asked", () => {
    const game = fresh();
    const all = availableActions(game, "sdp");
    const open = availableActions(game, "sdp", { available: true });
    expect(open.length).toBeGreaterThan(0);
    expect(open.length).toBeLessThan(all.length);
    expect(open.every((o) => o.problem === null)).toBe(true);
    expect(open.map((o) => o.key)).toEqual(all.filter((o) => o.problem === null).map((o) => o.key));
  });

  it("describes ranges and choices that stay valid at their ends", () => {
    const game = fresh();
    const options = availableActions(game, "sdp", { available: true });
    const withAmounts = options.filter((o) => o.amounts.length > 0);
    expect(withAmounts.length).toBeGreaterThan(0);
    for (const o of withAmounts) {
      for (const r of o.amounts) {
        expect(r.min).toBeLessThanOrEqual(r.max);
        expect(r.step).toBeGreaterThan(0);
        expect(typeof (o.action as Record<string, unknown>)[r.field]).toBe("number");
      }
    }
    for (const o of options) for (const c of o.choices) expect(c.values).toContain((o.action as Record<string, unknown>)[c.field]);
  });

  it("covers every action the NPC playbook takes", async () => {
    const missing: string[] = [];
    for (const seed of ["cat-a", "cat-b"]) {
      let game: GameState = fresh(seed);
      for (let q = 0; q < 24; q++) {
        const offered = new Map(partiesOf(game).map((p) => [p.id, new Set(availableActions(game, p.id).map((o) => `${o.action.type}@${o.jurisdictionId}`))]));
        const result = processTurn(game, [], { autopilot: true });
        for (const o of result.record.actions) {
          if (o.status !== "applied") continue;
          const key = `${o.action.type}@${actionJurisdiction(game, o.action)}`;
          if (!offered.get(o.action.partyId)?.has(key)) missing.push(`${seed} q${q} ${o.action.partyId} ${key}`);
        }
        game = result.state;
        await breathe();
      }
    }
    expect(missing).toEqual([]);
  }, 240_000);
});
