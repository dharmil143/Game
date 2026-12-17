import { describe, expect, it } from "vitest";
import {
  assessTerms,
  bestProposal,
  checkInvariants,
  confidenceSeats,
  draftTerms,
  investitureVote,
  processTurn,
  type GameState,
} from "../src/simulation/index.js";
import { newGame, openFederalFormation, setFederalSeats } from "./helpers.js";

/** Advance until the federal government is active again (at most `limit` quarters). */
function formFederal(game: GameState, actions: (g: GameState) => Parameters<typeof processTurn>[1] = () => [], autopilot = true, limit = 4) {
  let g = game;
  const events = [];
  for (let i = 0; i < limit && g.federal.government?.status !== "active"; i++) {
    const r = processTurn(g, actions(g), { autopilot });
    g = r.state;
    events.push(...r.record.events.filter((e) => "jurisdictionId" in e && e.jurisdictionId === "federal"));
  }
  return { game: g, events };
}

describe("government formation", () => {
  it("puts a government into caretaker status while a new one is formed", () => {
    const game = newGame();
    openFederalFormation(game);
    expect(game.federal.government?.status).toBe("caretaker");
    expect(game.federal.formation).not.toBeNull();
    expect(checkInvariants(game)).toEqual([]);
  });

  it("forms a majority coalition through an investiture vote", () => {
    const game = newGame();
    setFederalSeats(game, { cu: 60, lib: 45, nrp: 10, sdp: 50, green: 20, wp: 15 });
    openFederalFormation(game);
    const { game: after, events } = formFederal(game);
    const gov = after.federal.government!;
    expect(gov.status).toBe("active");
    expect(gov.kind).toBe("majority");
    expect(gov.partyIds.length).toBeGreaterThan(1);
    expect(confidenceSeats(after, "federal")).toBeGreaterThanOrEqual(101);
    const investiture = events.find((e) => e.kind === "investitureVote");
    expect(investiture?.kind === "investitureVote" && investiture.result.passed).toBe(true);
    expect(after.federal.formation).toBeNull();
    expect(checkInvariants(after)).toEqual([]);
  });

  it("forms a minority government sustained by confidence and supply", () => {
    const game = newGame();
    setFederalSeats(game, { sdp: 80, cu: 60, lib: 25, green: 15, wp: 10, nrp: 10 });
    // Relations among the SDP, the Greens and the WP depend on where they govern together in the states;
    // fix them so that the WP is only lukewarm about the SDP and the Greens are friendly to both.
    const relate = (a: string, b: string, v: number) => { game.parties[a]!.relations[b] = v; game.parties[b]!.relations[a] = v; };
    relate("sdp", "wp", 40);
    relate("sdp", "green", 80);
    relate("wp", "green", 65);
    openFederalFormation(game);
    const gov = formFederal(game).game.federal.government!;
    expect(gov.kind).toBe("minority");
    expect(gov.supportPartyIds.length).toBeGreaterThan(0);
    // Support parties hold no portfolios.
    for (const post of gov.cabinet) expect(gov.partyIds).toContain(post.partyId);
    for (const s of gov.supportPartyIds) expect(gov.agreement.supportConcessions[s]).toBeDefined();
  });

  it("does not hand government to the largest party automatically", () => {
    // NRP is the largest party but too far from everyone else to find partners.
    const game = newGame();
    setFederalSeats(game, { nrp: 75, sdp: 45, lib: 40, cu: 25, green: 10, wp: 5 });
    openFederalFormation(game);
    expect(bestProposal(game, "federal", "nrp")).toBeNull();
    const gov = formFederal(game).game.federal.government!;
    expect(gov.status).toBe("active");
    expect(gov.leadPartyId).not.toBe("nrp");
    expect(gov.partyIds).not.toContain("nrp");
  });

  it("lets parties decline: a refusal blocks the proposal", () => {
    const game = newGame();
    setFederalSeats(game, { lib: 60, cu: 45, sdp: 40, green: 25, wp: 15, nrp: 15 });
    openFederalFormation(game);
    const terms = draftTerms(game, "federal", "lib", ["green", "sdp"]);
    const refusing = ["green", "sdp"].filter((p) => !assessTerms(game, terms, p).accepts);
    expect(refusing.length).toBeGreaterThan(0);
    const r = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms }]);
    expect(r.record.events).toContainEqual(
      expect.objectContaining({ kind: "offerDeclined", agreementId: "agr-federal-1-lib", partyId: refusing[0] }),
    );
    expect(r.state.federal.government?.partyIds).not.toEqual(["lib", "green", "sdp"]);
  });

  it("records every partner that refuses an offer, not only the first", () => {
    const game = newGame();
    setFederalSeats(game, { lib: 60, cu: 45, sdp: 40, green: 25, wp: 15, nrp: 15 });
    openFederalFormation(game);
    for (const p of ["green", "sdp"]) {
      game.parties[p]!.relations.lib = -100;
      game.parties.lib!.relations[p] = -100;
    }
    const terms = draftTerms(game, "federal", "lib", ["green", "sdp"]);
    expect(["green", "sdp"].filter((p) => !assessTerms(game, terms, p).accepts)).toEqual(["green", "sdp"]);
    const r = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms }]);
    const declined = r.record.events.filter((e) => e.kind === "offerDeclined" && e.agreementId === "agr-federal-1-lib");
    expect(declined.map((e) => (e.kind === "offerDeclined" ? e.partyId : "")).sort()).toEqual(["green", "sdp"]);
  });

  it("requires more yes than no votes at the investiture", () => {
    const game = newGame();
    openFederalFormation(game);
    const tiny = draftTerms(game, "federal", "nrp", []);
    const result = investitureVote(game, tiny, 1);
    expect(result.passed).toBe(result.yes > result.no);
    expect(result.passed).toBe(false);
  });

  it("takes the head of government from a governing party, with a full cabinet", () => {
    const gov = newGame().federal.government!;
    const head = gov.cabinet.find((c) => c.portfolio === "Prime Minister");
    expect(head?.politicianId).toBe(gov.headId);
    expect(gov.partyIds).toContain(head?.partyId);
    expect(new Set(gov.cabinet.map((c) => c.portfolio)).size).toBe(gov.cabinet.length);
  });

  it("calls a snap election when talks fail repeatedly", () => {
    // Every party refuses everything: relations at the veto level.
    const game = newGame();
    for (const p of Object.values(game.parties)) for (const q of Object.keys(game.parties)) if (p.id !== q) p.relations[q] = -100;
    openFederalFormation(game);
    let g = game;
    const events = [];
    for (let i = 0; i < 4; i++) {
      const r = processTurn(g, [], { autopilot: true });
      g = r.state;
      events.push(...r.record.events);
    }
    expect(events.some((e) => e.kind === "snapElectionCalled" && e.jurisdictionId === "federal")).toBe(true);
    expect(checkInvariants(g)).toEqual([]);
  });
});

