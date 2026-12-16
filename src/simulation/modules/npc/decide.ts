/**
 * NPC decision-making. A party's choices depend only on the previous-quarter
 * snapshot, its own data and a random stream keyed by its id, so NPCs never
 * see each other's moves of the same quarter and order cannot matter.
 *
 * The same function can play for the human's party ("autopilot"), which is
 * also how tests check that the player's party is subject to the same rules.
 *
 * Government decisions (for each jurisdiction the party leads):
 *  - Priority: its first allowed manifesto priority; when approval is below 40
 *    it turns to whatever allowed area the public cares about most.
 *  - Budget: consolidate if the deficit is high, stimulate if unemployment is
 *    well above its natural rate and the party leans left fiscally, cut taxes
 *    if the party leans right and the deficit is small.
 * Party decisions:
 *  - Fundraise when cash is below a reserve.
 *  - Otherwise campaign in the contested state with the best value, weighing
 *    election proximity, population and how much is at stake.
 */
import type { ScenarioConfig } from "../../config/schema.js";
import { canActOn } from "../../config/powers.js";
import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import type { Rng } from "../../core/rng.js";
import {
  FEDERAL,
  POLICY_AREAS,
  type Action,
  type GameState,
  type JurisdictionId,
  type Party,
  type PolicyArea,
} from "../../model/types.js";
import {
  areaSalience,
  contestsState,
  governmentOf,
  jurisdictionIds,
  nationalDemographics,
  nationalGdp,
  nationalUnemployment,
  statesOf,
} from "../../selectors.js";

const CASH_RESERVE = 400_000;
const CAMPAIGN_SHARE = 0.3;
const LOW_APPROVAL = 40;

function level(j: JurisdictionId): "federal" | "state" {
  return j === FEDERAL ? "federal" : "state";
}

function choosePriority(game: GameState, party: Party, j: JurisdictionId, config: ScenarioConfig): PolicyArea | null {
  const lvl = level(j);
  const approval = j === FEDERAL ? game.federal.approval : must(game.states, j).approval;
  if (approval < LOW_APPROVAL) {
    const demo = j === FEDERAL ? nationalDemographics(game) : must(game.states, j).demographics;
    const allowed = POLICY_AREAS.filter((a) => canActOn(lvl, a));
    return [...allowed].sort((a, b) => areaSalience(demo, config.groups, b) - areaSalience(demo, config.groups, a))[0] ?? null;
  }
  return party.manifesto.priorities.find((a) => canActOn(lvl, a)) ?? null;
}

interface FiscalSituation {
  deficitRatio: number;
  unemploymentGap: number;
  deficitLimit: number;
}

function fiscalSituation(game: GameState, j: JurisdictionId): FiscalSituation {
  if (j === FEDERAL) {
    return {
      deficitRatio: (game.federal.budget.lastDeficit * 4) / nationalGdp(game),
      unemploymentGap: nationalUnemployment(game) - PARAMS.economy.nairu,
      deficitLimit: 0.04,
    };
  }
  const s = must(game.states, j);
  return {
    deficitRatio: (s.budget.lastDeficit * 4) / s.economy.gdp,
    unemploymentGap: s.economy.unemployment - s.economy.naturalUnemployment,
    deficitLimit: 0.02,
  };
}

function chooseBudget(game: GameState, party: Party, j: JurisdictionId): Action | null {
  const f = fiscalSituation(game, j);
  const stance = party.manifesto.fiscalStance;
  const make = (spendingChange: number, taxChange: number): Action => ({
    type: "adjustBudget", partyId: party.id, jurisdictionId: j, spendingChange, taxChange,
  });
  if (f.deficitRatio > f.deficitLimit) return stance >= 0 ? make(-0.3, 0) : make(-0.15, 0.15);
  if (f.unemploymentGap > 1 && stance < 0.3) return make(0.25, 0);
  if (stance > 0.3 && f.deficitRatio < f.deficitLimit / 2) return make(0, -0.2);
  return null;
}

function governmentActions(game: GameState, party: Party, config: ScenarioConfig): Action[] {
  const actions: Action[] = [];
  const led = jurisdictionIds(game).filter((j) => governmentOf(game, j)?.leadPartyId === party.id);
  for (const j of led) {
    const gov = governmentOf(game, j);
    const priority = choosePriority(game, party, j, config);
    if (priority && gov?.priority !== priority) {
      actions.push({ type: "setPriority", partyId: party.id, jurisdictionId: j, area: priority });
    }
    const budget = chooseBudget(game, party, j);
    if (budget) actions.push(budget);
  }
  return actions;
}

/** Value of campaigning in a state: nearer elections, bigger states and closer races score higher. */
function campaignValue(game: GameState, party: Party, stateId: string, rng: Rng): number {
  const s = must(game.states, stateId);
  const stateUrgency = 1 / (1 + Math.max(0, s.nextElectionTurn - game.turn));
  const federalUrgency = party.contestsFederalElections ? 1 / (1 + Math.max(0, game.federal.nextElectionTurn - game.turn)) : 0;
  const share = s.support[party.id] ?? 0;
  const stake = 0.5 + Math.min(share, 0.35);
  return (stateUrgency + federalUrgency) * Math.sqrt(s.economy.population) * stake * (0.9 + 0.2 * rng.next());
}

function partyActions(game: GameState, party: Party, rng: Rng): Action[] {
  if (party.cash < CASH_RESERVE * 2) return [{ type: "fundraise", partyId: party.id }];
  const contested = statesOf(game).filter((s) => contestsState(party, s.id));
  const target = contested
    .map((s) => ({ id: s.id, value: campaignValue(game, party, s.id, rng) }))
    .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1))[0];
  if (!target) return [];
  const amount = Math.floor(Math.min(party.cash * CAMPAIGN_SHARE, party.cash - CASH_RESERVE));
  return amount > 0 ? [{ type: "campaign", partyId: party.id, stateId: target.id, amount }] : [];
}

export function decideForParty(game: GameState, partyId: string, config: ScenarioConfig, rng: Rng): Action[] {
  const party = must(game.parties, partyId, "party");
  // Party work always keeps one slot; government business fills the rest.
  const own = partyActions(game, party, rng).slice(0, 1);
  const governing = governmentActions(game, party, config).slice(0, PARAMS.actions.maxActionsPerParty - own.length);
  return [...governing, ...own];
}
