/**
 * Phase 11: the party system changing shape. Factions in long unrest can walk out (rarely); a party's leadership
 * can lead a breakaway and run the new party; parties can merge; NPC governments replace failing ministers.
 * Saves from schema 14 migrate.
 */
import { gunzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PARAMS,
  SCHEMA_VERSION,
  absorberOf,
  assessMerger,
  checkInvariants,
  deserializeGame,
  ideologyDistance,
  mergerProblem,
  nationalSupport,
  npcActions,
  processTurn,
  serializeGame,
  splitRisk,
  validateActions,
  type Action,
  type GameState,
} from "../src/simulation/index.js";
import { describeEvent, mergersView, partyChanges, partySlots, short, walkoutView } from "../src/presentation/index.js";
import { breathe, newGame } from "./helpers.js";

const clone = (g: GameState): GameState => deserializeGame(serializeGame(g));
const verdict = (g: GameState, a: Action) => validateActions(g, [a])[0]!;
const eventsOf = (g: GameState) => g.history[g.history.length - 1]!.events;
const federalSeats = (g: GameState) => Object.values(g.federal.parliament.seats).reduce((a, b) => a + b, 0);

describe("save compatibility", () => {
  it("migrates a schema 14 save: factions start without unrest, no former parties, no offers", () => {
    const json = gunzipSync(readFileSync(new URL("./fixtures/save-v14.json.gz", import.meta.url))).toString("utf8");
    expect(JSON.parse(json).schemaVersion).toBe(14);
    const g = deserializeGame(json);
    expect(g.schemaVersion).toBe(SCHEMA_VERSION);
    expect(Object.values(g.parties).every((p) => p.factions.every((f) => f.unrest === 0))).toBe(true);
    expect(g.formerParties).toEqual({});
    expect(g.mergerOffers).toEqual([]);
    expect(checkInvariants(g)).toEqual([]);
    const later = processTurn(g, [], { autopilot: true }).state;
    expect(checkInvariants(later)).toEqual([]);
  });
});

describe("faction unrest and walkouts", () => {
  it("counts quarters of unrest and resets them when the faction recovers", () => {
    let g = clone(newGame("p11-unrest"));
    const f = g.parties.sdp!.factions.find((x) => x.id === "sdp-left")!;
    f.satisfaction = 0;
    g = processTurn(g, [], { autopilot: true }).state;
    const after = g.parties.sdp!.factions.find((x) => x.id === "sdp-left")!;
    expect(after.unrest).toBe(after.satisfaction < PARAMS.splits.unrestBelow ? 1 : 0);
    const happy = clone(g);
    happy.parties.sdp!.factions.find((x) => x.id === "sdp-left")!.satisfaction = 90;
    const next = processTurn(happy, [], { autopilot: true }).state;
    expect(next.parties.sdp!.factions.find((x) => x.id === "sdp-left")!.unrest).toBe(0);
  });

  it("warns before a faction can walk out, and never lets the leader's own faction go", () => {
    const g = clone(newGame("p11-risk"));
    const sdp = g.parties.sdp!;
    const left = sdp.factions.find((x) => x.id === "sdp-left")!;
    expect(walkoutView(g, sdp, left).level).toBe("none");
    left.satisfaction = 5;
    left.unrest = 2;
    expect(walkoutView(g, sdp, left).level).toBe("restless");
    left.unrest = PARAMS.splits.unrestQuarters;
    expect(splitRisk(g, sdp, left).eligible).toBe(true);
    expect(walkoutView(g, sdp, left).level).toBe("danger");
    const leaders = sdp.factions.find((x) => x.id === g.politicians[sdp.leaderId]!.factionId)!;
    leaders.satisfaction = 0;
    leaders.unrest = 10;
    expect(splitRisk(g, sdp, leaders).eligible).toBe(false);
  });

  it("an unhappy faction eventually walks out on its own, taking seats, voters and politicians", async () => {
    let g = newGame("p11-walkout");
    let split = null;
    // A walkout needs a quarter with no coalition talks involving the party, then a chance draw (PARAMS.splits.chance),
    // so give it twenty years: "eventually" should not hinge on which quarters happen to have talks under way.
    for (let q = 0; q < 80 && !split; q++) {
      g = clone(g);
      const left = g.parties.sdp!.factions.find((x) => x.id === "sdp-left");
      if (left) { left.satisfaction = 0; left.unrest = Math.max(left.unrest, PARAMS.splits.unrestQuarters); }
      const r = processTurn(g, [], { autopilot: true });
      g = r.state;
      expect(checkInvariants(g)).toEqual([]);
      split = r.record.events.find((e) => e.kind === "partySplit") ?? null;
      if (q % 8 === 0) await breathe();
    }
    expect(split).not.toBeNull();
    if (split?.kind !== "partySplit") return;
    expect(split.led).toBe(false);
    const fresh = g.parties[split.newPartyId]!;
    expect(fresh.name).toBe(split.name);
    expect(g.parties[split.partyId]!.factions.some((f) => f.id === split.factionId)).toBe(false);
    expect(Object.values(g.politicians).some((p) => p.partyId === fresh.id && p.retiredTurn === null)).toBe(true);
    expect(nationalSupport(g)[fresh.id]).toBeGreaterThan(0);
    expect(federalSeats(g)).toBe(g.federal.parliament.totalSeats);
    expect(g.playerPartyId).toBe("lib");
    // The text never shows an engine id.
    const text = describeEvent(g, split);
    expect(text).not.toMatch(/\bp\d+\b/);
  }, 240_000);
});

