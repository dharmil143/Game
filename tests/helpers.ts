import { initializeWorld, type GameState, type PlayerChoice } from "../src/simulation/index.js";

/**
 * Let the event loop turn over. Long simulations await this between quarters so that a test worker
 * keeps answering the runner (a worker blocked for a minute times out its RPC calls).
 */
export const breathe = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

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

import { draftTerms } from "../src/simulation/modules/coalition/agreement.js";
import { endGovernment, installGovernment } from "../src/simulation/modules/government/formGovernment.js";
import type { GameState as G, PartyId } from "../src/simulation/index.js";

/** Replace the federal seat distribution (parties not listed get 0). Must total 200. */
export function setFederalSeats(game: G, seats: Record<PartyId, number>): void {
  const all: Record<PartyId, number> = {};
  for (const p of Object.keys(game.parties)) all[p] = seats[p] ?? 0;
  const total = Object.values(all).reduce((a, b) => a + b, 0);
  if (total !== game.federal.parliament.totalSeats) throw new Error(`seats total ${total}`);
  game.federal.parliament.seats = all;
}

/** Install a federal government directly from default terms. */
export function installFederal(game: G, formateur: PartyId, partners: PartyId[] = [], support: PartyId[] = []): void {
  installGovernment(game, draftTerms(game, "federal", formateur, partners, support), game.turn);
}

/** Put the federal government into formation, as after an election. */
export function openFederalFormation(game: G): void {
  endGovernment(game, "federal", "election", game.turn);
}
