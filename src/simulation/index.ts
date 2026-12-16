/** Public API of the simulation engine. Frontends and scripts import from here only. */
export * from "./model/types.js";
export * from "./selectors.js";
export { getScenario, PARAMS, POWERS, canActOn } from "./config/index.js";
export type { ScenarioConfig } from "./config/index.js";
export { initializeWorld, type InitOptions, type PlayerChoice } from "./modules/world/initialize.js";
export { NewPartySchema, type NewPartyInput } from "./modules/parties/createParty.js";
export { ActionSchema } from "./modules/actions/schema.js";
export { validateActions } from "./modules/actions/validate.js";
export { decideForParty } from "./modules/npc/decide.js";
export { formCoalition, coalitionSeats, ideologyDistance } from "./modules/coalition/formCoalition.js";
export { dhondt } from "./modules/elections/apportionment.js";
export { processTurn, processTurns, npcActions, PHASES, type TurnResult, type TurnOptions } from "./turn/processTurn.js";
export { checkInvariants } from "./invariants.js";
export { serializeGame, deserializeGame } from "./persistence/save.js";
export { turnToDate } from "./core/calendar.js";
export { streamFor } from "./core/rng.js";
