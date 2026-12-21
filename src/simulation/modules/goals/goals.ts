/**
 * Objectives and legacy: what a party is playing for over a campaign of
 * `PARAMS.goals.campaignQuarters` quarters. Everything here is derived from the record
 * (elections, governments, acts, crises, indicators); nothing is stored, and nothing in
 * the engine or the NPCs reads it. It scores play; it does not steer it.
 *
 * A national party's objectives:
 *   largest party     win the most federal seats at an election
 *   take power        take the federal government from another party (lead one that replaces another party's)
 *   full term         lead the federal government for fullTerm quarters in all, in governments it won (as below)
 *   flagship          enact a federal act it sponsored in its first manifesto priority
 *   recession         be in the federal government when a recession starts and still be when it ends
 *   sound finances    lead a federal government it won for soundSpell quarters in a row and leave debt lower than it found it
 *   state power       lead stateGovernments state governments at once, each won from another party during the campaign
 *                     (a run of the party's governments counts from the one that took over; keeping office held at
 *                     the start is not winning it)
 * A minor national party's (under majorShare of the opening federal seats, or founded in play):
 *   breakthrough    win max(minorSeats, ⌈opening seats × (1 + breakthroughGain)⌉) federal seats at an election
 *   kingmaker       join a federal government formed during the campaign (partner or support)
 *   cabinet         sit in federal cabinet (lead or partner) for portfolioQuarters quarters in all
 *   policy win      a federal act on its first priority enacted while it is in or supports the government, or
 *                   passed with its votes (its whip was yes on the passing division)
 *   swing vote      on the winning side of a federal bill vote whose margin (yes − no) was smaller than its seats
 *                   in it: an outsider's leverage, open to a party no one will govern with
 *   state foothold  sit in a state government (lead or partner) formed during the campaign
 *   double digits   win voteShare of the federal vote at an election
 * A regional party's: largest in its home assembly, lead its home state, a full term there,
 * join the federal government (partner or support), win regionalSeats federal seats, a flagship act at home.
 * Legacy: legacy points × the share of the manifesto's priorities with a live act the party sponsored or that
 * passed while it sat in that government (partners share the credit).
 * Score = achieved objectives' points + legacy, out of 100.
 */
import { PARAMS } from "../../config/parameters.js";
import { must, sortedKeys, sum } from "../../core/math.js";
import { FEDERAL, type GameState, type GovernmentRecord, type JurisdictionId, type Party, type PartyId } from "../../model/types.js";
import { prioritiesIn, statesOf } from "../../selectors.js";
import { isLive } from "../policies/effects.js";

const G = PARAMS.goals;
const RECESSIONS = ["recession", "global-recession"];

export interface Objective {
  id: string;
  title: string;
  description: string;
  points: number;
  /** Quarter it was first achieved, or null. */
  achievedTurn: number | null;
  /** Progress towards it, for display (e.g. "9/16 quarters"). */
  progress: string;
}

export interface Legacy {
  objectives: Objective[];
  /** Manifesto priorities with a live act the party sponsored, and the points they earn. */
  delivered: string[];
  priorities: string[];
  legacyPoints: number;
  score: number;
  rating: string;
  quartersLeft: number;
}

/** Quarters a party led a jurisdiction's government, from the record (each quarter it was the active lead). */
function ledQuarters(game: GameState, partyId: PartyId, j: JurisdictionId, formedInPlay = false): Array<[number, number]> {
  return game.governmentHistory
    .filter((g) => g.jurisdictionId === j && g.leadPartyId === partyId && (!formedInPlay || g.formedTurn > 0))
    .map((g) => [Math.max(1, g.formedTurn), g.endedTurn ?? game.turn + 1] as [number, number])
    .filter(([a, b]) => b > a);
}

const total = (spans: ReadonlyArray<[number, number]>) => sum(spans.map(([a, b]) => b - a));

