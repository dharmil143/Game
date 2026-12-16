/** One turn = one quarter. Turn 0 is the opening position of the game. */
export const QUARTERS_PER_YEAR = 4;

export function turnToDate(turn: number, startYear: number): { year: number; quarter: number; label: string } {
  const year = startYear + Math.floor(turn / QUARTERS_PER_YEAR);
  const quarter = (turn % QUARTERS_PER_YEAR) + 1;
  return { year, quarter, label: `Q${quarter} ${year}` };
}