describe("leading a breakaway", () => {
  it("founds a new party the player then runs, with the faction's politicians, seats and voters", () => {
    const g = newGame("p11-breakaway", { kind: "existing", partyId: "sdp" });
    const action: Action = { type: "leadBreakaway", partyId: "sdp", factionId: "sdp-left", name: "New Left", shortName: "NL" };
    expect(verdict(g, action).status).toBe("applied");
    const seatsBefore = g.federal.parliament.seats.sdp!;
    const r = processTurn(g, [action]);
    const next = r.state;
    const e = r.record.events.find((x) => x.kind === "partySplit");
    expect(e?.kind === "partySplit" && e.led).toBe(true);
    if (e?.kind !== "partySplit") return;
    expect(next.playerPartyId).toBe(e.newPartyId);
    const nl = next.parties[e.newPartyId]!;
    expect(nl.shortName).toBe("NL");
    expect(nl.ideology).toEqual(g.parties.sdp!.factions.find((f) => f.id === "sdp-left")!.ideology);
    expect(next.federal.parliament.seats[nl.id]).toBe(e.seats);
    expect(next.federal.parliament.seats.sdp).toBe(seatsBefore - e.seats);
    expect(nl.relations.sdp).toBe(PARAMS.splits.splitRelation);
    expect(next.parties.sdp!.leaderId).toBe(g.parties.sdp!.leaderId);
    expect(checkInvariants(next)).toEqual([]);
    // The player plays on as the new party.
    expect(checkInvariants(processTurn(next, []).state)).toEqual([]);
  });

  it("refuses names in use, a faction too small, and a second breakaway the same quarter", () => {
    const g = clone(newGame("p11-rules", { kind: "existing", partyId: "sdp" }));
    expect(verdict(g, { type: "leadBreakaway", partyId: "sdp", factionId: "sdp-left", name: "Liberal Party", shortName: "XX" }).status).toBe("rejected");
    expect(verdict(g, { type: "leadBreakaway", partyId: "sdp", factionId: "sdp-left", name: "Fresh Start", shortName: "lib" }).status).toBe("rejected");
    const small = g.parties.sdp!.factions.find((f) => f.id === "sdp-left")!;
    const rest = g.parties.sdp!.factions.filter((f) => f !== small);
    small.strength = 0.05;
    rest.forEach((f) => { f.strength = 0.95 / rest.length; });
    expect(verdict(g, { type: "leadBreakaway", partyId: "sdp", factionId: "sdp-left", name: "Fresh Start", shortName: "FS" }).status).toBe("rejected");
    const both = validateActions(g, [
      { type: "leadBreakaway", partyId: "sdp", factionId: rest[0]!.id, name: "Fresh Start", shortName: "FS" },
      { type: "leadBreakaway", partyId: "sdp", factionId: rest[1]!.id, name: "Other Start", shortName: "OS" },
    ]);
    expect(both.map((v) => v.status)).toEqual(["applied", "rejected"]);
  });
});

