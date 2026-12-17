/**
 * The presentation layer (src/presentation): plain-language read-outs for any front end, framework-free, and
 * kept out of the engine. Also guards the engine's own purity rules.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  describeAction, describeEvent, describePrediction, indicatorRows, jurisdictionViews, partyRows, playerView, stateRows, turnSummary,
} from "../src/presentation/index.js";
import { availableActions, jurisdictionIds, partiesOf, predictAction, processTurn, statesOf, type GameState } from "../src/simulation/index.js";
import { breathe, newGame } from "./helpers.js";

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const path = join(dir, f);
    return statSync(path).isDirectory() ? sources(path) : path.endsWith(".ts") ? [path] : [];
  });
}

const FORBIDDEN = [
  /from "react/, /from "next/, /supabase/, /from "node:/, /from "fs"/, /Math\.random/, /\bconsole\./, /\bprocess\./, /\bDate\.now/,
  // Browser globals (tsconfig.engine.json also checks these layers without DOM types).
  /\bwindow\.[A-Za-z_$]/, /\bdocument\.[A-Za-z_$]/, /\blocalStorage\b/, /\bsessionStorage\b/, /\bfetch\(/, /\bnavigator\.[A-Za-z_$]/,
];

describe("purity", () => {
  it("keeps the engine and the presentation layer framework-free and deterministic", () => {
    for (const file of [...sources("src/simulation"), ...sources("src/presentation")]) {
      const text = readFileSync(file, "utf8");
      for (const rule of FORBIDDEN) expect(rule.test(text), `${file} matches ${rule}`).toBe(false);
    }
  });

  it("never lets the engine depend on the presentation layer", () => {
    for (const file of sources("src/simulation")) expect(readFileSync(file, "utf8").includes("presentation/"), file).toBe(false);
  });
});

describe("presentation", () => {
  const clean = (text: string) => text.length > 0 && !/undefined|NaN/.test(text);

  it("describes every event and action of a stretch of play, and sorts each quarter into a summary", async () => {
    let game: GameState = newGame("presentation", { kind: "existing", partyId: "sdp" });
    for (let q = 0; q < 16; q++) {
      const r = processTurn(game, [], { autopilot: true });
      game = r.state;
      for (const e of r.record.events) expect(clean(describeEvent(game, e)), `${e.kind}: ${describeEvent(game, e)}`).toBe(true);
      for (const o of r.record.actions) expect(clean(describeAction(game, o.action)), o.action.type).toBe(true);
      const t = turnSummary(game, "sdp")!;
      expect(t.turn).toBe(game.turn);
      expect(t.own.length).toBe(r.record.actions.filter((o) => o.action.partyId === "sdp").length);
      expect(t.others.reduce((n, o) => n + o.actions.length, 0)).toBe(r.record.actions.filter((o) => o.action.partyId !== "sdp" && o.status === "applied").length);
      expect(t.home.length + t.states.length + t.abroad.length).toBeLessThanOrEqual(r.record.events.length);
      await breathe();
    }
    expect(turnSummary(game, "sdp", game.turn + 1)).toBeNull();
  }, 60_000);

  it("describes every option the catalogue offers", () => {
    const game = newGame("presentation", { kind: "existing", partyId: "sdp" });
    for (const p of partiesOf(game)) for (const o of availableActions(game, p.id)) expect(clean(describeAction(game, o.action)), o.key).toBe(true);
  });
});

describe("overview and predictions", () => {
  const clean = (text: string) => text.length > 0 && !/undefined|NaN|Infinity/.test(text);
  const texts = (value: unknown): string[] =>
    typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(texts) : value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];

  it("gives every front end the same overview rows, comparing with last quarter once there is one", () => {
    let game = newGame("overview", { kind: "existing", partyId: "sdp" });
    expect(indicatorRows(game).every((r) => r.before === null)).toBe(true);
    game = processTurn(game, [], { autopilot: true }).state;
    expect(indicatorRows(game).some((r) => r.before !== null)).toBe(true);
    expect(partyRows(game).map((p) => p.id)).toEqual(partiesOf(game).map((p) => p.id));
    expect(partyRows(game).filter((p) => p.isPlayer).map((p) => p.id)).toEqual(["sdp"]);
    expect(stateRows(game).map((s) => s.id)).toEqual(statesOf(game).map((s) => s.id));
    expect(playerView(game).position.map((r) => r.jurisdictionId)).toEqual(jurisdictionIds(game));
    for (const v of jurisdictionViews(game)) expect(v.seats.reduce((n, r) => n + r.seats, 0)).toBe(v.totalSeats);
    for (const t of texts([indicatorRows(game), partyRows(game), stateRows(game), playerView(game), jurisdictionViews(game)])) expect(clean(t), t).toBe(true);
  });

  it("words every prediction for every option the catalogue offers", () => {
    const game = newGame("presentation", { kind: "existing", partyId: "sdp" });
    for (const o of availableActions(game, "sdp")) {
      const p = describePrediction(game, predictAction(game, o.action));
      expect(p.ok, o.key).toBe(o.problem === null);
      for (const t of [p.headline, ...p.effects, ...p.votes, ...p.verdicts]) expect(clean(t), `${o.key}: ${t}`).toBe(true);
    }
  }, 60_000);
});

