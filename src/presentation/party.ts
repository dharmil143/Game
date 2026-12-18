/**
 * A party's internal politics as plain data: leadership and who could replace it, factions, politicians,
 * candidate selection, branches and members, money, organised interests, and the party's own history. The same
 * engine read-outs the CLI's party screens use; nothing here changes or predicts the game beyond calling them.
 */
import {
  FEDERAL,
  INTERESTS,
  PARAMS,
  SELECTION_APPROACHES,
  backing,
  campaignRoom,
  contenders,
  contestShares,
  currentAge,
  donationsFor,
  effectiveDiscipline,
  endorsementChoice,
  endorsementOpen,
  factionInfluence,
  fundraisingYield,
  grievanceOf,
  hasSlate,
  interestDonationsFor,
  interestGifts,
  interestGrievance,
  jurisdictionIds,
  leaderSupport,
  leadershipApproval,
  ledgerIncome,
  ledgerSpending,
  likelyChallenger,
  membersOf,
  messageFactor,
  nextElectionOf,
  partyUnity,
  priorityMatch,
  roleLabel,
  roleMap,
  selectionProblem,
  sinceLeadershipChange,
  slateOutcome,
  standingOf,
  standingTarget,
  statesOf,
  volunteers,
  type GameState,
  type JurisdictionId,
  type Party,
  type PartyId,
  type PartyLedger,
  type SelectionApproach,
} from "../simulation/index.js";
import { describeEvent } from "./describe.js";
import { date, money, person, place, short } from "./format.js";
import { APPROACH_LABELS, INITIATIVE_LABELS, POST_LABELS, READABLE, areaLabel, capital, templateTitle } from "./labels.js";
import { walkoutView, type WalkoutView } from "./partySystem.js";

const I = PARAMS.internal;

/** A 0..100 mood in a word. */
export const moodLabel = (v: number): string => (v >= 65 ? "content" : v >= 45 ? "uneasy" : v >= 30 ? "restless" : "rebellious");

export interface FactionView {
  id: string;
  name: string;
  type: string;
  strength: number;
  influence: number;
  mood: number;
  moodLabel: string;
  /** How close the faction is to walking out (parties/splits.ts). */
  walkout: WalkoutView;
  backsLeader: number;
  priorities: Array<{ area: string; inManifesto: boolean }>;
}

export interface ContenderView {
  id: string;
  name: string;
  faction: string;
  worksIn: string;
  age: number;
  popularity: number;
  influence: number;
  ambition: number;
  loyalty: number;
  /** Share they would win against the leader today. */
  backing: number;
}

export interface PoliticianView {
  id: string;
  name: string;
  roles: string[];
  faction: string;
  age: number;
  experience: number;
  popularity: number;
  influence: number;
  loyalty: number;
  performance: number;
}

export interface SelectionOption {
  approach: SelectionApproach;
  label: string;
  quality: number;
  /** Effect on the party's vote, in points of log-odds ×100 (the engine's measure). */
  voteEffect: number;
  pleased: string[];
  dispute: string | null;
  cost: number;
  problem: string | null;
}

export interface CandidatesView {
  jurisdictionId: JurisdictionId;
  place: string;
  quartersToElection: number;
  /** Chosen already: how and how well. */
  chosen: { approach: string; quality: number; disputedBy: string | null } | null;
  /** Not open yet: quarters until selection opens. */
  opensIn: number | null;
  options: SelectionOption[];
}

export interface BranchView {
  stateId: string;
  place: string;
  members: number;
  memberMood: number;
  volunteers: number;
  organisation: number;
  cash: number;
  /** Organising under way, in words. */
  underWay: string[];
  campaignRoom: number;
  leader: string;
}

export interface LedgerView {
  date: string;
  income: Array<{ label: string; amount: number }>;
  spending: Array<{ label: string; amount: number }>;
  net: number;
}

export interface InterestView {
  id: string;
  name: string;
  shortName: string;
  description: string;
  standing: number;
  heading: number;
  bestFriend: string | null;
  givesYou: number;
  endorses: string[];
  grievance: number;
  wants: string[];
  fights: string[];
  trade: string | null;
}

