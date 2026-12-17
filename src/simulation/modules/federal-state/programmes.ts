/**
 * Federal joint programmes: conditional grants for shared services.
 *
 * Quarter t     the federal government proposes a programme for one shared
 *               service department, with a grant g (fraction of a member
 *               state's GDP a year). Every state is invited.
 * Quarter t + 1 each state government answers (no answer is a refusal). A state
 *               that joins raises its own spending on the department by
 *               100g + match pp of state GDP (match = matchRatio × 100g), once,
 *               through applyBudgetChanges; that level is its condition.
 * Each quarter  a member receives g × state GDP a year while its own spending
 *               on the department stays at the agreed level. If the state cuts
 *               it, the grant is suspended until the spending is restored: a
 *               state cannot spend federal money without meeting the terms.
 * endTurn       the programme ends; each member's increase is reversed once,
 *               as far as it remains: a state that has since cut below its
 *               condition R loses only min(c, max(0, spending − (R − c))), so
 *               it never ends below its pre-programme level on this account.
 *
 * Accounting: the grant is a federal transfer and state income, counted once
 * each (grants.ts). Only the state's spending is a purchase, so no output is
 * created by the transfer itself. Net cost to a member state: the match.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must } from "../../core/math.js";
import {
  FEDERAL,
  type DepartmentId,
  type FederalProgramme,
  type GameState,
  type PartyId,
  type PolicyArea,
  type StateId,
} from "../../model/types.js";
import { areaSalience, governmentOf, statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { ideologyDistance } from "../../core/ideology.js";
import { applyBudgetChanges, budgetOf, totalSpendingRatio } from "../economy/fiscal.js";
import { deficitRatio } from "../parliament/opposition.js";

const S = PARAMS.states;

/** Departments a programme can fund (both levels fund them), and the policy area voters judge them under. */
export const PROGRAMME_AREAS: Readonly<Partial<Record<DepartmentId, PolicyArea>>> = {
  health: "healthcare",
  education: "education",
  housing: "housing",
  environment: "environment",
  infrastructure: "regionalInfrastructure",
};

export function findProgramme(game: GameState, id: string): FederalProgramme | undefined {
  return game.programmes.find((p) => p.id === id);
}

export function isRunningProgramme(p: FederalProgramme): boolean {
  return p.endedTurn === null;
}

/** Extra state spending a member commits, pp of state GDP. */
export function commitment(p: FederalProgramme): number {
  return p.grant * 100 + p.match;
}

export function proposeProblem(game: GameState, partyId: PartyId, department: DepartmentId, grantPp: number): string | null {
  const gov = governmentOf(game, FEDERAL);
  if (gov?.leadPartyId !== partyId || gov.status !== "active") return "only the party leading an active federal government can offer a programme";
  if (!PROGRAMME_AREAS[department]) return `${department} is not a shared service`;
  if (grantPp < S.minGrant || grantPp > S.maxGrant) return `the grant must be between ${S.minGrant} and ${S.maxGrant} pp of state GDP`;
  if (game.programmes.some((p) => isRunningProgramme(p) && p.department === department)) return `a ${department} programme is already running`;
  if (deficitRatio(game, FEDERAL) > PARAMS.crises.federalBorrowingLimit) return "no room to borrow: the federal deficit is too high";
  return null;
}

export function answerProblem(game: GameState, partyId: PartyId, programmeId: string, stateId: StateId, accept: boolean): string | null {
  const p = findProgramme(game, programmeId);
  if (!p || !isRunningProgramme(p)) return `no running programme ${programmeId}`;
  const part = p.participants.find((x) => x.stateId === stateId);
  if (!part || part.status !== "invited" || p.proposedTurn !== game.turn) return `${stateId} has no open invitation to this programme`;
  const gov = governmentOf(game, stateId);
  if (gov?.leadPartyId !== partyId || gov.status !== "active") return `only the party leading the ${stateId} government can answer`;
  if (!accept) return null;
  if (deficitRatio(game, stateId) > PARAMS.crises.stateBorrowingLimit) return "no room to borrow for the state's share";
  if (totalSpendingRatio(budgetOf(game, stateId)) + commitment(p) / 100 > PARAMS.actions.maxRatio) return "spending would exceed its legal maximum";
  return null;
}

/**
 * How much a state government wants to join (> 0: yes). Used by NPCs and shown
 * to the player: what its voters think of the service, its relations with
 * the federation, the cost of the match, and how far apart the two parties are.
 */
