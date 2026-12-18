/**
 * Consistency checks for a game state. Returns a list of violations (empty when
 * the state is valid). Used by tests, on load, and by the CLI after each turn.
 */
import { canActOn, POWERS } from "./config/powers.js";
import { roleMap } from "./modules/politicians/careers.js";
import { must, sortedKeys, sum } from "./core/math.js";
import { FEDERAL, SECTORS, SERVICES, VERIDIA, type BudgetAccounts, type GameState, type Government, type JurisdictionId } from "./model/types.js";
import { PARAMS } from "./config/parameters.js";
import { getScenario } from "./config/index.js";
import { aidPaid, duesPaid } from "./modules/international/world.js";
import { eventDefinition } from "./config/events.js";
import { INTERESTS } from "./config/interests.js";
import { CREDIT_RATINGS } from "./modules/economy/markets.js";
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
    // Seats change at elections (every government then becomes a caretaker) and through splits and mergers,
    // after which the government is reclassified (parties/system.ts reclassifyGovernments).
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
    if (Math.abs(sum(Object.values(s.structuralSupport)) - 1) > EPS) out.push(`${s.id}: structural support does not sum to 1`);
    if (Math.abs(sum(Object.values(s.policyAnchor)) - 1) > EPS) out.push(`${s.id}: policy anchor does not sum to 1`);
    if (sortedKeys(s.policyAnchor).join() !== sortedKeys(s.support).join()) out.push(`${s.id}: policy anchor covers other parties than support`);
    if (sortedKeys(s.structuralSupport).join() !== sortedKeys(s.support).join()) out.push(`${s.id}: structural support covers other parties than support`);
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
  if (!federal && a.abroad !== 0) return false;
  const expected = federal ? spending + a.transfers + a.abroad + a.interest - revenue : spending + a.interest - revenue - a.transfers;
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
    if (!(p.delivery > 0 && p.delivery <= 1)) out.push(`policy ${p.billId}: delivery outside (0, 1]`);
    if ((p.endTurn === null) !== (p.endedBy === null)) out.push(`policy ${p.billId}: an end without the bill that ended it, or the reverse`);
    if (p.endTurn !== null && p.endTurn <= p.enactedTurn) out.push(`policy ${p.billId} ends before it was enacted`);
    if (p.endedBy !== null && !game.bills[p.endedBy]) out.push(`policy ${p.billId}: ended by unknown bill ${p.endedBy}`);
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
    if (new Set(party.factions.map((f) => f.id)).size !== party.factions.length) out.push(`${party.id}: two factions share an id`);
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
  // Every politician, retired or not, belongs to a party and faction that exist (splits and mergers remap them).
  for (const p of Object.values(game.politicians)) {
    const party = game.parties[p.partyId];
    if (!party) out.push(`${p.id}: belongs to ${p.partyId}, which does not exist`);
    else if (!party.factions.some((f) => f.id === p.factionId)) out.push(`${p.id}: faction ${p.factionId} is not one of ${party.id}'s`);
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

/** The world: relations and trust in range, trade weights summing to 1, valid governments, agreements and sanctions, payments abroad counted once. */
function checkWorld(game: GameState, out: string[]): void {
  const w = game.world;
  const config = getScenario(game.scenarioId);
  const ids = [VERIDIA, ...sortedKeys(w.countries)];
  const pairs = (ids.length * (ids.length - 1)) / 2;
  if (Object.keys(w.relations).length !== pairs) out.push(`world: ${Object.keys(w.relations).length} relations for ${pairs} pairs`);
  for (const [k, r] of Object.entries(w.relations)) {
    if (!(r.relations >= -100 && r.relations <= 100) || !(r.trust >= 0 && r.trust <= 100)) out.push(`world: relation ${k} out of range`);
  }
  for (const key of ["exportWeight", "importWeight"] as const) {
    const total = sum(Object.values(w.trade).map((l) => l[key]));
    if (Math.abs(total - 1) > 1e-6) out.push(`world: trade ${key}s sum to ${total}`);
  }
  for (const [k, l] of Object.entries(w.trade)) if (!(l.exportAccess > 0 && l.importAccess > 0 && l.exportWeight >= 0 && l.importWeight >= 0)) out.push(`world: invalid trade link ${k}`);
  for (const [k, p] of Object.entries(w.commodities)) if (!(p > 0 && Number.isFinite(p))) out.push(`world: invalid ${k} price`);
  for (const c of Object.values(w.countries)) {
    const cfg = config.world.countries.find((x) => x.id === c.id);
    const e = c.economy;
    if (![e.gdp, e.growth, e.inflation, e.unemployment].every(Number.isFinite) || e.gdp <= 0) out.push(`${c.id}: invalid economy`);
    if (!(c.stability >= 0 && c.stability <= 100)) out.push(`${c.id}: stability out of range`);
    if (Math.abs(sum(Object.values(c.groupShares)) - 1) > 1e-6) out.push(`${c.id}: group shares do not sum to 1`);
    if (c.rulingGroupIds.length === 0 || c.rulingGroupIds.some((g) => !cfg?.groups.some((x) => x.id === g))) out.push(`${c.id}: invalid ruling groups`);
    if (!(c.tariff >= 0 && c.tariff <= PARAMS.world.maxTariff + 1e-9)) out.push(`${c.id}: tariff out of range`);
  }
  const live = new Set<string>();
  for (const s of w.sanctions) {
    if (s.by === s.target || !ids.includes(s.by) || !ids.includes(s.target)) out.push(`world: invalid sanction ${s.by}>${s.target}`);
    if (s.endTurn !== null) continue;
    const key = `${s.by}>${s.target}`;
    if (live.has(key)) out.push(`world: duplicate sanction ${key}`);
    live.add(key);
  }
  const active = new Set<string>();
  for (const a of w.agreements) {
    if (a.parties.some((p) => !ids.includes(p))) out.push(`world: agreement ${a.id} names an unknown country`);
    if (a.status !== "active") continue;
    if (a.startTurn === null || (a.endTurn !== null && a.endTurn < game.turn)) out.push(`world: agreement ${a.id} is active outside its term`);
    const key = `${a.kind}:${a.organizationId ?? ""}:${[...a.parties].sort().join("|")}`;
    if (active.has(key)) out.push(`world: duplicate agreement ${key}`);
    active.add(key);
  }
  for (const [org, members] of Object.entries(w.organizations)) {
    if (new Set(members).size !== members.length || members.some((m) => !ids.includes(m))) out.push(`world: invalid members of ${org}`);
  }
  for (const d of w.disputes) if (!(d.intensity >= 0 && d.intensity <= 1)) out.push(`world: dispute ${d.id} intensity out of range`);
  for (const c of w.conflicts) if (!(c.intensity >= 0 && c.intensity <= 1)) out.push(`world: conflict ${c.id} intensity out of range`);
  if (game.turn > 0) {
    const expected = aidPaid(game, VERIDIA) + duesPaid(game, config);
    if (Math.abs(game.federal.budget.accounts.abroad - expected) > 1e-6 * Math.max(1, expected)) out.push("federal: payments abroad not counted exactly once");
  }
}

function checkMarkets(game: GameState, out: string[]): void {
  const c = game.economy.marketConfidence;
  if (!Number.isFinite(c) || c < 0 || c > 100) out.push(`market confidence out of range (${c})`);
  if (!(CREDIT_RATINGS as readonly string[]).includes(game.economy.creditRating)) out.push(`unknown credit rating ${game.economy.creditRating}`);
}

function checkInterests(game: GameState, out: string[]): void {
  for (const def of INTERESTS) {
    const record = game.interests[def.id];
    if (!record) {
      out.push(`interest ${def.id}: missing`);
      continue;
    }
    for (const p of sortedKeys(game.parties)) {
      const s = record.standing[p];
      if (s === undefined) out.push(`interest ${def.id}: no standing for ${p}`);
      else if (!Number.isFinite(s) || s < -100 - EPS || s > 100 + EPS) out.push(`interest ${def.id}: standing for ${p} out of range (${s})`);
    }
    for (const p of sortedKeys(record.standing)) if (!game.parties[p]) out.push(`interest ${def.id}: standing for unknown party ${p}`);
  }
  for (const id of sortedKeys(game.interests)) if (!INTERESTS.some((d) => d.id === id)) out.push(`unknown interest ${id}`);
}

/**
 * Standing orders a party may hold: a share within bounds, a reserve that is not negative, listed states that exist,
 * once each. Whether the party still contests a listed state is not checked: that changes in play, and the plan
 * skips such states (parties/standing.ts).
 */
function checkStandingOrders(game: GameState, out: string[]): void {
  for (const p of partiesOf(game)) {
    const plan = p.standingOrders.campaign;
    if (!plan) continue;
    if (!(plan.share >= 0 && plan.share <= PARAMS.standing.maxShare)) out.push(`${p.id}: standing campaign share ${plan.share} out of range`);
    if (!(plan.reserve >= 0)) out.push(`${p.id}: standing campaign reserve is negative`);
    if (plan.stateIds) {
      if (plan.stateIds.length === 0) out.push(`${p.id}: standing campaign lists no states`);
      if (new Set(plan.stateIds).size !== plan.stateIds.length) out.push(`${p.id}: standing campaign lists a state twice`);
      for (const s of plan.stateIds) if (!game.states[s]) out.push(`${p.id}: standing campaign names unknown state ${s}`);
    }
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
  checkStandingOrders(game, out);
  checkWorld(game, out);
  checkInterests(game, out);
  checkMarkets(game, out);
  game.history.forEach((h, i) => {
    if (h.turn !== i) out.push(`history entry ${i} is for turn ${h.turn}`);
  });
  if (game.history.length !== game.turn + 1) out.push("history length does not match the turn");
  return out;
}
