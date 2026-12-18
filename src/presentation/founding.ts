/**
 * Founding a party: what the new party would start with and whom it would compete with. The preview founds the
 * party in a world built for the purpose (the opening is the same for every seed), so every figure is the engine's:
 * money, members and vote from the founding strategy, the voter groups its platform reaches (groupAppeal), and the
 * established parties closest to it.
 */
import {
  FOUNDING_STRATEGIES,
  NewPartySchema,
  POLICY_AREAS,
  getScenario,
  groupAppeal,
  ideologyDistance,
  initializeWorld,
  partiesOf,
  type FoundingStrategy,
  type NewPartyInput,
} from "../simulation/index.js";
import { money } from "./format.js";
import { areaLabel, capital } from "./labels.js";

export const STRATEGY_LABELS: Record<FoundingStrategy, { name: string; text: string }> = {
  balanced: { name: "Balanced", text: "A modest start in members, money and recognition." },
  grassroots: { name: "Grassroots", text: "Many members and volunteers, little money. Branches organise faster; there is less to spend on campaigns." },
  professional: { name: "Professional", text: "Donors and staff: more money, fewer members. Strong on campaigns, thin on the ground." },
  publicity: { name: "Publicity launch", text: "A loud launch that buys name recognition, at the cost of thinner foundations and some doubt about the party's seriousness." },
};

export interface FoundingPreview {
  ok: boolean;
  /** Why the founding is not valid yet (field problems), in words. */
  problems: string[];
  start: { members: number; cash: string; support: number; credibility: number; states: string[] } | null;
  /** Voter groups ranked by how many would choose the party on policy alone where it stands. */
  groups: Array<{ name: string; appeal: number }>;
  /** Established parties nearest the new party's position. */
  rivals: Array<{ name: string; distance: string }>;
  /** What being new means, in plain sentences. */
  consequences: string[];
}

export const FOUNDING_AREAS = POLICY_AREAS.map((a) => ({ id: a, label: capital(areaLabel(a)) }));
export const FOUNDING_STRATEGY_IDS = FOUNDING_STRATEGIES;

const FIELD_WORDS: Record<string, string> = {
  id: "Short name", name: "Party name (3 to 60 characters)", shortName: "Short name (2 to 8 characters)", homeStateId: "Home state",
  priorities: "Priorities (choose 1 to 5)", leaderName: "Leader's name (3 to 40 characters)", ideology: "Position", fiscalStance: "Fiscal stance",
};

export function foundingPreview(raw: unknown): FoundingPreview {
  const parsed = NewPartySchema.safeParse(raw);
  if (!parsed.success) {
    const problems = [...new Set(parsed.error.issues.map((i) => (i.path.length ? FIELD_WORDS[String(i.path[0])] ?? String(i.path[0]) : i.message)))];
    return { ok: false, problems, start: null, groups: [], rivals: [], consequences: [] };
  }
  const input: NewPartyInput = parsed.data;
  let world;
  try {
    world = initializeWorld({ seed: "veridia", player: { kind: "new", party: input } });
  } catch (e) {
    return { ok: false, problems: [e instanceof Error ? e.message : String(e)], start: null, groups: [], rivals: [], consequences: [] };
  }
  const party = world.parties[input.id]!;
  const groups = getScenario(world.scenarioId).groups;
  const appeal = groupAppeal(world, groups, party.id);
  const states = Object.keys(party.branches).map((s) => world.states[s]!.name);
  const support = Object.keys(party.branches).reduce((m, s) => Math.max(m, world.states[s]!.support[party.id] ?? 0), 0);
  const rivals = partiesOf(world).filter((p) => p.id !== party.id)
    .map((p) => ({ p, d: ideologyDistance(p.ideology, party.ideology) }))
    .sort((a, b) => a.d - b.d).slice(0, 3)
    .map(({ p, d }) => ({ name: `${p.name} (${p.shortName})`, distance: d < 0.2 ? "very close" : d < 0.4 ? "close" : "some distance away" }));
  return {
    ok: true,
    problems: [],
    start: { members: Object.values(party.branches).reduce((s, b) => s + b.members, 0), cash: money(party.cash), support, credibility: party.credibility, states },
    groups: groups.map((g) => ({ name: g.name, appeal: appeal[g.id] ?? 0 })).sort((a, b) => b.appeal - a.appeal),
    rivals,
    consequences: [
      "No seats anywhere: the party has to win them at the next elections, and needs to clear the threshold to win any.",
      input.scope === "regional"
        ? `It stands in ${states.join(", ")} state elections and in federal elections. It can open branches in more states later, and turn national once it has the reach.`
        : "It stands everywhere, but its money and members are spread thin across every state.",
      "Established parties have money, members and recognition built over decades; expect to grow slowly.",
      ...(rivals[0] && rivals[0].distance === "very close" ? [`${rivals[0].name} sits almost where you do: you will be fighting it for the same voters.`] : []),
    ],
  };
}
