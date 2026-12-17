import type { Ideology } from "../model/types.js";

/** Euclidean distance between two positions on the economic and social axes. */
export function ideologyDistance(a: Ideology, b: Ideology): number {
  return Math.hypot(a.economic - b.economic, a.social - b.social);
}