describe("mergers", () => {
  /** The Coastland party (CPA) proposes to the SDP, which it already governs alongside, with relations good enough for the SDP to agree. */
  /** A small party proposes to a larger, close one; relations are set warm enough for the larger party to agree. */
  function proposed(): { g: GameState; from: string; to: string } {
    let g = newGame("p11-merge");
    for (let q = 0; q < 24; q++) {
      const pair = Object.keys(g.parties).sort().flatMap((a) => Object.keys(g.parties).sort().map((b) => [a, b] as const))
        .find(([a, b]) => a !== b && absorberOf(g, a, b) === b && ideologyDistance(g.parties[a]!.ideology, g.parties[b]!.ideology) < 0.3 && !mergerProblem(g, a, b));
      if (pair) {
        const [from, to] = pair;
        g = clone(g);
        g.playerPartyId = from;
        g.parties[from]!.relations[to] = 100;
        g.parties[to]!.relations[from] = 100;
        const action: Action = { type: "proposeMerger", partyId: from, targetId: to };
        expect(verdict(g, action).status).toBe("applied");
        return { g: processTurn(g, [action]).state, from, to };
      }
      g = processTurn(g, [], { autopilot: true }).state;
    }
    throw new Error("no quarter allowed a merger");
  }

  it("records an offer, which the other party answers next quarter with the same assessment", () => {
    const { g, from, to } = proposed();
    expect(g.mergerOffers).toHaveLength(1);
    expect(eventsOf(g).some((e) => e.kind === "mergerProposed")).toBe(true);
    expect(mergersView(g).outgoing).toHaveLength(1);
    const answers = npcActions(g, false).filter((a) => a.type === "answerMerger");
    expect(answers).toEqual([{ type: "answerMerger", partyId: to, offerId: g.mergerOffers[0]!.id, accept: assessMerger(g, to, from).accepts }]);
  });

  it("folds the smaller party into the larger: seats, votes, politicians, and the player follows", () => {
    const { g, from, to } = proposed();
    expect(assessMerger(g, to, from).accepts).toBe(true);
    const seats = (g.federal.parliament.seats[to] ?? 0) + (g.federal.parliament.seats[from] ?? 0);
    const people = Object.values(g.politicians).filter((p) => p.partyId === from).map((p) => p.id);
    const { name, shortName } = g.parties[from]!;
    // Accepted next quarter; it completes then, or once coalition talks involving the two have ended.
    let next = g;
    for (let q = 0; q <= PARAMS.mergers.maxWait && next.parties[from]; q++) {
      next = processTurn(next, []).state;
      expect(checkInvariants(next)).toEqual([]);
    }
    expect(next.history.some((r) => r.events.some((e) => e.kind === "partiesMerged" && e.partyId === to && e.absorbedId === from))).toBe(true);
    expect(next.parties[from]).toBeUndefined();
    expect(next.formerParties[from]).toMatchObject({ name, shortName, mergedInto: to });
    // Federal seats only change at elections, so unless one came in between they simply add up.
    if (!next.history.some((r) => r.turn > g.turn && r.events.some((e) => e.kind === "electionHeld" && e.jurisdictionId === "federal"))) expect(next.federal.parliament.seats[to]).toBe(seats);
    expect(next.federal.parliament.seats[from]).toBeUndefined();
    expect(people.every((id) => next.politicians[id]!.partyId === to)).toBe(true);
    expect(next.playerPartyId).toBe(to);
    expect(checkInvariants(next)).toEqual([]);
    // Past results still name the party.
    expect(short(next, from)).toBe(shortName);
    expect(partyChanges(next).some((c) => c.kind === "merger" && c.yours)).toBe(true);
    expect(checkInvariants(processTurn(next, []).state)).toEqual([]);
  });

  it("lets an unanswered offer lapse, and a refusal end it", () => {
    const g = clone(newGame("p11-lapse", { kind: "existing", partyId: "sdp" }));
    g.mergerOffers = [{ id: "merger-0-wp", fromId: "wp", toId: "sdp", turn: 0, expiresTurn: 1, agreedTurn: null }];
    expect(mergersView(g).incoming).toHaveLength(1);
    expect(verdict(g, { type: "answerMerger", partyId: "lib", offerId: "merger-0-wp", accept: true }).status).toBe("rejected");
    const refused = processTurn(g, [{ type: "answerMerger", partyId: "sdp", offerId: "merger-0-wp", accept: false }]);
    expect(refused.record.events.some((e) => e.kind === "mergerAnswered" && e.outcome === "refused")).toBe(true);
    expect(refused.state.mergerOffers).toEqual([]);
    let lapsing = processTurn(g, []).state;
    lapsing = processTurn(lapsing, []).state;
    expect(lapsing.history.some((r) => r.events.some((e) => e.kind === "mergerAnswered" && e.outcome === "lapsed"))).toBe(true);
    expect(lapsing.parties.wp).toBeDefined();
  });

  it("refuses parties too far apart, or on opposite sides of a government where both sit", () => {
    const g = newGame("p11-far");
    expect(mergerProblem(g, "wp", "nrp")).toMatch(/too far apart/);
    const gov = g.federal.government!;
    const outside = Object.keys(g.parties).find((p) => !gov.partyIds.includes(p) && !gov.supportPartyIds.includes(p) && (g.federal.parliament.seats[p] ?? 0) > 0 && mergerProblem(g, gov.leadPartyId, p) !== null && !/far apart/.test(mergerProblem(g, gov.leadPartyId, p)!));
    if (outside) expect(mergerProblem(g, gov.leadPartyId, outside)).toMatch(/opposite sides/);
  });

  it("keeps colours with their parties when one merges away", () => {
    const g = newGame("p11-colours");
    const before = partySlots(g);
    const after = clone(g);
    delete after.parties.wp;
    after.formerParties = { wp: { id: "wp", name: "Workers' Party", shortName: "WP", endedTurn: 1, mergedInto: "sdp" } };
    const slots = partySlots(after);
    for (const p of Object.keys(after.parties)) expect(slots[p]).toBe(before[p]);
  });
});

