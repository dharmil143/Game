/**
 * Party organisation screens: overview, leadership, state leadership,
 * politicians, factions, internal disputes, candidate selection, membership,
 * finances and party history. Everything shown is derived by the engine's own
 * functions, so the explanations match what the simulation will do.
 */
import {
  backing,
  campaignRoom,
  careerOf,
  contenders,
  contestShares,
  currentAge,
  donationsFor,
  interestDonationsFor,
  endorsementChoice,
  endorsementOpen,
  interestGifts,
  interestGrievance,
  INTERESTS,
  standingOf,
  standingTarget,
  effectiveDiscipline,
  factionInfluence,
  FEDERAL,
  fundraisingYield,
  grievanceOf,
  hasSlate,
  jurisdictionIds,
  leaderSupport,
  leadershipApproval,
  ledgerIncome,
  ledgerSpending,
  likelyChallenger,
  membersOf,
  messageFactor,
  nextElectionOf,
  PARAMS,
  partyUnity,
  priorityMatch,
  roleLabel,
  roleMap,
  SELECTION_APPROACHES,
  selectionProblem,
  sinceLeadershipChange,
  slateOutcome,
  statesOf,
  turnToDate,
  volunteers,
  type GameState,
  type JurisdictionId,
  type Party,
  type PartyLedger,
  type Politician,
} from "../src/simulation/index.js";
import { describeEvent, money, person, place, section, short, signed, table } from "./render.js";

const I = PARAMS.internal;
const date = (g: GameState, turn: number) => turnToDate(turn, g.startYear).label;
const n0 = (v: number) => Math.round(v).toString();
const mood = (v: number) => `${Math.round(v)} ${v >= 65 ? "(content)" : v >= 45 ? "(uneasy)" : v >= 30 ? "(restless)" : "(rebellious)"}`;

function partyOf(g: GameState, partyId: string): Party {
  const p = g.parties[partyId];
  if (!p) throw new Error(`unknown party ${partyId}`);
  return p;
}

const pol = (g: GameState, id: string): Politician | undefined => g.politicians[id];
const factionName = (party: Party, id: string | null | undefined) => party.factions.find((f) => f.id === id)?.name ?? id ?? "—";

/** Why the party is (un)settled: the main drivers in plain words. */
function troubles(g: GameState, party: Party): string[] {
  const out: string[] = [];
  const approval = leadershipApproval(g, party);
  const unity = partyUnity(g, party);
  if (party.contest) out.push(`A leadership contest is under way (${party.contest.reason}); it is decided at the end of this quarter.`);
  const challenger = likelyChallenger(g, party);
  if (challenger) out.push(`⚠ ${challenger.name} has the backing to challenge the leader (${Math.round(backing(g, party, challenger.id) * 100)}% head to head) and may do so this quarter.`);
  else if (approval < I.challengeApproval && sinceLeadershipChange(g, party.id) < I.contestCooldown) out.push(`Leadership approval is low, but the leadership was settled ${sinceLeadershipChange(g, party.id)} quarters ago (challenges wait ${I.contestCooldown}).`);
  if (approval < I.challengeApproval) out.push(`Leadership approval ${n0(approval)} is below ${I.challengeApproval}: ${grievanceOf(g, party)}.`);
  for (const f of party.factions) {
    if (f.satisfaction >= 40) continue;
    const reasons: string[] = [];
    if (priorityMatch(party, f) < 0.5) reasons.push("its priorities are missing from the manifesto");
    if (party.whipRegime === "strict") reasons.push("the strict whip");
    out.push(`The ${f.name} are ${mood(f.satisfaction).split(" ")[1]?.replace(/[()]/g, "")}${reasons.length ? `: ${reasons.join(", ")}` : ""}. Unhappy factions rebel in votes and turn on the leader.`);
  }
  if (unity < 50) out.push(`Unity ${n0(unity)}: a divided party campaigns less effectively (×${messageFactor(g, party.id).toFixed(2)}) and its governments lose approval.`);
  return out;
}

