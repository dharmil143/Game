/**
 * A short guide to governing, for the start screen: what keeps a government in office and what brings it down.
 * Plain words only, no figures from a game: each line restates a rule the engine applies (see docs/ARCHITECTURE.md,
 * "Stability", "Legislation", "Confidence", "Public finances", "Bond markets", "Events, crises and news").
 */

export interface GuideSection {
  title: string;
  /** One sentence on why this matters. */
  intro: string;
  good: string[];
  bad: string[];
}

export const GOVERNING_GUIDE_INTRO =
  "You lead a party, not the country. To govern you need a majority behind you, or at least enough parties willing to abstain, and you have to keep them there. The screens named below are in the game's menu.";

export const GOVERNING_GUIDE: GuideSection[] = [
  {
    title: "Forming a government",
    intro: "After an election, any party may propose a government. The largest party is asked first, but it isn't guaranteed the job.",
    good: [
      "Pick partners close to you in outlook. Parties judge the whole government, not just its leader.",
      "A minority government is normal. It takes office if more MPs vote yes than no, so a party that agrees to abstain is enough.",
      "Win over a support party with a policy concession instead of handing it ministries.",
      "Use the Coalition screen to see each party's mood and the predicted investiture vote before you make an offer.",
    ],
    bad: [
      "Asking a party much larger than yours to serve under you, as a partner or a supporter. It resents playing second fiddle.",
      "Letting three rounds of talks fail. A snap election follows.",
    ],
  },
  {
    title: "Keeping partners happy",
    intro: "Each partner and support party's mood moves every quarter. Unhappy partners renegotiate, then walk out, then vote against you.",
    good: [
      "Pass bills in the areas your partners care about.",
      "Answer their demands. A demand met lifts their mood; one refused or ignored lowers it.",
      "Keep approval up. Partners fear sharing the blame for an unpopular government.",
    ],
    bad: [
      "Enacting bills your partners voted against.",
      "Ignoring a partner whose mood is sinking. Once it walks out, it won't come back for a long time.",
    ],
  },
  {
    title: "Getting laws passed",
    intro: "Parliament takes time. A bill introduced this quarter is voted on next quarter, and its effects arrive several quarters later.",
    good: [
      "Check the predicted vote on the Bills screen before introducing a bill. Parties vote on policy, their own voters and their relations with you.",
      "Popular bills pay off: parties that oppose them lose support.",
      "Pace your reforms. Too many at once stretch the civil service and each delivers less.",
    ],
    bad: [
      "Bills your own factions dislike. Rebellions cost your party credibility.",
      "Expecting results right away. Reforms phase in over time, so start early in a term.",
    ],
  },
  {
    title: "The budget and confidence",
    intro: "A government falls if it loses the yearly budget vote, a confidence vote it called, or a no-confidence motion backed by an absolute majority.",
    good: [
      "Keep the yearly budget package close to what parliament can accept. A neutral budget offends no one.",
      "Watch the Chamber screen for motions due next quarter.",
    ],
    bad: [
      "A budget your partners or support parties reject. Losing it means losing office.",
      "Low approval. The opposition moves no confidence when it smells blood.",
    ],
  },
  {
    title: "Money and the economy",
    intro: "Voters judge what they feel: jobs, prices, taxes, and the state of hospitals, schools and roads.",
    good: [
      "Fund services steadily. Better services please voters for a while, then they come to expect them.",
      "Bringing the deficit down earns the bond markets' trust before the debt actually falls.",
      "Use in-year spending and tax changes sparingly. Set the direction in the yearly budget.",
    ],
    bad: [
      "Large deficits and rising debt. Markets get nervous, interest rates climb, and a debt crisis can follow.",
      "Tax rises that hit households, inflation above tolerance and job losses. These cost approval quickly.",
      "Cutting the administration too hard. It saves money but slows every reform.",
    ],
  },
  {
    title: "Crises",
    intro: "Crises grow out of real conditions such as unemployment, debt, disasters and scandals. They aren't random bad luck.",
    good: [
      "Respond early and to scale. Voters in the affected states judge how you handle it.",
      "Help states that ask for it. The federal government is blamed for ignoring a request.",
    ],
    bad: [
      "Letting a crisis escalate. It damages the economy and services, and it strains your coalition.",
      "Ignoring the conditions behind crises. Fix the cause and fewer crises come.",
    ],
  },
  {
    title: "Your own party",
    intro: "Your party can turn on you too. Factions have moods of their own.",
    good: [
      "Keep factions on side: adopt their priorities, consult them, and save the strict whip for votes that matter. A faction left unhappy for long enough can walk out and found a new party.",
      "Office helps. Factions are happier when the party governs and gains ground, and less happy in a coalition far from their views.",
      "Replace weak ministers. A scandal or a poor performer drags the whole government down.",
    ],
    bad: [
      "Governing far from what your own voters want. They hold it against you at the next election.",
    ],
  },
];
