import { initializeWorld, type GameState, type PlayerChoice } from "../src/simulation/index.js";

export function newGame(seed = "test-seed", player: PlayerChoice = { kind: "existing", partyId: "lib" }): GameState {
  return initializeWorld({ seed, player });
}

/** JSON with object keys sorted, so equality ignores insertion order. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    return v;
  });
}

/** Rebuild a record with its keys inserted in reverse order. */
export function reversed<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).reverse());
}
