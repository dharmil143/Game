/**
 * Installing and ending governments, and keeping the government history.
 *
 * A government is built from a signed coalition agreement: the head of
 * government is the head party's leader in that jurisdiction, and each
 * portfolio goes to the best available politician (competence + charisma) of
 * the party the agreement assigns it to.
 */
import { portfoliosFor } from "../../config/powers.js";
import { PARAMS } from "../../config/parameters.js";
import { must } from "../../core/math.js";
import type {
  AgreementTerms,
  CabinetPost,
  CoalitionAgreement,
  GameEvent,
  GameState,
  Government,
  GovernmentEndReason,
  GovernmentRecord,
  JurisdictionId,
  PartyId,
} from "../../model/types.js";
import { formationOf, governmentOf, legislatureOf, levelOf, seatsOf, setFormation, setGovernment } from "../../selectors.js";
import { agreementId, headIdFor, ministerPool } from "../coalition/agreement.js";

export const INITIAL_PARTNER_SATISFACTION = 65;
const FORMATION_RELATION_BONUS = 10;

export function signAgreement(game: GameState, terms: AgreementTerms, turn: number): CoalitionAgreement {
  const seats = legislatureOf(game, terms.jurisdictionId).seats;
  const signed: Record<PartyId, number> = {};
  for (const p of [...terms.governingPartyIds, ...terms.supportPartyIds]) signed[p] = seats[p] ?? 0;
  return { ...structuredClone(terms), id: agreementId(terms, turn), signedTurn: turn, seats: signed };
}

/** Assign politicians to every portfolio of an agreement. */
export function buildCabinet(game: GameState, agreement: AgreementTerms): CabinetPost[] {
  const j = agreement.jurisdictionId;
  const headId = headIdFor(game, agreement.headPartyId, j);
  if (!headId) throw new Error(`${agreement.headPartyId} has no leader in ${j}`);
  const pools = new Map<PartyId, string[]>(
    agreement.governingPartyIds.map((p) => [p, ministerPool(game, p, j).map((x) => x.id).filter((id) => id !== headId)]),
  );
  const cabinet: CabinetPost[] = [];
  for (const portfolio of portfoliosFor(levelOf(j))) {
    const partyId = agreement.portfolios[portfolio];
    if (!partyId) continue;
    const politicianId = portfolio === portfoliosFor(levelOf(j))[0] ? headId : pools.get(partyId)?.shift();
    if (politicianId) cabinet.push({ portfolio, politicianId, partyId });
  }
  return cabinet;
}

export function governmentKind(game: GameState, j: JurisdictionId, partyIds: readonly PartyId[], supportIds: readonly PartyId[]): Government["kind"] {
  return seatsOf(game, j, [...partyIds, ...supportIds]) >= legislatureOf(game, j).majority ? "majority" : "minority";
}

function orderedMembers(game: GameState, agreement: AgreementTerms): PartyId[] {
  const seats = legislatureOf(game, agreement.jurisdictionId).seats;
  const rest = agreement.governingPartyIds
    .filter((p) => p !== agreement.headPartyId)
    .sort((a, b) => (seats[b] ?? 0) - (seats[a] ?? 0) || (a < b ? -1 : 1));
  return [agreement.headPartyId, ...rest];
}

export function currentRecord(game: GameState, governmentId: string): GovernmentRecord | undefined {
  return game.governmentHistory.find((r) => r.governmentId === governmentId);
}

/**
 * Install a government from agreed terms. Replaces any caretaker, ends the
 * formation, records history and clears governing parties' shadow cabinets.
 */
export function installGovernment(game: GameState, terms: AgreementTerms, turn: number): { government: Government; event: GameEvent } {
  const j = terms.jurisdictionId;
  const agreement = signAgreement(game, terms, turn);
  const partyIds = orderedMembers(game, agreement);
  const satisfaction: Record<PartyId, number> = {};
  for (const p of [...partyIds.slice(1), ...agreement.supportPartyIds]) satisfaction[p] = INITIAL_PARTNER_SATISFACTION;

  const previous = governmentOf(game, j);
  if (previous) {
    const record = currentRecord(game, previous.id);
    if (record && record.endedTurn === null) {
      record.endedTurn = turn;
      record.endReason = "replaced";
    }
  }

  // Unique even if two governments are installed in one quarter (the history is keyed by id).
  const base = `gov-${j}-${turn}`;
  const taken = game.governmentHistory.filter((r) => r.governmentId === base || r.governmentId.startsWith(`${base}-`)).length;
  const government: Government = {
    id: taken === 0 ? base : `${base}-${taken + 1}`,
    jurisdictionId: j,
    headId: must(game.politicians, headIdFor(game, agreement.headPartyId, j) ?? "", "head of government").id,
    leadPartyId: agreement.headPartyId,
    partyIds,
    supportPartyIds: [...agreement.supportPartyIds],
    kind: governmentKind(game, j, partyIds, agreement.supportPartyIds),
    status: "active",
    cabinet: buildCabinet(game, agreement),
    formedTurn: turn,
    agreement,
    priority: agreement.priorities[0] ?? null,
    partnerSatisfaction: satisfaction,
    demands: [],
  };
  setGovernment(game, j, government);
  setFormation(game, j, null);
  game.governmentHistory.push({
    governmentId: government.id,
    jurisdictionId: j,
    leadPartyId: government.leadPartyId,
    partyIds: [...partyIds],
    supportPartyIds: [...government.supportPartyIds],
    headId: government.headId,
    agreementId: agreement.id,
    formedTurn: turn,
    endedTurn: null,
    endReason: null,
    changes: [],
  });

  const members = [...partyIds, ...government.supportPartyIds];
  for (const a of members) {
    const party = must(game.parties, a);
    delete party.shadowCabinets[j];
    for (const b of members) {
      if (a !== b) party.relations[b] = Math.min(100, (party.relations[b] ?? 0) + FORMATION_RELATION_BONUS);
    }
  }
  return {
    government,
    event: {
      kind: "governmentFormed",
      turn,
      jurisdictionId: j,
      leadPartyId: government.leadPartyId,
      partyIds: [...partyIds],
      supportPartyIds: [...government.supportPartyIds],
      governmentKind: government.kind,
    },
  };
}

/**
 * A government loses office: it becomes a caretaker until a new government is
 * formed, and government formation begins. Returns the events produced.
 */
export function endGovernment(game: GameState, j: JurisdictionId, reason: GovernmentEndReason, turn: number): GameEvent[] {
  const gov = governmentOf(game, j);
  const events: GameEvent[] = [];
  if (gov && gov.status === "active") {
    gov.status = "caretaker";
    const record = currentRecord(game, gov.id);
    if (record && record.endedTurn === null) {
      record.endedTurn = turn;
      record.endReason = reason;
    }
    events.push({ kind: "governmentFell", turn, jurisdictionId: j, governmentId: gov.id, reason });
  }
  if (!formationOf(game, j)) {
    setFormation(game, j, { startedTurn: turn, rounds: 0, pendingOffers: [], rebuffs: [] });
    events.push({ kind: "formationStarted", turn, jurisdictionId: j, reason });
  }
  return events;
}

/** Record a mid-term coalition change in the government's history. */
export function noteChange(game: GameState, gov: Government, turn: number, description: string): void {
  currentRecord(game, gov.id)?.changes.push({ turn, description });
}

export const STABILITY = PARAMS.stability;