export function renderPartyOverview(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const leader = pol(g, party.leaderId);
  const rows = jurisdictionIds(g)
    .filter((j) => (j === FEDERAL ? party.contestsFederalElections : !!party.branches[j]))
    .map((j) => {
      const gov = j === FEDERAL ? g.federal.government : g.states[j]?.government;
      const role = !gov ? "—" : gov.leadPartyId === party.id ? "leads government" : gov.partyIds.includes(party.id) ? "in government" : gov.supportPartyIds.includes(party.id) ? "supports government" : "opposition";
      const leaderHere = j === FEDERAL ? party.leaderId : party.stateLeaderIds[j];
      return [place(g, j), role, person(g, leaderHere ?? ""), `${nextElectionOf(g, j) - g.turn}q`];
    });
  const issues = troubles(g, party);
  return section(`${party.name}: party overview`) + "\n" +
    `Leader ${leader?.name ?? "—"} (approval ${n0(leadershipApproval(g, party))}/100) · Deputy ${person(g, party.deputyLeaderId)}` +
    `\nUnity ${n0(partyUnity(g, party))}/100 · Credibility ${n0(party.credibility)} · Whip ${party.whipRegime} (discipline ${Math.round(effectiveDiscipline(party) * 100)}%)` +
    `\nMembers ${membersOf(party).toLocaleString("en-US")} · Cash ${money(party.cash)} nationally, ${money(Object.values(party.branches).reduce((a, b) => a + b.cash, 0))} in branches` +
    `\nManifesto: ${party.manifesto.priorities.join(", ")}` +
    `\nOfficials: ${Object.entries(party.officials).map(([post, id]) => `${post} ${person(g, id ?? "")}`).join(", ") || "none"}` +
    "\n\n" + table(["Where", "Position", "Leader there", "Election"], rows) +
    (issues.length ? "\n\nWhat is going on:\n" + issues.map((x) => `  • ${x}`).join("\n") : "\n\nThe party is settled.");
}

export function renderLeadership(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const leader = pol(g, party.leaderId);
  const influence = factionInfluence(g, party);
  const factionRows = party.factions.map((f) => [f.name, `${Math.round((influence[f.id] ?? 0) * 100)}%`, n0(leaderSupport(g, party, f)), mood(f.satisfaction)]);
  const contestRows = contenders(g, party).slice(0, 6).map((p) => [
    p.name, factionName(party, p.factionId), p.level === "federal" ? "federal" : `state (${place(g, p.homeStateId)})`, `${currentAge(g, p)}`, n0(p.popularity), n0(p.influence), n0(p.ambition), n0(p.loyalty), `${Math.round(backing(g, party, p.id) * 100)}%`,
  ]);
  let contest = "";
  if (party.contest) {
    const shares = contestShares(g, party, party.contest.candidateIds, party.contest.endorsedId);
    contest = `\n\nLEADERSHIP CONTEST (${party.contest.reason}), decided at the end of this quarter. Predicted shares:\n` +
      party.contest.candidateIds.map((c) => `  ${person(g, c)}${c === party.leaderId ? " (leader)" : ""}${c === party.contest!.endorsedId ? " [endorsed]" : ""}: ${Math.round((shares[c] ?? 0) * 100)}%`).join("\n");
  }
  return section(`${party.shortName} leadership`) + "\n" +
    (leader ? `Leader: ${leader.name}, ${currentAge(g, leader)}, ${factionName(party, leader.factionId)} · popularity ${n0(leader.popularity)} · performance ${n0(leader.performance)} · in post ${Number.isFinite(sinceLeadershipChange(g, party.id)) ? `${sinceLeadershipChange(g, party.id)} quarters` : "since the start"}\n` : "") +
    `Deputy: ${person(g, party.deputyLeaderId)} (leads in the interim if the leader goes)\n` +
    `Leadership approval ${n0(leadershipApproval(g, party))}/100: each faction's support, weighted by its influence. Below ${I.challengeApproval}, ambitious rivals may challenge.\n\n` +
    table(["Faction", "Influence", "Supports leader", "Mood"], factionRows) +
    "\n\nPossible leaders (backing = share they would win against the leader today; a challenge needs " + `${Math.round(I.challengeBacking * 100)}%):\n` +
    table(["Name", "Faction", "Works in", "Age", "Popular", "Influence", "Ambition", "Loyalty", "Backing"], contestRows) + contest;
}

