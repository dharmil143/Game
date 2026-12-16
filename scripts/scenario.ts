/**
 * npm run scenario -- [--seed <text>]   (default seed "theta")
 *
 * A scripted, end-to-end playthrough as the Social Democratic Party. Every
 * decision is submitted as a player action through processTurn — the same
 * path as `npm run play` — so the engine validates and resolves it under the
 * same rules as NPC actions. The script shows:
 *   I.   the opening term (SDP's choices made by its NPC playbook),
 *   II.  coalition talks after the election, negotiated by the player,
 *   III. legislation passed by the player's government,
 *   IV.  governing against a coalition partner until parliamentary support is lost,
 *   V.   life in opposition.
 * Invariants are checked after every quarter. Outcomes are not scripted: with
 * the default seed the SDP ends in opposition; with others it may be re-elected
 * or end up a junior partner (try --seed veridia, gamma or alpha).
 */
import { parseArgs } from "node:util";
import {
  acceptCounter,
  assessTerms,
  bestProposal,
  checkInvariants,
  draftTerms,
  initializeWorld,
  investitureVote,
  npcActions,
  partyStatus,
  processTurn,
  responses,
  startNegotiation,
  validateTerms,
  type Action,
  type AgreementTerms,
  type GameEvent,
  type GameState,
} from "../src/simulation/index.js";
import {
  describeAction,
  describeEvent,
  governmentLine,
  renderAssessment,
  renderBill,
  renderGovernment,
  renderLegislature,
  renderTerms,
  section,
  short,
  statusLabel,
} from "./render.js";

const { values } = parseArgs({ options: { seed: { type: "string", default: "theta" } } });
const ME = "sdp";
let game: GameState = initializeWorld({ seed: values.seed, player: { kind: "existing", partyId: ME } });

const say = (text: string) => console.log(text);
const date = (g: GameState) => g.history.at(-1)?.date ?? "opening";

function isFederal(g: GameState, e: GameEvent): boolean {
  if ("jurisdictionId" in e) return e.jurisdictionId === "federal";
  if ("billId" in e) return g.bills[e.billId]?.jurisdictionId === "federal";
  if ("motionId" in e) return g.motions[e.motionId]?.jurisdictionId === "federal";
  return e.kind === "rebellion" || e.kind === "leaderChanged";
}

/** Advance one quarter with the player's actions; print the player's outcomes and federal events. */
function advance(actions: Action[], opts: { quiet?: boolean } = {}): GameEvent[] {
  const r = processTurn(game, actions);
  game = r.state;
  const problems = checkInvariants(game);
  if (problems.length) throw new Error(`Invariant violated in ${date(game)}:\n- ${problems.join("\n- ")}`);
  const federal = r.record.events.filter((e) => isFederal(game, e) && !(e.kind === "billVote" && game.bills[e.billId]?.kind === "budget" && e.result.passed));
  if (!opts.quiet) {
    say(`\n▸ ${r.record.date}`);
    for (const o of r.record.actions.filter((x) => x.action.partyId === ME)) {
      say(`  You: ${describeAction(game, o.action)} ${o.status === "applied" ? "✓" : `✗ rejected: ${o.reason}`}`);
    }
    for (const e of federal) if (e.kind !== "amendmentVote" || e.partyId === ME) say(`  ${describeEvent(game, e)}`);
  }
  return federal;
}

/** The SDP's own NPC playbook: used for quarters the scenario does not script. */
const playbook = () => npcActions(game, true).filter((a) => a.partyId === ME);

const satisfaction = (p: string) => game.federal.government?.partnerSatisfaction[p];

// ─── I. The opening term ────────────────────────────────────────────────────────
say(section("I. The opening term"));
say(`You lead the SDP, the largest party. You govern with the Workers' Party, sustained by the Greens.\n${renderLegislature(game, "federal")}`);
say("\nFor the first three years the SDP follows its standard playbook (the NPC rules); headlines only:");
while (game.federal.government?.status === "active") {
  const events = advance(playbook(), { quiet: true });
  for (const e of events) {
    if (["billVote", "governmentFell", "coalitionWithdrawal", "electionHeld", "renegotiation"].includes(e.kind)) say(`  ${date(game)} ${describeEvent(game, e)}`);
  }
}

// ─── II. Coalition talks ────────────────────────────────────────────────────────
say(section("II. Coalition talks"));
say(renderLegislature(game, "federal"));
const attempt = (label: string, terms: AgreementTerms) => {
  say(`\n${label}\n${renderTerms(game, terms)}`);
  for (const a of responses(game, startNegotiation(terms))) say(renderAssessment(game, a));
  const inv = investitureVote(game, terms, game.turn + 1);
  say(`  Predicted investiture: ${inv.passed ? "passes" : "fails"} ${inv.yes}–${inv.no}`);
  return inv.passed && responses(game, startNegotiation(terms)).every((a) => a.accepts) && !validateTerms(game, terms, "formation");
};

