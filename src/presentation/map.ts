/**
 * The map of Veridia: the eight states and a layer of game data drawn over them, as plain data for any front end.
 *
 * Shapes are built from shared borders. Each border is one line between two junctions, traced by the two states it
 * divides (one forwards, one backwards), so neighbouring states meet exactly and two states share a border on the
 * map if and only if they are neighbours in the scenario (tests/map.test.ts checks both ways). Two quirks of the
 * scenario's geography are drawn as they are: the Highlands is an inland plateau (it touches only Northland,
 * Westland and Centralia), and Centralia, Eastland, Coastland and Riverland meet at a single point, since Centralia
 * does not border Coastland and Eastland does not border Riverland.
 *
 * Borders are roughened by midpoint displacement from a hash of the border's id: the same every time, never random.
 * The shapes are view data: the engine never reads them. Derived from the game state; nothing is stored.
 */
import { contestsState, pollIn, statesOf, type GameState, type StateId } from "../simulation/index.js";
import { partyList, pct, short, statusLabel } from "./format.js";
import { partySlot } from "./labels.js";
import { stateRows } from "./overview.js";
import { MAP_VIEWBOX, mapCoastline, mapLabelPoints, mapOutlines, pathOf, type MapPoint } from "./mapShapes.js";

export * from "./mapShapes.js";

// --- Layers -----------------------------------------------------------------------------------------

export type MapLayer = "government" | "you" | "economy" | "crises";

export const MAP_LAYERS: ReadonlyArray<{ id: MapLayer; label: string }> = [
  { id: "government", label: "Who governs" },
  { id: "you", label: "Your vote" },
  { id: "economy", label: "Unemployment" },
  { id: "crises", label: "Crises" },
];

export const isMapLayer = (v: string | undefined): v is MapLayer => MAP_LAYERS.some((l) => l.id === v);

/** How a state is filled: in a party's colour, along a scale (0..1, brass for your strength, red for trouble), or not at all. */
export type MapFill = { kind: "party"; slot: number } | { kind: "scale"; value: number; tone: "brass" | "bad" } | { kind: "none" };

export interface MapState {
  id: StateId;
  name: string;
  capital: string;
  /** SVG path of the outline, in MAP_VIEWBOX coordinates. */
  d: string;
  label: MapPoint;
  fill: MapFill;
  /** This layer's reading in a few words: "CU + WP", "Your vote 22.5%". */
  caption: string;
  /** The facts for a side panel, whatever the layer. */
  facts: Array<{ label: string; value: string }>;
  yourBranch: boolean;
  youGovern: boolean;
  /** "Election in 2 quarters" when one is a year away or less. */
  electionSoon: string | null;
  /** The worst running crisis touching the state. */
  crisis: { title: string; severe: boolean } | null;
}

export interface MapView {
  viewBox: string;
  /** The coastline, for drawing the shallows around the country. */
  coast: string;
  layer: MapLayer;
  states: MapState[];
  legend: { kind: "parties"; items: Array<{ slot: number; name: string; you: boolean }> } | { kind: "scale"; tone: "brass" | "bad"; low: string; high: string; title: string };
}

const quarters = (n: number) => (n === 1 ? "1 quarter" : `${n} quarters`);

/** The map with one layer of data. */
export function mapView(g: GameState, layer: MapLayer = "government"): MapView {
  const you = g.parties[g.playerPartyId]!;
  const rows = Object.fromEntries(stateRows(g).map((r) => [r.id, r]));
  const outlines = mapOutlines();
  const labels = mapLabelPoints();
  const states = statesOf(g).filter((s) => outlines[s.id]);
  const running = g.crises.filter((c) => c.status !== "resolved");
  const unemployment = states.map((s) => s.economy.unemployment);
  const [uLow, uHigh] = [Math.min(...unemployment), Math.max(...unemployment)];
  const POLL_TOP = 0.4;

  const list: MapState[] = states.map((s) => {
    const gov = s.government;
    const contests = contestsState(you, s.id);
    const poll = contests ? pollIn(g, you.id, s.id) : null;
    const crises = running.filter((c) => c.stateIds.includes(s.id)).sort((a, b) => b.severity - a.severity || (a.id < b.id ? -1 : 1));
    const worst = crises[0];
    const away = s.nextElectionTurn - g.turn;
    const row = rows[s.id]!;

    let fill: MapFill;
    let caption: string;
    if (layer === "government") {
      fill = gov ? { kind: "party", slot: partySlot(g, gov.leadPartyId) } : { kind: "none" };
      caption = gov ? `${partyList(g, gov.partyIds)}${gov.status === "caretaker" ? ", caretaker" : ""}` : "No government";
    } else if (layer === "you") {
      fill = poll === null ? { kind: "none" } : { kind: "scale", value: Math.min(1, poll / POLL_TOP), tone: "brass" };
      caption = poll === null ? "No branch here" : `Your vote ${pct(poll * 100)}`;
    } else if (layer === "economy") {
      fill = { kind: "scale", value: uHigh > uLow ? (s.economy.unemployment - uLow) / (uHigh - uLow) : 0.5, tone: "bad" };
      caption = `Unemployment ${pct(s.economy.unemployment)}`;
    } else {
      fill = worst ? { kind: "scale", value: Math.max(0.15, worst.severity), tone: "bad" } : { kind: "none" };
      caption = crises.length === 0 ? "No crisis" : crises.length === 1 ? "1 crisis" : `${crises.length} crises`;
    }

    return {
      id: s.id, name: s.name, capital: s.capital, d: pathOf(outlines[s.id]!), label: labels[s.id]!, fill, caption,
      facts: [
        { label: "Capital", value: s.capital },
        { label: "Government", value: row.government },
        { label: "Chief Minister", value: row.chiefMinister },
        { label: "Your role", value: capitalise(statusLabel(g, you.id, s.id)) },
        { label: "Your vote", value: poll === null ? "No branch here" : pct(poll * 100) },
        { label: "Unemployment", value: row.unemployment },
        { label: "Approval of the government", value: row.approval },
        { label: "Next election", value: row.nextElection },
        { label: "Crises", value: crises.length === 0 ? "None" : crises.map((c) => c.title).join(", ") },
      ],
      yourBranch: contests,
      youGovern: !!gov && (gov.partyIds.includes(you.id) || gov.supportPartyIds.includes(you.id)),
      electionSoon: away <= 0 ? "Election due" : away <= 4 ? `Election in ${quarters(away)}` : null,
      crisis: worst ? { title: worst.title, severe: worst.severity >= 0.6 || worst.status === "escalating" } : null,
    };
  });

  const leads = [...new Set(states.map((s) => s.government?.leadPartyId).filter((p): p is string => !!p))].sort();
  const legend: MapView["legend"] =
    layer === "government" ? { kind: "parties", items: leads.map((p) => ({ slot: partySlot(g, p), name: short(g, p), you: p === you.id })) }
    : layer === "you" ? { kind: "scale", tone: "brass", title: "Your vote", low: "0%", high: `${pct(POLL_TOP * 100, 0)} or more` }
    : layer === "economy" ? { kind: "scale", tone: "bad", title: "Unemployment", low: pct(uLow), high: pct(uHigh) }
    : { kind: "scale", tone: "bad", title: "Worst crisis", low: "Minor", high: "Severe" };

  return { viewBox: MAP_VIEWBOX, coast: pathOf(mapCoastline()), layer, states: list, legend };
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
