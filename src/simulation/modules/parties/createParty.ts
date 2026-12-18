/**
 * Party construction. Scenario parties and player-created parties go through
 * the same `buildParty`, so a party founded by the player is an ordinary party.
 */
import { defaultStandingOrders } from "./standing.js";
import { z } from "zod";
import { IdeologySchema, PolicyAreaSchema, type PartyConfig } from "../../config/schema.js";
import { must, normalize, sortedKeys } from "../../core/math.js";
import type { GameState, Party, PartyId, Politician, StateId } from "../../model/types.js";
import { foundingState, statesOf } from "../../selectors.js";
import { generatePartyPoliticians } from "../politicians/generate.js";
import { getScenario } from "../../config/index.js";
import { initialBranches } from "./branches.js";
import { anchorsWithNewParty } from "../opinion/appeal.js";
import { INTERESTS } from "../../config/interests.js";
import { interestAffinity } from "../interests/stakes.js";
import { FOUNDING_STRATEGIES, PARAMS, type FoundingStrategy } from "../../config/parameters.js";

type PartyDefinition = Omit<Party, "leaderId" | "deputyLeaderId" | "stateLeaderIds" | "relations">;

export function buildParty(
  seed: string,
  def: PartyDefinition,
  stateIds: readonly StateId[],
): { party: Party; politicians: Politician[] } {
  const generated = generatePartyPoliticians(seed, def, stateIds);
  const party: Party = {
    ...def,
    leaderId: generated.leaderId,
    deputyLeaderId: generated.deputyLeaderId,
    stateLeaderIds: generated.stateLeaderIds,
    relations: {},
  };
  return { party, politicians: generated.politicians };
}

export function definitionFromConfig(c: PartyConfig): PartyDefinition {
  return {
    id: c.id,
    name: c.name,
    shortName: c.shortName,
    scope: c.scope,
    homeStateId: c.homeStateId,
    contestsFederalElections: c.contestsFederalElections,
    ideology: { ...c.ideology },
    perceived: { ...c.ideology },
    manifesto: { priorities: [...c.manifesto.priorities], fiscalStance: c.manifesto.fiscalStance },
    factions: c.factions.map((f) => ({ ...f, ideology: { ...f.ideology }, priorities: [...f.priorities], satisfaction: 60, unrest: 0 })),
    cash: c.cash,
    credibility: STARTING_CREDIBILITY,
    discipline: c.discipline,
    shadowCabinets: {},
    branches: {},
    ...NEW_ORGANISATION(),
  };
}

export const STARTING_CREDIBILITY = 55;

/** Party-organisation fields every party starts with; officials are appointed once the world exists. */
const NEW_ORGANISATION = () => ({ officials: {}, whipRegime: "normal" as const, contest: null, slates: {}, initiatives: [], standingOrders: defaultStandingOrders() });

// --- Player-founded parties ---------------------------------------------------

export const NewPartySchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,15}$/),
    name: z.string().min(3).max(60),
    shortName: z.string().min(2).max(8),
    scope: z.enum(["national", "regional"]),
    homeStateId: z.string().nullable(),
    ideology: IdeologySchema,
    priorities: z.array(PolicyAreaSchema).min(1).max(5),
    fiscalStance: z.number().min(-1).max(1),
    /** The founding leader's name (otherwise a generated one). */
    leaderName: z.string().trim().min(3).max(40).optional(),
    /** How the founders build the party (PARAMS.founding): members, money or name recognition. */
    strategy: z.enum(FOUNDING_STRATEGIES).optional(),
  })
  .refine((p) => (p.scope === "regional") === (p.homeStateId !== null), {
    message: "a regional party needs a home state; a national party must not have one",
  });
export type NewPartyInput = z.infer<typeof NewPartySchema>;

/** Starting position of a newly founded party (a "balanced" founding; other strategies scale it, PARAMS.founding). */
export const NEW_PARTY = { members: 2_500, cash: 750_000, initialSupport: 0.02 } as const;