/** The quarter a running total of led quarters reaches n, or null. */
function reachedAfter(spans: ReadonlyArray<[number, number]>, n: number): number | null {
  let acc = 0;
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (acc + (b - a) >= n) return a + (n - acc) - 1;
    acc += b - a;
  }
  return null;
}

function inGovernmentAt(game: GameState, partyId: PartyId, j: JurisdictionId, turn: number): boolean {
  return game.governmentHistory.some((g) => g.jurisdictionId === j && g.partyIds.includes(partyId) && g.formedTurn <= turn && (g.endedTurn ?? Infinity) > turn);
}

function largestAt(game: GameState, partyId: PartyId, j: JurisdictionId): number | null {
  for (const e of game.elections) {
    if (e.jurisdictionId !== j || e.turn === 0) continue;
    const mine = e.seats[partyId] ?? 0;
    if (mine > 0 && Object.entries(e.seats).every(([p, s]) => p === partyId || s < mine)) return e.turn;
  }
  return null;
}

function tookPower(game: GameState, partyId: PartyId, j: JurisdictionId): number | null {
  const g = game.governmentHistory.filter((x) => x.jurisdictionId === j && x.leadPartyId === partyId && x.formedTurn > 0).sort((a, b) => a.formedTurn - b.formedTurn)[0];
  return g?.formedTurn ?? null;
}

/**
 * Governments the party led in a jurisdiction that belong to a spell it won: a run of its governments (a government
 * re-formed after an election continues the run) that began during the campaign by taking over from another party.
 * Keeping office it already held at the start is not winning it.
 */
function wonGovernments(game: GameState, partyId: PartyId, j: JurisdictionId): GovernmentRecord[] {
  const govs = game.governmentHistory.filter((x) => x.jurisdictionId === j).map((x, i) => ({ x, i })).sort((a, b) => a.x.formedTurn - b.x.formedTurn || a.i - b.i).map((e) => e.x);
  const out: GovernmentRecord[] = [];
  let won = false;
  for (let k = 0; k < govs.length; k++) {
    const g = govs[k]!;
    if (g.leadPartyId !== partyId) { won = false; continue; }
    const before = govs[k - 1];
    if (!before || before.leadPartyId !== partyId) won = g.formedTurn > 0; // the opening government was formed before turn 1
    if (won) out.push(g);
  }
  return out;
}

/** Quarters of each government in a won spell (as ledQuarters, but only office the party won). */
function wonQuarters(game: GameState, partyId: PartyId, j: JurisdictionId): Array<[number, number]> {
  return wonGovernments(game, partyId, j).map((g) => [Math.max(1, g.formedTurn), g.endedTurn ?? game.turn + 1] as [number, number]).filter(([a, b]) => b > a);
}

/** The first quarter the party took a jurisdiction's government from another party, or null. */
function tookOver(game: GameState, partyId: PartyId, j: JurisdictionId): number | null {
  return wonGovernments(game, partyId, j)[0]?.formedTurn ?? null;
}

/** A sponsored act in the given area enacted during the campaign in the jurisdiction: its enactment quarter. */
function flagship(game: GameState, partyId: PartyId, j: JurisdictionId, area: string | undefined): number | null {
  if (!area) return null;
  const acts = game.policies.filter((p) => p.jurisdictionId === j && p.area === area && p.enactedTurn > 0 && game.bills[p.billId]?.sponsorPartyId === partyId && game.bills[p.billId]?.kind !== "budget");
  return acts.length ? Math.min(...acts.map((p) => p.enactedTurn)) : null;
}

function survivedRecession(game: GameState, partyId: PartyId): number | null {
  for (const c of game.crises) {
    if (!RECESSIONS.includes(c.definitionId) || c.resolvedTurn === null) continue;
    if (inGovernmentAt(game, partyId, FEDERAL, c.startTurn) && inGovernmentAt(game, partyId, FEDERAL, c.resolvedTurn)) return c.resolvedTurn;
  }
  return null;
}

