/**
 * The structure a save must have before anything reads it: the collections and fields the invariants, selectors
 * and phases rely on, with their types. Objects are loose (other fields are allowed and kept), so this is a guard
 * against damaged or foreign files, not a second copy of the model: `checkInvariants` then checks consistency.
 */
import { z } from "zod";
import { SCHEMA_VERSION } from "../model/types.js";

const num = z.number().refine(Number.isFinite, "must be a finite number");
const int = z.number().int().min(0);
const id = z.string().min(1);
const shares = z.record(z.string(), num);
const ideology = z.looseObject({ economic: num, social: num });

const legislature = z.looseObject({ jurisdictionId: id, totalSeats: int, majority: int, seats: z.record(z.string(), int) });
const government = z.looseObject({ id, leadPartyId: id, partyIds: z.array(id).min(1), supportPartyIds: z.array(id), status: z.enum(["active", "caretaker"]), demands: z.array(z.looseObject({ id, partyId: id, madeTurn: int, expiresTurn: int })) });
const budget = z.looseObject({ spending: shares, taxRates: shares, debt: num, accounts: z.looseObject({}) });

const party = z.looseObject({
  id, name: z.string(), shortName: z.string(), scope: z.enum(["national", "regional"]), homeStateId: id.nullable(),
  contestsFederalElections: z.boolean(), ideology, perceived: ideology,
  manifesto: z.looseObject({ priorities: z.array(z.string()) }), factions: z.array(z.looseObject({ id, satisfaction: num, unrest: int })),
  leaderId: id, deputyLeaderId: id, cash: num, relations: shares, credibility: num, discipline: num,
  branches: z.record(z.string(), z.looseObject({ cash: num, members: num, organization: num })),
  shadowCabinets: z.record(z.string(), z.record(z.string(), z.string())), officials: z.record(z.string(), z.string()),
  slates: z.record(z.string(), z.looseObject({})), initiatives: z.array(z.looseObject({})),
  standingOrders: z.looseObject({
    campaign: z.looseObject({ share: num, reserve: num, stateIds: z.array(id).nullable(), branches: z.boolean() }).nullable(),
    questions: z.boolean(),
  }),
});

const state = z.looseObject({
  id, name: z.string(), demographics: shares, economy: z.looseObject({ population: num, gdp: num }), budget,
  services: z.record(z.string(), z.looseObject({ quality: num })), approval: num, assembly: legislature,
  government: government.nullable(), nextElectionTurn: int,
  support: shares, baselineSupport: shares, structuralSupport: shares, policyAnchor: shares, federalLean: shares, federalRelations: num,
});

const record = z.looseObject({
  turn: int, date: z.string(),
  actions: z.array(z.looseObject({ status: z.enum(["applied", "rejected"]), action: z.looseObject({ type: id, partyId: id }) })),
  events: z.array(z.looseObject({ kind: id })),
  indicators: z.looseObject({ gdp: num, nationalSupport: shares }),
});

export const GameShape = z.looseObject({
  schemaVersion: z.literal(SCHEMA_VERSION),
  scenarioId: id,
  seed: z.string(),
  turn: int,
  startYear: int,
  playerPartyId: id,
  parties: z.record(z.string(), party),
  politicians: z.record(z.string(), z.looseObject({ id, name: z.string(), partyId: id })),
  economy: z.looseObject({}),
  federal: z.looseObject({ parliament: legislature, government: government.nullable(), approval: num, nextElectionTurn: int, budget }),
  states: z.record(z.string(), state),
  elections: z.array(z.looseObject({ id, turn: int, jurisdictionId: id, votes: shares, seats: z.record(z.string(), int) })),
  bills: z.record(z.string(), z.looseObject({ id, jurisdictionId: id, status: id })),
  motions: z.record(z.string(), z.looseObject({ id, jurisdictionId: id })),
  policies: z.array(z.looseObject({ billId: id, jurisdictionId: id })),
  governmentHistory: z.array(z.looseObject({ governmentId: id, jurisdictionId: id, leadPartyId: id, partyIds: z.array(id), supportPartyIds: z.array(id), formedTurn: int })),
  crises: z.array(z.looseObject({ id, definitionId: id, jurisdictionId: id, stateIds: z.array(id), status: id, severity: num })),
  programmes: z.array(z.looseObject({ id })),
  world: z.looseObject({ countries: z.record(z.string(), z.looseObject({})), agreements: z.array(z.looseObject({ id })) }),
  interests: z.record(z.string(), z.looseObject({ standing: shares })),
  formerParties: z.record(z.string(), z.looseObject({ id, name: z.string(), shortName: z.string(), endedTurn: int, mergedInto: id })),
  mergerOffers: z.array(z.looseObject({ id, fromId: id, toId: id, turn: int, expiresTurn: int, agreedTurn: int.nullable() })),
  history: z.array(record).min(1),
});
