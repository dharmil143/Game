/**
 * Gameplay health over decades and seeds. These are not accounting checks:
 * they guard against degenerate politics that every other test can miss
 * (one-party states, governments toppled and reinstated in a loop, a single
 * dominant action, approval pinned to one level).
 */
import { describe, expect, it } from "vitest";
import {
  defeatedGovernment, getScenario, governmentOf, lastElectionShare, legislatureOf, pollIn, nextElectionOf, officialOpposition, PARAMS, persuadable, processTurn, questionImpact, statesOf,
  type GameEvent, type GameState,
} from "../src/simulation/index.js";
import { worthToppling } from "../src/simulation/modules/npc/decide.js";
import { breathe, newGame } from "./helpers.js";

const QUARTERS = 100;
const SEEDS = ["h1", "h2", "h3"];

interface Run {
  end: GameState;
  events: GameEvent[];
  maxStateShare: number;
  actions: Record<string, number>;
  approval: number[];
  /** For every no-confidence fall: whether the talks it opened know which government was defeated. */
  defeatsRemembered: boolean[];
}

async function play(seed: string): Promise<Run> {
  let game = newGame(seed, { kind: "existing", partyId: "sdp" });
  const events: GameEvent[] = [];
  const actions: Record<string, number> = {};
  const approval: number[] = [];
  const defeatsRemembered: boolean[] = [];
  let maxStateShare = 0;
  for (let q = 0; q < QUARTERS; q++) {
    const r = processTurn(game, [], { autopilot: true });
    game = r.state;
    events.push(...r.record.events);
    for (const e of r.record.events) {
      if (e.kind === "governmentFell" && e.reason === "noConfidence") defeatsRemembered.push(defeatedGovernment(game, e.jurisdictionId)?.endedTurn === e.turn);
    }
    for (const o of r.record.actions) if (o.status === "applied") actions[o.action.type] = (actions[o.action.type] ?? 0) + 1;
    for (const s of statesOf(game)) maxStateShare = Math.max(maxStateShare, ...Object.values(s.support));
    approval.push(game.federal.approval);
    await breathe();
  }
  return { end: game, events, maxStateShare, actions, approval, defeatsRemembered };
}

const runs = new Map(await Promise.all(SEEDS.map(async (seed) => [seed, await play(seed)] as const)));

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
    // A snap election is not called when a regular one is within snapElectionMinGap, so a late defeat may exceed the limit.
    const gap = PARAMS.confidence.snapElectionMinGap;
    for (const j of ["federal", ...statesOf(run.end).map((s) => s.id)]) {
      const elections = [-1, ...run.end.elections.filter((e) => e.jurisdictionId === j).map((e) => e.turn), nextElectionOf(run.end, j)];
      for (let i = 0; i + 1 < elections.length; i++) {
        const defeats = run.end.governmentHistory
          .filter((g) => g.jurisdictionId === j && g.endReason === "noConfidence" && (g.endedTurn ?? -1) > elections[i]! && (g.endedTurn ?? -1) <= elections[i + 1]!)
          .map((g) => g.endedTurn!);
        // Defeats after the limit was reached must all fall within the gap before the election.
        for (const turn of defeats.slice(PARAMS.confidence.defeatsBeforeDissolution)) expect(elections[i + 1]! - turn, `${j} defeat at ${turn}`).toBeLessThanOrEqual(gap);
      }
    }
  });

  it("remembers which government a no-confidence defeat removed", () => {
    expect(run.defeatsRemembered.every(Boolean)).toBe(true);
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

  it("keeps changing the law: acts after the first decade, repeals or replacements, and budget packages", () => {
    const g = run.end;
    const federal = g.policies.filter((p) => p.jurisdictionId === "federal");
    const template = (id: string) => g.bills[id]?.templateId;
    const acts = federal.filter((p) => template(p.billId) !== "appropriation");
    // After the first decade the law still changes: acts passed, or acts repealed or replaced (a government whose
    // agenda is already law may legislate little; its successors' repeals still count).
    expect(acts.filter((p) => p.enactedTurn >= 40).length + acts.filter((p) => p.endTurn !== null && p.endTurn >= 40).length).toBeGreaterThanOrEqual(2);
    expect(acts.filter((p) => p.endedBy !== null).length).toBeGreaterThanOrEqual(1);
    expect(federal.filter((p) => template(p.billId) === "appropriation").length).toBeGreaterThanOrEqual(5);
    // Every ended act names the bill that ended it.
    for (const p of g.policies) if (p.endTurn !== null) expect(g.bills[p.endedBy ?? ""]).toBeDefined();
  });

  it("changes hands: more than one party leads the federal government", () => {
    const leads = new Set(run.end.governmentHistory.filter((g) => g.jurisdictionId === "federal").map((g) => g.leadPartyId));
    expect(leads.size).toBeGreaterThan(1);
  });
});

describe("the rules behind those guarantees", () => {
  it("'worth toppling' compares polls with the last result, or with the seat share when there is none", () => {
    const j = "coastland";
    const check = (g: GameState) => {
      const leg = legislatureOf(g, j);
      const party = Object.values(g.parties).find((p) => (leg.seats[p.id] ?? 0) > 0 && p.id in g.states[j]!.support)!;
      const state = g.states[j]!;
      const result = g.elections.some((e) => e.jurisdictionId === j) ? lastElectionShare(g, party.id, j) : (leg.seats[party.id] ?? 0) / leg.totalSeats;
      const withSupport = (share: number) => {
        const others = Object.keys(state.support).filter((p) => p !== party.id);
        const rest = others.reduce((a, p) => a + state.support[p]!, 0);
        for (const p of others) state.support[p] = (state.support[p]! / rest) * (1 - share);
        state.support[party.id] = share;
      };
      // Judged on the polls (which miss a little) and the party's temperament: so test well clear of the line.
      state.approval = 50;
      withSupport(result * 0.8);
      expect(pollIn(g, party.id, j)).toBeLessThan(result);
      expect(worthToppling(g, party, j)).toBe(false);
      withSupport(result + 0.08);
      expect(worthToppling(g, party, j)).toBe(true);
      withSupport(result * 0.8);
      state.approval = PARAMS.confidence.topplingApproval * 0.5;
      expect(worthToppling(g, party, j)).toBe(true);
    };
    const withResults = newGame();
    expect(withResults.elections.some((e) => e.jurisdictionId === j)).toBe(true); // the opening position records a result
    check(withResults);
    const without = newGame();
    without.elections = [];
    check(without); // never trivially true: a missing result is not read as 0%
  });

  it("questions in a crowded legislature carry less weight, and predictions use the same function", () => {
    const g = processTurn(newGame(), [], { autopilot: true }).state;
    const opp = officialOpposition(legislatureOf(g, "federal"), governmentOf(g, "federal"))!;
    const groups = getScenario(g.scenarioId).groups;
    const one = questionImpact(g, g, groups, opp, "federal", "healthcare", 1);
    expect(questionImpact(g, g, groups, opp, "federal", "healthcare", 4)).toBeCloseTo(one / 2, 9);
  });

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
