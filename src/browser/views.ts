/**
 * Plain view data for the browser, built from the engine's catalogue and the presentation layer. Everything here
 * is plain data (no GameState), so screens pass it to the move pickers without handing them the game.
 */
import { availableActions, suggestedMoves, type Action, type ActionCategory, type ActionOption, type AmountRange, type GameState } from "../simulation/index.js";
import { CATEGORY_LABELS, CATEGORY_ORDER, amountText, choiceText, describeMove, fieldLabel, place, readableReason } from "../presentation/index.js";

export interface AmountView extends AmountRange {
  label: string;
  minText: string;
  maxText: string;
}

export interface ChoiceView {
  field: string;
  label: string;
  options: Array<{ value: string | number | boolean | null; text: string }>;
}

export interface OptionView {
  key: string;
  group: string;
  category: ActionCategory;
  place: string;
  /** Whether the move acts in the federal legislature, a state, or inside the party. */
  scope: "federal" | "state" | "party";
  /** Imperative title, explanation and timing (describeMove). */
  label: string;
  explanation: string;
  timing: string;
  cost: number;
  problem: string | null;
  action: Action;
  amounts: AmountView[];
  choices: ChoiceView[];
  /** A composed part (terms, package, appointments, orders) the web submits as the engine drafted it, for now. */
  editable: string | null;
}

export interface CategoryView {
  category: ActionCategory;
  label: string;
  options: OptionView[];
}

/** One catalogue option as a row. `action` is the move to show and queue: the option's own, or an instance of it (a suggestion). */
function optionView(game: GameState, o: ActionOption, action: Action = o.action): OptionView {
  const move = describeMove(game, action);
  return {
    key: o.key,
    group: o.group,
    category: o.category,
    place: place(game, o.jurisdictionId),
    scope: o.category === "party" || o.category === "campaign" ? "party" : o.jurisdictionId === "federal" ? "federal" : "state",
    label: move.title,
    explanation: move.explanation,
    timing: move.timing,
    cost: o.cost,
    problem: o.problem === null ? null : readableReason(game, o.problem),
    action,
    amounts: o.amounts.map((r) => ({ ...r, label: fieldLabel(r.field), minText: amountText(r.unit, r.min), maxText: amountText(r.unit, r.max) })),
    choices: o.choices.map((c) => ({ field: c.field, label: fieldLabel(c.field), options: c.values.map((v) => ({ value: v, text: choiceText(c.field, v, game) })) })),
    editable: o.editable,
  };
}

function byCategory(options: OptionView[]): CategoryView[] {
  return CATEGORY_ORDER.map((category) => ({ category, label: CATEGORY_LABELS[category], options: options.filter((o) => o.category === category) }))
    .filter((c) => c.options.length > 0);
}

/** The player's catalogue, by category in display order. */
export function catalogueView(game: GameState): CategoryView[] {
  return byCategory(availableActions(game, game.playerPartyId).map((o) => optionView(game, o)));
}

/**
 * The player's catalogue and the moves suggested from it (suggestedMoves: what the party's own rules would do this
 * quarter), from one build of the catalogue. A suggestion's `action` holds the amounts and choices the rules picked;
 * its `problem` is null, since the suggestion is the move itself rather than the option's default.
 */
export function movesView(game: GameState): { categories: CategoryView[]; suggestions: OptionView[] } {
  const raw = availableActions(game, game.playerPartyId);
  const suggestions = suggestedMoves(game, game.playerPartyId, raw).map((s) => ({ ...optionView(game, s.option, s.action), problem: null }));
  return { categories: byCategory(raw.map((o) => optionView(game, o))), suggestions };
}
