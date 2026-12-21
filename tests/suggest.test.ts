/**
 * Suggested moves (actions/suggest.ts): the moves the party's own rules would make this quarter, offered as
 * catalogue moves. They must be what autopilot does, fit the catalogue, and pass the validator as a queue.
 */
import { describe, expect, it } from "vitest";
import {
  availableActions, isInstanceOf, partiesOf, processTurn, suggestedMoves, validateActions,
  type Action, type ActionOption, type GameState,
} from "../src/simulation/index.js";
import { movesView } from "../src/browser/views.js";
import { breathe, canonical, newGame } from "./helpers.js";

const QUARTERS = 30;

/** Every party's suggestions at every quarter of an autopilot run, with the actions autopilot submitted. */
async function run(seed: string) {
  let game = newGame(seed, { kind: "existing", partyId: "sdp" });
  const quarters: Array<{ game: GameState; suggested: Map<string, ReturnType<typeof suggestedMoves>>; submitted: Action[] }> = [];
  for (let q = 0; q < QUARTERS; q++) {
    const suggested = new Map(partiesOf(game).map((p) => [p.id, suggestedMoves(game, p.id)] as const));
    const r = processTurn(game, [], { autopilot: true });
    quarters.push({ game, suggested, submitted: r.record.actions.map((o) => o.action) });
    game = r.state;
    await breathe();
  }
  return quarters;
}

const runs = await Promise.all(["s1", "s2"].map(run));

describe("suggested moves", () => {
  it("are catalogue moves, never standing orders, and pass the validator together", () => {
    let total = 0;
    for (const quarters of runs) for (const { game, suggested } of quarters) {
      for (const [, list] of suggested) {
        for (const s of list) {
          expect(isInstanceOf(s.option, s.action)).toBe(true);
          expect("standing" in s.action && s.action.standing).toBeFalsy();
        }
        const outcomes = validateActions(game, list.map((s) => s.action));
        expect(outcomes.filter((o) => o.status !== "applied").map((o) => o.action.type)).toEqual([]);
        total += list.length;
      }
    }
    // A useful panel: parties have something to do most quarters.
    expect(total).toBeGreaterThan(QUARTERS * runs.length * 8);
  });

  it("are what autopilot submits for the party", () => {
    for (const quarters of runs) for (const { suggested, submitted } of quarters) {
      const sent = new Set(submitted.map(canonical));
      for (const [, list] of suggested) for (const s of list) expect(sent.has(canonical(s.action))).toBe(true);
    }
  });

  it("recognise an instance only within the option's ranges and choices, with everything else unchanged", () => {
    const game = newGame("s1", { kind: "existing", partyId: "sdp" });
    const options = availableActions(game, "sdp");
    const ranged = options.find((o) => o.amounts.length > 0 && o.amounts[0]!.field.indexOf(".") < 0 && o.amounts[0]!.max > o.amounts[0]!.min)!;
    const field = ranged.amounts[0]!.field;
    const set = (o: ActionOption, k: string, v: unknown) => ({ ...o.action, [k]: v }) as Action;
    expect(isInstanceOf(ranged, ranged.action)).toBe(true);
    expect(isInstanceOf(ranged, set(ranged, field, ranged.amounts[0]!.max))).toBe(true);
    expect(isInstanceOf(ranged, set(ranged, field, ranged.amounts[0]!.max + 1))).toBe(false);
    expect(isInstanceOf(ranged, set(ranged, "partyId", "cu"))).toBe(false);

    const chosen = options.find((o) => o.choices.length > 0 && o.choices[0]!.field.indexOf(".") < 0)!;
    const c = chosen.choices[0]!;
    expect(isInstanceOf(chosen, set(chosen, c.field, c.values[c.values.length - 1]))).toBe(true);
    expect(isInstanceOf(chosen, set(chosen, c.field, "not-a-choice"))).toBe(false);
  });

  it("reach the web as serialisable rows titled like any other move", () => {
    const { game } = runs[0]![12]!;
    const { categories, suggestions } = movesView(game);
    expect(categories.length).toBeGreaterThan(0);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(suggestions))).toEqual(suggestions);
    for (const s of suggestions) {
      expect(s.label.length).toBeGreaterThan(0);
      expect(s.problem).toBeNull();
    }
  });
});
