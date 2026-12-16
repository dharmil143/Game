/**
 * npm run simulate -- [options]
 *
 *   --seed <text>       random seed (default "veridia")
 *   --party <id>        play an existing party: sdp, lib, cu, green, wp, nrp, hrl, cpa (default sdp)
 *   --turns <n>         quarters to simulate (default 1)
 *   --autopilot         let the NPC logic play your party too (otherwise your party takes no actions)
 *   --load <file>       continue from a save instead of starting a new game
 *   --out <file>        where to write the save (default saves/veridia-<seed>-t<turn>.json)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import {
  checkInvariants,
  deserializeGame,
  initializeWorld,
  processTurn,
  serializeGame,
  type GameState,
} from "../src/simulation/index.js";
import { renderOverview, renderTurnReport } from "./render.js";

const { values } = parseArgs({
  options: {
    seed: { type: "string", default: "veridia" },
    party: { type: "string", default: "sdp" },
    turns: { type: "string", default: "1" },
    autopilot: { type: "boolean", default: false },
    load: { type: "string" },
    out: { type: "string" },
  },
});

const turns = Number.parseInt(values.turns, 10);
if (!Number.isInteger(turns) || turns < 0) throw new Error("--turns must be a non-negative integer");

let game: GameState = values.load
  ? deserializeGame(readFileSync(values.load, "utf8"))
  : initializeWorld({ seed: values.seed, player: { kind: "existing", partyId: values.party } });

console.log(renderOverview(game));

for (let i = 0; i < turns; i++) {
  const before = game.history[game.history.length - 1]?.indicators;
  game = processTurn(game, [], { autopilot: values.autopilot }).state;
  const problems = checkInvariants(game);
  if (problems.length > 0) throw new Error(`Invariant violated after turn ${game.turn}:\n- ${problems.join("\n- ")}`);
  console.log(renderTurnReport(game));
  console.log(renderOverview(game, before));
}

const out = values.out ?? `saves/veridia-${game.seed}-t${game.turn}.json`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, serializeGame(game));
console.log(`\nSaved ${game.history.length} quarters of history to ${out}`);