export function renderStateLeadership(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const rows = statesOf(g).filter((s) => party.branches[s.id]).map((s) => {
    const p = pol(g, party.stateLeaderIds[s.id] ?? "");
    const gov = s.government;
    const role = gov?.headId === p?.id ? "Chief Minister" : gov?.partyIds.includes(party.id) ? "in government" : "opposition";
    return [s.name, p?.name ?? "—", role, p ? n0(p.popularity) : "—", p ? n0(p.influence) : "—", p ? n0(p.performance) : "—", p ? n0(p.loyalty) : "—", p && contenders(g, party).some((c) => c.id === p.id) ? "yes" : ""];
  });
  return section(`${party.shortName} state leaders`) + "\n" +
    table(["State", "Leader", "Role", "Popular", "Influence", "Performance", "Loyalty", "Could run nationally"], rows) +
    "\nStrong state leaders can stand for the national leadership; if they win they leave state politics.";
}

export function renderPoliticians(g: GameState, partyId: string, limit = 20): string {
  const party = partyOf(g, partyId);
  const roles = roleMap(g);
  const list = Object.values(g.politicians)
    .filter((p) => p.partyId === party.id && p.retiredTurn === null)
    .sort((a, b) => b.influence - a.influence || (a.id < b.id ? -1 : 1))
    .slice(0, limit);
  const rows = list.map((p) => [
    p.name, (roles.get(p.id) ?? []).slice(0, 2).map((r) => roleLabel(g, r)).join("; ") || "backbench",
    factionName(party, p.factionId), `${currentAge(g, p)}`, n0(p.experience), n0(p.popularity), n0(p.influence), n0(p.loyalty), n0(p.performance),
  ]);
  return section(`${party.shortName}: most influential politicians`) + "\n" +
    table(["Name", "Roles", "Faction", "Age", "Exp.", "Popular", "Influence", "Loyalty", "Perf."], rows, [0, 1, 2]);
}

export function renderPoliticianCareer(g: GameState, politicianId: string): string {
  const p = pol(g, politicianId);
  if (!p) return "Unknown politician.";
  const career = careerOf(g, politicianId);
  return section(`${p.name} (${short(g, p.partyId)})`) + "\n" +
    `Age ${currentAge(g, p)} · competence ${p.competence} · charisma ${p.charisma} · integrity ${p.integrity} · ambition ${p.ambition}` +
    `\nExperience ${n0(p.experience)} · popularity ${n0(p.popularity)} · influence ${n0(p.influence)} · loyalty ${n0(p.loyalty)} · performance ${n0(p.performance)}` +
    (p.retiredTurn !== null ? `\nRetired ${date(g, p.retiredTurn)}` : "") +
    "\n" + (career.length ? career.map((c) => `  ${date(g, c.turn)}  ${c.started ? "became" : "left post as"} ${c.role}`).join("\n") : "  No changes of role recorded.");
}

export function renderFactions(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const influence = factionInfluence(g, party);
  const rows = party.factions.map((f) => [
    f.name, f.type, `${Math.round(f.strength * 100)}%`, `${Math.round((influence[f.id] ?? 0) * 100)}%`, mood(f.satisfaction), n0(leaderSupport(g, party, f)),
    f.priorities.map((a) => (party.manifesto.priorities.includes(a) ? `${a}✓` : a)).join(", "),
  ]);
  return section(`${party.shortName} factions`) + "\n" + table(["Faction", "Type", "Members", "Influence", "Mood", "Backs leader", "Priorities (✓ in manifesto)"], rows, [0, 1, 6]) +
    "\nMoods move with the party's fortunes, its manifesto, the whip, distance from the party line and from coalition partners." +
    "\nStrength shifts with success (towards the leader's wing) and decline (away from it), and with who wins nominations.";
}

const DISPUTE_EVENTS = new Set(["leadershipChallenge", "leadershipElection", "leaderResigned", "factionDeal", "candidatesSelected", "rebellion", "politicianRetired"]);