export function programmeStance(game: GameState, config: ScenarioConfig, p: FederalProgramme, stateId: StateId, partyId: PartyId): number {
  const state = must(game.states, stateId);
  const party = must(game.parties, partyId);
  const federalLead = governmentOf(game, FEDERAL)?.leadPartyId ?? p.partyId;
  const area = PROGRAMME_AREAS[p.department];
  const salience = area ? areaSalience(state.demographics, config.groups, area) : 0;
  return 0.3 + 3 * salience + state.federalRelations / 200 -
    0.5 * Math.max(0, party.manifesto.fiscalStance) * p.match -
    (deficitRatio(game, stateId) > 0.02 ? 0.5 : 0) -
    0.3 * ideologyDistance(party.ideology, must(game.parties, federalLead).ideology) +
    (federalLead === partyId ? 0.3 : 0);
}

/** Annual programme grants to each state this quarter, $. */
export function programmeGrants(game: GameState, turn = game.turn): Record<StateId, number> {
  const out: Record<StateId, number> = {};
  for (const p of game.programmes) {
    if (!isRunningProgramme(p) || turn > p.endTurn) continue;
    for (const x of p.participants) {
      if (x.status !== "member" || x.joinedTurn === null || turn < x.joinedTurn) continue;
      out[x.stateId] = (out[x.stateId] ?? 0) + p.grant * must(game.states, x.stateId).economy.gdp;
    }
  }
  return out;
}

const complies = (game: GameState, p: FederalProgramme, stateId: StateId, required: number) =>
  (budgetOf(game, stateId).spending[p.department] ?? 0) >= required - 1e-9;

/** Intergovernmental phase, part 1: answers, lapsed invitations, new offers, conditions and expiry. */
/** The programme a `proposeProgramme` creates in `turn`, every state invited (states then judge it with programmeStance). */
export function draftProgramme(game: GameState, partyId: PartyId, department: DepartmentId, grantPp: number, turn: number): FederalProgramme {
  return {
    id: `programme-${department}-${turn}`, partyId, department, grant: grantPp / 100, match: S.matchRatio * grantPp,
    proposedTurn: turn, endTurn: turn + S.programmeQuarters, endedTurn: null,
    participants: statesOf(game).map((s) => ({ stateId: s.id, status: "invited", joinedTurn: null, requiredSpending: 0 })),
  };
}

export function processProgrammes(ctx: TurnContext): void {
  const { next, turn } = ctx;
  for (const a of ctx.accepted) {
    if (a.type !== "answerProgramme") continue;
    const p = findProgramme(next, a.programmeId);
    const part = p?.participants.find((x) => x.stateId === a.stateId);
    if (!p || !part || part.status !== "invited") continue;
    if (a.accept) {
      applyBudgetChanges(budgetOf(next, a.stateId), { [p.department]: commitment(p) }, {});
      part.status = "member";
      part.joinedTurn = turn;
      part.requiredSpending = budgetOf(next, a.stateId).spending[p.department] ?? 0;
      const state = must(next.states, a.stateId);
      state.federalRelations = clamp(state.federalRelations + S.programmeJoined, -100, 100);
    } else part.status = "declined";
    ctx.events.push({ kind: "programmeAnswer", turn, programmeId: p.id, stateId: a.stateId, accepted: a.accept });
  }
  for (const p of next.programmes) {
    if (p.proposedTurn !== turn - 1) continue;
    for (const part of p.participants) {
      if (part.status !== "invited") continue;
      part.status = "declined";
      ctx.events.push({ kind: "programmeAnswer", turn, programmeId: p.id, stateId: part.stateId, accepted: false });
    }
  }
  for (const a of ctx.accepted) {
    if (a.type !== "proposeProgramme" || proposeProblem(next, a.partyId, a.department, a.grant)) continue;
    const p = draftProgramme(next, a.partyId, a.department, a.grant, turn);
    next.programmes.push(p);
    ctx.events.push({ kind: "programmeProposed", turn, programmeId: p.id, partyId: a.partyId });
  }
  for (const p of next.programmes) {
    if (!isRunningProgramme(p)) continue;
    if (turn > p.endTurn) {
      for (const part of p.participants) {
        if (part.status !== "member" && part.status !== "suspended") continue;
        const budget = budgetOf(next, part.stateId);
        const c = commitment(p) / 100;
        const remaining = Math.min(c, Math.max(0, (budget.spending[p.department] ?? 0) - (part.requiredSpending - c)));
        applyBudgetChanges(budget, { [p.department]: -remaining * 100 }, {});
      }
      p.endedTurn = turn;
      ctx.events.push({ kind: "programmeEnded", turn, programmeId: p.id });
      continue;
    }
    for (const part of p.participants) {
      if (part.status !== "member" && part.status !== "suspended") continue;
      const ok = complies(next, p, part.stateId, part.requiredSpending);
      if (ok === (part.status === "member")) continue;
      part.status = ok ? "member" : "suspended";
      if (!ok) {
        const state = must(next.states, part.stateId);
        state.federalRelations = clamp(state.federalRelations + S.programmeSuspended, -100, 100);
      }
      ctx.events.push({ kind: "programmeCompliance", turn, programmeId: p.id, stateId: part.stateId, complying: ok });
    }
  }
}
