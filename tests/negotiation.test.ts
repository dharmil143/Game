import { describe, expect, it } from "vitest";
import {
  acceptCounter,
  applyDemand,
  assessTerms,
  investitureVote,
  counterProposal,
  disproportion,
  draftTerms,
  endNegotiation,
  responses,
  startNegotiation,
  validateTerms,
  PARAMS,
} from "../src/simulation/index.js";
import type { AgreementTerms } from "../src/simulation/index.js";
import { investitureStance } from "../src/simulation/modules/coalition/formation.js";
import { newGame, openFederalFormation, setFederalSeats } from "./helpers.js";

describe("coalition negotiation", () => {
  const game = newGame();

  it("drafts terms that pass validation", () => {
    const terms = draftTerms(game, "federal", "lib", ["cu", "nrp"]);
    expect(validateTerms(game, terms, "draft")).toBeNull();
    expect(terms.headPartyId).toBe("lib");
    expect(terms.governingPartyIds).toEqual(["lib", "cu", "nrp"]);
  });

  it("allocates portfolios roughly in proportion to seats", () => {
    const terms = draftTerms(game, "federal", "sdp", ["wp"]);
    const count = (p: string) => Object.values(terms.portfolios).filter((x) => x === p).length;
    expect(count("sdp")).toBeGreaterThan(count("wp"));
    expect(count("wp")).toBeGreaterThanOrEqual(1);
    expect(count("sdp") + count("wp")).toBe(Object.keys(terms.portfolios).length);
  });

  it("is a pure function of the state and the terms", () => {
    const terms = draftTerms(game, "federal", "lib", ["cu"]);
    expect(assessTerms(game, terms, "cu")).toEqual(assessTerms(game, terms, "cu"));
  });

  it("values more cabinet posts more highly", () => {
    const terms = draftTerms(game, "federal", "lib", ["cu"]);
    const more = applyDemand(game, terms, "cu", { kind: "portfolio" });
    expect(Object.values(more.portfolios).filter((p) => p === "cu").length).toBe(
      Object.values(terms.portfolios).filter((p) => p === "cu").length + 1,
    );
    expect(assessTerms(game, more, "cu").value).toBeGreaterThan(assessTerms(game, terms, "cu").value);
  });

  it("values the head of government post", () => {
    const terms = draftTerms(game, "federal", "lib", ["cu"]);
    const head = applyDemand(game, terms, "cu", { kind: "headOfGovernment" });
    expect(head.headPartyId).toBe("cu");
    expect(head.portfolios["Prime Minister"]).toBe("cu");
    expect(validateTerms(game, head, "draft")).toBeNull();
    expect(assessTerms(game, head, "cu").value).toBeGreaterThan(assessTerms(game, terms, "cu").value);
  });

  it("dislikes ideologically distant governments", () => {
    // The Greens weigh a left government against a right-wing one.
    const left = draftTerms(game, "federal", "sdp", ["green"]);
    const right = draftTerms(game, "federal", "cu", ["green"]);
    expect(assessTerms(game, left, "green").value).toBeGreaterThan(assessTerms(game, right, "green").value);
    expect(assessTerms(game, right, "green").accepts).toBe(false);
  });

  it("explains a refusal and makes demands", () => {
    const terms = draftTerms(game, "federal", "cu", ["green"]);
    const a = assessTerms(game, terms, "green");
    expect(a.accepts).toBe(false);
    expect(a.reasons.length).toBeGreaterThan(0);
  });

  it("a larger partner demands the head of government, and accepts once given it", () => {
    // SDP (65 seats) will not serve under a LIB (42) Prime Minister.
    const terms = draftTerms(game, "federal", "lib", ["sdp"]);
    const refusal = assessTerms(game, terms, "sdp");
    expect(refusal.accepts).toBe(false);
    expect(refusal.demands[0]).toEqual({ kind: "headOfGovernment" });
    const counter = counterProposal(game, terms, "sdp");
    expect(counter).not.toBeNull();
    expect(counter!.headPartyId).toBe("sdp");
    expect(assessTerms(game, counter!, "sdp").accepts).toBe(true);
    expect(validateTerms(game, counter!, "draft")).toBeNull();
  });

  it("returns acceptable terms unchanged as the counter-proposal", () => {
    const terms = draftTerms(game, "federal", "lib", ["cu"]);
    expect(assessTerms(game, terms, "cu").accepts).toBe(true);
    expect(counterProposal(game, terms, "cu")).toEqual(terms);
  });

  it("support parties value policy concessions", () => {
    const without: AgreementTerms = { ...draftTerms(game, "federal", "sdp", ["wp"], ["green"]), supportConcessions: {} };
    const withConcession = draftTerms(game, "federal", "sdp", ["wp"], ["green"]);
    expect(Object.keys(withConcession.supportConcessions)).toEqual(["green"]);
    expect(assessTerms(game, withConcession, "green").role).toBe("support");
    expect(assessTerms(game, withConcession, "green").value).toBeGreaterThan(assessTerms(game, without, "green").value);
  });

  it("records a negotiation session", () => {
    const s0 = startNegotiation(draftTerms(game, "federal", "lib", ["cu", "nrp"]));
    expect(responses(game, s0).map((r) => r.partyId)).toEqual(["cu", "nrp"]);
    const s1 = acceptCounter(game, s0, "cu");
    expect(s1.log.length).toBe(2);
    const s2 = endNegotiation(s1);
    expect(s2.status).toBe("ended");
  });
});