function debtAt(game: GameState, turn: number): number {
  return game.history[Math.min(turn, game.history.length - 1)]?.indicators.debtToGdp ?? 0;
}

function soundFinances(game: GameState, partyId: PartyId): number | null {
  for (const [a, b] of wonQuarters(game, partyId, FEDERAL)) {
    if (b - a < G.soundSpell) continue;
    const end = Math.min(b, game.turn);
    if (debtAt(game, end) < debtAt(game, Math.max(0, a - 1))) return end;
  }
  return null;
}

/** Most state governments the party led at once, and the first quarter it led `n`. */
function statePower(game: GameState, partyId: PartyId, n: number): { most: number; turn: number | null } {
  const spans = statesOf(game).flatMap((s) => wonQuarters(game, partyId, s.id));
  let most = 0;
  let turn: number | null = null;
  for (let t = 1; t <= game.turn; t++) {
    const k = spans.filter(([a, b]) => a <= t && t < b).length;
    most = Math.max(most, k);
    if (turn === null && k >= n) turn = t;
  }
  return { most, turn };
}

function joinedFederal(game: GameState, partyId: PartyId): number | null {
  const g = game.governmentHistory.filter((x) => x.jurisdictionId === FEDERAL && x.formedTurn > 0 && (x.partyIds.includes(partyId) || x.supportPartyIds.includes(partyId))).sort((a, b) => a.formedTurn - b.formedTurn)[0];
  return g?.formedTurn ?? null;
}

function federalSeats(game: GameState, partyId: PartyId, n: number): number | null {
  return game.elections.find((e) => e.jurisdictionId === FEDERAL && e.turn > 0 && (e.seats[partyId] ?? 0) >= n)?.turn ?? null;
}

/** A party's federal seats at the opening position (0 if it was founded in play). */
export function openingFederalSeats(game: GameState, partyId: PartyId): number {
  return game.elections.find((e) => e.jurisdictionId === FEDERAL && e.turn === 0)?.seats[partyId] ?? 0;
}

/** National parties below majorShare of the opening federal seats play for a breakthrough rather than power. */
export function isMinorParty(game: GameState, party: Party): boolean {
  const opening = game.elections.find((e) => e.jurisdictionId === FEDERAL && e.turn === 0);
  return party.scope === "national" && (!opening || (opening.seats[party.id] ?? 0) < G.majorShare * opening.totalSeats);
}

/** Quarters the party sat in a jurisdiction's government (lead or partner). */
function cabinetQuarters(game: GameState, partyId: PartyId, j: JurisdictionId): Array<[number, number]> {
  return game.governmentHistory
    .filter((g) => g.jurisdictionId === j && g.partyIds.includes(partyId))
    .map((g) => [Math.max(1, g.formedTurn), g.endedTurn ?? game.turn + 1] as [number, number])
    .filter(([a, b]) => b > a);
}

/** A federal act on the area enacted during the campaign while the party governed or supported the government, or passed with its votes. */
function policyWin(game: GameState, partyId: PartyId, area: string | undefined): number | null {
  if (!area) return null;
  const backed = (turn: number) => game.governmentHistory.some((g) => g.jurisdictionId === FEDERAL && g.formedTurn <= turn && (g.endedTurn ?? Infinity) > turn &&
    (g.partyIds.includes(partyId) || g.supportPartyIds.includes(partyId)));
  const votedFor = (billId: string) => game.bills[billId]?.vote?.byParty.some((v) => v.partyId === partyId && v.whip === "yes") ?? false;
  const acts = game.policies.filter((p) => p.jurisdictionId === FEDERAL && p.area === area && p.enactedTurn > 0 && game.bills[p.billId]?.kind !== "budget" &&
    (backed(p.enactedTurn) || votedFor(p.billId)));
  return acts.length ? Math.min(...acts.map((p) => p.enactedTurn)) : null;
}

