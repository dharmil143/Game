/**
 * One line of plain language for every action and event, shared by every front end. Framework-free and read-only.
 * Event lines start with an emoji marking their kind.
 */
import { INTERESTS } from "../simulation/config/interests.js";
import {
  findCrisis,
  RESPONSES,
  severityLabel,
  VERIDIA,
  type ActionOutcome,
  type GameEvent,
  type GameState,
  type JurisdictionId,
  type PartyId,
} from "../simulation/index.js";
import { agreementLabel, crisisName, date, money, MOVE_LABELS, nation, organisationName, partyList, person, place, programmeName, short, signed, voteLine } from "./format.js";
import { RAW, capital, type Names } from "./labels.js";
import { demandObject, focusText } from "./moves.js";

/** "a treaty", "an opposition motion". */
const withArticle = (phrase: string): string => `${/^[aeiou]/i.test(phrase) ? "an" : "a"} ${phrase}`;

/** The federal programme's name in these words. */
const programme = (g: GameState, id: string, n: Names): string => {
  const p = g.programmes.find((x) => x.id === id);
  return p && n !== RAW ? `federal ${n.department(p.department)} programme` : programmeName(g, id);
};

/**
 * What a party did, in the past tense, for turn reports and history. `n` chooses the words: RAW (the default) is
 * the CLI's, READABLE the web's. For moves not yet taken, use describeMove (moves.ts).
 */