describe("the player in coalition talks", () => {
  // CU (60) needs LIB (45, the player) for a majority.
  function talks() {
    const game = newGame();
    setFederalSeats(game, { cu: 60, lib: 45, nrp: 10, sdp: 50, green: 20, wp: 15 });
    openFederalFormation(game);
    return processTurn(game, []);
  }

  it("sends offers involving the player to the player, who answers next quarter", () => {
    const { state, record } = talks();
    const offer = state.federal.formation?.pendingOffers[0];
    expect(offer?.awaiting).toEqual(["lib"]);
    expect(record.events.some((e) => e.kind === "offerMade")).toBe(true);
    expect(state.federal.government?.status).toBe("caretaker");
  });

  it("forms the government when the player accepts", () => {
    const { state } = talks();
    const offer = state.federal.formation!.pendingOffers[0]!;
    const next = processTurn(state, [{ type: "respondToOffer", partyId: "lib", agreementId: offer.agreement.id, accept: true }]).state;
    const gov = next.federal.government!;
    expect(gov.status).toBe("active");
    expect(gov.partyIds).toContain("lib");
    expect(gov.cabinet.some((c) => c.partyId === "lib")).toBe(true);
    expect(checkInvariants(next)).toEqual([]);
  });

  it("keeps the player out when the player declines", () => {
    const { state } = talks();
    const offer = state.federal.formation!.pendingOffers[0]!;
    const r = processTurn(state, [{ type: "respondToOffer", partyId: "lib", agreementId: offer.agreement.id, accept: false }]);
    expect(r.record.events).toContainEqual(expect.objectContaining({ kind: "offerDeclined", partyId: "lib", reason: "declined the offer" }));
    expect(r.state.federal.government?.partyIds ?? []).not.toContain("lib");
  });

  it("does not let a silent player stall the talks", () => {
    // The player never answers: CU stops courting LIB, and talks move on.
    const { state } = talks();
    let g = state;
    const events = [];
    for (let i = 0; i < 4 && g.federal.government?.status !== "active"; i++) {
      const r = processTurn(g, []);
      g = r.state;
      events.push(...r.record.events.filter((e) => "jurisdictionId" in e && e.jurisdictionId === "federal"));
    }
    expect(events).toContainEqual(expect.objectContaining({ kind: "offerDeclined", partyId: "lib", reason: "did not respond" }));
    expect(events.filter((e) => e.kind === "offerMade" && e.formateurId === "cu")).toHaveLength(0);
    expect(g.federal.government?.status === "active" || events.some((e) => e.kind === "snapElectionCalled")).toBe(true);
    expect(g.federal.government?.partyIds ?? []).not.toContain("lib");
  });

  it("rejects answers to offers made to someone else", () => {
    const { state } = talks();
    const offer = state.federal.formation!.pendingOffers[0]!;
    const r = processTurn(state, [{ type: "respondToOffer", partyId: "lib", agreementId: "agr-federal-9-xx", accept: true }]);
    expect(r.record.actions.some((a) => a.status === "rejected")).toBe(true);
    expect(offer.awaiting).toEqual(["lib"]);
  });

  it("lets the player form a government with terms its partners accept", () => {
    const game = newGame();
    setFederalSeats(game, { lib: 60, cu: 45, sdp: 40, green: 25, wp: 15, nrp: 15 });
    openFederalFormation(game);
    const terms = draftTerms(game, "federal", "lib", ["cu"]);
    expect(assessTerms(game, terms, "cu").accepts).toBe(true);
    const r = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms }]);
    const gov = r.state.federal.government!;
    expect(gov.status).toBe("active");
    expect(gov.leadPartyId).toBe("lib");
    expect(gov.partyIds).toEqual(["lib", "cu"]);
    expect(gov.agreement.priorities).toEqual(terms.priorities);
    expect(checkInvariants(r.state)).toEqual([]);
  });

  it("rejects proposals when no government is being formed", () => {
    const game = newGame();
    const r = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms: draftTerms(game, "federal", "lib", ["cu"]) }]);
    expect(r.record.actions.find((a) => a.action.partyId === "lib")).toMatchObject({ status: "rejected" });
  });
});

describe("government history", () => {
  it("records each government with its end reason", () => {
    const game = newGame();
    const first = game.federal.government!;
    expect(game.governmentHistory.filter((r) => r.jurisdictionId === "federal" && r.endedTurn === null)).toHaveLength(1);
    openFederalFormation(game);
    const ended = game.governmentHistory.find((r) => r.governmentId === first.id)!;
    expect(ended.endedTurn).toBe(game.turn);
    expect(ended.endReason).toBe("election");
    const after = formFederal(game).game;
    const open = after.governmentHistory.filter((r) => r.jurisdictionId === "federal" && r.endedTurn === null);
    expect(open).toHaveLength(1);
    expect(open[0]?.governmentId).toBe(after.federal.government?.id);
  });
});
