/**
 * The party as an organisation: where it has branches and how strong they are, where it could expand and why,
 * whether it could become a national party, and what its money is doing. Every number is the engine's
 * (expansionProspect, nationalProblem, outsideShare, the ledgers); this file only words and orders them.
 */
import {
  PARAMS,
  expansionTargets,
  getScenario,
  ledgerIncome,
  ledgerSpending,
  membersOf,
  nationalProblem,
  nationalStrain,
  nextElectionOf,
  outsideShare,
  statesOf,
  type GameState,
  type PartyId,
} from "../simulation/index.js";
import { money, place } from "./format.js";
import { capital } from "./labels.js";

const E = PARAMS.expansion;

export interface ProspectView {
  stateId: string;
  place: string;
  /** 0..1, the engine's expansion prospect. */
  prospect: number;
  word: string;
  /** Why the prospect is what it is, strongest reason first. */
  reasons: string[];
  cost: number;
  /** Expected opening vote and the usual range around it (the launch is never certain). */
  opening: { expected: number; low: number; high: number };
  members: number;
  affordable: boolean;
  neighbour: boolean;
  electionIn: number;
}

export interface OrganisationView {
  scope: "national" | "regional";
  home: string | null;
  branchCount: number;
  members: number;
  cash: number;
  branchCash: number;
  /** Branches, strongest organisation first. */
  branches: Array<{ stateId: string; place: string; members: number; organisation: number; support: number; seats: number; electionIn: number }>;
  strongest: string | null;
  weakest: string | null;
  prospects: ProspectView[];
  national: {
    /** Why the party cannot turn national yet, or null if it can (or already is). */
    problem: string | null;
    /** Share of the party's voters living outside its home state. */
    outside: number;
    /** Faction reactions to turning national, in words. */
    strain: string[];
    branchesNeeded: number;
  } | null;
  money: {
    /** Average of the last four quarters (or fewer). */
    income: number;
    spending: number;
    fixed: number;
    /** Quarters the party could cover its fixed costs from cash, with no income. */
    runway: number | null;
    reserve: number;
    campaignShare: number;
    /** Money above the standing reserve that nothing is committed to. */
    idle: number;
    /** Plain advice on the money, empty when nothing stands out. */
    notes: string[];
  };
}

const word = (p: number) => (p >= 0.65 ? "Promising" : p >= 0.45 ? "Possible" : p >= 0.25 ? "Difficult" : "Very hard");

/** Reasons in words, strongest first (each part is weighted as the engine weighs it). */
function reasons(parts: { appeal: number; neighbour: number; similarity: number; discontent: number }): string[] {
  const rows: Array<[number, string]> = [
    [E.appealWeight * parts.appeal, parts.appeal >= 0.6 ? "voters there like what the party stands for" : parts.appeal >= 0.3 ? "some voters there like the platform" : "the platform does not suit voters there"],
    [E.neighbourWeight * parts.neighbour, parts.neighbour >= 0.5 ? "a well-organised branch next door" : parts.neighbour > 0 ? "a branch next door, not yet strong" : "no branch next door"],
    [E.similarityWeight * parts.similarity, parts.similarity >= 0.5 ? "people there are like the party's current voters" : parts.similarity > 0 ? "somewhat like the party's current voters" : "a different kind of electorate"],
    [E.discontentWeight * parts.discontent, parts.discontent >= 0.5 ? "voters there are fed up with their government" : parts.discontent > 0 ? "some discontent with the state government" : "the state government is popular enough"],
  ];
  return rows.sort((a, b) => b[0] - a[0]).map(([, t]) => t);
}

