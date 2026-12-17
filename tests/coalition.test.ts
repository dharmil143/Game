import { describe, expect, it } from "vitest";
import { ideologyDistance, seatsOf } from "../src/simulation/index.js";
import { newGame } from "./helpers.js";

// Coalition building itself (assessTerms, bestProposal, investiture) is covered in negotiation.test.ts and
// government.test.ts; this file keeps the basics.
describe("coalition basics", () => {
  it("measures ideology distance on both axes", () => {
    expect(ideologyDistance({ economic: 0, social: 0 }, { economic: 0.3, social: 0.4 })).toBeCloseTo(0.5, 10);
    expect(ideologyDistance({ economic: 0.2, social: -0.1 }, { economic: 0.2, social: -0.1 })).toBe(0);
  });

  it("gives the opening federal government a parliamentary majority (with its support parties)", () => {
    const game = newGame();
    const gov = game.federal.government!;
    expect(gov.kind).toBe("majority");
    expect(seatsOf(game, "federal", [...gov.partyIds, ...gov.supportPartyIds])).toBeGreaterThanOrEqual(game.federal.parliament.majority);
    expect(gov.leadPartyId).toBe("sdp");
  });
});
