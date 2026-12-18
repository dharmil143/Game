/**
 * Save and load. A save is the full GameState as JSON, which includes the whole
 * history. Loading checks the file step by step and throws a typed SaveError. The simulation stays storage-agnostic: callers decide where the
 * string goes (a file for the CLI, a database row later).
 */
import { getScenario } from "../config/index.js";
import { checkInvariants } from "../invariants.js";
import { SCHEMA_VERSION, type GameState } from "../model/types.js";
import { GameShape } from "./shape.js";
import { migrateSave } from "./migrate.js";

/** Compact JSON by default (about 45% smaller); `pretty` indents it for reading. Both load the same. */
export function serializeGame(game: GameState, options: { pretty?: boolean } = {}): string {
  return options.pretty ? JSON.stringify(game, null, 2) : JSON.stringify(game);
}

export type SaveErrorCode = "notJson" | "version" | "scenario" | "structure" | "inconsistent";

/**
 * Why a save cannot be loaded. `code` says which check failed, `problems` lists what was found (field paths for
 * `structure`, invariant breaches for `inconsistent`), so a front end can explain it rather than crash.
 */
export class SaveError extends Error {
  constructor(readonly code: SaveErrorCode, readonly problems: string[]) {
    super(`${SAVE_MESSAGES[code]}${problems.length ? `:\n- ${problems.slice(0, 12).join("\n- ")}${problems.length > 12 ? `\n- … and ${problems.length - 12} more` : ""}` : ""}`);
    this.name = "SaveError";
  }
}

const SAVE_MESSAGES: Record<SaveErrorCode, string> = {
  notJson: "Save file is not valid JSON",
  version: "Unsupported save version",
  scenario: "Save file names an unknown scenario",
  structure: "Save file is damaged or not a Veridia save",
  inconsistent: "Save file is inconsistent",
};

/**
 * Load a save, checking in order: JSON, schema version (upgrading older saves, persistence/migrate.ts), scenario, structure (persistence/shape.ts), then the
 * invariants. Throws a SaveError naming the first check that failed.
 */
export function deserializeGame(json: string): GameState {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (e) {
    throw new SaveError("notJson", [e instanceof Error ? e.message : String(e)]);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new SaveError("structure", ["the file does not hold a game object"]);
  // Older saves are upgraded first (persistence/migrate.ts), then checked like any other.
  const migrated = migrateSave(data as Record<string, unknown>);
  if ("error" in migrated) throw new SaveError("version", [migrated.error]);
  if ((data as { schemaVersion?: unknown }).schemaVersion !== SCHEMA_VERSION) throw new SaveError("version", [`expected ${SCHEMA_VERSION}`]);
  try {
    getScenario(String((data as { scenarioId?: unknown }).scenarioId));
  } catch (e) {
    throw new SaveError("scenario", [e instanceof Error ? e.message : String(e)]);
  }
  const shape = GameShape.safeParse(data);
  if (!shape.success) throw new SaveError("structure", shape.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`));
  const game = data as GameState;
  if (!game.parties[game.playerPartyId]) throw new SaveError("structure", [`playerPartyId: no party ${game.playerPartyId}`]);
  let problems: string[];
  try {
    problems = checkInvariants(game);
  } catch (e) {
    throw new SaveError("structure", [`checking consistency failed: ${e instanceof Error ? e.message : String(e)}`]);
  }
  if (problems.length > 0) throw new SaveError("inconsistent", problems);
  return game;
}
