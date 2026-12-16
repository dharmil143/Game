/**
 * Validation of Veridia's foreign-affairs actions. Foreign affairs are a
 * federal power: only the party leading an active federal government may act,
 * and no state government ever can. Beyond that, the same `actProblem` rules
 * apply as to every foreign government.
 */
import { getScenario } from "../../config/index.js";
import { FEDERAL, VERIDIA, type Action, type GameState } from "../../model/types.js";
import { governmentOf } from "../../selectors.js";
import { streamFor } from "../../core/rng.js";
import { actOf, actionOf, actProblem, assessAgreement, draftAgreement, foreignPolicyChoice, ratificationVote } from "./diplomacy.js";

export function foreignActionProblem(game: GameState, a: Action): string | null {
  const gov = governmentOf(game, FEDERAL);
  if (gov?.leadPartyId !== a.partyId) return "only the party leading the federal government conducts foreign policy";
  if (gov.status !== "active") return "a caretaker government does not make new foreign commitments";
  if (a.type === "answerAgreement") {
    const ag = game.world.agreements.find((x) => x.id === a.agreementId);
    return ag?.status === "offered" && ag.parties.includes(VERIDIA) ? null : "no such offer awaiting an answer";
  }
  const act = actOf(a);
  return act ? actProblem(game, getScenario(game.scenarioId), VERIDIA, act) : "not a foreign-affairs action";
}

/**
 * Foreign policy of an NPC party leading Veridia's federal government: the same
 * `foreignPolicyChoice` rules as every foreign government (one act a quarter),
 * and answers to foreign offers from `assessAgreement` and the predicted
 * ratification vote. Draws come from Veridia's own "foreign" stream.
 */
export function foreignDecisions(game: GameState, partyId: string): { free: Action[]; counted: Action[] } {
  const gov = governmentOf(game, FEDERAL);
  if (gov?.leadPartyId !== partyId || gov.status !== "active") return { free: [], counted: [] };
  const config = getScenario(game.scenarioId);
  const free: Action[] = [];
  for (const ag of game.world.agreements) {
    if (ag.status !== "offered" || !ag.parties.includes(VERIDIA)) continue;
    const draft = { kind: ag.kind, proposer: ag.proposer, counterpartId: VERIDIA, depth: ag.terms.tariffCut };
    const accept = assessAgreement(game, config, VERIDIA, draft, ag.proposer).accepts && ratificationVote(game, config, ag).passed;
    free.push({ type: "answerAgreement", partyId, agreementId: ag.id, accept });
  }
  const act = foreignPolicyChoice(game, config, VERIDIA, streamFor(game.seed, game.turn + 1, "foreign", VERIDIA));
  let counted: Action[] = [];
  if (act && act.move === "propose") {
    // Only propose what parliament would ratify.
    const ag = draftAgreement(game, act.draft, game.turn + 1, "proposed");
    if (ratificationVote(game, config, ag).passed) counted = [actionOf(partyId, act)].filter((a): a is Action => a !== null);
  } else if (act) counted = [actionOf(partyId, act)].filter((a): a is Action => a !== null);
  return { free, counted };
}
