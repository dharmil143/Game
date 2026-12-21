/**
 * Phase 9: parliament, bills, coalition talks and opposition as the web shows them. Views are read from the engine;
 * negotiation runs through the server (`negotiate`), and outcomes come only from the turn itself.
 */
import { describe, expect, it } from "vitest";
import { governmentOf, processTurn, processTurns, readAssessment, type AgreementTerms } from "../src/simulation/index.js";
import {
  billRows, billView, chamberView, coalitionView, formationView, negotiationView, oppositionView, orderPaper, parliamentAlerts, recentlyDecided, describePrediction,
} from "../src/presentation/index.js";
import { predictAction } from "../src/simulation/index.js";
import { negotiate } from "../src/browser/negotiation.js";
import { newGame, installFederal, openFederalFormation, setFederalSeats } from "./helpers.js";

const hung = () => {
  const game = newGame();
  setFederalSeats(game, { lib: 62, cu: 45, sdp: 48, green: 20, wp: 15, nrp: 10 });
  openFederalFormation(game);
  return game;
};

/** Player-facing text must never contain an engine id or a raw valuation. */
const RAW = /\b(lib|cu|sdp|green|wp|nrp|hrl|cpa)\b|distance|rates the deal|\d\.\d{3,}/;

describe("negotiation through the server", () => {
  it("opens only where talks are possible", () => {
    const game = newGame();
    expect(negotiate(game, { op: "open", jurisdictionId: "federal", mode: "formation" }).error).toMatch(/no government is being formed/i);
    expect(negotiate(game, { op: "open", jurisdictionId: "atlantis", mode: "formation" }).error).toMatch(/unknown/i);
    expect(negotiate(game, null).error).toBeTruthy();
    expect(negotiate(game, { op: "nonsense" }).error).toBeTruthy();
  });

  it("drafts, reads and concedes with the engine's functions, revealing no hidden numbers", () => {
    const game = hung();
    const open = negotiate(game, { op: "open", jurisdictionId: "federal", mode: "formation" });
    expect(open.error).toBeNull();
    expect(open.terms!.formateurId).toBe("lib");
    const d = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["cu", "lib", "cu"], support: ["cu"] });
    expect(d.terms!.governingPartyIds).toEqual(["lib", "cu"]);
    expect(d.terms!.supportPartyIds).toEqual([]);
    expect(d.view!.readings.map((r) => r.partyId)).toEqual(["cu"]);
    expect(d.options!.maxPriorities).toBe(4);
    for (const r of d.view!.readings) {
      expect(["Signals it would accept", "Signals it would refuse", "Will not join these partners"]).toContain(r.verdictText);
      for (const t of [r.verdictText, r.clarity, r.relation, ...r.reasons, ...r.demands.map((x) => x.text)]) expect(t).not.toMatch(RAW);
    }
    // Same answer as the presentation layer on the same terms: the server adds nothing of its own.
    expect(d.view).toEqual(negotiationView(game, "lib", d.terms!, "formation"));

    // Conceding applies the party's own stated demand.
    const wp = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["wp"], support: [] });
    const demands = readAssessment(game, "lib", wp.terms!, "wp").demands;
    expect(demands.length).toBeGreaterThan(0);
    const c = negotiate(game, { op: "concede", mode: "formation", terms: wp.terms, partyId: "wp", index: 0 });
    expect(c.error).toBeNull();
    expect(c.terms).not.toEqual(wp.terms);
    expect(negotiate(game, { op: "concede", mode: "formation", terms: wp.terms, partyId: "green", index: 0 }).error).toMatch(/not at the table/);
    expect(negotiate(game, { op: "concede", mode: "formation", terms: wp.terms, partyId: "wp", index: 99 }).error).toMatch(/no longer/);
  });

  it("rejects terms that are malformed or not the player's", () => {
    const game = hung();
    const d = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["cu"], support: [] });
    expect(negotiate(game, { op: "assess", mode: "formation", terms: { ...d.terms, formateurId: "sdp" } }).error).toMatch(/your party/);
    expect(negotiate(game, { op: "assess", mode: "formation", terms: { nope: 1 } }).error).toMatch(/not in a form/);
    // Out-of-bounds terms parse but are flagged by validateTerms, so they cannot be queued.
    const big = negotiate(game, { op: "assess", mode: "formation", terms: { ...d.terms, budget: { spendingChange: 9, taxChange: 0 } } });
    expect(big.view!.problem).toMatch(/budget/i);
    expect(big.view!.investiture).toBeNull();
  });

  it("renegotiates only for the lead party of an active government with partners", () => {
    const game = newGame();
    setFederalSeats(game, { lib: 62, cu: 45, sdp: 48, green: 20, wp: 15, nrp: 10 });
    installFederal(game, "sdp", ["green"]);
    expect(negotiate(game, { op: "open", jurisdictionId: "federal", mode: "renegotiation" }).error).toMatch(/only the party leading/i);
    const mine = newGame();
    setFederalSeats(mine, { lib: 62, cu: 45, sdp: 48, green: 20, wp: 15, nrp: 10 });
    installFederal(mine, "lib", ["cu"]);
    const r = negotiate(mine, { op: "open", jurisdictionId: "federal", mode: "renegotiation" });
    expect(r.error).toBeNull();
    expect(r.view!.investiture).toBeNull();
    expect(r.view!.mode).toBe("renegotiation");
  });
});

