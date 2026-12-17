/**
 * The action catalogue: everything a party could do this quarter, each draft checked by the
 * validator the turn itself uses. A UI lists these; it never builds actions on its own.
 */
import { describe, expect, it } from "vitest";
import {
  ActionSchema,
  actionCost,
  actionJurisdiction,
  availableActions,
  campaignRoom,
  getScenario,
  PARAMS,
  VERIDIA,
  type ActionOption,
  partiesOf,
  processTurn,
  validateActions,
  type GameState,
} from "../src/simulation/index.js";
import { aidLimit } from "../src/simulation/modules/international/diplomacy.js";
import { breathe, installFederal, newGame } from "./helpers.js";

const fresh = (seed = "catalogue") => newGame(seed, { kind: "existing", partyId: "sdp" });

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let o = target;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys.at(-1)!] = value;
}

/**
 * Every open option with amounts or choices, tried at each amount's ends and middle (and 0 where allowed),
 * in every combination with the other amounts and every choice: what the validator rejects.
 */
function rangeFailures(game: GameState, partyId: string, seen: Set<string>): string[] {
  const out: string[] = [];
  for (const o of availableActions(game, partyId, { available: true }) as ActionOption[]) {
    if (!o.amounts.length && !o.choices.length) continue;
    seen.add(o.action.type);
    const amountValues = o.amounts.map((r) => {
      const values = new Set([r.min, r.max, Math.round((r.min + r.step * Math.floor((r.max - r.min) / r.step / 2)) * 1e6) / 1e6]);
      if (r.min <= 0 && r.max >= 0) values.add(0);
      return [...values].filter((v) => !(v === 0 && r.zero === "excluded"));
    });
    const fields = [...o.amounts.map((r) => r.field), ...o.choices.map((c) => c.field)];
    const combos = [...amountValues, ...o.choices.map((c) => c.values)].reduce<unknown[][]>((acc, vs) => acc.flatMap((c) => vs.map((v) => [...c, v])), [[]]);
    for (const combo of combos) {
      const together = o.amounts.flatMap((r, i) => (r.zero === "notAll" ? [combo[i]] : []));
      if (together.length > 0 && together.every((v) => v === 0)) continue;
      const action = structuredClone(o.action) as unknown as Record<string, unknown>;
      fields.forEach((f, i) => setPath(action, f, combo[i]));
      const verdict = validateActions(game, [action as unknown as ActionOption["action"]])[0]!;
      if (verdict.status !== "applied") out.push(`q${game.turn} ${partyId} ${o.key} ${JSON.stringify(combo)}: ${verdict.reason}`);
    }
    for (const r of o.amounts) {
      expect(r.min).toBeLessThanOrEqual(r.max);
      expect(r.step).toBeGreaterThan(0);
    }
  }
  return out;
}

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

  it("offers ranges in which every value passes, with any choice, as the game moves on", async () => {
    const failures: string[] = [];
    const seen = new Set<string>();
    for (const seed of ["range-a", "range-b"]) {
      let game: GameState = fresh(seed);
      for (let q = 0; q <= 24; q++) {
        // Every quarter of the year in turn, so budget quarters (packages) are covered.
        if (q % 3 === 0) for (const party of partiesOf(game)) failures.push(...rangeFailures(game, party.id, seen));
        game = processTurn(game, [], { autopilot: true }).state;
        await breathe();
      }
    }
    expect(failures).toEqual([]);
    for (const type of ["adjustSpending", "adjustTax", "adjustBudget", "setBudgetPackage", "criticismCampaign", "campaign", "organize", "humanitarianAid", "proposeProgramme"]) {
      expect(seen, type).toContain(type);
    }
  }, 240_000);

  it("narrows budget, tax and money ranges to the state of the game", () => {
    const game = fresh("range-edges");
    installFederal(game, "sdp");
    const budget = game.federal.budget;
    budget.spending.defence = 0.002; // 0.2 pp of GDP left to cut
    budget.taxRates.customs = PARAMS.taxes.maxRates.customs; // at its legal maximum
    const room = campaignRoom(game, "sdp", "northland");
    game.parties.sdp!.cash = 50_000;
    const options = availableActions(game, "sdp");
    const range = (type: string, match: (a: Record<string, unknown>) => boolean) =>
      options.find((o) => o.action.type === type && match(o.action as unknown as Record<string, unknown>))!.amounts[0]!;
    const defence = range("adjustSpending", (a) => a.department === "defence");
    expect(defence.min).toBeCloseTo(-0.2, 9);
    expect(range("adjustTax", (a) => a.tax === "customs").max).toBe(0);
    const northland = range("campaign", (a) => a.stateId === "northland");
    expect(northland.max).toBe(Math.floor(Math.min(50_000 + (game.parties.sdp!.branches.northland?.cash ?? 0), room)));
    expect(rangeFailures(game, "sdp", new Set())).toEqual([]);
  });

  it("accepts aid pledges above $1 billion when the government can afford them", () => {
    const action = { type: "humanitarianAid", partyId: "sdp", countryId: "x", amount: 2.5e9 };
    expect(ActionSchema.safeParse(action).success).toBe(true);
    const game = fresh("aid");
    installFederal(game, "sdp");
    const aid = availableActions(game, "sdp").find((o) => o.action.type === "humanitarianAid")!;
    expect(aid.amounts[0]!.max).toBe(Math.floor(aidLimit(game, getScenario(game.scenarioId), VERIDIA)));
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