export function describeAction(g: GameState, a: ActionOutcome["action"], n: Names = RAW): string {
  switch (a.type) {
    case "campaign": return `campaigned in ${n.state(g, a.stateId)} (${money(a.amount)})${a.focus && n !== RAW && focusText(g, a.focus) ? ` ${focusText(g, a.focus)}` : ""}${a.standing ? " under its standing plan" : ""}`;
    case "establishBranch": return `opened a branch in ${n.state(g, a.stateId)}`;
    case "goNational": return "set out to become a national party";
    case "leadBreakaway": return `led a breakaway to found ${a.name} (${a.shortName})`;
    case "proposeMerger": return `proposed a merger with ${short(g, a.targetId)}`;
    case "answerMerger": {
      const offer = g.mergerOffers.find((m) => m.id === a.offerId);
      return `${a.accept ? "accepted" : "refused"} a merger offer${offer ? ` from ${short(g, offer.fromId)}` : ""}`;
    }
    case "withdrawBill": return `withdrew ${g.bills[a.billId]?.title ?? a.billId}`;
    case "appointMinister": return `appointed ${person(g, a.politicianId)} ${a.portfolio} minister (${place(g, a.jurisdictionId)})`;
    case "answerDemand": return `${a.accept ? "met" : "refused"} a partner's demand (${place(g, a.jurisdictionId)})`;
    case "setStandingOrders": {
      const c = a.orders.campaign;
      return `set standing orders: ${c ? `campaign ${Math.round(c.share * 100)}% of cash a quarter above ${money(c.reserve)}${c.stateIds ? ` in ${c.stateIds.map((id) => n.state(g, id)).join(", ")}` : ""}${c.branches ? ", branches before their elections" : ""}` : "no campaigning"}; question time ${a.orders.questions ? "on" : "off"}`;
    }
    case "fundraise": return "held a fundraising drive";
    case "introduceRepeal": return `introduced a repeal of the ${g.bills[a.policyId]?.title ?? a.policyId}`;
    case "setBudgetPackage": return `set the ${place(g, a.jurisdictionId)} budget package (spending ${signed(a.package.spendingChange, 2)}pp${a.package.focus ? ` on ${n.department(a.package.focus)}` : ""}, revenue ${signed(a.package.taxChange, 2)}pp of GDP)`;
    case "reposition": return `moved the party line ${a.direction > 0 ? "up" : "down"} the ${a.axis} axis`;
    case "emphasise": return `made ${n.area(a.area)} the party's headline issue`;
    case "setPriority": return `set the ${place(g, a.jurisdictionId)} government priority to ${n.area(a.area)}`;
    case "adjustBudget": return `adjusted the ${place(g, a.jurisdictionId)} budget across the board (spending ${signed(a.spendingChange, 1)}pp, revenue ${signed(a.taxChange, 1)}pp of GDP)`;
    case "adjustSpending": return `changed ${place(g, a.jurisdictionId)} ${n.department(a.department)} spending by ${signed(a.change, 2)}pp of GDP`;
    case "adjustTax": return `changed the ${place(g, a.jurisdictionId)} ${n.tax(a.tax)} rate by ${signed(a.change, 2)} points`;
    case "proposeGovernment": return `proposed a ${place(g, a.terms.jurisdictionId)} government: ${partyList(g, a.terms.governingPartyIds)}${a.terms.supportPartyIds.length ? ` with ${partyList(g, a.terms.supportPartyIds)} support` : ""}`;
    case "respondToOffer": return `${a.accept ? "accepted" : "declined"} ${n.offer(g, a.agreementId)}`;
    case "withdrawFromGovernment": return `withdrew from the ${place(g, a.jurisdictionId)} government`;
    case "renegotiate": return `proposed revised ${place(g, a.terms.jurisdictionId)} coalition terms`;
    case "introduceBill": return `introduced ${n.template(a.templateId)} in ${place(g, a.jurisdictionId)}`;
    case "proposeAmendment": return `proposed to ${n.amendment(a.kind)} ${g.bills[a.billId]?.title ?? a.billId}`;
    case "setWhip": return `whipped ${a.choice} on ${a.target.kind === "bill" ? g.bills[a.target.billId]?.title ?? a.target.billId : a.target.kind === "motion" ? `motion ${a.target.motionId}` : a.target.kind === "agreement" ? agreementLabel(g, a.target.agreementId) : `the ${place(g, a.target.jurisdictionId)} investiture`}`;
    case "tableMotion": return `tabled ${n === RAW ? `${a.kind === "inquiry" || a.kind === "opposition" ? "an" : "a"} ${a.kind} motion` : withArticle(n.motion(a.kind))} in ${place(g, a.jurisdictionId)}${a.area ? ` on ${n.area(a.area)}` : ""}`;
    case "askQuestion": return `asked questions on ${n.area(a.area)} in ${place(g, a.jurisdictionId)}`;
    case "scrutinizeSpending": return `scrutinised ${place(g, a.jurisdictionId)} spending`;
    case "criticismCampaign": return `ran a ${money(a.amount)} campaign attacking the ${place(g, a.jurisdictionId)} government on ${n.area(a.area)}`;
    case "appointShadowCabinet": return `appointed a ${place(g, a.jurisdictionId)} shadow cabinet`;
    case "challengeLeader": return `backed ${person(g, a.candidateId)} to challenge for the leadership`;
    case "endorseCandidate": return `endorsed ${person(g, a.candidateId)} in the leadership contest`;
    case "resignLeader": return `the leader stood down`;
    case "negotiateFaction": return `${a.concession === "priority" ? "adopted the priority of" : "consulted"} the ${g.parties[a.partyId]?.factions.find((f) => f.id === a.factionId)?.name ?? a.factionId}`;
    case "courtInterest": return `courted the ${INTERESTS.find((i) => i.id === a.interestId)?.name ?? a.interestId}`;
    case "setDiscipline": return `set the whip to ${n.regime(a.regime)}`;
    case "appointOfficial": return `appointed ${person(g, a.politicianId)} ${n.post(a.post)}`;
    case "selectCandidates": return `chose ${place(g, a.jurisdictionId)} candidates (${n.approach(a.approach)})`;
    case "organize": return a.kind === "visit" ? `sent the leader to ${place(g, a.stateId)}` : `funded ${n.initiative(a.kind)} in ${place(g, a.stateId)} (${money(a.amount)})`;
    case "respondToCrisis": return `responded to the ${crisisName(g, a.crisisId)}: ${RESPONSES[a.response].title.toLowerCase()}`;
    case "crisisOpposition": return `${MOVE_LABELS[a.move]} on the ${crisisName(g, a.crisisId)}`;
    case "proposeProgramme": return `offered the states a ${n.department(a.department)} programme (grant ${a.grant.toFixed(2)}pp of state GDP a year)`;
    case "answerProgramme": return `${a.accept ? "joined" : "declined"} the ${programme(g, a.programmeId, n)} in ${place(g, a.stateId)}`;
    case "challengeFederal": return a.policyId
      ? `refused to implement ${g.bills[a.policyId]?.title ?? a.policyId} in ${place(g, a.stateId)}`
      : `challenged the federal government over ${place(g, a.stateId)}'s funding`;
    case "proposeAgreement": return a.kind === "membership"
      ? `applied to join the ${organisationName(g, a.counterpartId)}`
      : `proposed ${withArticle(n.agreementKind(a.kind))} to ${nation(g, a.counterpartId)}${a.kind === "trade" ? ` (${Math.round(a.depth * 100)}% tariff cut)` : ""}`;
    case "answerAgreement": return `${a.accept ? "accepted" : "declined"} the ${agreementLabel(g, a.agreementId)}`;
    case "withdrawAgreement": return `withdrew from the ${agreementLabel(g, a.agreementId)}`;
    case "sanctions": return `${a.impose ? "imposed sanctions on" : "lifted sanctions on"} ${nation(g, a.countryId)}`;
    case "ambassador": return a.recall ? `recalled the ambassador from ${nation(g, a.countryId)}` : `sent the ambassador back to ${nation(g, a.countryId)}`;
    case "diplomaticTalks": return `opened talks with ${nation(g, a.countryId)}`;
    case "humanitarianAid": return `pledged ${money(a.amount)} a year in humanitarian aid to ${nation(g, a.countryId)}`;
  }
}

