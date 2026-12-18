/**
 * Moves a party may make, in the imperative: a title ("Raise income tax by 0.50 points"), what the move does in
 * plain words, and when it takes effect. Turn reports keep the past tense (describeAction in describe.ts); this is
 * for moves not yet taken. Every action type has an entry, so the switch must stay exhaustive. Numbers in titles
 * come from the action itself; consequences come from predictAction, not from here.
 */
import {
  RESPONSES,
  getScenario,
  findCrisis,
  type Action,
  type CampaignFocus,
  type Demand,
  type GameState,
  type JurisdictionId,
} from "../simulation/index.js";
import { agreementLabel, crisisName, money, nation, organisationName, person, place, programmeName, short, signed } from "./format.js";
import {
  AGREEMENT_KIND_LABELS,
  APPROACH_LABELS,
  INITIATIVE_LABELS,
  POST_LABELS,
  READABLE,
  REGIME_LABELS,
  TAX_NAMES,
  areaLabel,
  departmentLabel,
  interestName,
  offerLabel,
  templateTitle,
} from "./labels.js";

export interface MoveText {
  /** Imperative, sentence case: "Raise federal income tax by 0.50 points". */
  title: string;
  /** What the move does and how the engine treats it, in one or two plain sentences. */
  explanation: string;
  /** When it acts, in words. */
  timing: string;
}

const where = (g: GameState, j: JurisdictionId) => (j === "federal" ? "federal" : place(g, j));
const bill = (g: GameState, id: string) => g.bills[id]?.title ?? "the bill";
const faction = (g: GameState, partyId: string, id: string) => g.parties[partyId]?.factions.find((f) => f.id === id)?.name ?? "the faction";
const pp = (v: number) => `${Math.abs(v).toFixed(2)} percentage points of GDP`;

const NOW = "Takes effect when the quarter is played.";

/** A demographic group's name. */
export const groupLabel = (g: GameState, id: string): string => getScenario(g.scenarioId).groups.find((x) => x.id === id)?.name ?? "a voter group";

/** A campaign's message in words, or "" for a general campaign. */
export function focusText(g: GameState, f: CampaignFocus | undefined): string {
  if (!f || (!f.area && !f.groupId)) return "";
  const parts = [f.area ? `on ${areaLabel(f.area)}` : "", f.groupId ? `aimed at ${groupLabel(g, f.groupId).toLowerCase()}` : ""].filter(Boolean);
  return parts.join(", ");
}

/** What a partner asks for, as the object of a sentence ("demands …"). */
export function demandObject(d: Demand): string {
  switch (d.kind) {
    case "headOfGovernment": return "the head of government";
    case "portfolio": return "another cabinet post";
    case "priority": return `${areaLabel(d.area)} in the government's programme`;
    case "budget": return `a budget commitment of spending ${signed(d.spendingChange, 2)}pp and revenue ${signed(d.taxChange, 2)}pp of GDP`;
    case "concession": return `a commitment on ${areaLabel(d.area)}`;
  }
}
const NEXT = "Decided next quarter: parliamentary business tabled now is voted on in the following quarter.";

