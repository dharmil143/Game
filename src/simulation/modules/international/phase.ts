/**
 * The `world` phase, before Veridia's economy:
 *   1. world economy (cycle, commodities, foreign economies, Veridia's trade links)
 *   2. foreign politics
 *   3. geopolitics (disputes, conflicts, health, commodity news)
 *   4. diplomacy (Veridia's foreign actions, pending agreements, expiry,
 *      foreign governments' decisions from last quarter's snapshot, relations)
 */
import type { TurnContext } from "../../turn/context.js";
import { processDiplomacy } from "./diplomacy.js";
import { updateWorldEconomy } from "./economy.js";
import { updateGeopolitics } from "./geopolitics.js";
import { updateForeignPolitics } from "./politics.js";

export function processWorld(ctx: TurnContext): void {
  updateWorldEconomy(ctx);
  updateForeignPolitics(ctx);
  updateGeopolitics(ctx);
  processDiplomacy(ctx);
}
