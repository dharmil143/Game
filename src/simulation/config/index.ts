import { validateScenario, type ScenarioConfig } from "./schema.js";
import { VERIDIA } from "./veridia.js";

/** Static scenarios by id. Saved games refer to their scenario by id, never embed it. */
const SCENARIOS: Readonly<Record<string, ScenarioConfig>> = { veridia: VERIDIA };

const validated = new Map<string, ScenarioConfig>();

export function getScenario(id: string): ScenarioConfig {
  const cached = validated.get(id);
  if (cached) return cached;
  const raw = SCENARIOS[id];
  if (!raw) throw new Error(`Unknown scenario: ${id}`);
  const scenario = validateScenario(raw);
  validated.set(id, scenario);
  return scenario;
}

export { PARAMS } from "./parameters.js";
export { POWERS, canActOn, FEDERAL_PORTFOLIOS, STATE_PORTFOLIOS } from "./powers.js";
export type { ScenarioConfig, PartyConfig, StateConfig, DemographicGroup } from "./schema.js";