/** The first federal bill vote in the campaign that the party's seats decided: it voted with the winning side by a margin below its seats. */
function swingVote(game: GameState, partyId: PartyId): number | null {
  let first: number | null = null;
  for (const id of sortedKeys(game.bills)) {
    const bill = must(game.bills, id);
    const v = bill.vote;
    if (bill.jurisdictionId !== FEDERAL || !v || v.turn <= 0) continue;
    const mine = v.byParty.find((p) => p.partyId === partyId);
    if (!mine) continue;
    const winning = v.passed ? mine.yes : mine.no;
    if (winning > 0 && Math.abs(v.yes - v.no) < winning && (first === null || v.turn < first)) first = v.turn;
  }
  return first;
}

function stateFoothold(game: GameState, partyId: PartyId): number | null {
  const g = game.governmentHistory.filter((x) => x.jurisdictionId !== FEDERAL && x.formedTurn > 0 && x.partyIds.includes(partyId)).sort((a, b) => a.formedTurn - b.formedTurn)[0];
  return g?.formedTurn ?? null;
}

function federalVote(game: GameState, partyId: PartyId, share: number): number | null {
  return game.elections.find((e) => e.jurisdictionId === FEDERAL && e.turn > 0 && (e.votes[partyId] ?? 0) >= share)?.turn ?? null;
}

const objective = (id: string, title: string, description: string, points: number, achievedTurn: number | null, progress = ""): Objective =>
  ({ id, title, description, points, achievedTurn, progress });

export function objectivesOf(game: GameState, party: Party): Objective[] {
  const P = G.points;
  if (party.scope === "regional" && party.homeStateId) {
    const home = party.homeStateId;
    const spans = ledQuarters(game, party.id, home);
    const name = must(game.states, home).name;
    return [
      objective("home-largest", `Largest in ${name}`, `Win the most seats in the ${name} assembly at an election.`, P.largest, largestAt(game, party.id, home)),
      objective("home-government", `Govern ${name}`, `Lead a ${name} government formed during the campaign.`, P.power, tookPower(game, party.id, home)),
      objective("home-term", `A full term in ${name}`, `Lead the ${name} government for ${G.fullTerm} quarters in all.`, P.term, reachedAfter(spans, G.fullTerm), `${total(spans)}/${G.fullTerm} quarters`),
      objective("kingmaker", "Kingmaker", "Join a federal government, as a partner or a support party.", P.term, joinedFederal(game, party.id)),
      objective("federal-seats", "A federal voice", `Win ${G.regionalSeats} federal seats at an election.`, P.recession, federalSeats(game, party.id, G.regionalSeats),
        `${party.contestsFederalElections ? game.federal.parliament.seats[party.id] ?? 0 : 0}/${G.regionalSeats} seats now`),
      objective("flagship", "Flagship reform", `Enact an act you sponsored on your first priority in ${name} (${prioritiesIn(game, party.id, home)[0] ?? "none"}).`, P.flagship,
        flagship(game, party.id, home, prioritiesIn(game, party.id, home)[0])),
    ];
  }
  if (isMinorParty(game, party)) {
    const target = Math.max(G.minorSeats, Math.ceil(openingFederalSeats(game, party.id) * (1 + G.breakthroughGain)));
    const cabinet = cabinetQuarters(game, party.id, FEDERAL);
    const first = party.manifesto.priorities[0];
    return [
      objective("breakthrough", "Breakthrough", `Win ${target} federal seats at an election.`, P.largest, federalSeats(game, party.id, target),
        `${game.federal.parliament.seats[party.id] ?? 0}/${target} seats now`),
      objective("kingmaker", "Kingmaker", "Join a federal government formed during the campaign, as a partner or a support party.", P.power, joinedFederal(game, party.id)),
      objective("cabinet", "Seat at the table", `Sit in the federal cabinet for ${G.portfolioQuarters} quarters in all.`, P.term, reachedAfter(cabinet, G.portfolioQuarters),
        `${total(cabinet)}/${G.portfolioQuarters} quarters`),
      objective("policy-win", "Policy win", `See a federal act on your first priority (${first ?? "none"}) enacted while you are in or support the government, or passed with your votes.`, P.flagship,
        policyWin(game, party.id, first)),
      objective("swing-vote", "Swing vote", "Be on the winning side of a federal bill vote decided by fewer votes than you cast.", P.recession, swingVote(game, party.id)),
      objective("state-foothold", "State foothold", "Sit in a state government formed during the campaign.", P.finances, stateFoothold(game, party.id)),
      objective("double-digits", "Double digits", `Win ${Math.round(G.voteShare * 100)}% of the federal vote at an election.`, P.states, federalVote(game, party.id, G.voteShare)),
    ];
  }
  const spans = wonQuarters(game, party.id, FEDERAL);
  const states = statePower(game, party.id, G.stateGovernments);
  return [
    objective("largest", "Largest party", "Win the most federal seats at an election.", P.largest, largestAt(game, party.id, FEDERAL)),
    objective("power", "Take power", "Take the federal government from another party: lead one that replaces another party's.", P.power, tookOver(game, party.id, FEDERAL)),
    objective("term", "A full term", `Lead federal governments you won for ${G.fullTerm} quarters in all.`, P.term, reachedAfter(spans, G.fullTerm), `${total(spans)}/${G.fullTerm} quarters`),
    objective("flagship", "Flagship reform", `Enact a federal act you sponsored on your first priority (${party.manifesto.priorities[0] ?? "none"}).`, P.flagship,
      flagship(game, party.id, FEDERAL, party.manifesto.priorities[0])),
    objective("recession", "Steady hands", "Be in the federal government when a recession (domestic or global) starts, and still be there when it ends.", P.recession, survivedRecession(game, party.id)),
    objective("finances", "Sound finances", `Lead a federal government you won for ${G.soundSpell} quarters in a row and leave debt lower than you found it.`, P.finances, soundFinances(game, party.id)),
    objective("states", "State power", `Lead ${G.stateGovernments} state governments at once, each won from another party during the campaign.`, P.states, states.turn, `best ${states.most}/${G.stateGovernments}`),
  ];
}

