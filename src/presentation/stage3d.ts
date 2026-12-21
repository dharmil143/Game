/**
 * The words of the 3D stages (the map in relief, the chamber, a division acted out): switch names, captions,
 * buttons and the accessible names of the scenes. The components only place them.
 */
import type { DivisionStage } from "./chamber3d.js";
import type { ChamberView, SeatBlock } from "./parliament.js";

export const STAGE_WORDS = {
  map: { label: "Map style", "3d": "Relief", flat: "Flat", states: "States" },
  chamber: { label: "Chamber style", "3d": "3D chamber", flat: "Seats only", idle: "Point at a member to see their party. Drag to look around." },
  division: {
    watch: "Watch the division",
    watchForecast: "Watch the forecast division",
    again: "Divide again",
    reset: "Back to the benches",
    ready: "Press play to see the house divide.",
    dividing: "The house is dividing…",
  },
} as const;

/** The chamber scene's accessible name: "The Federal Parliament in 3D: SDP 78, LIB 23, …". */
export function chamberSceneLabel(c: ChamberView): string {
  return `The ${c.title} in 3D: ${c.blocks.map((b) => `${b.shortName} ${b.seats}`).join(", ")}`;
}

/** What pointing at a party's members says: its short name, then "Liberal Party: 23 seats, leads the government (you)". */
export function seatBlockCaption(b: SeatBlock): { party: string; detail: string } {
  return { party: b.shortName, detail: `${b.name}: ${b.seats} ${b.seats === 1 ? "seat" : "seats"}, ${b.role.toLowerCase()}${b.isPlayer ? " (you)" : ""}` };
}

/** A division scene's name, and its result once the house has divided ("As forecast: Ayes 101, …"). */
export function divisionSceneWords(billTitle: string, stage: DivisionStage, forecast: boolean): { title: string; result: string; watch: string } {
  return {
    title: forecast ? `The forecast division on ${billTitle}` : `The division on ${billTitle}`,
    result: forecast ? `As forecast: ${stage.summary}` : stage.summary,
    watch: forecast ? STAGE_WORDS.division.watchForecast : STAGE_WORDS.division.watch,
  };
}