/** What a founding strategy gives the new party. */
export function foundingStart(strategy: FoundingStrategy = "balanced"): { members: number; cash: number; initialSupport: number; credibility: number } {
  const f = PARAMS.founding[strategy];
  return {
    members: Math.round(NEW_PARTY.members * f.members),
    cash: Math.round(NEW_PARTY.cash * f.cash),
    initialSupport: NEW_PARTY.initialSupport * f.support,
    credibility: f.credibility,
  };
}

/**
 * Found a new party in an existing world. It starts without seats, with a small
 * share of vote intention taken proportionally from every other party.
 * Mutates `game`.
 */
export function foundParty(game: GameState, input: NewPartyInput): Party {
  const def = NewPartySchema.parse(input);
  const start = foundingStart(def.strategy);
  if (game.parties[def.id]) throw new Error(`Party id already in use: ${def.id}`);
  if (def.homeStateId !== null && !game.states[def.homeStateId]) throw new Error(`Unknown state: ${def.homeStateId}`);

  const { party, politicians } = buildParty(
    game.seed,
    {
      id: def.id,
      name: def.name,
      shortName: def.shortName,
      scope: def.scope,
      homeStateId: def.homeStateId,
      contestsFederalElections: true,
      ideology: def.ideology,
      perceived: { ...def.ideology },
      manifesto: { priorities: def.priorities, fiscalStance: def.fiscalStance },
      factions: [{
        id: `${def.id}-founders`, name: "Founders", type: def.scope === "regional" ? "regionalist" : "moderate",
        ideology: def.ideology, priorities: def.priorities.slice(0, 3), strength: 1, satisfaction: 70, unrest: 0,
      }],
      cash: start.cash,
      credibility: start.credibility,
      discipline: 0.85,
      shadowCabinets: {},
      branches: {},
      ...NEW_ORGANISATION(),
    },
    sortedKeys(game.states),
  );

  for (const other of Object.values(game.parties)) {
    party.relations[other.id] = 0;
    other.relations[party.id] = 0;
  }
  game.parties[party.id] = party;
  for (const p of politicians) game.politicians[p.id] = p.id === party.leaderId && def.leaderName ? { ...p, name: def.leaderName } : p;

  for (const state of statesOf(game)) {
    state.assembly.seats[party.id] = 0;
    if (!foundingState(party, state.id)) continue;
    state.support = withNewParty(state.support, party.id, start.initialSupport);
    state.baselineSupport = withNewParty(state.baselineSupport, party.id, start.initialSupport);
    state.structuralSupport = withNewParty(state.structuralSupport, party.id, start.initialSupport);
    state.policyAnchor = withNewParty(state.policyAnchor, party.id, start.initialSupport);
    state.federalLean = Object.fromEntries(sortedKeys({ ...state.federalLean, [party.id]: 0 }).map((p) => [p, state.federalLean[p] ?? 0]));
  }
  game.federal.parliament.seats[party.id] = 0;
  // Organised interests judge a new party by its ideology alone.
  for (const def of INTERESTS) {
    const record = game.interests[def.id];
    if (record) record.standing[party.id] = interestAffinity(def, party.ideology);
  }
  party.branches = initialBranches(game, getScenario(game.scenarioId), party, start.members);
  // The newcomer starts from its own position; the others keep the appeal shift they had built up.
  for (const state of statesOf(game)) {
    if (foundingState(party, state.id)) state.policyAnchor = anchorsWithNewParty(game, getScenario(game.scenarioId).groups, state.id, party.id);
  }
  return party;
}

function withNewParty(shares: Readonly<Record<PartyId, number>>, id: PartyId, share: number): Record<PartyId, number> {
  const out: Record<PartyId, number> = {};
  for (const p of sortedKeys(shares)) out[p] = must(shares, p) * (1 - share);
  out[id] = share;
  return normalize(out);
}