describe("agreement validation", () => {
  const game = newGame();
  const base = draftTerms(game, "federal", "lib", ["cu"]);

  it.each<[string, (t: AgreementTerms) => AgreementTerms, RegExp]>([
    ["head of government outside the coalition", (t) => ({ ...t, headPartyId: "green" }), /head of government/],
    ["formateur not first", (t) => ({ ...t, governingPartyIds: ["cu", "lib"] }), /formateur/],
    ["party listed twice", (t) => ({ ...t, supportPartyIds: ["cu"] }), /twice/],
    ["party without seats", (t) => ({ ...t, supportPartyIds: ["hrl"] }), /no seats/],
    ["portfolio to an outsider", (t) => ({ ...t, portfolios: { ...t.portfolios, Health: "green" } }), /outside the government/],
    ["missing portfolio", (t) => {
      const portfolios = { ...t.portfolios };
      delete portfolios["Health"];
      return { ...t, portfolios };
    }, /every portfolio/],
    ["PM post to the junior partner", (t) => ({ ...t, portfolios: { ...t.portfolios, "Prime Minister": "cu" } }), /head-of-government post/],
    ["no priorities", (t) => ({ ...t, priorities: [] }), /priorities/],
    ["state power in a federal programme", (t) => ({ ...t, priorities: ["statePolice"] }), /not a federal power/],
    ["oversized budget commitment", (t) => ({ ...t, budget: { spendingChange: 5, taxChange: 0 } }), /limited/],
    ["concession to a non-support party", (t) => ({ ...t, supportConcessions: { green: "healthcare" } }), /not a support party/],
    ["zero duration", (t) => ({ ...t, durationQuarters: 0 }), /duration/],
  ])("rejects %s", (_name, mutate, message) => {
    expect(validateTerms(game, mutate(base), "draft")).toMatch(message);
  });

  it("requires a formation in progress to propose a government", () => {
    expect(validateTerms(game, base, "formation")).toMatch(/not forming/);
    const forming = newGame();
    openFederalFormation(forming);
    expect(validateTerms(forming, draftTerms(forming, "federal", "lib", ["cu"]), "formation")).toBeNull();
  });

  it("forbids changing members in a renegotiation", () => {
    const gov = game.federal.government!;
    const same = draftTerms(game, "federal", gov.leadPartyId, gov.partyIds, gov.supportPartyIds);
    expect(validateTerms(game, same, "renegotiation")).toBeNull();
    const changed = draftTerms(game, "federal", gov.leadPartyId, [...gov.partyIds, "lib"], gov.supportPartyIds);
    expect(validateTerms(game, changed, "renegotiation")).toMatch(/cannot change who/);
  });

  it("judges a government at investiture by all who make it up, so a small figurehead launders nothing", () => {
    const g = newGame();
    setFederalSeats(g, { cpa: 6, cu: 87, green: 14, hrl: 6, lib: 44, nrp: 6, sdp: 25, wp: 12 });
    openFederalFormation(g);
    // Make the small party far better liked than the large one: under a head-party rule its premiership would pass.
    for (const p of Object.keys(g.parties)) {
      if (p === "nrp" || p === "cu") continue;
      g.parties[p]!.relations.nrp = 60;
      g.parties.nrp!.relations[p] = 60;
      g.parties[p]!.relations.cu = -40;
      g.parties.cu!.relations[p] = -40;
    }
    const big = draftTerms(g, "federal", "cu", ["nrp"]);
    const fronted = { ...draftTerms(g, "federal", "nrp", ["cu"]) };
    const a = investitureVote(g, big, g.turn + 1);
    const b = investitureVote(g, fronted, g.turn + 1);
    expect([b.yes, b.no, b.abstain]).toEqual([a.yes, a.no, a.abstain]);
  });

  it("weighs the governing parties by seats in the investiture stance, whatever their order", () => {
    const g = newGame();
    setFederalSeats(g, { cpa: 6, cu: 87, green: 14, hrl: 6, lib: 44, nrp: 6, sdp: 25, wp: 12 });
    openFederalFormation(g);
    g.parties.lib!.relations.nrp = 80;
    g.parties.nrp!.relations.lib = 80;
    g.parties.lib!.relations.cu = -20;
    g.parties.cu!.relations.lib = -20;
    const small = investitureStance(g, draftTerms(g, "federal", "nrp", ["cu"]));
    const large = investitureStance(g, draftTerms(g, "federal", "cu", ["nrp"]));
    const lib = g.parties.lib!;
    expect(small(lib, lib.ideology)).toBeCloseTo(large(lib, lib.ideology), 12);
    // Relation term: (6·80 + 87·(−20)) / 93 / 200, not the small head's 80 / 200.
    const flipped = structuredClone(g);
    flipped.parties.lib!.relations.nrp = -20;
    flipped.parties.nrp!.relations.lib = -20;
    const shift = small(lib, lib.ideology) - investitureStance(flipped, draftTerms(flipped, "federal", "nrp", ["cu"]))(lib, lib.ideology);
    expect(shift).toBeCloseTo((6 * 100) / 93 / 200, 12);
  });

  it("a larger party will not prop up a smaller party's government without a price", () => {
    const g = newGame();
    // Larger than the head, but under disproportionFrom times its size: only the leader's ambition counts.
    setFederalSeats(g, { cpa: 6, cu: 60, green: 14, hrl: 6, lib: 37, nrp: 40, sdp: 25, wp: 12 });
    openFederalFormation(g);
    const verdict = assessTerms(g, draftTerms(g, "federal", "nrp", [], ["cu"]), "cu");
    expect(disproportion(g, "federal", ["nrp"], "cu")).toBe(0);
    expect(verdict.reasons).toContain("will not prop up a smaller party's government");
    expect(verdict.demands.some((d) => d.kind === "headOfGovernment")).toBe(false); // a support party cannot take the head post
    const ambition = (g.politicians[g.parties.cu!.leaderId]?.ambition ?? 50) / 100;
    setFederalSeats(g, { cpa: 6, cu: 40, green: 14, hrl: 6, lib: 37, nrp: 60, sdp: 25, wp: 12 });
    const equalised = assessTerms(g, draftTerms(g, "federal", "nrp", [], ["cu"]), "cu");
    expect(equalised.value - verdict.value).toBeCloseTo(PARAMS.negotiation.subordinationCost * ambition, 1);
  });

  it("a party will not put a government a fraction of its size in office, whatever its leader's ambition", () => {
    const g = newGame();
    setFederalSeats(g, { cpa: 6, cu: 87, green: 14, hrl: 6, lib: 44, nrp: 6, sdp: 25, wp: 12 });
    openFederalFormation(g);
    const verdict = assessTerms(g, draftTerms(g, "federal", "nrp", [], ["cu"]), "cu");
    expect(disproportion(g, "federal", ["nrp"], "cu")).toBe(1);
    expect(verdict.reasons).toContain("will not put a government a fraction of its size in office");
    expect(verdict.accepts).toBe(false);
    const ambition = (g.politicians[g.parties.cu!.leaderId]?.ambition ?? 50) / 100;
    setFederalSeats(g, { cpa: 6, cu: 6, green: 14, hrl: 6, lib: 44, nrp: 87, sdp: 25, wp: 12 });
    const equalised = assessTerms(g, draftTerms(g, "federal", "nrp", [], ["cu"]), "cu");
    expect(equalised.value - verdict.value).toBeCloseTo(PARAMS.negotiation.subordinationCost * ambition + PARAMS.negotiation.disproportionCost, 1);
  });

  it("disproportion is measured against the whole government, so a coalition of mid-sized parties is not outsized", () => {
    const g = newGame();
    setFederalSeats(g, { cpa: 6, cu: 70, green: 30, hrl: 6, lib: 34, nrp: 6, sdp: 36, wp: 12 });
    expect(disproportion(g, "federal", ["green"], "cu")).toBeGreaterThan(0);
    expect(disproportion(g, "federal", ["green", "lib"], "cu")).toBe(0);
    // A partner is compared with the other governing parties, not with a total that includes itself.
    expect(disproportion(g, "federal", ["wp", "cu"], "cu")).toBe(1);
  });

  it("outside parties do not vote in a government a fraction of their size", () => {
    const g = newGame();
    setFederalSeats(g, { cpa: 6, cu: 50, green: 10, hrl: 6, lib: 40, nrp: 14, sdp: 64, wp: 10 });
    openFederalFormation(g);
    const tiny = draftTerms(g, "federal", "green", [], ["cpa"]);
    const stance = investitureStance(g, tiny);
    const sdp = g.parties.sdp!;
    // The SDP sits close to the Greens, yet will not vote a ten-seat government into office.
    expect(stance(sdp, sdp.ideology)).toBeLessThanOrEqual(0);
    expect(investitureVote(g, tiny, g.turn).passed).toBe(false);
  });
});
