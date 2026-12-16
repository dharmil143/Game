/**
 * Gameplay health over decades and seeds. These are not accounting checks:
 * they guard against degenerate politics that every other test can miss
 * (one-party states, governments toppled and reinstated in a loop, a single
 * dominant action, approval pinned to one level).
 */
import { describe, expect, it } from "vitest";
import {
  getScenario, governmentOf, legislatureOf, officialOpposition, PARAMS, persuadable, processTurn, questionImpact, statesOf,
  type GameEvent, type GameState,
} from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

const QUARTERS = 100;
const SEEDS = ["h1", "h2", "h3"];

interface Run {
  end: GameState;
  events: GameEvent[];
  maxStateShare: number;
  actions: Record<string, number>;
  approval: number[];
}

function play(seed: string): Run {
  let game = newGame(seed, { kind: "existing", partyId: "sdp" });
  const events: GameEvent[] = [];
  const actions: Record<string, number> = {};
  const approval: number[] = [];
  let maxStateShare = 0;
  for (let q = 0; q < QUARTERS; q++) {
    const r = processTurn(game, [], { autopilot: true });
    game = r.state;
    events.push(...r.record.events);
    for (const o of r.record.actions) if (o.status === "applied") actions[o.action.type] = (actions[o.action.type] ?? 0) + 1;
    for (const s of statesOf(game)) maxStateShare = Math.max(maxStateShare, ...Object.values(s.support));
    approval.push(game.federal.approval);
  }
  return { end: game, events, maxStateShare, actions, approval };
}

const runs = new Map(SEEDS.map((seed) => [seed, play(seed)]));

describe.each(SEEDS)("gameplay health over 25 years (%s)", (seed) => {
  const run = runs.get(seed)!;

  it("keeps states competitive: no party takes three quarters of a state's vote", () => {
    expect(run.maxStateShare).toBeLessThan(0.75);
  });

  it("never reinstates a government parliament has just voted out", () => {
    const history = run.end.governmentHistory;
    const camp = (g: (typeof history)[number]) => [...g.partyIds, ...g.supportPartyIds].sort().join();
    for (let i = 1; i < history.length; i++) {
      const before = history.slice(0, i).filter((g) => g.jurisdictionId === history[i]!.jurisdictionId).at(-1);
      if (before?.endReason === "noConfidence") expect(camp(history[i]!)).not.toBe(camp(before));
    }
  });

  it("dissolves a parliament rather than letting it topple governments again and again", () => {
    for (const j of ["federal", ...statesOf(run.end).map((s) => s.id)]) {
      const elections = [0, ...run.end.elections.filter((e) => e.jurisdictionId === j).map((e) => e.turn), Infinity];
      for (let i = 0; i + 1 < elections.length; i++) {
        const defeats = run.end.governmentHistory.filter((g) => g.jurisdictionId === j && g.endReason === "noConfidence" &&
          (g.endedTurn ?? -1) >= elections[i]! && (g.endedTurn ?? -1) < elections[i + 1]!).length;
        expect(defeats).toBeLessThanOrEqual(2);
      }
    }
  });

  it("does not let one action dominate", () => {
    const total = Object.values(run.actions).reduce((a, b) => a + b, 0);
    for (const [type, n] of Object.entries(run.actions)) expect(n / total, type).toBeLessThan(0.35);
  });

  it("lets federal approval move both ways rather than pinning it", () => {
    const mean = run.approval.reduce((a, b) => a + b, 0) / run.approval.length;
    expect(mean).toBeGreaterThan(32);
    expect(mean).toBeLessThan(55);
    expect(Math.max(...run.approval) - Math.min(...run.approval)).toBeGreaterThan(10);
  });

  it("changes hands: more than one party leads the federal government", () => {
    const leads = new Set(run.end.governmentHistory.filter((g) => g.jurisdictionId === "federal").map((g) => g.leadPartyId));
    expect(leads.size).toBeGreaterThan(1);
  });
});

describe("the rules behind those guarantees", () => {
  it("campaigns persuade less the further a party already sits above its normal vote", () => {
    expect(persuadable(0.2, 0.2)).toBe(1);
    expect(persuadable(0.15, 0.2)).toBe(1);
    expect(persuadable(0.25, 0.2)).toBeLessThan(1);
    expect(persuadable(0.2 * Math.exp(PARAMS.opinion.campaignLiftCap), 0.2)).toBeCloseTo(0, 9);
  });

  it("a question repeated from last quarter loses force", () => {
    const g = processTurn(newGame(), [], { autopilot: true }).state;
    const opp = officialOpposition(legislatureOf(g, "federal"), governmentOf(g, "federal"))!;
    const groups = getScenario(g.scenarioId).groups;
    const base = structuredClone(g);
    const last = base.history.at(-1)!;
    last.actions = last.actions.filter((o) => !(o.action.type === "askQuestion" && o.action.partyId === opp && o.action.jurisdictionId === "federal" && o.action.area === "healthcare"));
    const fresh = questionImpact(base, base, groups, opp, "federal", "healthcare");
    const repeat = structuredClone(base);
    repeat.history.at(-1)!.actions.push({ action: { type: "askQuestion", partyId: opp, jurisdictionId: "federal", area: "healthcare" }, status: "applied" });
    expect(questionImpact(repeat, repeat, groups, opp, "federal", "healthcare")).toBeCloseTo(PARAMS.opposition.staleQuestion * fresh, 9);
  });
});