/** Manifesto priorities with a live act the party sponsored, or that passed while it sat in that government, in any legislature. */
function deliveredPriorities(game: GameState, party: Party): string[] {
  const inCabinet = (j: JurisdictionId, turn: number) => game.governmentHistory.some((g) => g.jurisdictionId === j && g.partyIds.includes(party.id) &&
    g.formedTurn <= turn && (g.endedTurn ?? Infinity) > turn);
  const live = game.policies.filter((p) => isLive(p, game.turn) && game.bills[p.billId]?.kind !== "budget" &&
    (game.bills[p.billId]?.sponsorPartyId === party.id || inCabinet(p.jurisdictionId, p.enactedTurn)));
  return party.manifesto.priorities.filter((a) => live.some((p) => p.area === a));
}

export function ratingFor(score: number): string {
  const i = G.ratingFloors.findIndex((floor) => score >= floor);
  return G.ratings[i === -1 ? G.ratings.length - 1 : i]!;
}

/** A party's objectives, legacy and score now. */
export function legacyOf(game: GameState, partyId: PartyId): Legacy {
  const party = must(game.parties, partyId);
  const objectives = objectivesOf(game, party);
  const delivered = deliveredPriorities(game, party);
  const priorities = [...party.manifesto.priorities];
  const legacyPoints = priorities.length ? G.legacy * delivered.length / priorities.length : 0;
  const score = Math.round(sum(objectives.map((o) => (o.achievedTurn !== null ? o.points : 0))) + legacyPoints);
  return { objectives, delivered, priorities, legacyPoints, score, rating: ratingFor(score), quartersLeft: Math.max(0, G.campaignQuarters - game.turn) };
}

/** Whether the campaign has run its course (play may continue). */
export function campaignOver(game: GameState): boolean {
  return game.turn >= G.campaignQuarters;
}
