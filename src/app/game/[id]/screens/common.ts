import type { Action, GameState, WhipTarget } from "../../../../simulation/index";
import type { OptionView } from "../../../../server/views";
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

/** Screens that place catalogue moves inline also get the player's options (built once per page by the server). */
export interface MoveScreenProps extends ScreenProps {
  options: OptionView[];
}

type ActionOf<T extends Action["type"]> = Extract<Action, { type: T }>;

/** Catalogue options of one action type, optionally filtered on the action itself. */
export function optionsOf<T extends Action["type"]>(options: OptionView[], type: T, where: (a: ActionOf<T>) => boolean = () => true): OptionView[] {
  return options.filter((o) => o.action.type === type && where(o.action as ActionOf<T>));
}

/** The whip option for one vote, if the player can whip on it. */
export function whipOption(options: OptionView[], target: WhipTarget): OptionView | undefined {
  return optionsOf(options, "setWhip", (a) => JSON.stringify(a.target) === JSON.stringify(target))[0];
}
