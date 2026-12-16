/**
 * NPC decisions about crises. Every candidate is checked with the engine's own
 * rules (`responseProblem`, `crisisMoveProblem`) and judged with its own
 * formulas (`committedMitigation`, `crisisMoveImpact`), so NPCs know exactly
 * what the player can know.
 *
 * Governments: for each crisis they answer for, score each allowed response
 *   gain   = fit × mitigation × (1 − mitigation already committed) × (0.5 + severity) × (0.5 + attention/100)
 *   cost   = spending pp × (0.5 + max(0, fiscal stance) + max(0, deficit / limit − 0.5))
 *   tilt   = −0.1 × economic ideology for spending, assistance and union talks;
 *            +0.05 × economic ideology for regulation and investigations
 *   and take the best if gain − cost + tilt > 0.08 and less than 60 % is already covered.
 *   States ask for federal help once a crisis is serious; the federation grants
 *   it when asked (or when severe) and it has room to borrow.
 * Opposition: on a crisis with attention ≥ 35 it has not spoken on for two
 * quarters, the move with the largest predicted impact if above 0.06; failing that, back the government on a
 * well-handled serious crisis when on good terms with its lead party.
 */
import { RESPONSES } from "../../config/events.js";
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import {
  FEDERAL,
  RESPONSE_IDS,
  type Action,
  type CrisisMove,
  type GameState,
  type Party,
  type ResponseId,
} from "../../model/types.js";
import { gdpOf, governmentOf, mutualRelation, nationalGdp } from "../../selectors.js";
import { deficitRatio } from "../parliament/opposition.js";
import { committedMitigation, crisisMoveImpact, crisisMoveProblem, definitionOf, responseProblem, responseSpending } from "./crises.js";
import { unresolved } from "./triggers.js";

const C = PARAMS.crises;
const SPENDERS: ReadonlySet<ResponseId> = new Set(["emergencyFunding", "publicAssistance", "unionTalks", "federalAssistance"]);
const RULE_MAKERS: ReadonlySet<ResponseId> = new Set(["regulation", "investigation"]);

function responseScore(game: GameState, party: Party, crisisId: string, response: ResponseId, j: string): number {
  const c = game.crises.find((x) => x.id === crisisId);
  if (!c) return -1;
  const fit = definitionOf(c).responses[response] ?? 0;
  if (response === "requestAssistance") return c.severity >= C.serious ? 0.3 * c.severity + 0.1 : -1;
  const gain = fit * RESPONSES[response].mitigation * (1 - committedMitigation(c)) * (0.5 + c.severity) * (0.5 + c.attention / 100);
  const limit = j === FEDERAL ? C.federalBorrowingLimit : C.stateBorrowingLimit;
  const aversion = 0.5 + Math.max(0, party.manifesto.fiscalStance) + Math.max(0, deficitRatio(game, j) / limit - 0.5);
  // Federal assistance is a share of the affected states' GDP; cost it as pp of national GDP.
  const affected = c.stateIds.reduce((s, id) => s + gdpOf(game, id), 0) / nationalGdp(game);
  const spend = responseSpending(c, response, j)?.pp ?? (response === "federalAssistance" ? RESPONSES.federalAssistance.grant * 100 * affected : 0);
  const tilt = SPENDERS.has(response) ? -0.1 * party.ideology.economic : RULE_MAKERS.has(response) ? 0.05 * party.ideology.economic : 0;
  return gain - spend * aversion + tilt;
}

/** At most one response per crisis, best first; at most `limit` in all. */
function governmentResponses(game: GameState, party: Party, limit: number): Action[] {
  const out: Array<{ action: Action; score: number }> = [];
  for (const c of unresolved(game)) {
    if (c.severity < 0.15 && c.attention < 30) continue;
    if (committedMitigation(c) >= 0.6) continue;
    let best: { response: ResponseId; score: number } | null = null;
    for (const response of RESPONSE_IDS) {
      const check = responseProblem(game, party.id, c.id, response);
      if (typeof check === "string") continue;
      const score = responseScore(game, party, c.id, response, check.jurisdictionId);
      if (score > 0.08 && (!best || score > best.score)) best = { response, score };
    }
    if (best) out.push({ action: { type: "respondToCrisis", partyId: party.id, crisisId: c.id, response: best.response }, score: best.score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit).map((x) => x.action);
}

function oppositionMove(game: GameState, config: ScenarioConfig, party: Party): Action | null {
  let best: { action: Action; score: number } | null = null;
  for (const c of unresolved(game)) {
    if (c.attention < 35 || c.opposition.some((o) => o.partyId === party.id && game.turn - o.turn < 2)) continue;
    for (const move of ["criticise", "challengeSpending", "alternative"] as CrisisMove[]) {
      if (crisisMoveProblem(game, party.id, c.id, move)) continue;
      const impact = crisisMoveImpact(game, config.groups, c, party.id, move);
      if (impact > 0.06 && (!best || impact > best.score)) best = { action: { type: "crisisOpposition", partyId: party.id, crisisId: c.id, move }, score: impact };
    }
    const gov = governmentOf(game, c.jurisdictionId);
    if (!best && gov && c.handling > 0.3 && c.severity >= C.serious && !crisisMoveProblem(game, party.id, c.id, "support") &&
      (gov.supportPartyIds.includes(party.id) || mutualRelation(game, party.id, gov.leadPartyId) >= 20)) {
      best = { action: { type: "crisisOpposition", partyId: party.id, crisisId: c.id, move: "support" }, score: 0 };
    }
  }
  return best?.action ?? null;
}

/** A party's crisis actions this quarter: responses where it governs, one stand where it opposes. */
export function crisisDecisions(game: GameState, config: ScenarioConfig, party: Party): Action[] {
  const actions = governmentResponses(game, party, 2);
  const move = oppositionMove(game, config, party);
  return move ? [...actions, move] : actions;
}
