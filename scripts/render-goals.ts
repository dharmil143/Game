/** Objectives, legacy and the rivals' scoreboard. Read-outs only: the scores are derived in the engine (modules/goals/goals.ts). */
import { campaignOver, isMinorParty, legacyOf, partiesOf, turnToDate, PARAMS, type GameState, type PartyId } from "../src/simulation/index.js";
import { section, table } from "./render.js";

const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;

/** One party's objectives and legacy. */
export function renderObjectives(g: GameState, partyId: PartyId = g.playerPartyId): string {
  const l = legacyOf(g, partyId);
  const rows = l.objectives.map((o) => [
    o.achievedTurn !== null ? "✓" : "·",
    o.title,
    String(o.points),
    o.achievedTurn !== null ? date(g, o.achievedTurn) : o.progress || "not yet",
    o.description,
  ]);
  const left = l.quartersLeft > 0 ? `${l.quartersLeft} quarters left in the ${PARAMS.goals.campaignQuarters / 4}-year campaign` : "The campaign is over; play on if you like, but the record is written";
  const party = g.parties[partyId];
  const tier = !party ? "" : party.scope === "regional" ? "A regional party: you play for your home state and a federal voice. " :
    isMinorParty(g, party) ? "A minor national party: you play for a breakthrough and a place in government, not the premiership. " : "A major national party: you play for power. ";
  return section(`Objectives and legacy: ${party?.name ?? partyId}`) + "\n" +
    `${tier}${left}. Score ${l.score}/100 · ${l.rating}\n\n` +
    table(["", "Objective", "Pts", "Achieved", "What it takes"], rows, [0, 1, 3, 4]) + "\n\n" +
    `Legacy (${l.legacyPoints.toFixed(1)}/${PARAMS.goals.legacy} pts): manifesto priorities with an act you sponsored still in force — ` +
    l.priorities.map((a) => `${l.delivered.includes(a) ? "✓" : "·"} ${a}`).join(", ");
}

/** Every party's score, best first. */
export function renderScoreboard(g: GameState): string {
  const rows = partiesOf(g)
    .map((p) => ({ p, l: legacyOf(g, p.id) }))
    .sort((a, b) => b.l.score - a.l.score || a.p.id.localeCompare(b.p.id))
    .map(({ p, l }) => [
      `${p.shortName}${p.id === g.playerPartyId ? " (you)" : ""}`,
      String(l.score),
      l.rating,
      `${l.objectives.filter((o) => o.achievedTurn !== null).length}/${l.objectives.length}`,
      `${l.delivered.length}/${l.priorities.length}`,
    ]);
  return section("The rivals") + "\n" + table(["Party", "Score", "Rating", "Objectives", "Priorities delivered"], rows);
}

/** The end-of-campaign report, shown once when the campaign's last quarter is played. */
export function renderCampaignReport(g: GameState): string {
  if (!campaignOver(g)) return "";
  const l = legacyOf(g, g.playerPartyId);
  const rank = partiesOf(g).map((p) => legacyOf(g, p.id).score).filter((s) => s > l.score).length + 1;
  return section("The campaign is over") + "\n" +
    `After ${PARAMS.goals.campaignQuarters / 4} years, history files ${g.parties[g.playerPartyId]?.name ?? "your party"} under "${l.rating}" (${l.score}/100, ${rank === 1 ? "the best record of any party" : `number ${rank} of ${partiesOf(g).length}`}).\n` +
    renderObjectives(g) + "\n\n" + renderScoreboard(g);
}
