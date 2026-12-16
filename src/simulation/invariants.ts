/**
 * Consistency checks for a game state. Returns a list of violations (empty when
 * the state is valid). Used by tests, on load, and by the CLI after each turn.
 */
import { canActOn, POWERS } from "./config/powers.js";
import { roleMap } from "./modules/politicians/careers.js";
import { must, sortedKeys, sum } from "./core/math.js";
import { FEDERAL, SECTORS, SERVICES, type BudgetAccounts, type GameState, type Government, type JurisdictionId } from "./model/types.js";
import { PARAMS } from "./config/parameters.js";
import { eventDefinition } from "./config/events.js";
import { canFund, canLevy } from "./config/powers.js";
import { contestsState, formationOf, governmentOf, jurisdictionIds, legislatureOf, partiesOf, statesOf } from "./selectors.js";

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

function finite(...xs: number[]): boolean {
  return xs.every((x) => Number.isFinite(x));
}

function accountsBalance(a: BudgetAccounts, federal: boolean): boolean {
  const spending = sum(Object.values(a.spending).map((v) => v ?? 0));
  const revenue = sum(Object.values(a.revenue).map((v) => v ?? 0));
  const expected = federal ? spending + a.transfers + a.interest - revenue : spending + a.interest - revenue - a.transfers;
  return Math.abs(expected - a.deficit) <= 1e-6 * Math.max(1, Math.abs(spending));
}

/** The economy: GDP identity, sector and employment shares, services, budgets within constitutional powers. */
function checkEconomy(game: GameState, out: string[]): void {
  const e = game.economy;
  if (!finite(e.inflation, e.policyRate, e.realGrowth, e.priceLevel, e.worldGrowth) || e.priceLevel <= 0) out.push("national economy has an invalid value");
  for (const s of statesOf(game)) {
    const eco = s.economy;
    const d = eco.demand;
    if (!finite(eco.gdp, eco.potentialGdp, eco.unemployment) || eco.potentialGdp <= 0) out.push(`${s.id}: invalid economy`);
    if (Math.abs(d.consumption + d.investment + d.government + d.exports - d.imports - 1) > EPS) out.push(`${s.id}: C + I + G + X − M ≠ GDP`);
    if ([d.consumption, d.investment, d.government, d.exports, d.imports].some((v) => !(v >= 0))) out.push(`${s.id}: negative GDP component`);
    const shares = SECTORS.map((k) => eco.sectors[k].share);
    const employment = SECTORS.map((k) => eco.sectors[k].employment);
    if (Math.abs(sum(shares) - 1) > EPS || shares.some((v) => !(v > 0))) out.push(`${s.id}: sector shares do not sum to 1`);
    if (Math.abs(sum(employment) - 1) > EPS || employment.some((v) => !(v > 0))) out.push(`${s.id}: sector employment does not sum to 1`);
    for (const k of SERVICES) {
      const v = s.services[k];
      if ([v.quality, v.capacity, v.satisfaction, v.expectation].some((x) => !(x >= 0 && x <= 100))) out.push(`${s.id}: ${k} index out of range`);
    }
    for (const [t, rate] of Object.entries(s.budget.taxRates)) {
      if (!canLevy("state", t as never) || !(rate >= 0) || rate > (PARAMS.taxes.maxRates as Record<string, number>)[t]! + EPS) out.push(`${s.id}: invalid tax ${t}`);
    }
    for (const [dep, ratio] of Object.entries(s.budget.spending)) if (!canFund("state", dep as never) || !((ratio ?? 0) >= 0)) out.push(`${s.id}: invalid spending on ${dep}`);
    if (!finite(s.budget.debt) || !accountsBalance(s.budget.accounts, false)) out.push(`${s.id}: budget accounts do not balance`);
  }
  const fb = game.federal.budget;
  for (const [t, rate] of Object.entries(fb.taxRates)) {
    if (!canLevy("federal", t as never) || !(rate >= 0) || rate > (PARAMS.taxes.maxRates as Record<string, number>)[t]! + EPS) out.push(`federal: invalid tax ${t}`);
  }
  for (const [dep, ratio] of Object.entries(fb.spending)) if (!((ratio ?? 0) >= 0)) out.push(`federal: negative spending on ${dep}`);
  if (!finite(fb.debt, fb.effectiveInterestRate) || !accountsBalance(fb.accounts, true)) out.push("federal: budget accounts do not balance");
  // Equalisation is paid once and received once.
  const received = sum(statesOf(game).map((s) => s.budget.accounts.transfers));
  if (Math.abs(received - fb.accounts.transfers) > 1e-6 * Math.max(1, fb.accounts.transfers)) out.push("transfers received by the states differ from those the federation paid");
  for (const p of game.policies) {
    if (p.startTurn <= p.enactedTurn) out.push(`policy ${p.billId} starts before it was enacted`);
  }
}

