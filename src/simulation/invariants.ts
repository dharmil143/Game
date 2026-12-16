/**
 * Consistency checks for a game state. Returns a list of violations (empty when
 * the state is valid). Used by tests, on load, and by the CLI after each turn.
 */
import { canActOn } from "./config/powers.js";
import { must, sortedKeys, sum } from "./core/math.js";
import { FEDERAL, type GameState, type Government, type JurisdictionId } from "./model/types.js";
import { contestsState, governmentOf, jurisdictionIds, legislatureOf, statesOf } from "./selectors.js";

const EPS = 1e-6;

function checkLegislature(game: GameState, j: JurisdictionId, out: string[]): void {
  const leg = legislatureOf(game, j);
  const seats = Object.values(leg.seats);
  if (sum(seats) !== leg.totalSeats) out.push(`${j}: seats sum to ${sum(seats)}, expected ${leg.totalSeats}`);
  if (seats.some((s) => !Number.isInteger(s) || s < 0)) out.push(`${j}: seat counts must be non-negative integers`);
  if (leg.majority !== Math.floor(leg.totalSeats / 2) + 1) out.push(`${j}: wrong majority threshold`);
  for (const p of sortedKeys(game.parties)) if (leg.seats[p] === undefined) out.push(`${j}: no seat entry for ${p}`);
}

function checkGovernment(game: GameState, j: JurisdictionId, gov: Government | null, out: string[]): void {
  if (!gov) {
    out.push(`${j}: has no government`);
    return;
  }
  const leg = legislatureOf(game, j);
  const govSeats = sum(gov.partyIds.map((p) => leg.seats[p] ?? 0));
  if (gov.partyIds[0] !== gov.leadPartyId) out.push(`${j}: lead party must come first`);
  if (gov.kind === "majority" && govSeats < leg.majority) out.push(`${j}: majority government holds only ${govSeats} seats`);
  if (gov.partyIds.some((p) => (leg.seats[p] ?? 0) === 0)) out.push(`${j}: a governing party holds no seats`);
  const head = game.politicians[gov.headId];
  if (!head || head.partyId !== gov.leadPartyId) out.push(`${j}: head of government is not from the lead party`);
  const seen = new Set<string>();
  for (const post of gov.cabinet) {
    const pol = game.politicians[post.politicianId];
    if (!pol || pol.partyId !== post.partyId) out.push(`${j}: ${post.portfolio} held by wrong party`);
    if (!gov.partyIds.includes(post.partyId)) out.push(`${j}: ${post.portfolio} held by a non-governing party`);
    if (seen.has(post.politicianId)) out.push(`${j}: politician ${post.politicianId} holds two posts`);
    seen.add(post.politicianId);
  }
  const level = j === FEDERAL ? "federal" : "state";
  if (gov.priority && !canActOn(level, gov.priority)) out.push(`${j}: priority ${gov.priority} is outside ${level} powers`);
}

function checkStates(game: GameState, out: string[]): void {
  for (const s of statesOf(game)) {
    if (Math.abs(sum(Object.values(s.support)) - 1) > EPS) out.push(`${s.id}: support does not sum to 1`);
    if (Math.abs(sum(Object.values(s.demographics)) - 1) > EPS) out.push(`${s.id}: demographics do not sum to 1`);
    for (const p of sortedKeys(s.support)) {
      if (!contestsState(must(game.parties, p), s.id)) out.push(`${s.id}: ${p} has support but does not contest it`);
    }
    if (!Number.isInteger(s.economy.population) || s.economy.population <= 0) out.push(`${s.id}: invalid population`);
    if (!(s.economy.gdp > 0)) out.push(`${s.id}: invalid GDP`);
  }
}

export function checkInvariants(game: GameState): string[] {
  const out: string[] = [];
  if (!game.parties[game.playerPartyId]) out.push(`player party ${game.playerPartyId} does not exist`);
  for (const j of jurisdictionIds(game)) {
    checkLegislature(game, j, out);
    checkGovernment(game, j, governmentOf(game, j), out);
  }
  checkStates(game, out);
  game.history.forEach((h, i) => {
    if (h.turn !== i) out.push(`history entry ${i} is for turn ${h.turn}`);
  });
  if (game.history.length !== game.turn + 1) out.push("history length does not match the turn");
  return out;
}
