/**
 * npm run play -- [--seed <text>] [--load <file>]
 * Interactive CLI: choose or found a party, then take up to three actions a quarter.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import {
  canActOn,
  deserializeGame,
  FEDERAL,
  governmentOf,
  initializeWorld,
  jurisdictionIds,
  NewPartySchema,
  PARAMS,
  partiesOf,
  POLICY_AREAS,
  processTurn,
  serializeGame,
  statesOf,
  type Action,
  type GameState,
  type PlayerChoice,
} from "../src/simulation/index.js";
import { renderOverview, renderPlayerStatus, renderStates, renderTurnReport } from "./render.js";

const { values } = parseArgs({ options: { seed: { type: "string", default: "veridia" }, load: { type: "string" } } });
const rl = createInterface({ input: process.stdin, terminal: false });
const lines = rl[Symbol.asyncIterator]();
/** Prompt and read one line. Works with a terminal and with piped input; exits on end of input. */
async function ask(q: string): Promise<string> {
  process.stdout.write(q);
  const next = await lines.next();
  if (next.done) {
    console.log("\nEnd of input.");
    process.exit(0);
  }
  return String(next.value).trim();
}

async function choose<T>(prompt: string, options: Array<{ label: string; value: T }>): Promise<T> {
  options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}`));
  for (;;) {
    const n = Number.parseInt(await ask(`${prompt} [1-${options.length}]: `), 10);
    const picked = options[n - 1];
    if (picked) return picked.value;
    console.log("  Please enter one of the numbers shown.");
  }
}

async function askNumber(prompt: string, min: number, max: number): Promise<number> {
  for (;;) {
    const n = Number.parseFloat(await ask(`${prompt} (${min} to ${max}): `));
    if (Number.isFinite(n) && n >= min && n <= max) return n;
    console.log("  Out of range.");
  }
}

async function choosePlayer(seed: string): Promise<PlayerChoice> {
  const preview = initializeWorld({ seed, player: { kind: "existing", partyId: "sdp" } });
  console.log("\nChoose your party:");
  const pick = await choose<string | null>("Party", [
    ...partiesOf(preview).map((p) => ({ label: `${p.name} (${p.shortName}), ${p.scope}`, value: p.id })),
    { label: "Found a new party", value: null },
  ]);
  if (pick) return { kind: "existing", partyId: pick };

  const name = await ask("Party name: ");
  const shortName = (await ask("Abbreviation (2-8 letters): ")).toUpperCase();
  const economic = await askNumber("Economic position, -1 left … +1 right", -1, 1);
  const social = await askNumber("Social position, -1 progressive … +1 conservative", -1, 1);
  const party = NewPartySchema.parse({
    id: shortName.toLowerCase().replace(/[^a-z0-9]/g, "") || "player",
    name, shortName, scope: "national", homeStateId: null,
    ideology: { economic, social },
    priorities: ["education", "healthcare", "economicDevelopment"],
    fiscalStance: Math.max(-1, Math.min(1, economic)),
  });
  return { kind: "new", party };
}

async function buildAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const led = jurisdictionIds(g).filter((j) => governmentOf(g, j)?.leadPartyId === me);
  const kind = await choose("Action", [
    { label: "Campaign in a state", value: "campaign" },
    { label: "Fundraise", value: "fundraise" },
    ...(led.length ? [{ label: "Set a government priority", value: "setPriority" }, { label: "Adjust a budget", value: "adjustBudget" }] : []),
    { label: "Back", value: "back" },
  ]);
  if (kind === "fundraise") return { type: "fundraise", partyId: me };
  if (kind === "campaign") {
    const stateId = await choose("State", statesOf(g).map((s) => ({ label: s.name, value: s.id })));
    const amount = await askNumber("Amount in dollars", 1, Math.max(1, Math.floor(g.parties[me]!.cash)));
    return { type: "campaign", partyId: me, stateId, amount };
  }
  if (kind === "setPriority" || kind === "adjustBudget") {
    const j = await choose("Government", led.map((id) => ({ label: id === FEDERAL ? "Federal" : g.states[id]!.name, value: id })));
    if (kind === "setPriority") {
      const level = j === FEDERAL ? "federal" : "state";
      const area = await choose("Priority", POLICY_AREAS.filter((a) => canActOn(level, a)).map((a) => ({ label: a, value: a })));
      return { type: "setPriority", partyId: me, jurisdictionId: j, area };
    }
    const max = PARAMS.actions.maxBudgetChange;
    const spendingChange = await askNumber("Change in spending, pp of GDP", -max, max);
    const taxChange = await askNumber("Change in revenue, pp of GDP", -max, max);
    return { type: "adjustBudget", partyId: me, jurisdictionId: j, spendingChange, taxChange };
  }
  return null;
}

function save(g: GameState): void {
  mkdirSync("saves", { recursive: true });
  const file = `saves/veridia-${g.seed}-t${g.turn}.json`;
  writeFileSync(file, serializeGame(g));
  console.log(`  Saved to ${file}`);
}

async function main(): Promise<void> {
  let game = values.load
    ? deserializeGame(readFileSync(values.load, "utf8"))
    : initializeWorld({ seed: values.seed, player: await choosePlayer(values.seed) });
  console.log(renderOverview(game));

  for (;;) {
    const queued: Action[] = [];
    let endTurn = false;
    while (!endTurn) {
      console.log(`\n${game.parties[game.playerPartyId]!.shortName}: ${queued.length}/${PARAMS.actions.maxActionsPerParty} actions queued`);
      const cmd = await choose("Command", [
        { label: "Queue an action", value: "act" },
        { label: "End the quarter", value: "end" },
        { label: "Show states", value: "states" },
        { label: "Show your party", value: "party" },
        { label: "Save", value: "save" },
        { label: "Quit", value: "quit" },
      ]);
      if (cmd === "act") {
        const a = await buildAction(game);
        if (a) queued.push(a);
      } else if (cmd === "states") console.log(renderStates(game));
      else if (cmd === "party") console.log(renderPlayerStatus(game));
      else if (cmd === "save") save(game);
      else if (cmd === "quit") return;
      else endTurn = true;
    }
    const before = game.history[game.history.length - 1]?.indicators;
    game = processTurn(game, queued).state;
    console.log(renderTurnReport(game));
    console.log(renderOverview(game, before));
  }
}

main().finally(() => rl.close());
