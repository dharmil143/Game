/**
 * The first quarter, step by step: a short walk through one turn for a game that has not yet played a quarter
 * (turn 0). Every line is drawn from the game itself (your role and seats, your action slots, how many moves your
 * advisers suggest, what you are scored on), so it reads as advice for this party rather than a manual. The Briefing
 * shows it until the first quarter is played.
 */
import { actionLimit, campaignOver, FEDERAL, legislatureOf, objectivesOf, PARAMS, partyStatus, statesOf, type GameState, type PartyId, type PartyStatus } from "../simulation/index.js";

const ROLE: Record<PartyStatus, string> = {
  governing: "you lead the government",
  coalitionPartner: "you sit in the government as a coalition partner",
  supportParty: "you keep the government in office from outside (confidence and supply)",
  officialOpposition: "you are the official opposition",
  opposition: "you are in opposition",
  unrepresented: "you have no seats",
};

export interface GuideStep {
  title: string;
  text: string;
  /** The screen the step points to (a `view` id), with the link's words; null when the step is on this page. */
  view: string | null;
  link: string | null;
}

export interface FirstQuarterGuide {
  title: string;
  lede: string;
  steps: GuideStep[];
}

/** "a, b and c". */
const list = (items: readonly string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** The guide for a new game, or null once a quarter has been played. `suggestions` is how many moves the advisers suggest. */
export function firstQuarterGuide(g: GameState, suggestions: number, partyId: PartyId = g.playerPartyId): FirstQuarterGuide | null {
  const party = g.parties[partyId];
  if (g.turn !== 0 || !party || campaignOver(g)) return null;
  const federal = legislatureOf(g, FEDERAL);
  const seats = federal.seats[partyId] ?? 0;
  const role = seats > 0 ? `In the federal parliament ${ROLE[partyStatus(g, partyId, FEDERAL)]}, with ${seats} of ${federal.totalSeats} seats.` : "You hold no federal seats yet.";
  const states = statesOf(g);
  const branches = states.filter((s) => party.branches[s.id]).length;
  const reach = branches === states.length ? "You stand in every state." : `You stand in ${branches} of ${states.length} states, where you have a branch.`;
  const goals = objectivesOf(g, party).slice(0, 3).map((o) => o.title.toLowerCase());
  const years = PARAMS.goals.campaignQuarters / 4;

  return {
    title: "Your first quarter",
    lede: "One turn is one quarter. You choose your moves, then every party moves at once and the engine works out what happens. Five steps for this one:",
    steps: [
      {
        title: "See where you stand",
        text: `${role} ${reach} The table on this page shows your role, seats and poll in every legislature. You govern only where you win, alone or in a coalition.`,
        view: null,
        link: null,
      },
      {
        title: "Deal with what is due",
        text: "“Needs your attention” lists the decisions with a deadline: coalition talks, crises, offers and candidate selection. Each line links to the screen where you answer it.",
        view: null,
        link: null,
      },
      {
        title: "Choose your moves",
        text: `Each quarter you have ${actionLimit(FEDERAL)} federal or party moves and ${actionLimit(states[0]?.id ?? FEDERAL)} in each state; whipping your members and answering offers are free. ` +
          (suggestions > 0
            ? `Your advisers suggest ${suggestions} ${suggestions === 1 ? "move" : "moves"}: queue them as a start, then adjust or drop any.`
            : "Your advisers have nothing to suggest yet; browse the moves open to you."),
        view: "actions",
        link: "Act",
      },
      {
        title: "End the quarter",
        text: "When the queue is ready, end the quarter from the Act screen. The engine checks every move as you queue it, so a move it would refuse says why before you commit. Afterwards, “Last quarter” shows what happened and why.",
        view: null,
        link: null,
      },
      {
        title: "Know what you play for",
        text: `Over ${years} years you are scored on objectives such as ${list(goals)}, and on the manifesto priorities you put into law.`,
        view: "legacy",
        link: "Objectives and legacy",
      },
    ],
  };
}