const MOVE_ICON: Record<string, string> = { sanctions: "⛔", liftSanctions: "🔓", recall: "🧳", restore: "🤝", aid: "🛟", talks: "💬", tariff: "🧾" };

/** What happened, for turn reports and the news. `n` chooses the words, as for describeAction. */
export function describeEvent(g: GameState, e: GameEvent, n: Names = RAW): string {
  return n.text(eventLine(g, e, n));
}

function eventLine(g: GameState, e: GameEvent, n: Names): string {
  const bill = (id: string) => g.bills[id]?.title ?? id;
  switch (e.kind) {
    case "electionHeld": {
      const r = g.elections.find((x) => x.id === e.electionId);
      const seats = r ? Object.entries(r.seats).filter(([, v]) => v > 0).sort(([, a], [, b]) => b - a).map(([p, v]) => `${short(g, p)} ${v}`).join(", ") : "";
      return `${n.icon("🗳  ")}${place(g, e.jurisdictionId)} election: ${seats}`;
    }
    case "positioning": return `${n.icon("🧭 ")}${short(g, e.partyId)}: ${e.detail}${e.flipped ? " (seen as a flip-flop)" : ""}`;
    case "governmentFormed":
      return `${n.icon("🏛  ")}New ${place(g, e.jurisdictionId)} government: ${partyList(g, e.partyIds)} (${e.governmentKind})${e.supportPartyIds.length ? `, supported by ${partyList(g, e.supportPartyIds)}` : ""}`;
    case "formationStarted": return `${n.icon("⏳ ")}${place(g, e.jurisdictionId)}: coalition talks begin (${e.reason})`;
    case "offerMade": return `${n.icon("✉  ")}${place(g, e.jurisdictionId)}: ${short(g, e.formateurId)} offers terms to ${partyList(g, e.awaiting)} (answer next quarter)`;
    case "offerDeclined": return `${n.icon("✗  ")}${place(g, e.jurisdictionId)}: ${short(g, e.partyId)} blocked ${n === RAW ? e.agreementId : n.offer(g, e.agreementId)} — ${e.reason}`;
    case "investitureVote": return `${n.icon("⚖  ")}${place(g, e.jurisdictionId)} investiture of ${short(g, e.formateurId)}: ${voteLine(g, e.result)}`;
    case "governmentFell": return `${n.icon("💥 ")}The ${place(g, e.jurisdictionId)} government fell (${e.reason})`;
    case "coalitionWithdrawal": return `${n.icon("🚪 ")}${short(g, e.partyId)} withdrew ${e.role === "partner" ? "from the" : "its confidence and supply from the"} ${place(g, e.jurisdictionId)} government`;
    case "renegotiation": return `${n.icon("🤝 ")}${place(g, e.jurisdictionId)}: ${short(g, e.partyId)} renegotiated the coalition agreement — ${e.accepted ? "agreed" : e.detail}`;
    case "snapElectionCalled": return `${n.icon("📣 ")}Snap ${place(g, e.jurisdictionId)} election called for ${date(g, e.electionTurn)}`;
    case "billIntroduced": return `${n.icon("📜 ")}Introduced: ${g.bills[e.billId] ? n.bill(g, g.bills[e.billId]!) : e.billId}`;
    case "amendmentVote": return `${n.icon("✎  ")}Amendment (${n.amendment(e.amendment)}) by ${short(g, e.partyId)} to ${bill(e.billId)}: ${e.result.passed ? "carried" : "lost"} ${e.result.yes}–${e.result.no}`;
    case "billVote": return `${n.icon("📜 ")}${bill(e.billId)}: ${voteLine(g, e.result)}`;
    case "motionTabled": {
      const m = g.motions[e.motionId];
      return `${n.icon("📋 ")}${m ? `${short(g, m.partyId)} tabled ${n === RAW ? `a ${m.kind} motion` : withArticle(n.motion(m.kind))} in ${place(g, m.jurisdictionId)}${m.area ? ` on ${n.area(m.area)}` : ""}` : e.motionId}`;
    }
    case "motionVote": {
      const m = g.motions[e.motionId];
      return `${n.icon("📋 ")}${m ? `${n === RAW ? `${m.kind} motion` : capital(n.motion(m.kind))} (${short(g, m.partyId)})` : e.motionId}: ${voteLine(g, e.result)}`;
    }
    case "rebellion": return `${n.icon("⚡ ")}${e.rebels} ${short(g, e.partyId)} MPs rebelled on ${e.subject}`;
    case "parliamentaryActivity": return `${n.icon("🎙  ")}${short(g, e.partyId)} ${e.summary} (${place(g, e.jurisdictionId)}, impact ${signed(e.impact)})`;
    case "leaderChanged": return `${n.icon("👤 ")}${short(g, e.partyId)} has a new leader: ${person(g, e.politicianId)}`;
    case "leadershipChallenge":
      return e.challengerId ? `${n.icon("⚔  ")}${person(g, e.challengerId)} challenges ${person(g, e.incumbentId ?? "")} for the ${short(g, e.partyId)} leadership (${e.reason})` : `${n.icon("⚔  ")}${short(g, e.partyId)} leadership contest opens (${e.reason})`;
    case "leadershipElection": {
      const shares = Object.entries(e.shares).sort((a, b) => b[1] - a[1]).map(([c, s]) => `${person(g, c)} ${Math.round(s * 100)}%`).join(", ");
      const verdict = e.incumbentId === null ? "is elected leader" : e.winnerId === e.incumbentId ? "survives the challenge" : "ousts the leader";
      return `${n.icon("🗳  ")}${person(g, e.winnerId)} ${verdict} of the ${short(g, e.partyId)} (${shares})`;
    }
    case "leaderResigned": return `${n.icon("🚪 ")}${person(g, e.politicianId)} stands down as ${short(g, e.partyId)} leader (${e.reason}); ${person(g, e.interimId)} leads in the interim`;
    case "creditRating": return `${n.icon(e.detail.includes("upgraded") ? "📈 " : "📉 ")}${e.detail} (market confidence ${Math.round(e.confidence)})`;
    case "interest": return `${n.icon(e.move === "endorsed" ? "📣 " : "🤝 ")}${e.detail}`;
    case "factionDeal": return `${n.icon("🤝 ")}${short(g, e.partyId)} and the ${g.parties[e.partyId]?.factions.find((f) => f.id === e.factionId)?.name ?? e.factionId}: ${e.detail}`;
    case "candidatesSelected": {
      const disputed = e.disputedBy ? `; the ${g.parties[e.partyId]?.factions.find((f) => f.id === e.disputedBy)?.name ?? e.disputedBy} dispute the nominations` : "";
      return `${n.icon("📋 ")}${short(g, e.partyId)} chose ${place(g, e.jurisdictionId)} candidates (${n.approach(e.approach)}${e.automatic ? ", by default" : ""}): quality ${Math.round(e.quality)}${disputed}`;
    }
    case "partnerDemand": return `${n.icon("✋ ")}${short(g, e.partyId)} demands ${demandObject(e.demand)} from the ${place(g, e.jurisdictionId)} government`;
    case "demandAnswered": return `${n.icon("✋ ")}${short(g, e.partyId)}'s demand for ${demandObject(e.demand)} (${place(g, e.jurisdictionId)}) was ${e.outcome === "lapsed" ? "left unanswered" : e.outcome === "accepted" ? "met" : "refused"}`;
    case "ministerAppointed": return `${n.icon("🔁 ")}${person(g, e.politicianId)} (${short(g, e.partyId)}) becomes ${e.portfolio} minister (${place(g, e.jurisdictionId)})${e.replacedId ? `, replacing ${person(g, e.replacedId)}` : ""}`;
    case "billWithdrawn": return `${n.icon("↩  ")}${short(g, e.partyId)} withdrew ${bill(e.billId)}`;
    case "branchEstablished": return `${n.icon("🏛  ")}${short(g, e.partyId)} opens a branch in ${place(g, e.stateId)} (${(e.support * 100).toFixed(1)}% to start, ${e.members.toLocaleString("en-US")} members)`;
    case "wentNational": return `${n.icon("🏛  ")}${short(g, e.partyId)} becomes a national party`;
    case "partySplit": return `${n.icon("✂  ")}${e.led ? `${short(g, e.partyId)}'s leadership takes the ${e.factionName} out` : `The ${e.factionName} walk out of ${short(g, e.partyId)}`} and found ${e.name} (${e.shortName})${e.seats ? `, taking ${e.seats} federal seat${e.seats === 1 ? "" : "s"}` : ""}`;
    case "mergerProposed": return `${n.icon("🤝 ")}${short(g, e.partyId)} proposes a merger to ${short(g, e.targetId)} (answer within two quarters)`;
    case "mergerAnswered": return `${n.icon("🤝 ")}${short(g, e.partyId)} ${e.outcome === "accepted" ? "accepts" : e.outcome === "refused" ? "turns down" : e.outcome === "lapsed" ? "lets lapse" : "accepted, but could not complete,"} the merger offer from ${short(g, e.fromId)}${e.reason ? ` (${e.reason})` : ""}`;
    case "partiesMerged": return `${n.icon("🤝 ")}${e.absorbedName} (${e.absorbedShortName}) merges into ${short(g, e.partyId)}`;
    case "careerChange": return `${person(g, e.politicianId)} (${short(g, e.partyId)}) ${e.started ? "becomes" : "leaves post as"} ${e.role}`;
    case "politicianRetired": return `${n.icon("👋 ")}${person(g, e.politicianId)} (${short(g, e.partyId)}) ${e.reason}; ${person(g, e.successorId)} comes in`;
    case "policyMilestone": return `${n.icon("⚙  ")}${e.summary} (${place(g, g.bills[e.billId]?.jurisdictionId ?? "federal")})`;
    case "crisisStarted": return `${n.icon("🚨 ")}${crisisName(g, e.crisisId)} (${severityLabel(e.severity)})`;
    case "crisisChanged": return `${n.icon("🚨 ")}${crisisName(g, e.crisisId)} is ${e.to === "escalating" ? "escalating" : "stabilising"} (${severityLabel(e.severity)})`;
    case "crisisResolved": return `${n.icon("✅ ")}${crisisName(g, e.crisisId)} is over: ${e.outcome}`;
    case "crisisResponse": return `${n.icon("🛟 ")}${short(g, e.partyId)} (${place(g, e.jurisdictionId)}): ${RESPONSES[e.response].title.toLowerCase()} for the ${crisisName(g, e.crisisId)} — ${e.result}`;
    case "crisisOpposition": return `${n.icon("📢 ")}${short(g, e.partyId)} ${MOVE_LABELS[e.move]} on the ${crisisName(g, e.crisisId)} (impact ${signed(e.impact)})`;
    case "ministerResigned": return `${n.icon("🚪 ")}${person(g, e.politicianId)} (${short(g, e.partyId)}) resigned from the ${place(g, e.jurisdictionId)} cabinet`;
    case "programmeProposed": return `${n.icon("🤝 ")}${short(g, e.partyId)} offers the states a ${programme(g, e.programmeId, n)} (answers due next quarter)`;
    case "programmeAnswer": return `${n.icon("🤝 ")}${place(g, e.stateId)} ${e.accepted ? "joins" : "declines"} the ${programme(g, e.programmeId, n)}`;
    case "programmeCompliance": return e.complying
      ? `${n.icon("✅ ")}${place(g, e.stateId)} meets the ${programme(g, e.programmeId, n)} conditions again: the grant resumes`
      : `${n.icon("⛔ ")}${place(g, e.stateId)} cut its own spending below the ${programme(g, e.programmeId, n)} conditions: the grant is suspended`;
    case "programmeEnded": return `${n.icon("🤝 ")}The ${programme(g, e.programmeId, n)} has ended`;
    case "federalChallenge": return `${n.icon("⚔  ")}${short(g, e.partyId)} (${place(g, e.stateId)}) ${e.policyId ? `refuses to implement ${g.bills[e.policyId]?.title ?? e.policyId}` : "takes on the federal government over funding"} — ${e.credible ? "a case that resonates" : "voters are unconvinced"} (impact ${signed(e.impact)})`;
    case "foreignPolitics": return `${n.icon("🌐 ")}${nation(g, e.countryId)}: ${e.detail}${e.change === "election" || e.change === "coup" || e.change === "revolution" || e.change === "leader" ? ` — ${e.leader} leads` : ""}`;
    case "diplomacy": return e.move === "tariff" ? `${n.icon(`${MOVE_ICON.tariff} `)}${nation(g, e.by)} ${e.detail}` : `${n.icon(`${MOVE_ICON[e.move]} `)}${nation(g, e.by)} → ${nation(g, e.target)}: ${e.detail}`;
    case "agreementUpdate": return `${n.icon("📜 ")}${agreementLabel(g, e.agreementId)}: ${e.status === "ratificationFailed" ? "ratification failed" : e.status} — ${e.detail}`;
    case "ratificationVote": return `${n.icon("🗳  ")}Ratification of the ${agreementLabel(g, e.agreementId)}: ${voteLine(g, e.result)}`;
    case "worldDevelopment": return `${n.icon("🌍 ")}${e.countryIds.length ? `${e.countryIds.map((c) => nation(g, c)).join("–")}: ` : ""}${e.detail}`;
    case "stateElectionVerdict": return `${n.icon(e.swing >= 0 ? "📈 " : "📉 ")}${short(g, e.partyId)} ${signed(e.swing, 1)} points in ${place(g, e.stateId)}: ${e.detail}`;
  }
}

