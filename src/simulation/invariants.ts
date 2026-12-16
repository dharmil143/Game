/**
 * Consistency checks for a game state. Returns a list of violations (empty when
 * the state is valid). Used by tests, on load, and by the CLI after each turn.
 */
import { canActOn } from "./config/powers.js";
import { must, sortedKeys, sum } from "./core/math.js";
import { FEDERAL, type GameState, type Government, type JurisdictionId } from "./model/types.js";
import { contestsState, formationOf, governmentOf, jurisdictionIds, legislatureOf, statesOf } from "./selectors.js";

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
  const confidenceSeats = sum([...gov.partyIds, ...gov.supportPartyIds].map((p) => leg.seats[p] ?? 0));
  if (gov.partyIds[0] !== gov.leadPartyId) out.push(`${j}: lead party must come first`);
  if (gov.partyIds.some((p) => gov.supportPartyIds.includes(p))) out.push(`${j}: a party both governs and supports`);
  const formation = formationOf(game, j);
  if (gov.status === "caretaker" && !formation) out.push(`${j}: caretaker government without a formation process`);
  if (gov.status === "active" && formation) out.push(`${j}: active government during formation`);
  if (gov.status === "active") {
    // Seats only change at elections, which turn every government into a caretaker.
    if (gov.kind === "majority" && confidenceSeats < leg.majority) out.push(`${j}: majority government commands only ${confidenceSeats} seats`);
    if (gov.kind === "minority" && confidenceSeats >= leg.majority) out.push(`${j}: minority government commands a majority`);
    if ([...gov.partyIds, ...gov.supportPartyIds].some((p) => (leg.seats[p] ?? 0) === 0)) out.push(`${j}: a governing or support party holds no seats`);
    const open = game.governmentHistory.filter((r) => r.jurisdictionId === j && r.endedTurn === null);
    if (open.length !== 1 || open[0]?.governmentId !== gov.id) out.push(`${j}: government history does not match the active government`);
  }
  const keys = Object.keys(gov.partnerSatisfaction).sort().join();
  const expected = [...gov.partyIds.slice(1), ...gov.supportPartyIds].sort().join();
  if (gov.status === "active" && keys !== expected) out.push(`${j}: partner satisfaction does not match the coalition`);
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
  if (gov.agreement.headPartyId !== gov.leadPartyId) out.push(`${j}: lead party is not the agreement's head party`);
}

function checkParliament(game: GameState, out: string[]): void {
  for (const bill of Object.values(game.bills)) {
    const last = bill.statusHistory[bill.statusHistory.length - 1];
    if (last?.status !== bill.status) out.push(`${bill.id}: status history out of step`);
    if ((bill.status === "enacted" || bill.status === "rejected") && !bill.vote) out.push(`${bill.id}: decided without a vote`);
    if (bill.vote) {
      const seats = legislatureOf(game, bill.jurisdictionId).totalSeats;
      if (bill.vote.yes + bill.vote.no + bill.vote.abstain > seats) out.push(`${bill.id}: more votes than seats`);
    }
  }
  for (const p of game.policies) if (!game.bills[p.billId] || game.bills[p.billId]?.status !== "enacted") out.push(`policy ${p.billId} has no enacted bill`);
  const ids = new Set<string>();
  for (const r of game.governmentHistory) {
    if (r.endedTurn !== null && r.endedTurn < r.formedTurn) out.push(`${r.governmentId}: ended before it was formed`);
    if (ids.has(r.governmentId)) out.push(`${r.governmentId}: appears twice in the government history`);
    ids.add(r.governmentId);
  }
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
  checkParliament(game, out);
  game.history.forEach((h, i) => {
    if (h.turn !== i) out.push(`history entry ${i} is for turn ${h.turn}`);
  });
  if (game.history.length !== game.turn + 1) out.push("history length does not match the turn");
  return out;
}
