/**
 * Phase 8, gameplay clarity: every move reads as an imperative instruction with an explanation, readable text
 * never shows an engine identifier, the information screens' views hold finite numbers and words over a long
 * game, and the figures they show reconcile with the engine's own accounts.
 */
import { describe, expect, it } from "vitest";
import {
  READABLE, budgetView, crisesView, describeEvent, describeMove, describePrediction, economyView, eventTimeline, goalsView,
  indicatorChanges, indicatorHistory, nationalServices, newsFeed, partyView, policyRows, recordView, responsibilities,
  stateEconomyView, supportHistory, turnSummary, worldView,
} from "../src/presentation/index.js";
import {
  availableActions, budgetOf, jurisdictionIds, partiesOf, predictAction, processTurn, statesOf, total, type GameState,
} from "../src/simulation/index.js";
import { breathe, newGame } from "./helpers.js";

/** camelCase or PascalCase-joined words: the shape of an engine identifier. */
const RAW_ID = /\b[a-z]+[A-Z][a-zA-Z]*\b|\b[A-Z][a-z]+[A-Z][a-z]+[a-zA-Z]*\b/;
const BAD = /\bundefined\b|\bNaN\b|\[object /;
/** View fields that are keys for code, not text for players. */
const KEYS = new Set(["id", "kind", "status", "stage", "partyId", "stateId", "jurisdictionId", "approach", "code", "key", "crisisId", "unit", "verdict", "certainty", "level", "scope"]);

function walk(v: unknown, path: string, out: Array<[string, unknown]>): void {
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, out));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { if (!KEYS.has(k)) walk(x, `${path}.${k}`, out); }
  else out.push([path, v]);
}

function expectReadable(label: string, view: unknown): void {
  const leaves: Array<[string, unknown]> = [];
  walk(view, label, leaves);
  for (const [path, v] of leaves) {
    if (typeof v === "number") expect(Number.isFinite(v), `${path} = ${v}`).toBe(true);
    if (typeof v === "string") {
      expect(BAD.test(v), `${path}: ${v}`).toBe(false);
      expect(RAW_ID.test(v), `${path}: ${v}`).toBe(false);
    }
  }
}

async function play(seed: string, partyId: string, quarters: number, each?: (g: GameState) => void): Promise<GameState> {
  let g = newGame(seed, { kind: "existing", partyId });
  for (let q = 0; q < quarters; q++) {
    g = processTurn(g, [], { autopilot: true }).state;
    each?.(g);
    await breathe();
  }
  return g;
}

describe("moves", () => {
  it("titles every catalogue option as an imperative instruction, with an explanation and timing, for every party", async () => {
    const seen = new Set<string>();
    await play("clarity-moves", "sdp", 12, (g) => {
      if (g.turn % 3 !== 0) return;
      for (const p of partiesOf(g)) {
        for (const o of availableActions(g, p.id)) {
          seen.add(o.action.type);
          const m = describeMove(g, o.action);
          for (const [field, text] of Object.entries(m)) {
            expect(text.length, `${o.key} ${field}`).toBeGreaterThan(0);
            expect(BAD.test(text) || RAW_ID.test(text), `${o.key} ${field}: ${text}`).toBe(false);
          }
          expect(m.title, o.key).toMatch(/^[A-Z]/);
          // Imperative, not a report: the first word is not a past-tense verb.
          expect(/^[A-Z][a-z]+ed\b/.test(m.title), `${o.key}: ${m.title}`).toBe(false);
        }
      }
    });
    expect(seen.size).toBeGreaterThan(30);
  }, 120_000);

  it("says whether a prediction is exact or an estimate, and words every effect without identifiers", () => {
    const g = newGame("clarity-predict", { kind: "existing", partyId: "sdp" });
    for (const o of availableActions(g, "sdp").filter((_, i) => i % 4 === 0)) {
      const p = describePrediction(g, predictAction(g, o.action), "sdp");
      expect(p.certaintyNote.length).toBeGreaterThan(0);
      expectReadable(o.key, { headline: p.headline, effects: p.effects, votes: p.votes, verdicts: p.verdicts });
    }
  });
});

describe("readable history", () => {
  it("writes events and quarter reports in plain words, without engine identifiers or emoji", async () => {
    await play("clarity-history", "lib", 30, (g) => {
      const r = g.history[g.history.length - 1]!;
      for (const e of r.events) {
        const text = describeEvent(g, e, READABLE);
        expect(BAD.test(text) || RAW_ID.test(text), `${e.kind}: ${text}`).toBe(false);
        expect(/\p{Extended_Pictographic}/u.test(text), `${e.kind}: ${text}`).toBe(false);
      }
      expectReadable(`summary ${g.turn}`, turnSummary(g, g.playerPartyId, g.turn, READABLE));
    });
  }, 120_000);
});

describe("information screens", () => {
  it("hold finite figures and plain words for every jurisdiction, party and country over a long game", async () => {
    const g = await play("clarity-views", "green", 40);
    expectReadable("economy", economyView(g));
    expectReadable("history", { h: indicatorHistory(g), s: supportHistory(g), c: indicatorChanges(g) });
    expectReadable("services", nationalServices(g));
    expectReadable("powers", responsibilities());
    for (const j of jurisdictionIds(g)) {
      expectReadable(`budget ${j}`, budgetView(g, j));
      expectReadable(`policies ${j}`, policyRows(g, j));
    }
    for (const s of statesOf(g)) expectReadable(`state ${s.id}`, stateEconomyView(g, s.id));
    for (const p of partiesOf(g)) expectReadable(`party ${p.id}`, partyView(g, p.id));
    expectReadable("crises", crisesView(g));
    expectReadable("news", newsFeed(g, 4));
    expectReadable("timeline", eventTimeline(g, 60));
    expectReadable("world", worldView(g));
    expectReadable("goals", goalsView(g));
    expectReadable("record", recordView(g));
    expect(indicatorHistory(g).gdp!.points.length).toBe(g.history.length);
  }, 120_000);

  it("shows budget accounts that add up to the deficit the engine books", async () => {
    const g = await play("clarity-budget", "sdp", 8);
    for (const j of jurisdictionIds(g)) {
      const b = budgetView(g, j);
      const q = b.quarter;
      const out = q.programmeSpending + q.interest + (b.level === "federal" ? q.transfers + q.abroad : -q.transfers);
      expect(out - q.revenue).toBeCloseTo(q.deficit, 0);
      expect(q.deficit).toBeCloseTo(budgetOf(g, j).accounts.deficit, 6);
      expect(q.revenue).toBeCloseTo(total(budgetOf(g, j).accounts.revenue), 6);
    }
  }, 60_000);

  it("judges quarter-on-quarter changes in the right direction", async () => {
    const g = await play("clarity-changes", "sdp", 6);
    const c = indicatorChanges(g);
    const u = c.unemployment!;
    expect(u.before).not.toBeNull();
    expect(u.now - u.before!).toBeCloseTo(u.change!, 9);
    if (u.verdict !== "flat") expect(u.verdict).toBe(u.change! > 0 ? "worse" : "better");
    expect(c.inflation!.verdict === null || c.inflation!.verdict === "flat").toBe(true);
    const opening = indicatorChanges(newGame("clarity-changes", { kind: "existing", partyId: "sdp" }));
    expect(opening.gdp!.change).toBeNull();
  }, 60_000);
});