/** The jurisdiction an event belongs to, or null (party and world events). */
export function eventJurisdiction(g: GameState, e: GameEvent): JurisdictionId | null {
  if ("jurisdictionId" in e) return e.jurisdictionId;
  if (e.kind === "ratificationVote") return "federal";
  if ("billId" in e) return g.bills[e.billId]?.jurisdictionId ?? null;
  if ("motionId" in e) return g.motions[e.motionId]?.jurisdictionId ?? null;
  if ("crisisId" in e) return findCrisis(g, e.crisisId)?.jurisdictionId ?? null;
  if ("stateId" in e) return e.stateId;
  if ("programmeId" in e) return "federal";
  return null;
}

/** Whether an event names the party (as actor, a party awaited, or a member of a government). */
export function involvesParty(e: GameEvent, partyId: PartyId): boolean {
  return ("partyId" in e && e.partyId === partyId) || ("awaiting" in e && e.awaiting.includes(partyId)) || ("partyIds" in e && e.partyIds.includes(partyId));
}

export const isWorldEvent = (e: GameEvent): boolean =>
  e.kind === "foreignPolitics" || e.kind === "diplomacy" || e.kind === "agreementUpdate" || e.kind === "worldDevelopment";

/** Routine talks, tariffs and renewals between other countries are not news at home (the world screens list them). */
export const isNotable = (e: GameEvent): boolean =>
  e.kind === "diplomacy" ? e.by === VERIDIA || e.target === VERIDIA || (e.move !== "talks" && e.move !== "tariff")
    : e.kind === "agreementUpdate" ? e.status !== "renewed" || e.agreementId.includes(VERIDIA)
      : true;