export interface PartyView {
  id: PartyId;
  name: string;
  shortName: string;
  scope: string;
  leader: { name: string; age: number | null; faction: string; popularity: number; performance: number; inPost: string } | null;
  deputy: string;
  approval: number;
  unity: number;
  credibility: number;
  whip: string;
  discipline: number;
  members: number;
  cash: number;
  branchCash: number;
  manifesto: string[];
  ideology: { economic: number; social: number };
  officials: Array<{ post: string; name: string }>;
  positions: Array<{ jurisdictionId: JurisdictionId; place: string; role: string; leaderThere: string; quartersToElection: number }>;
  /** What is unsettling the party, in plain sentences (empty: settled). */
  troubles: string[];
  factions: FactionView[];
  contenders: ContenderView[];
  challengeThreshold: number;
  contest: { reason: string; candidates: Array<{ name: string; share: number; leader: boolean; endorsed: boolean }> } | null;
  stateLeaders: Array<{ state: string; name: string; role: string; popularity: number; influence: number; performance: number; couldRun: boolean }>;
  politicians: PoliticianView[];
  candidates: CandidatesView[];
  branches: BranchView[];
  finances: {
    quarters: LedgerView[];
    nextDonations: number;
    nextInterestMoney: number;
    fundraisingWouldRaise: number;
    donationCap: number;
    campaignLimitPerResident: number;
  };
  interests: InterestView[];
  /** The party's internal events (leadership, factions, rebellions, disputes), newest first. */
  history: Array<{ date: string; text: string }>;
}

const factionName = (party: Party, id: string | null | undefined) => party.factions.find((f) => f.id === id)?.name ?? "no faction";

function troubles(g: GameState, party: Party): string[] {
  const out: string[] = [];
  const approval = leadershipApproval(g, party);
  const unity = partyUnity(g, party);
  if (party.contest) out.push(`A leadership contest is under way (${party.contest.reason}). It is decided at the end of this quarter.`);
  const challenger = likelyChallenger(g, party);
  if (challenger) out.push(`${challenger.name} has the backing to challenge the leader (${Math.round(backing(g, party, challenger.id) * 100)}% head to head) and may do so this quarter.`);
  else if (approval < I.challengeApproval && sinceLeadershipChange(g, party.id) < I.contestCooldown) out.push(`Leadership approval is low, but the leadership was settled ${sinceLeadershipChange(g, party.id)} quarters ago; challenges wait ${I.contestCooldown}.`);
  if (approval < I.challengeApproval) out.push(`Leadership approval is ${Math.round(approval)}, below the ${I.challengeApproval} at which rivals may strike: ${grievanceOf(g, party)}.`);
  for (const f of party.factions) {
    if (f.satisfaction >= 40) continue;
    const reasons: string[] = [];
    if (priorityMatch(party, f) < 0.5) reasons.push("its priorities are missing from the manifesto");
    if (party.whipRegime === "strict") reasons.push("the strict whip");
    out.push(`The ${f.name} are ${moodLabel(f.satisfaction)}${reasons.length ? `: ${reasons.join(", ")}` : ""}. Unhappy factions rebel in votes and turn on the leader.`);
  }
  for (const f of party.factions) {
    if (walkoutView(g, party, f).level === "danger") out.push(`The ${f.name} could walk out and found a party of their own at the end of any quarter. Meeting them halfway (a concession, a softer whip) ends the danger.`);
  }
  if (unity < 50) out.push(`Unity is ${Math.round(unity)}: a divided party campaigns less effectively (campaigns work at ×${messageFactor(g, party.id).toFixed(2)}) and its governments lose approval.`);
  return out;
}

const LEDGER_INCOME: Array<[keyof PartyLedger, string]> = [
  ["dues", "Member dues"], ["donations", "Small donors"], ["interestDonations", "Organised interests"], ["fundraising", "Fundraising"], ["publicFunding", "Public funding"],
];
const LEDGER_SPENDING: Array<[keyof PartyLedger, string]> = [
  ["administration", "Running costs"], ["seatCosts", "Office and seat costs"], ["campaigns", "Campaigns"], ["organising", "Organising"],
];

const PARTY_EVENTS = new Set(["leaderChanged", "leadershipChallenge", "leadershipElection", "leaderResigned", "factionDeal", "candidatesSelected", "rebellion", "politicianRetired", "positioning", "interest", "branchEstablished", "partySplit", "mergerProposed", "mergerAnswered", "partiesMerged", "wentNational"]);