/**
 * Events and crises: values in range, a resolved crisis has stopped its spending
 * and grants, no event runs twice in the same place, and the limits hold.
 */
function checkCrises(game: GameState, out: string[]): void {
  const ids = new Set<string>();
  const running = new Set<string>();
  let open = 0;
  for (const c of game.crises) {
    if (ids.has(c.id)) out.push(`crisis ${c.id} appears twice`);
    ids.add(c.id);
    if (!eventDefinition(c.definitionId)) out.push(`crisis ${c.id}: unknown event ${c.definitionId}`);
    if (!(c.severity >= 0 && c.severity <= 1) || !(c.attention >= 0 && c.attention <= 100) || !(c.handling >= -1 && c.handling <= 1)) {
      out.push(`crisis ${c.id}: severity, attention or handling out of range`);
    }
    if (c.startTurn > game.turn || c.stateIds.length === 0 || c.stateIds.some((id) => !game.states[id])) out.push(`crisis ${c.id}: invalid start or states`);
    if ((c.status === "resolved") !== (c.resolvedTurn !== null)) out.push(`crisis ${c.id}: status and resolution disagree`);
    for (const r of c.responses) {
      if (r.turn < c.startTurn || r.effectiveTurn < r.turn) out.push(`crisis ${c.id}: response ${r.responseId} out of order`);
      if (c.status === "resolved" && r.endedTurn === null) out.push(`crisis ${c.id}: ${r.responseId} still running after the crisis ended`);
    }
    if (c.status !== "resolved") {
      open += 1;
      const key = c.id.slice(0, c.id.lastIndexOf("-"));
      if (running.has(key)) out.push(`crisis ${c.definitionId} runs twice in the same place`);
      running.add(key);
    }
  }
  if (open > PARAMS.crises.maxActive + 1) out.push(`${open} unresolved crises exceed the limit`);
  for (const m of Object.values(game.motions)) {
    if (m.kind === "emergency" && (!m.crisisId || !ids.has(m.crisisId))) out.push(`${m.id}: emergency motion without its crisis`);
  }
}

/** State branches, federal lean and relations, programmes and resisted policies (Milestone 5). */
function checkFederalism(game: GameState, out: string[]): void {
  for (const party of Object.values(game.parties)) {
    for (const s of statesOf(game)) {
      const branch = party.branches[s.id];
      if (contestsState(party, s.id) !== !!branch) out.push(`${party.id}: branch in ${s.id} does not match where it stands`);
      if (!branch) continue;
      if (!(branch.cash >= 0)) out.push(`${party.id}/${s.id}: negative branch cash`);
      if (!(branch.organization >= 0 && branch.organization <= 100)) out.push(`${party.id}/${s.id}: organisation out of range`);
      if (branch.priorities.length === 0 || branch.priorities.some((a) => !canActOn("state", a))) out.push(`${party.id}/${s.id}: invalid state manifesto`);
    }
  }
  for (const s of statesOf(game)) {
    if (!(s.federalRelations >= -100 && s.federalRelations <= 100)) out.push(`${s.id}: federal relations out of range`);
    for (const [p, v] of Object.entries(s.federalLean)) if (!Number.isFinite(v)) out.push(`${s.id}: federal lean of ${p} is not finite`);
  }
  const running = new Set<string>();
  for (const p of game.programmes) {
    if (p.endedTurn === null) {
      if (running.has(p.department)) out.push(`two running ${p.department} programmes`);
      running.add(p.department);
      if (game.turn > p.endTurn) out.push(`${p.id}: past its end but not ended`);
    }
    for (const x of p.participants) {
      if ((x.status === "member" || x.status === "suspended") && x.joinedTurn === null) out.push(`${p.id}: ${x.stateId} is a member without joining`);
      if (x.status === "invited" && game.turn > p.proposedTurn) out.push(`${p.id}: ${x.stateId} still invited after the answer quarter`);
    }
  }
  for (const pol of game.policies) {
    if (pol.resistedBy.length > 0 && (pol.jurisdictionId !== FEDERAL || POWERS[pol.area] !== "shared")) out.push(`${pol.billId}: only federal policies in shared areas can be resisted`);
  }
}