/** The move in words. */
export function describeMove(g: GameState, a: Action): MoveText {
  switch (a.type) {
    case "setPriority":
      return {
        title: `Make ${areaLabel(a.area)} the ${where(g, a.jurisdictionId)} government's priority`,
        explanation: "The government's priority area gets more attention from voters and ministers; delivery there counts for more in approval.",
        timing: NOW,
      };
    case "adjustBudget":
      return {
        title: `Adjust the whole ${where(g, a.jurisdictionId)} budget: spending ${signed(a.spendingChange, 2)}pp, revenue ${signed(a.taxChange, 2)}pp of GDP`,
        explanation: "Moves every department's spending and every tax together, in proportion. pp = percentage points of the economy (GDP).",
        timing: NOW,
      };
    case "adjustSpending":
      return {
        title: `${a.change >= 0 ? "Increase" : "Cut"} ${where(g, a.jurisdictionId)} ${departmentLabel(a.department)} spending by ${pp(a.change)}`,
        explanation: "Changes one department's annual budget. Services improve or decline gradually as funding builds or erodes capacity; the deficit changes at once.",
        timing: NOW,
      };
    case "adjustTax":
      return {
        title: `${a.change >= 0 ? "Raise" : "Cut"} ${where(g, a.jurisdictionId)} ${TAX_NAMES[a.tax]} by ${Math.abs(a.change).toFixed(2)} points`,
        explanation: "Changes the tax rate. Revenue moves with the rate and the size of what is taxed; higher taxes weigh on the groups and sectors that pay them.",
        timing: NOW,
      };
    case "campaign":
      return {
        title: `Campaign in ${place(g, a.stateId)} with ${money(a.amount)}${focusText(g, a.focus) ? ` ${focusText(g, a.focus)}` : ""}`,
        explanation: a.focus && (a.focus.area || a.focus.groupId)
          ? "Spends party money on a targeted message. It goes further when the issue matters in the state, voters believe the party on it, and the group is large and close to the party; a poor fit wastes money."
          : "Spends party money on advertising and canvassing. It lifts support most where the party has room to grow, less where it is already strong.",
        timing: NOW,
      };
    case "fundraise":
      return { title: "Hold a fundraising drive", explanation: "Raises money from members and donors; the yield depends on membership, organisation and how the party is doing.", timing: NOW };
    case "proposeGovernment":
      return {
        title: `Propose a ${where(g, a.terms.jurisdictionId)} government of ${a.terms.governingPartyIds.map((p) => short(g, p)).join(" + ")}${a.terms.supportPartyIds.length ? `, supported by ${a.terms.supportPartyIds.map((p) => short(g, p)).join(" + ")}` : ""}`,
        explanation: "Offers coalition terms (portfolios, priorities, budget) to the other parties. Each judges the deal; if they accept, parliament votes on the new government.",
        timing: "Partners answer; human-led parties answer next quarter, then parliament holds the investiture vote.",
      };
    case "respondToOffer":
      return {
        title: `${a.accept ? "Accept" : "Decline"} ${offerLabel(g, a.agreementId)}`,
        explanation: a.accept ? "Joining the government brings ministers and a say over policy, and shares the blame for its record." : "Staying out keeps your hands free; voters may reward or punish it.",
        timing: NOW,
      };
    case "withdrawFromGovernment":
      return {
        title: `Leave the ${where(g, a.jurisdictionId)} government`,
        explanation: "Withdraws your ministers or your confidence and supply. Without your seats the government may lose its majority and fall.",
        timing: NOW,
      };
    case "renegotiate":
      return {
        title: `Put revised coalition terms to the ${where(g, a.terms.jurisdictionId)} partners`,
        explanation: "Asks partners to agree a new programme, budget and portfolio split. They judge it as they would a new offer; a refusal leaves the old agreement in place.",
        timing: NOW,
      };
    case "introduceBill":
      return {
        title: `Introduce the ${templateTitle(a.templateId)} in the ${place(g, a.jurisdictionId)} legislature`,
        explanation: "Puts a bill before parliament. Once passed it is prepared, phases in and takes full effect over several quarters.",
        timing: NEXT,
      };
    case "introduceRepeal":
      return {
        title: `Introduce a repeal of the ${bill(g, a.policyId)}`,
        explanation: "Asks parliament to scrap an act in force. Its effects unwind once the repeal passes. Counts as a big move (two slots).",
        timing: NEXT,
      };
    case "setBudgetPackage":
      return {
        title: `Set the ${where(g, a.jurisdictionId)} annual budget: spending ${signed(a.package.spendingChange, 2)}pp${a.package.focus ? ` focused on ${departmentLabel(a.package.focus)}` : ""}, revenue ${signed(a.package.taxChange, 2)}pp of GDP`,
        explanation: "The yearly budget bill. If parliament rejects it, the government loses supply, a test of confidence.",
        timing: NEXT,
      };
    case "proposeAmendment":
      return {
        title: `Move an amendment to ${a.kind === "scaleDown" ? "scale down" : a.kind === "expand" ? "expand" : "delay"} the ${bill(g, a.billId)}`,
        explanation: "Parliament votes on the amendment before the bill itself; a carried amendment changes what the bill does.",
        timing: "Voted on with the bill.",
      };
    case "setWhip": {
      const target = a.target.kind === "bill" ? `the ${bill(g, a.target.billId)}`
        : a.target.kind === "motion" ? motionTitle(g, a.target.motionId)
          : a.target.kind === "agreement" ? `ratifying the ${agreementLabel(g, a.target.agreementId)}`
            : `the ${where(g, a.target.jurisdictionId)} investiture vote`;
      const how = a.choice === "yes" ? "for" : a.choice === "no" ? "against" : "to abstain on";
      return {
        title: `Whip your MPs to vote ${how} ${target}`,
        explanation: "Tells your MPs how to vote. Most follow; some may rebel if the vote cuts against their faction. Free: it uses no action slot.",
        timing: "Applies when the vote is held.",
      };
    }
    case "tableMotion": {
      const label = READABLE.motion(a.kind);
      const kind = `${/^[aeiou]/i.test(label) ? "an" : "a"} ${label}`;
      return {
        title: `Table ${kind} in the ${place(g, a.jurisdictionId)} legislature${a.area ? ` on ${areaLabel(a.area)}` : ""}`,
        explanation: a.kind === "noConfidence" ? "If an absolute majority backs it, the government falls and talks or an election follow. A big move (two slots)."
          : a.kind === "confidence" ? "Asks parliament to affirm the government. Winning steadies it; losing brings it down."
            : a.kind === "inquiry" ? "Asks for an inquiry into the government's record in an area; its report lands on the government later."
              : "Forces a debate and vote on the government's record in an area, to put pressure on it.",
        timing: NEXT,
      };
    }
    case "askQuestion":
      return {
        title: `Question ministers on ${areaLabel(a.area)} in the ${place(g, a.jurisdictionId)} legislature`,
        explanation: "Question time: the impact depends on the government's record in the area and the speakers on each side. Usually run as a standing order.",
        timing: NOW,
      };
    case "scrutinizeSpending":
      return { title: `Scrutinise ${where(g, a.jurisdictionId)} government spending`, explanation: "Picks over the budget for waste. It hurts more when deficits are high.", timing: NOW };
    case "criticismCampaign":
      return {
        title: `Spend ${money(a.amount)} attacking the ${where(g, a.jurisdictionId)} government on ${areaLabel(a.area)}`,
        explanation: "A paid campaign against the government's record. It works best where the record is poor.",
        timing: NOW,
      };
    case "appointShadowCabinet":
      return { title: `Appoint a ${where(g, a.jurisdictionId)} shadow cabinet`, explanation: "Gives your politicians portfolios to shadow; good shadows make your questions and attacks land harder.", timing: NOW };
    case "establishBranch":
      return {
        title: `Open a branch in ${place(g, a.stateId)}`,
        explanation: "Founds a state organisation: a few local politicians and members, and a small starting vote. The party can then campaign, organise and stand in elections there. Opening support depends on how well the party fits the state.",
        timing: "Paid now; the branch opens at the end of the quarter.",
      };
    case "goNational":
      return {
        title: "Become a national party",
        explanation: "The party recruits a federal team and its leader moves to federal politics. Regionalist members resent leaving the home cause behind; the rest of the party is buoyed.",
        timing: "At the end of the quarter.",
      };
    case "leadBreakaway": {
      const f = g.parties[a.partyId]?.factions.find((x) => x.id === a.factionId);
      return {
        title: `Lead the ${f?.name ?? "faction"} out to found ${a.name} (${a.shortName})`,
        explanation: "You leave your party with this faction and run the new party from then on. Its politicians without office, part of the seats, voters, members and money go with you; the leader, ministers and officials stay behind. The party you leave carries on without you, and relations between the two start badly.",
        timing: "At the end of the quarter.",
      };
    }
    case "proposeMerger":
      return {
        title: `Propose a merger with ${short(g, a.targetId)}`,
        explanation: "Offers to join the two parties into one. The larger party (or the national one) keeps its name, leader and manifesto; the other's politicians, members, money, seats and voters join it. The other party answers within two quarters.",
        timing: "The offer is made at the end of the quarter.",
      };
    case "answerMerger": {
      const offer = g.mergerOffers.find((m) => m.id === a.offerId);
      const who = offer ? short(g, offer.fromId) : "the other party";
      return {
        title: `${a.accept ? "Accept" : "Refuse"} the merger offer from ${who}`,
        explanation: a.accept ? "The two parties become one at the end of the quarter, if nothing has changed that rules it out." : "The parties stay apart. The offer lapses if you give no answer.",
        timing: "At the end of the quarter.",
      };
    }
    case "withdrawBill":
      return { title: `Withdraw ${bill(g, a.billId)}`, explanation: "Takes the bill off the order paper before the vote. Avoids a defeat, but voters notice the climb-down.", timing: NOW };
    case "appointMinister": {
      const holder = g.federal.government && a.jurisdictionId === "federal" ? g.federal.government : g.states[a.jurisdictionId]?.government;
      const current = holder?.cabinet.find((c) => c.portfolio === a.portfolio)?.politicianId;
      return {
        title: `Appoint ${person(g, a.politicianId)} as ${a.portfolio} minister${where(g, a.jurisdictionId) === "federal" ? "" : ` in ${where(g, a.jurisdictionId)}`}`,
        explanation: `${current ? `Replaces ${person(g, current)}. ` : ""}A minister's competence shapes how well the department is run. Dropping a popular or influential minister costs credibility and upsets their faction.`,
        timing: NOW,
      };
    }
    case "answerDemand": {
      const gov = a.jurisdictionId === "federal" ? g.federal.government : g.states[a.jurisdictionId]?.government;
      const d = gov?.demands.find((x) => x.id === a.demandId);
      const who = d ? g.parties[d.partyId]?.shortName ?? "the partner" : "the partner";
      return {
        title: `${a.accept ? "Meet" : "Refuse"} ${who}'s demand${d ? ` for ${demandObject(d.demand)}` : ""}`,
        explanation: a.accept ? "Changes the coalition agreement as the partner asks. The partner is happier with the government." : "Keeps the agreement as it is. The partner is less happy with the government and may walk out if it is already unhappy.",
        timing: NOW,
      };
    }
    case "challengeLeader":
      return {
        title: `Back ${person(g, a.candidateId)} to challenge for the party leadership`,
        explanation: "Triggers a leadership contest if enough of the party is behind the challenger. A big move (two slots).",
        timing: "The contest runs over the following quarters.",
      };
    case "endorseCandidate":
      return { title: `Endorse ${person(g, a.candidateId)} in the leadership contest`, explanation: "Puts your weight behind a candidate; members and factions still decide.", timing: NOW };
    case "resignLeader":
      return { title: "Have the leader stand down", explanation: "The leader resigns; an interim leader takes over and a contest follows.", timing: NOW };
    case "negotiateFaction":
      return {
        title: a.concession === "priority" ? `Adopt the ${faction(g, a.partyId, a.factionId)}'s priority` : `Consult the ${faction(g, a.partyId, a.factionId)}`,
        explanation: a.concession === "priority" ? "Raises the faction's satisfaction by taking up its issue; other factions may resent it." : "A gesture that lifts the faction's mood a little at no policy cost.",
        timing: NOW,
      };
    case "courtInterest":
      return {
        title: `Court the ${interestName(a.interestId)}`,
        explanation: "Improves standing with an organised interest, which brings donations and, at elections, endorsements.",
        timing: NOW,
      };
    case "setDiscipline":
      return {
        title: `Switch to ${REGIME_LABELS[a.regime]}`,
        explanation: a.regime === "strict" ? "Fewer rebellions, but factions chafe." : a.regime === "free" ? "MPs vote as they like: happier factions, unpredictable votes." : "The usual balance between discipline and goodwill.",
        timing: NOW,
      };
    case "setStandingOrders": {
      const c = a.orders.campaign;
      const campaign = c ? `campaign with ${Math.round(c.share * 100)}% of cash above ${money(c.reserve)} each quarter${c.stateIds ? ` in ${c.stateIds.map((s) => place(g, s)).join(", ")}` : " where it matters most"}` : "no routine campaigning";
      return {
        title: `Set standing orders: ${campaign}; question time ${a.orders.questions ? "on" : "off"}`,
        explanation: "Routine campaigning and question time that run every quarter without using action slots, until you change them. Free.",
        timing: "In force from next quarter.",
      };
    }
    case "reposition":
      return {
        title: `Move the party ${a.axis === "economic" ? (a.direction > 0 ? "right on the economy" : "left on the economy") : a.direction > 0 ? "in a conservative direction on social issues" : "in a progressive direction on social issues"}`,
        explanation: "Shifts the party's position to reach other voters. Some current supporters and factions object, and repeated shifts look like flip-flopping.",
        timing: "Voters catch up over several quarters.",
      };
    case "emphasise":
      return { title: `Make ${areaLabel(a.area)} the party's headline issue`, explanation: "Puts the issue at the top of the manifesto, appealing to voters who care about it.", timing: NOW };
    case "appointOfficial":
      return { title: `Appoint ${person(g, a.politicianId)} as ${POST_LABELS[a.post]}`, explanation: "Party officials affect fundraising, organisation and campaigns according to their skills.", timing: NOW };
    case "selectCandidates":
      return {
        title: `Choose ${where(g, a.jurisdictionId)} candidates: ${APPROACH_LABELS[a.approach]}`,
        explanation: "How the party picks candidates for the coming election. Each approach trades candidate quality against factional peace.",
        timing: NOW,
      };
    case "organize":
      return a.kind === "visit"
        ? { title: `Send the leader to ${place(g, a.stateId)}`, explanation: "A leader's visit lifts the branch and local support for a while.", timing: NOW }
        : {
          title: `Fund ${INITIATIVE_LABELS[a.kind]} in ${place(g, a.stateId)} (${money(a.amount)})`,
          explanation: "Builds the state branch: more members, more active members or better offices. Pays off over the following quarters.",
          timing: "Takes effect over several quarters.",
        };
    case "respondToCrisis": {
      const r = RESPONSES[a.response];
      return {
        title: `${r.title} for the ${crisisName(g, a.crisisId)}`,
        explanation: r.description,
        timing: findCrisis(g, a.crisisId) ? "Starts when the quarter is played; spending is reversed when the crisis ends." : NOW,
      };
    }
    case "crisisOpposition": {
      const verb = { criticise: "Criticise the government's handling of", alternative: "Propose an alternative response to", support: "Back the government's response to", challengeSpending: "Challenge inadequate spending on" }[a.move];
      return {
        title: `${verb} the ${crisisName(g, a.crisisId)}`,
        explanation: a.move === "support" ? "Shows responsibility in a crisis; voters may credit you, but it helps the government." : "Turns the crisis into pressure on the government; it lands harder when the crisis is badly handled.",
        timing: NOW,
      };
    }
    case "proposeProgramme":
      return {
        title: `Offer the states a federal ${departmentLabel(a.department)} programme (grant ${a.grant.toFixed(2)}% of state GDP a year)`,
        explanation: "A conditional federal grant: states that join get the money if they keep their own spending up. Each state government decides.",
        timing: "States answer next quarter.",
      };
    case "answerProgramme":
      return {
        title: `${a.accept ? "Join" : "Decline"} the ${programmeLabel(g, a.programmeId)} in ${place(g, a.stateId)}`,
        explanation: a.accept ? "The state gets the grant while it meets the programme's spending conditions." : "The state keeps full control of its budget and forgoes the grant.",
        timing: NOW,
      };
    case "challengeFederal":
      return {
        title: a.policyId ? `Refuse to implement the ${bill(g, a.policyId)} in ${place(g, a.stateId)}` : `Challenge the federal government over ${place(g, a.stateId)}'s funding`,
        explanation: "A state government takes on the federal government in public. Voters reward it if the grievance is credible.",
        timing: NOW,
      };
    case "proposeAgreement":
      return {
        title: a.kind === "membership" ? `Apply to join the ${organisationName(g, a.counterpartId)}`
          : `Propose a ${AGREEMENT_KIND_LABELS[a.kind]} to ${nation(g, a.counterpartId)}${a.kind === "trade" ? ` (${Math.round(a.depth * 100)}% tariff cut)` : ""}`,
        explanation: "The other side judges the deal; if it agrees, parliament must ratify it. A big move (two slots).",
        timing: "Answered and ratified next quarter.",
      };
    case "answerAgreement":
      return {
        title: `${a.accept ? "Accept" : "Decline"} the ${agreementLabel(g, a.agreementId)}`,
        explanation: a.accept ? "An accepted agreement goes to parliament for ratification." : "Declining leaves relations as they are, perhaps a little cooler.",
        timing: NOW,
      };
    case "withdrawAgreement":
      return { title: `Withdraw from the ${agreementLabel(g, a.agreementId)}`, explanation: "Ends the agreement and its benefits, and strains relations with the other side.", timing: NOW };
    case "sanctions":
      return {
        title: `${a.impose ? "Impose sanctions on" : "Lift sanctions on"} ${nation(g, a.countryId)}`,
        explanation: a.impose ? "Cuts trade and signals disapproval; it costs exporters and hurts relations." : "Restores trade and lets relations recover.",
        timing: NOW,
      };
    case "ambassador":
      return {
        title: a.recall ? `Recall the ambassador from ${nation(g, a.countryId)}` : `Send the ambassador back to ${nation(g, a.countryId)}`,
        explanation: a.recall ? "A sharp diplomatic protest; relations suffer." : "Restores normal diplomatic contact.",
        timing: NOW,
      };
    case "diplomaticTalks":
      return { title: `Open talks with ${nation(g, a.countryId)}`, explanation: "Builds trust and eases disputes over time, preparing the ground for agreements.", timing: NOW };
    case "humanitarianAid":
      return {
        title: `Pledge ${money(a.amount)} a year in humanitarian aid to ${nation(g, a.countryId)}`,
        explanation: "Government money that improves relations and standing abroad; it adds to federal spending.",
        timing: NOW,
      };
  }
}

function motionTitle(g: GameState, motionId: string): string {
  const m = g.motions[motionId];
  return m ? `the ${short(g, m.partyId)} ${READABLE.motion(m.kind)}${m.area ? ` on ${areaLabel(m.area)}` : ""}` : "the motion";
}

/** "federal health programme". */
export function programmeLabel(g: GameState, id: string): string {
  const p = g.programmes.find((x) => x.id === id);
  return p ? `federal ${departmentLabel(p.department)} programme` : programmeName(g, id);
}

/** Imperative title only. */
export const moveTitle = (g: GameState, a: Action): string => describeMove(g, a).title;