describe("review follow-ups: governments, retired members, faction ids, breakaway limits", () => {
  /** A quarter where `from` (smaller) could merge into `to`, optionally with `to` leading the federal government. */
  function mergeablePair(seed: string, governing: boolean): { g: GameState; from: string; to: string } {
    let g = newGame(seed);
    for (let q = 0; q < 30; q++) {
      const lead = g.federal.government?.status === "active" ? g.federal.government.leadPartyId : null;
      const ids = Object.keys(g.parties).sort();
      const pair = ids.flatMap((a) => ids.map((b) => [a, b] as const))
        .find(([a, b]) => a !== b && (!governing || b === lead) && absorberOf(g, a, b) === b && !mergerProblem(g, a, b));
      if (pair) return { g: clone(g), from: pair[0], to: pair[1] };
      g = processTurn(g, [], { autopilot: true }).state;
    }
    throw new Error("no quarter allowed a merger");
  }

  /** Inject an agreed merger and play until it completes. */
  function completeMerger(g: GameState, from: string, to: string): GameState {
    g.mergerOffers = [{ id: `merger-${g.turn}-${from}`, fromId: from, toId: to, turn: g.turn, expiresTurn: g.turn + 2, agreedTurn: g.turn }];
    let next = g;
    for (let q = 0; q <= PARAMS.mergers.maxWait && next.parties[from]; q++) {
      next = processTurn(next, []).state;
      expect(checkInvariants(next)).toEqual([]);
    }
    expect(next.parties[from]).toBeUndefined();
    return next;
  }

  it("a breakaway from the governing party leaves its government consistent", () => {
    const g = clone(newGame("p11-gov-split"));
    const gov = g.federal.government!;
    const lead = gov.leadPartyId;
    g.playerPartyId = lead;
    const party = g.parties[lead]!;
    const leaderF = g.politicians[party.leaderId]!.factionId;
    const f = party.factions.filter((x) => x.id !== leaderF).sort((a, b) => b.strength - a.strength)[0]!;
    const action: Action = { type: "leadBreakaway", partyId: lead, factionId: f.id, name: "Fresh Start", shortName: "FS" };
    expect(verdict(g, action).status).toBe("applied");
    const r = processTurn(g, [action]);
    expect(r.record.events.some((e) => e.kind === "partySplit")).toBe(true);
    expect(checkInvariants(r.state)).toEqual([]);
    expect(r.state.federal.government!.partyIds).toContain(lead);
    expect(checkInvariants(processTurn(r.state, []).state)).toEqual([]);
  });

  it("a merger into the player's governing party keeps the government consistent, the player still leading it", () => {
    const { g, from, to } = mergeablePair("p11-gov-merge", true);
    g.playerPartyId = to;
    const next = completeMerger(g, from, to);
    expect(next.playerPartyId).toBe(to);
    expect(next.federal.government?.partyIds ?? [to]).not.toContain(from);
    expect(checkInvariants(processTurn(next, []).state)).toEqual([]);
  });

  it("moves retired members of a departed faction into a faction that still exists", () => {
    const g = clone(newGame("p11-retired", { kind: "existing", partyId: "sdp" }));
    const party = g.parties.sdp!;
    const member = Object.values(g.politicians).find((p) => p.partyId === "sdp" && p.factionId === "sdp-left" && p.id !== party.leaderId && p.id !== party.deputyLeaderId)!;
    g.politicians = { ...g.politicians, [member.id]: { ...member, retiredTurn: g.turn } };
    const r = processTurn(g, [{ type: "leadBreakaway", partyId: "sdp", factionId: "sdp-left", name: "New Left", shortName: "NL" }]);
    const after = r.state.politicians[member.id]!;
    expect(after.partyId).toBe("sdp");
    expect(r.state.parties.sdp!.factions.some((f) => f.id === after.factionId)).toBe(true);
    expect(checkInvariants(r.state)).toEqual([]);
  });

  it("keeps faction ids unique when the absorbed party's faction shares an id with the absorber's", () => {
    const { g, from, to } = mergeablePair("p11-clash", false);
    const clash = g.parties[to]!.factions[0]!.id;
    const old = g.parties[from]!.factions[0]!.id;
    g.parties[from]!.factions[0]!.id = clash;
    g.politicians = Object.fromEntries(Object.entries(g.politicians).map(([id, p]) => [id, p.partyId === from && p.factionId === old ? { ...p, factionId: clash } : p]));
    const movers = Object.values(g.politicians).filter((p) => p.partyId === from && p.factionId === clash).map((p) => p.id);
    const next = completeMerger(g, from, to);
    const ids = next.parties[to]!.factions.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(`${from}-${clash}`);
    for (const id of movers) expect(next.politicians[id]!.factionId).toBe(`${from}-${clash}`);
  });

  it("gives the absorbed factions a place in the absorber's chosen slates", () => {
    const { g, from, to } = mergeablePair("p11-slates", false);
    const j = "federal";
    g.parties[to]!.slates[j] = { approach: "local", turn: g.turn, quality: 60, factionShares: Object.fromEntries(g.parties[to]!.factions.map((f) => [f.id, f.strength])), disputedBy: null };
    const theirs = g.parties[from]!.factions.map((f) => f.id);
    const next = completeMerger(g, from, to);
    const shares = next.parties[to]!.slates[j]!.factionShares;
    for (const id of theirs) if (next.parties[to]!.factions.some((f) => f.id === id)) expect(shares[id]).toBeGreaterThan(0);
  });

  it("refuses a breakaway of the leader's own faction, and a second one from a party that just split", () => {
    const g = clone(newGame("p11-limits", { kind: "existing", partyId: "sdp" }));
    const leaderF = g.politicians[g.parties.sdp!.leaderId]!.factionId;
    const own = verdict(g, { type: "leadBreakaway", partyId: "sdp", factionId: leaderF, name: "Fresh Start", shortName: "FS" });
    expect(own.status).toBe("rejected");
    const other = g.parties.sdp!.factions.find((f) => f.id !== leaderF && f.strength >= PARAMS.splits.breakawayMinStrength)!;
    const next = clone(processTurn(g, [{ type: "leadBreakaway", partyId: "sdp", factionId: other.id, name: "Fresh Start", shortName: "FS" }]).state);
    // Hand the player back the old party: it still has two factions but split last quarter.
    next.playerPartyId = "sdp";
    const left = next.parties.sdp!.factions.find((f) => f.id !== next.politicians[next.parties.sdp!.leaderId]!.factionId)!;
    const again = verdict(next, { type: "leadBreakaway", partyId: "sdp", factionId: left.id, name: "Second Start", shortName: "SS" });
    expect(again.status).toBe("rejected");
    expect(JSON.stringify(again)).toMatch(/too recently/);
  });
});