export function renderDisputes(g: GameState, partyId: string, quarters = 8): string {
  const party = partyOf(g, partyId);
  const lines: string[] = [];
  for (const r of g.history.slice(-quarters)) {
    for (const e of r.events) {
      if (!DISPUTE_EVENTS.has(e.kind) || !("partyId" in e) || e.partyId !== party.id) continue;
      if (e.kind === "candidatesSelected" && !e.disputedBy) continue;
      lines.push(`  ${date(g, r.turn)}  ${describeEvent(g, e)}`);
    }
  }
  return section(`${party.shortName}: internal disputes, last ${quarters} quarters`) + "\n" + (lines.join("\n") || "  Nothing to report.");
}

export function renderCandidates(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const places: JurisdictionId[] = [...(party.contestsFederalElections ? [FEDERAL] : []), ...Object.keys(party.branches).sort()];
  const blocks = places.map((j) => {
    const until = nextElectionOf(g, j) - g.turn;
    const slate = party.slates[j];
    if (hasSlate(g, party, j) && slate) return `${place(g, j)} (election in ${until}q): chosen by ${slate.approach}, quality ${n0(slate.quality)}${slate.disputedBy ? `, disputed by the ${factionName(party, slate.disputedBy)}` : ""}`;
    if (until > I.selectionWindow) return `${place(g, j)} (election in ${until}q): selection opens ${until - I.selectionWindow}q before`;
    const rows = SELECTION_APPROACHES.map((a) => {
      const o = slateOutcome(g, party.id, j, a);
      const problem = selectionProblem(g, party.id, j, a);
      const winners = party.factions.filter((f) => (o.satisfaction[f.id] ?? 0) > 0.5).map((f) => f.name).join(", ") || "—";
      return [a, n0(o.quality), signed(I.candidateEffect * Math.max(-1, Math.min(1, (o.quality - 55) / 25)) * 100, 1), winners, o.disputedBy ? factionName(party, o.disputedBy) : "", o.cost ? money(o.cost) : "", problem ?? "available"];
    });
    return `${place(g, j)} (election in ${until}q): candidates not yet chosen (default: local)\n` +
      table(["Approach", "Quality", "Vote effect (log-odds ×100)", "Factions pleased", "Dispute", "Cost", "Status"], rows, [0, 3, 4, 6]);
  });
  return section(`${party.shortName}: candidate selection`) + "\n" + blocks.join("\n\n") +
    "\nIncumbents protect sitting members; local lets branches choose; leadership favours the leader's wing (national parties only); open primaries cost money but please all factions.";
}

export function renderMembership(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const rows = Object.keys(party.branches).sort().map((s) => {
    const b = party.branches[s]!;
    const pending = party.initiatives.filter((i) => i.stateId === s).map((i) => `${i.kind} ${money(i.amount)}`).join(", ");
    return [place(g, s), b.members.toLocaleString("en-US"), mood(b.memberSatisfaction), Math.round(volunteers(b)).toLocaleString("en-US"), n0(b.organization), money(b.cash), pending || "—"];
  });
  return section(`${party.shortName}: membership and organisation`) + "\n" +
    `National membership ${membersOf(party).toLocaleString("en-US")} (the sum of the branches)\n` +
    table(["Branch", "Members", "Member mood", "Volunteers", "Organisation", "Branch cash", "Organising under way"], rows) +
    "\nMembers join as the party gains support and leave when unhappy; content members volunteer, which builds organisation." +
    `\nOrganising takes effect over the next ${I.initiativeQuarters} quarters: recruitment (~$${I.recruitCost} a member), engagement, investment, or a leader's visit (${money(I.visitCost)}).`;
}

const ledgerRow = (label: string, l: PartyLedger) => [label, money(l.dues), money(l.donations), money(l.interestDonations ?? 0), money(l.fundraising), money(l.publicFunding), money(l.administration + l.seatCosts), money(l.campaigns), money(l.organising), money(ledgerIncome(l) - ledgerSpending(l))];