export function organisationView(g: GameState, partyId: PartyId = g.playerPartyId): OrganisationView {
  const party = g.parties[partyId]!;
  const branchCash = Object.values(party.branches).reduce((s, b) => s + b.cash, 0);
  const branches = statesOf(g).filter((s) => party.branches[s.id]).map((s) => ({
    stateId: s.id,
    place: s.name,
    members: Math.round(party.branches[s.id]!.members),
    organisation: party.branches[s.id]!.organization,
    support: s.support[partyId] ?? 0,
    seats: s.assembly.seats[partyId] ?? 0,
    electionIn: nextElectionOf(g, s.id) - g.turn,
  })).sort((a, b) => b.organisation - a.organisation || (a.stateId < b.stateId ? -1 : 1));
  const neighbourIds = new Set(Object.keys(party.branches).flatMap((s) => neighboursOf(g, s)));
  const prospects = expansionTargets(g, partyId).map((p) => {
    const sd = E.openingSd;
    return {
      stateId: p.stateId,
      place: place(g, p.stateId),
      prospect: p.prospect,
      word: word(p.prospect),
      reasons: reasons(p.parts),
      cost: p.cost,
      opening: { expected: p.openingShare, low: p.openingShare * Math.exp(-sd), high: p.openingShare * Math.exp(sd) },
      members: p.members,
      affordable: party.cash >= p.cost,
      neighbour: neighbourIds.has(p.stateId),
      electionIn: nextElectionOf(g, p.stateId) - g.turn,
    };
  });

  const recent = g.history.slice(-4).map((r) => r.partyFinances[partyId]).filter((l) => l !== undefined);
  const avg = (f: (l: (typeof recent)[number]) => number) => (recent.length ? recent.reduce((s, l) => s + f(l), 0) / recent.length : 0);
  const income = avg(ledgerIncome), spending = avg(ledgerSpending), fixed = avg((l) => l.administration + l.seatCosts);
  const plan = party.standingOrders.campaign;
  const reserve = plan?.reserve ?? 0;
  const campaignShare = plan?.share ?? 0;
  const idle = Math.max(0, party.cash - reserve) * (1 - campaignShare);
  const notes: string[] = [];
  if (fixed > 0 && party.cash < 2 * fixed) notes.push("Cash covers less than two quarters of running costs. A fundraising drive or less campaigning would rebuild it.");
  if (income > 0 && spending > income * 1.5) notes.push("The party is spending well beyond its income; reserves are falling.");
  if (idle > 3_000_000 && campaignShare < 0.2) notes.push(`${money(idle)} is sitting idle. Campaigns, organising or a new branch would put it to work.`);

  const strain = nationalStrain(party);
  return {
    scope: party.scope,
    home: party.homeStateId ? place(g, party.homeStateId) : null,
    branchCount: branches.length,
    members: membersOf(party),
    cash: party.cash,
    branchCash,
    branches,
    strongest: branches[0]?.place ?? null,
    weakest: branches.length > 1 ? branches[branches.length - 1]!.place : null,
    prospects,
    national: party.scope === "regional" ? {
      problem: nationalProblem(g, partyId),
      outside: outsideShare(g, partyId),
      strain: party.factions.map((f) => `${f.name}: ${(strain[f.id] ?? 0) >= 0 ? "pleased" : "resentful"} (${(strain[f.id] ?? 0) >= 0 ? "+" : "−"}${Math.abs(Math.round(strain[f.id] ?? 0))} mood)`),
      branchesNeeded: E.nationalBranches,
    } : null,
    money: { income, spending, fixed, runway: fixed > 0 ? party.cash / fixed : null, reserve, campaignShare, idle, notes },
  };
}

/** States sharing a border with a state (from the scenario). */
function neighboursOf(g: GameState, stateId: string): string[] {
  return neighbourMap(g)[stateId] ?? [];
}

const neighbourCache = new Map<string, Record<string, string[]>>();
function neighbourMap(g: GameState): Record<string, string[]> {
  let hit = neighbourCache.get(g.scenarioId);
  if (!hit) {
    hit = Object.fromEntries(scenarioStates(g).map((s) => [s.id, s.neighbours]));
    neighbourCache.set(g.scenarioId, hit);
  }
  return hit;
}

const scenarioStates = (g: GameState) => getScenario(g.scenarioId).states;

/** "Highlands and Westland" from ids. */
export const placeList = (g: GameState, ids: string[]): string => {
  const names = ids.map((id) => place(g, id));
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

export const scopeLabel = (v: OrganisationView): string => (v.scope === "national" ? "National party" : `Regional party (${capital(v.home ?? "")})`);