export function partyView(g: GameState, partyId: PartyId = g.playerPartyId): PartyView {
  const party = g.parties[partyId]!;
  const leader = g.politicians[party.leaderId];
  const influence = factionInfluence(g, party);
  const roles = roleMap(g);
  const gifts = interestGifts(g);
  const since = sinceLeadershipChange(g, party.id);
  const places: JurisdictionId[] = [...(party.contestsFederalElections ? [FEDERAL] : []), ...Object.keys(party.branches).sort()];

  const history: PartyView["history"] = [];
  for (let i = g.history.length - 1; i >= 0 && history.length < 40; i--) {
    const r = g.history[i]!;
    for (const e of r.events) {
      if (!PARTY_EVENTS.has(e.kind) || !("partyId" in e) || e.partyId !== party.id) continue;
      if (e.kind === "candidatesSelected" && !e.disputedBy) continue;
      history.push({ date: r.date, text: describeEvent(g, e, READABLE) });
    }
  }

  return {
    id: party.id,
    name: party.name,
    shortName: party.shortName,
    scope: party.scope === "regional" ? `Regional party (${place(g, party.homeStateId ?? "")})` : "National party",
    leader: leader ? {
      name: leader.name, age: currentAge(g, leader), faction: factionName(party, leader.factionId), popularity: Math.round(leader.popularity),
      performance: Math.round(leader.performance), inPost: Number.isFinite(since) ? `${since} quarters` : "since the start",
    } : null,
    deputy: person(g, party.deputyLeaderId),
    approval: leadershipApproval(g, party),
    unity: partyUnity(g, party),
    credibility: party.credibility,
    whip: capital(READABLE.regime(party.whipRegime)),
    discipline: effectiveDiscipline(party),
    members: membersOf(party),
    cash: party.cash,
    branchCash: Object.values(party.branches).reduce((a, b) => a + b.cash, 0),
    manifesto: party.manifesto.priorities.map((a) => capital(areaLabel(a))),
    ideology: { ...party.ideology },
    officials: Object.entries(party.officials).filter(([, id]) => id).map(([post, id]) => ({ post: capital(POST_LABELS[post as keyof typeof POST_LABELS] ?? post), name: person(g, id ?? "") })),
    positions: places.map((j) => {
      const gov = j === FEDERAL ? g.federal.government : g.states[j]?.government;
      const role = !gov ? "No government" : gov.leadPartyId === party.id ? "Leads the government" : gov.partyIds.includes(party.id) ? "In government" : gov.supportPartyIds.includes(party.id) ? "Supports the government" : "Opposition";
      return { jurisdictionId: j, place: place(g, j), role, leaderThere: person(g, (j === FEDERAL ? party.leaderId : party.stateLeaderIds[j]) ?? ""), quartersToElection: nextElectionOf(g, j) - g.turn };
    }),
    troubles: troubles(g, party),
    factions: party.factions.map((f) => ({
      id: f.id, name: f.name, type: capital(f.type), strength: f.strength, influence: influence[f.id] ?? 0, mood: f.satisfaction, moodLabel: moodLabel(f.satisfaction),
      walkout: walkoutView(g, party, f),
      backsLeader: leaderSupport(g, party, f), priorities: f.priorities.map((a) => ({ area: capital(areaLabel(a)), inManifesto: party.manifesto.priorities.includes(a) })),
    })),
    contenders: contenders(g, party).slice(0, 6).map((p) => ({
      id: p.id, name: p.name, faction: factionName(party, p.factionId), worksIn: p.level === "federal" ? "Federal" : place(g, p.homeStateId),
      age: currentAge(g, p), popularity: Math.round(p.popularity), influence: Math.round(p.influence), ambition: Math.round(p.ambition), loyalty: Math.round(p.loyalty),
      backing: backing(g, party, p.id),
    })),
    challengeThreshold: I.challengeBacking,
    contest: party.contest ? (() => {
      const c = party.contest;
      const shares = contestShares(g, party, c.candidateIds, c.endorsedId);
      return { reason: c.reason, candidates: c.candidateIds.map((id) => ({ name: person(g, id), share: shares[id] ?? 0, leader: id === party.leaderId, endorsed: id === c.endorsedId })) };
    })() : null,
    stateLeaders: statesOf(g).filter((s) => party.branches[s.id]).map((s) => {
      const p = g.politicians[party.stateLeaderIds[s.id] ?? ""];
      const gov = s.government;
      return {
        state: s.name, name: p?.name ?? "—", role: gov?.headId === p?.id ? "Chief Minister" : gov?.partyIds.includes(party.id) ? "In government" : "Opposition",
        popularity: Math.round(p?.popularity ?? 0), influence: Math.round(p?.influence ?? 0), performance: Math.round(p?.performance ?? 0),
        couldRun: !!p && contenders(g, party).some((c) => c.id === p.id),
      };
    }),
    politicians: Object.values(g.politicians)
      .filter((p) => p.partyId === party.id && p.retiredTurn === null)
      .sort((a, b) => b.influence - a.influence || (a.id < b.id ? -1 : 1))
      .slice(0, 20)
      .map((p) => ({
        id: p.id, name: p.name, roles: (roles.get(p.id) ?? []).slice(0, 2).map((r) => capital(roleLabel(g, r))), faction: factionName(party, p.factionId),
        age: currentAge(g, p), experience: Math.round(p.experience), popularity: Math.round(p.popularity), influence: Math.round(p.influence),
        loyalty: Math.round(p.loyalty), performance: Math.round(p.performance),
      })),
    candidates: places.map((j): CandidatesView => {
      const until = nextElectionOf(g, j) - g.turn;
      const slate = party.slates[j];
      if (hasSlate(g, party, j) && slate) {
        return { jurisdictionId: j, place: place(g, j), quartersToElection: until, chosen: { approach: capital(APPROACH_LABELS[slate.approach]), quality: slate.quality, disputedBy: slate.disputedBy ? factionName(party, slate.disputedBy) : null }, opensIn: null, options: [] };
      }
      if (until > I.selectionWindow) return { jurisdictionId: j, place: place(g, j), quartersToElection: until, chosen: null, opensIn: until - I.selectionWindow, options: [] };
      return {
        jurisdictionId: j, place: place(g, j), quartersToElection: until, chosen: null, opensIn: null,
        options: SELECTION_APPROACHES.map((a) => {
          const o = slateOutcome(g, party.id, j, a);
          return {
            approach: a, label: capital(APPROACH_LABELS[a]), quality: o.quality, voteEffect: I.candidateEffect * Math.max(-1, Math.min(1, (o.quality - 55) / 25)) * 100,
            pleased: party.factions.filter((f) => (o.satisfaction[f.id] ?? 0) > 0.5).map((f) => f.name),
            dispute: o.disputedBy ? factionName(party, o.disputedBy) : null, cost: o.cost, problem: selectionProblem(g, party.id, j, a),
          };
        }),
      };
    }),
    branches: Object.keys(party.branches).sort().map((s) => {
      const b = party.branches[s]!;
      return {
        stateId: s, place: place(g, s), members: b.members, memberMood: b.memberSatisfaction, volunteers: volunteers(b), organisation: b.organization, cash: b.cash,
        underWay: party.initiatives.filter((i) => i.stateId === s).map((i) => `${capital(INITIATIVE_LABELS[i.kind])} (${money(i.amount)})`),
        campaignRoom: campaignRoom(g, party.id, s),
        leader: person(g, party.stateLeaderIds[s] ?? ""),
      };
    }),
    finances: {
      quarters: g.history.slice(-8).reverse().map((r) => {
        const l = r.partyFinances?.[party.id];
        return {
          date: r.date,
          income: LEDGER_INCOME.map(([k, label]) => ({ label, amount: l?.[k] ?? 0 })),
          spending: LEDGER_SPENDING.map(([k, label]) => ({ label, amount: l?.[k] ?? 0 })),
          net: l ? ledgerIncome(l) - ledgerSpending(l) : 0,
        };
      }),
      nextDonations: donationsFor(g, party),
      nextInterestMoney: interestDonationsFor(g, party.id),
      fundraisingWouldRaise: Math.min(fundraisingYield(g, party), I.donationCap),
      donationCap: I.donationCap,
      campaignLimitPerResident: I.campaignLimitPerResident,
    },
    interests: INTERESTS.map((def) => {
      const ranked = Object.entries(g.interests[def.id]?.standing ?? {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const tag = (sign: number) => Object.entries(def.stakes).filter(([, v]) => Math.sign(v) === sign).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([id]) => templateTitle(id));
      return {
        id: def.id, name: def.name, shortName: def.shortName, description: def.description,
        standing: standingOf(g, def.id, partyId), heading: standingTarget(g, def, party),
        bestFriend: ranked[0] ? `${short(g, ranked[0][0])} (${Math.round(ranked[0][1])})` : null,
        givesYou: gifts[partyId]?.[def.id] ?? 0,
        endorses: jurisdictionIds(g).filter((j) => endorsementOpen(g, j)).flatMap((j) => {
          const p = endorsementChoice(g, def, j);
          return p ? [`${short(g, p)} in ${place(g, j)}`] : [];
        }),
        grievance: interestGrievance(g, def.id),
        wants: tag(1),
        fights: tag(-1),
        trade: def.trade > 0 ? "Backs trade deals" : def.trade < 0 ? "Fears trade deals" : null,
      };
    }),
    history,
  };
}

/** For a heading: "in post 6 quarters (since Q3 2028)". */
export function sinceLabel(g: GameState, turn: number): string {
  return `${g.turn - turn} quarters (since ${date(g, turn)})`;
}