let terms: AgreementTerms | null = null;
const old = draftTerms(game, "federal", ME, ["wp"], ["green"]);
if (attempt("You first try to renew the outgoing arrangement (SDP + WP, Green support):", old)) terms = old;
if (!terms) {
  let session = startNegotiation(draftTerms(game, "federal", ME, ["lib"]));
  if (attempt("Not enough. You open talks with the Liberals instead (SDP + LIB):", session.terms)) terms = session.terms;
  else if (!assessTerms(game, session.terms, "lib").accepts) {
    session = acceptCounter(game, session, "lib");
    if (attempt(`The Liberals make demands; you accept them (${session.log.at(-1)}):`, session.terms)) terms = session.terms;
  }
}
if (!terms) {
  terms = bestProposal(game, "federal", ME);
  if (terms) attempt("You settle for the best arrangement on offer:", terms);
}
if (!terms) throw new Error("No viable government for the SDP in this seed; try another --seed.");
say("\nYou propose the government and whip your MPs to vote for it.");
advance([
  { type: "proposeGovernment", partyId: ME, terms },
  { type: "setWhip", partyId: ME, target: { kind: "investiture", jurisdictionId: "federal" }, choice: "yes" },
]);
const formed = game.federal.government;
if (!formed || formed.leadPartyId !== ME || formed.status !== "active") {
  throw new Error("The SDP's proposal did not pass; the scenario assumes it does for this seed.");
}
say(renderGovernment(game, "federal"));
const partner = formed.partyIds.find((p) => p !== ME) ?? formed.supportPartyIds[0]!;

// ─── III. Legislating ───────────────────────────────────────────────────────────
say(section("III. Legislating"));
say("Your flagship bill: the Public Hospitals Investment Act. Its effects begin only at its implementation date.");
advance([{ type: "introduceBill", partyId: ME, jurisdictionId: "federal", templateId: "hospital-investment" }]);
const flagship = Object.values(game.bills).find((b) => b.sponsorPartyId === ME && b.templateId === "hospital-investment" && b.status === "introduced")!;
say(renderBill(game, flagship));
advance([{ type: "setWhip", partyId: ME, target: { kind: "bill", billId: flagship.id }, choice: "yes" }]);
const decided = game.bills[flagship.id]!;
say(`  Status history: ${decided.statusHistory.map((h) => h.status).join(" → ")}`);
const policy = game.policies.find((p) => p.billId === flagship.id);
if (policy) say(`  Enacted. Health indicators start improving from quarter ${policy.startTurn} (now ${game.turn}).`);

// ─── IV. Governing against your partner ─────────────────────────────────────────
say(section(`IV. Governing against your partner (${short(game, partner)})`));
say(`You now push the SDP's own agenda with left-wing votes, over ${short(game, partner)}'s objections.` +
  "\nPartner satisfaction falls with every bill passed against its vote, with its polling, and with sour relations.");
const agenda = ["tax-fairness", "fair-wages", "clean-energy", "schools-skills", "nature-protection", "tax-fairness", "fair-wages", "schools-skills"];
let i = 0;
const governing = () => game.federal.government?.leadPartyId === ME && game.federal.government.status === "active";
for (let q = 0; q < 24 && governing(); q++) {
  const actions: Action[] = [];
  const next = agenda[i % agenda.length]!;
  const pending = Object.values(game.bills).some((b) => b.status === "introduced" && b.templateId === next && b.jurisdictionId === "federal");
  if (!pending) {
    actions.push({ type: "introduceBill", partyId: ME, jurisdictionId: "federal", templateId: next });
    i++;
  }
  for (const b of Object.values(game.bills)) {
    if (b.status === "introduced" && b.jurisdictionId === "federal" && b.sponsorPartyId === ME) actions.push({ type: "setWhip", partyId: ME, target: { kind: "bill", billId: b.id }, choice: "yes" });
  }
  const before = satisfaction(partner);
  advance(actions);
  const after = satisfaction(partner);
  if (before !== undefined && after !== undefined) say(`  ${short(game, partner)} satisfaction ${Math.round(before)} → ${Math.round(after)}`);
}
say(`\nThe government: ${governmentLine(game, "federal")}`);

// ─── V. Into opposition ─────────────────────────────────────────────────────────
say(section("V. After the fall"));
const forming = () => game.federal.government?.status !== "active";
for (let q = 0; q < 6 && forming(); q++) {
  say("Coalition talks: the SDP tries to form a government again (its playbook proposes the best deal it can find).");
  advance(playbook());
}
say(`\n${renderLegislature(game, "federal")}`);
const status = partyStatus(game, ME, "federal");
say(`\nThe SDP's federal status: ${statusLabel(game, ME, "federal").toUpperCase()}`);
if (status !== "governing") {
  say("\nIn opposition you appoint a shadow cabinet and hold the new government to account.");
  advance([
    { type: "appointShadowCabinet", partyId: ME, jurisdictionId: "federal", appointments: null },
    { type: "askQuestion", partyId: ME, jurisdictionId: "federal", area: "healthcare" },
    { type: "scrutinizeSpending", partyId: ME, jurisdictionId: "federal" },
  ]);
  advance([
    { type: "askQuestion", partyId: ME, jurisdictionId: "federal", area: "laborStandards" },
    { type: "tableMotion", partyId: ME, jurisdictionId: "federal", kind: "inquiry", area: "nationalTaxation" },
  ]);
  advance([]);
}

say(section("Government history (federal)"));
for (const r of game.governmentHistory.filter((h) => h.jurisdictionId === "federal")) {
  const span = `${r.formedTurn}–${r.endedTurn ?? "now"}`;
  say(`  ${span.padEnd(8)} ${r.partyIds.map((p) => short(game, p)).join("+")}${r.supportPartyIds.length ? ` (supported by ${r.supportPartyIds.map((p) => short(game, p)).join("+")})` : ""}` +
    ` — ${r.endReason ?? "in office"}${r.changes.length ? `; ${r.changes.map((c) => `q${c.turn}: ${c.description}`).join("; ")}` : ""}`);
}
say(`\nCredibility: ${Object.values(game.parties).map((p) => `${p.shortName} ${Math.round(p.credibility)}`).join(", ")}`);
say(`All invariants held for ${game.turn} quarters.`);