export function renderFinances(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const rows = g.history.slice(-4).map((r) => ledgerRow(date(g, r.turn), r.partyFinances?.[party.id] ?? { dues: 0, donations: 0, interestDonations: 0, fundraising: 0, publicFunding: 0, administration: 0, seatCosts: 0, campaigns: 0, organising: 0 }));
  const room = Object.keys(party.branches).sort().map((s) => `${place(g, s)} ${money(campaignRoom(g, party.id, s))}`).join(", ");
  return section(`${party.shortName}: finances`) + "\n" +
    `Cash ${money(party.cash)} nationally, ${money(Object.values(party.branches).reduce((a, b) => a + b.cash, 0))} in branches. Party money is separate from any government budget.\n` +
    table(["Quarter", "Dues", "Small donors", "Interests", "Fundraising", "Public funding", "Running costs", "Campaigns", "Organising", "Net"], rows) +
    `\nNext quarter: small donations about ${money(donationsFor(g, party))}, organised interests about ${money(interestDonationsFor(g, party.id))}; a fundraising drive would raise about ${money(Math.min(fundraisingYield(g, party), I.donationCap))} (repeated drives raise less).` +
    `\nDonation cap ${money(I.donationCap)} a quarter (donations, interest money and fundraising together). Campaign limit ${money(I.campaignLimitPerResident)} per resident a year in each state; room left: ${room}.`;
}

export function renderPartyHistory(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const lines: string[] = [];
  for (const r of g.history) {
    for (const e of r.events) {
      if (!("partyId" in e) || e.partyId !== party.id) continue;
      if (e.kind === "leaderChanged") lines.push(`  ${date(g, r.turn)}  👤 ${person(g, e.politicianId)} becomes leader`);
      else if (e.kind === "leadershipElection" || e.kind === "leaderResigned" || e.kind === "factionDeal" || (e.kind === "leadershipChallenge" && e.challengerId)) lines.push(`  ${date(g, r.turn)}  ${describeEvent(g, e)}`);
    }
  }
  return section(`${party.shortName}: party history`) + "\n" + (lines.slice(-30).join("\n") || "  Nothing yet: the party is led as it was at the start.");
}

/**
 * Organised interests as the party sees them: its standing with each and where it is heading, the money each
 * gives, whom each would endorse, its grievance against the federal government, and what it wants.
 */
export function renderInterests(g: GameState, partyId: string): string {
  const party = partyOf(g, partyId);
  const gifts = interestGifts(g);
  const rows = INTERESTS.map((def) => {
    const s = standingOf(g, def.id, partyId);
    const target = standingTarget(g, def, party);
    const ranked = Object.entries(g.interests[def.id]?.standing ?? {}).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const friend = ranked[0] ? `${short(g, ranked[0][0])} ${Math.round(ranked[0][1])}` : "—";
    const endorse = jurisdictionIds(g).filter((j) => endorsementOpen(g, j)).map((j) => {
      const p = endorsementChoice(g, def, j);
      return p ? `${place(g, j)}: ${short(g, p)}` : null;
    }).filter((x): x is string => x !== null).join(", ");
    return [def.shortName, String(Math.round(s)), `${target >= s ? "↑" : "↓"} ${Math.round(target)}`, friend, money(gifts[partyId]?.[def.id] ?? 0), endorse || "—", String(Math.round(interestGrievance(g, def.id)))];
  });
  const wants = INTERESTS.map((def) => {
    const tag = (sign: number) => Object.entries(def.stakes).filter(([, v]) => Math.sign(v) === sign).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 4).map(([id]) => id).join(", ");
    const trade = def.trade > 0 ? "; backs trade deals" : def.trade < 0 ? "; fears trade deals" : "";
    return `  ${def.name} (${def.description}) wants ${tag(1) || "—"}; fights ${tag(-1) || "—"}${trade}${def.sanctions < 0 ? "; dislikes sanctions" : ""}.`;
  });
  return section(`${party.shortName}: organised interests`) + "\n" +
    table(["Interest", "Your standing", "Heading to", "Best friend", "Gives you /q", "Endorses (election soon)", "Grievance vs gov"], rows) +
    `\nStanding (−100..100) drifts towards a target set by your ideology and the acts you sponsored that still stand; ` +
    `votes, sponsored bills, trade deals, sanctions and courting move it. Interests fund parties above ${PARAMS.interests.donateFloor}, ` +
    `endorse their favourite (at least ${PARAMS.interests.endorseThreshold}) in the ${PARAMS.interests.endorseWindow} quarters before an election, ` +
    `and campaign against a federal government whose lead party they resent (grievance above 30). Factions tied to an interest share its verdicts.\n` +
    wants.join("\n");
}
