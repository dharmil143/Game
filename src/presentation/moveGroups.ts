/**
 * Grouping a list of moves for display: moves of one kind in several places (a shadow cabinet in each legislature,
 * candidate selection in three states) become one group with a plural title, so a long list reads as a few
 * decisions. Order is kept: a group sits where its first move was, and its moves keep their order. A move of a kind
 * that appears once stays a group of one, titled by its own label.
 *
 * Engine-free (no imports at all): a client component imports this module directly.
 */

export interface Groupable {
  action: { type: string };
  place: string;
  label: string;
}

export interface MoveGroup<T> {
  /** The move's own title for a group of one; a plural title otherwise. */
  title: string;
  /** "Federal, Highlands and Westland". */
  places: string;
  moves: T[];
}

/** Plural titles for the kinds of move that come several at a time. */
const FAMILY: Record<string, string> = {
  appointShadowCabinet: "Appoint shadow cabinets",
  scrutinizeSpending: "Scrutinise government spending",
  selectCandidates: "Choose candidates",
  introduceBill: "Introduce bills",
  proposeAmendment: "Move amendments",
  tableMotion: "Table motions",
  proposeGovernment: "Propose governments",
  respondToCrisis: "Respond to crises",
  courtInterest: "Court organised interests",
  organize: "Organise branches",
};

const list = (items: readonly string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

export function groupMoves<T extends Groupable>(moves: readonly T[]): MoveGroup<T>[] {
  const order: string[] = [];
  const byKind = new Map<string, T[]>();
  for (const m of moves) {
    const kind = m.action.type;
    const group = byKind.get(kind);
    if (group) group.push(m);
    else {
      byKind.set(kind, [m]);
      order.push(kind);
    }
  }
  return order.map((kind) => {
    const group = byKind.get(kind)!;
    const first = group[0]!;
    const title = group.length === 1 ? first.label : FAMILY[kind] ?? `${first.label}, and ${group.length - 1} more like it`;
    return { title, places: list([...new Set(group.map((m) => m.place))]), moves: group };
  });
}
