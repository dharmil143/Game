import type { GameState } from "../../../../simulation/index";
import { supportHistory } from "../../../../presentation/index";
import type { ChartSeries } from "../Chart";

/** Party → categorical slot, fixed by party id so a party keeps its colour on every chart. */
export function partySlots(game: GameState): Record<string, number> {
  return Object.fromEntries(Object.keys(game.parties).sort().map((p, i) => [p, (i % 8) + 1]));
}

/** National vote intention per party, as chart series. */
export function supportSeries(game: GameState): ChartSeries[] {
  const slots = partySlots(game);
  return supportHistory(game).map((s) => ({ label: s.shortName, points: s.points, slot: slots[s.partyId], yours: s.partyId === game.playerPartyId }));
}

export interface ScreenProps {
  game: GameState;
  gameId: string;
}