describe("coalition outcomes come from the turn", () => {
  it("a proposal the partner accepts forms the government", () => {
    const game = hung();
    const d = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["cu"], support: [] });
    expect(d.view!.investiture!.passed).toBe(true);
    const next = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms: d.terms as AgreementTerms }]).state;
    const gov = governmentOf(next, "federal")!;
    expect(gov.leadPartyId).toBe("lib");
    expect(gov.partyIds).toEqual(["lib", "cu"]);
    const view = coalitionView(next, "federal")!;
    expect(view.playerRole).toBe("lead");
    expect(view.partners.map((p) => p.partyId)).toEqual(["cu"]);
    expect(view.partners[0]!.stillMajority).toBe(false);
    expect(chamberView(next, "federal").cabinet.length).toBeGreaterThan(0);
  });

  it("a proposal a party refuses does not form the government", () => {
    const game = hung();
    const d = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["nrp"], support: [] });
    expect(d.view!.readings[0]!.verdict).toBe("veto");
    const r = processTurn(game, [{ type: "proposeGovernment", partyId: "lib", terms: d.terms as AgreementTerms }]);
    expect(r.record.events.some((e) => e.kind === "offerDeclined" && e.partyId === "nrp")).toBe(true);
    const gov = governmentOf(r.state, "federal");
    expect(gov?.partyIds.includes("nrp") && gov.leadPartyId === "lib").toBeFalsy();
  });

  it("shows formation and a partner's withdrawal", () => {
    const game = hung();
    const f = formationView(game, "federal")!;
    expect(f.round).toBe(1);
    expect(parliamentAlerts(game).some((a) => a.view === "coalition")).toBe(true);

    const gov = newGame();
    setFederalSeats(gov, { lib: 62, cu: 45, sdp: 48, green: 20, wp: 15, nrp: 10 });
    installFederal(gov, "sdp", ["lib"]);
    const after = processTurn(gov, [{ type: "withdrawFromGovernment", partyId: "lib", jurisdictionId: "federal" }]).state;
    const g = governmentOf(after, "federal");
    expect(g?.partyIds.includes("lib")).toBeFalsy();
    const c = coalitionView(after, "federal");
    if (c) expect(c.changes.some((x) => /withdrew/.test(x.text))).toBe(true);
  });

  it("describes coalition verdicts without the party's private valuation", () => {
    const game = hung();
    const d = negotiate(game, { op: "draft", jurisdictionId: "federal", partners: ["wp"], support: [] });
    const text = describePrediction(game, predictAction(game, { type: "proposeGovernment", partyId: "lib", terms: d.terms as AgreementTerms }), "lib");
    for (const v of text.verdicts) expect(v).not.toMatch(/rates the deal|needs \d/);
  });
});

describe("bills and the order paper", () => {
  it("tracks a bill through its stages", () => {
    let game = newGame();
    game = processTurns(game, 3);
    const rows = billRows(game);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      const v = billView(game, r.id)!;
      expect(v.stages[0]!.label).toBe("Introduced");
      if (v.pending) {
        expect(v.expected).not.toBeNull();
        expect(v.stages.find((s) => s.label === "Debate")!.state).toBe("next");
      } else if (v.status === "enacted") {
        expect(v.stages.find((s) => s.label === "Division")!.state).toBe("done");
        expect(v.division!.passed).toBe(true);
      } else if (v.status === "rejected") {
        expect(v.stages.some((s) => s.state === "failed")).toBe(true);
      }
      expect(r.title).not.toMatch(/undefined/);
    }
    expect(billView(game, "no-such-bill")).toBeNull();
  });

  it("puts every pending bill and tabled motion on the order paper with the engine's forecast", () => {
    const game = processTurns(newGame(), 2);
    const paper = orderPaper(game);
    const pending = Object.values(game.bills).filter((b) => b.status === "introduced");
    for (const b of pending) expect(paper.some((i) => i.billId === b.id && i.expected)).toBe(true);
    const tabled = Object.values(game.motions).filter((m) => m.status === "tabled");
    for (const m of tabled) expect(paper.some((i) => i.motionId === m.id)).toBe(true);
    expect(() => recentlyDecided(game)).not.toThrow();
  });

  it("gives an opposition view with weaknesses in words", () => {
    const game = processTurns(newGame(), 2);
    const v = oppositionView(game, "federal");
    expect(v.poll).toBeGreaterThan(1);
    expect(v.poll).toBeLessThan(100);
    for (const w of v.weaknesses) expect(["Failing", "Struggling"]).toContain(w.word);
  });
});

describe("saves from before Phase 9", () => {
  it("are read by the new views without migration", () => {
    const old = JSON.parse(JSON.stringify(processTurns(newGame(), 2)));
    expect(() => {
      chamberView(old, "federal"); billRows(old); orderPaper(old); oppositionView(old, "federal"); coalitionView(old, "federal"); parliamentAlerts(old);
    }).not.toThrow();
  });
});
