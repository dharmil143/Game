/**
 * Save and load. A save is the full GameState as JSON, which includes the whole
 * history. The simulation stays storage-agnostic: callers decide where the
 * string goes (a file for the CLI, a database row later).
 */
import { getScenario } from "../config/index.js";
import { checkInvariants } from "../invariants.js";
import { SCHEMA_VERSION, type GameState } from "../model/types.js";

export function serializeGame(game: GameState): string {
  return JSON.stringify(game, null, 2);
}

export function deserializeGame(json: string): GameState {
  const data = JSON.parse(json) as Partial<GameState>;
  if (data.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported save version ${String(data.schemaVersion)} (expected ${SCHEMA_VERSION})`);
  }
  getScenario(String(data.scenarioId));
  const game = data as GameState;
  const problems = checkInvariants(game);
  if (problems.length > 0) throw new Error(`Save file is inconsistent:\n- ${problems.join("\n- ")}`);
  return game;
}