const range = (x: number) => x >= 0 && x <= 100;

/** Parties as organisations: factions, roles, members, money (Milestone 6). */
function checkPartyOrganisation(game: GameState, out: string[]): void {
  const roles = roleMap(game);
  for (const party of partiesOf(game)) {
    const total = party.factions.reduce((a, f) => a + f.strength, 0);
    if (Math.abs(total - 1) > 1e-6) out.push(`${party.id}: faction strengths sum to ${total}`);
    for (const f of party.factions) {
      if (!(f.strength > 0 && f.strength <= 1)) out.push(`${party.id}/${f.id}: faction strength out of range`);
      if (!range(f.satisfaction)) out.push(`${party.id}/${f.id}: faction satisfaction out of range`);
    }
    if (!(party.cash >= 0)) out.push(`${party.id}: negative cash`);
    for (const id of [party.leaderId, party.deputyLeaderId, ...Object.values(party.stateLeaderIds), ...Object.values(party.officials)]) {
      const p = game.politicians[id ?? ""];
      if (!p || p.partyId !== party.id) out.push(`${party.id}: office held by ${id}, who is not in the party`);
      else if (p.retiredTurn !== null) out.push(`${party.id}: office held by ${id}, who has retired`);
    }
    if (party.leaderId === party.deputyLeaderId) out.push(`${party.id}: the leader is also the deputy`);
    if (party.scope === "national" && game.politicians[party.leaderId]?.level !== "federal") out.push(`${party.id}: national leader is not in federal politics`);
    for (const s of sortedKeys(party.stateLeaderIds)) {
      const p = game.politicians[party.stateLeaderIds[s] ?? ""];
      if (p && (p.level !== "state" || p.homeStateId !== s) && !(party.scope === "regional" && p.id === party.leaderId)) out.push(`${party.id}: state leader in ${s} does not work in ${s}`);
    }
    for (const b of Object.values(party.branches)) {
      if (!(b.members >= 0 && Number.isInteger(b.members))) out.push(`${party.id}: invalid branch membership`);
      if (!range(b.memberSatisfaction)) out.push(`${party.id}: member satisfaction out of range`);
    }
    if (party.contest && !party.contest.candidateIds.length) out.push(`${party.id}: leadership contest without candidates`);
  }
  for (const [id, list] of roles) {
    const p = game.politicians[id];
    if (!p) { out.push(`role held by unknown politician ${id}`); continue; }
    for (const v of ["experience", "popularity", "influence", "loyalty", "performance"] as const) if (!range(p[v])) out.push(`${id}: ${v} out of range`);
    const kinds = list.map((r) => r.kind);
    const cabinet = kinds.filter((k) => k === "minister" || k === "headOfGovernment").length;
    if (cabinet > 1) out.push(`${id} holds ${cabinet} cabinet posts`);
    if (kinds.includes("official") && kinds.some((k) => ["leader", "deputy", "headOfGovernment", "minister", "stateLeader"].includes(k))) out.push(`${id}: a party official may not hold ${kinds.join(", ")}`);
    if (kinds.filter((k) => k === "official").length > 1) out.push(`${id} holds two party posts`);
    if (kinds.includes("leader") && kinds.includes("deputy")) out.push(`${id} is leader and deputy`);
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
  checkEconomy(game, out);
  checkParliament(game, out);
  checkCrises(game, out);
  checkFederalism(game, out);
  checkPartyOrganisation(game, out);
  game.history.forEach((h, i) => {
    if (h.turn !== i) out.push(`history entry ${i} is for turn ${h.turn}`);
  });
  if (game.history.length !== game.turn + 1) out.push("history length does not match the turn");
  return out;
}