describe("NPC reshuffles", () => {
  it("a governing NPC party replaces a clearly failing minister, under the player's rules", () => {
    const base = clone(newGame("p11-reshuffle"));
    const gov = base.federal.government!;
    const lead = gov.leadPartyId;
    const post = gov.cabinet.slice(1).find((c) => gov.agreement.portfolios[c.portfolio] === lead)!;
    base.politicians[post.politicianId] = { ...base.politicians[post.politicianId]!, performance: 5, competence: 10, popularity: 10, influence: 10 };
    let found: Action | undefined;
    for (let t = 0; t < 24 && !found; t++) {
      const g = { ...base, turn: t };
      found = npcActions(g, true).find((a) => a.type === "appointMinister" && a.partyId === lead);
    }
    expect(found).toBeDefined();
    if (found?.type !== "appointMinister") return;
    expect(found.portfolio).toBe(post.portfolio);
    expect(verdict(base, found).status).toBe("applied");
  });
});

describe("long autopilot runs through a merger and a walkout", () => {
  // Seeds where, on autopilot, the Workers' Party merges into the SDP (s5, quarter 17) and the SDP's Social Left
  // walks out (s6, quarter 31). Every quarter stays consistent, before, during and after.
  for (const [seed, quarters, kind] of [["s5", 20, "partiesMerged"], ["s6", 33, "partySplit"]] as const) {
    it(`${seed}: ${kind === "partiesMerged" ? "a merger" : "a walkout"} on autopilot`, async () => {
      let g = newGame(seed);
      for (let q = 0; q < quarters; q++) {
        g = processTurn(g, [], { autopilot: true }).state;
        expect(checkInvariants(g)).toEqual([]);
        if (q % 6 === 0) await breathe();
      }
      expect(g.history.some((r) => r.events.some((e) => e.kind === kind))).toBe(true);
      expect(partyChanges(g)).toHaveLength(1);
    }, 240_000);
  }
});
