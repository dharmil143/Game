import { describe, expect, it } from "vitest";
import { actionLimit, availableActions, PARAMS, processTurn, suggestedMoves } from "../src/simulation/index.js";
import { firstQuarterGuide, groupMoves } from "../src/presentation/index.js";
import { newGame } from "./helpers.js";

describe("the first-quarter guide", () => {
  it("walks a new game through one turn, drawn from the party's own position", () => {
    const g = newGame("guide", { kind: "existing", partyId: "lib" });
    const guide = firstQuarterGuide(g, 7)!;
    expect(guide).not.toBeNull();
    expect(guide.steps.map((s) => s.title)).toEqual(["See where you stand", "Deal with what is due", "Choose your moves", "End the quarter", "Know what you play for"]);
    const seats = g.federal.parliament.seats.lib!;
    expect(guide.steps[0]!.text).toContain(`${seats} of ${g.federal.parliament.totalSeats} seats`);
    expect(guide.steps[2]!.text).toContain(`${actionLimit("federal")} federal or party moves`);
    expect(guide.steps[2]!.text).toContain("suggest 7 moves");
    expect(guide.steps[4]!.text).toContain(`${PARAMS.goals.campaignQuarters / 4} years`);
    for (const step of guide.steps) expect(step.view === null).toBe(step.link === null);
  });

  it("words the leading party's role as leading the government", () => {
    const g = newGame("guide");
    const lead = g.federal.government!.leadPartyId;
    expect(firstQuarterGuide(g, 0, lead)!.steps[0]!.text).toContain("you lead the government");
    expect(firstQuarterGuide(g, 0, lead)!.steps[2]!.text).toContain("nothing to suggest");
  });

  it("is gone once a quarter has been played", () => {
    const g = processTurn(newGame("guide"), [], { autopilot: true }).state;
    expect(firstQuarterGuide(g, 3)).toBeNull();
  });
});

describe("grouping moves", () => {
  const row = (type: string, place: string, label = `${type} in ${place}`) => ({ action: { type }, place, label });

  it("folds moves of one kind into a group where the first one was, keeping the order", () => {
    const groups = groupMoves([row("appointShadowCabinet", "Federal"), row("introduceBill", "Federal"), row("appointShadowCabinet", "Highlands"), row("appointShadowCabinet", "Westland")]);
    expect(groups.map((x) => x.title)).toEqual(["Appoint shadow cabinets", "introduceBill in Federal"]);
    expect(groups[0]!.places).toBe("Federal, Highlands and Westland");
    expect(groups[0]!.moves.map((m) => m.place)).toEqual(["Federal", "Highlands", "Westland"]);
    expect(groups.flatMap((x) => x.moves)).toHaveLength(4);
  });

  it("names an unfamiliar kind by its first move, and lists a place once", () => {
    const [group] = groupMoves([row("somethingNew", "Federal", "Do a thing"), row("somethingNew", "Federal", "Do another")]);
    expect(group!.title).toBe("Do a thing, and 1 more like it");
    expect(group!.places).toBe("Federal");
  });

  it("turns an opening quarter's long list of suggestions into fewer decisions", () => {
    const g = newGame("a1", { kind: "existing", partyId: "lib" });
    const moves = suggestedMoves(g, "lib", availableActions(g, "lib")).map((s) => ({ action: s.action, place: s.option.jurisdictionId, label: s.option.key }));
    const groups = groupMoves(moves);
    expect(groups.length).toBeLessThan(moves.length);
    expect(new Set(groups.flatMap((x) => x.moves))).toEqual(new Set(moves));
  });
});
