/**
 * npm run scenario -- [--seed <text>]   (default seed "alpha")
 *
 * A scripted, end-to-end playthrough as the Social Democratic Party. Every
 * decision is submitted as a player action through processTurn — the same
 * path as `npm run play` — so the engine validates and resolves it under the
 * same rules as NPC actions. The script shows:
 *   I.   the opening term (SDP's choices made by its NPC playbook),
 *   II.  coalition talks after the election, negotiated by the player,
 *   III. a policy the player's government passes and pays for, and its delayed
 *        economic, service and political consequences, quarter by quarter,
 *   IV.  governing against a coalition partner until parliamentary support is lost,
 *   V.   life in opposition, while the economy and the enacted policy carry on,
 *   VI.  the crises of the period: economic, state emergencies and scandals,
 *        how the governments responded, the opposition's stands and the news,
 *   VII. the states: their own governments, elections and polls, the SDP's
 *        positions and branches, and a federal health programme the SDP
 *        offered in government (which states joined, and whether they kept to its terms),
 *   VIII. Veridia in the world: the SDP's foreign policy while it leads the
 *        federal government (from the same `foreignDecisions` rules NPC
 *        governments follow), relations, treaties and international news.
 * Crises are never scripted: they emerge from the simulation. Each quarter the
 * SDP's crisis decisions (responses in government, stands in opposition) come
 * from the same function NPC parties use, submitted as player actions.
 * Invariants are checked after every quarter. Outcomes are not scripted and the script adapts to
 * them: if the SDP cannot form or carry a government after the election, sections III and IV are
 * skipped and it goes straight into opposition. With the default seed it governs and then falls; with
 * others it may be re-elected, end up a junior partner or never get back in.
 */
import { parseArgs } from "node:util";
import {
  acceptCounter,
  assessTerms,
  intergovernmentalDecisions,
  BILL_TEMPLATES,
  canActOn,
  ideologyDistance,
  budgetOf,
  federalDeficitToGdp,
  inForceIn,
  nationalService,
  policyStage,
  policyStrength,
  bestProposal,
  checkInvariants,
  crisisDecisions,
  draftTerms,
  getScenario,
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
  type EnactedPolicy,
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
import { renderBudget, renderGroupResponses, renderPolicies } from "./render-economy.js";
import { renderCrisis, renderEventHistory, renderNews, renderPoliticalReport } from "./render-events.js";
import { renderBranches, renderElectionCalendar, renderFederalRelations, renderStatesOverview } from "./render-states.js";
import { renderGeopolitics, renderInternationalNews, renderRelations, renderTreaties } from "./render-world.js";
import { foreignDecisions, turnToDate, VERIDIA } from "../src/simulation/index.js";

const { values } = parseArgs({ options: { seed: { type: "string", default: "alpha" } } });
const ME = "sdp";
let game: GameState = initializeWorld({ seed: values.seed, player: { kind: "existing", partyId: ME } });

const say = (text: string) => console.log(text);
const date = (g: GameState) => g.history.at(-1)?.date ?? "opening";

function isFederal(g: GameState, e: GameEvent): boolean {
  if ("jurisdictionId" in e) return e.jurisdictionId === "federal";
  if ("billId" in e) return g.bills[e.billId]?.jurisdictionId === "federal";
  if ("motionId" in e) return g.motions[e.motionId]?.jurisdictionId === "federal";
  return e.kind === "rebellion" || e.kind === "leaderChanged" || e.kind === "programmeAnswer" || e.kind === "programmeEnded";
}

const CRISIS_EVENTS = new Set(["crisisStarted", "crisisResolved", "crisisResponse", "crisisOpposition", "ministerResigned"]);
const isCrisisAction = (a: Action) => a.type === "respondToCrisis" || a.type === "crisisOpposition";
const FOREIGN = new Set(["proposeAgreement", "answerAgreement", "withdrawAgreement", "sanctions", "ambassador", "diplomaticTalks", "humanitarianAid"]);
/** Veridia's own diplomacy, agreements and ratification votes. */
const involvesVeridia = (g: GameState, e: GameEvent) =>
  (e.kind === "diplomacy" && (e.by === VERIDIA || e.target === VERIDIA)) || e.kind === "ratificationVote" ||
  (e.kind === "agreementUpdate" && (g.world.agreements.find((a) => a.id === e.agreementId)?.parties.includes(VERIDIA) ?? false));

/**
 * Advance one quarter with the player's actions, plus the SDP's crisis decisions unless the
 * actions already include some; print the player's outcomes, federal events and crisis events.
 */
function advance(actions: Action[], opts: { quiet?: boolean } = {}): GameEvent[] {
  const crisis = actions.some(isCrisisAction) ? [] : crisisDecisions(game, getScenario(game.scenarioId), game.parties[ME]!);
  const foreign = actions.some((a) => FOREIGN.has(a.type)) ? [] : (({ free, counted }) => [...free, ...counted])(foreignDecisions(game, ME));
  const r = processTurn(game, [...actions, ...crisis, ...foreign]);
  game = r.state;
  const problems = checkInvariants(game);
  if (problems.length) throw new Error(`Invariant violated in ${date(game)}:\n- ${problems.join("\n- ")}`);
  const federal = r.record.events.filter((e) => (isFederal(game, e) || involvesVeridia(game, e)) && !(e.kind === "billVote" && game.bills[e.billId]?.kind === "budget" && e.result.passed));
  if (!opts.quiet) {
    say(`\n▸ ${r.record.date}`);
    for (const o of r.record.actions.filter((x) => x.action.partyId === ME)) {
      say(`  You: ${describeAction(game, o.action)} ${o.status === "applied" ? "✓" : `✗ rejected: ${o.reason}`}`);
    }
    for (const e of federal) if (!CRISIS_EVENTS.has(e.kind) && (e.kind !== "amendmentVote" || e.partyId === ME)) say(`  ${describeEvent(game, e)}`);
  }
  for (const e of r.record.events) {
    if (e.kind === "crisisStarted" || e.kind === "crisisResolved" || e.kind === "ministerResigned" || ("partyId" in e && e.partyId === ME && CRISIS_EVENTS.has(e.kind))) {
      say(`  ${opts.quiet ? `${r.record.date} ` : ""}${describeEvent(game, e)}`);
    }
  }
  return federal;
}

/** The SDP's own NPC playbook: used for quarters the scenario does not script. */
const playbook = () => npcActions(game, true).filter((a) => a.partyId === ME);

const satisfaction = (p: string) => game.federal.government?.partnerSatisfaction[p];
const governing = () => game.federal.government?.leadPartyId === ME && game.federal.government.status === "active";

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
// A two-party majority with the Liberals is worth a try before relying on a minority again.
let session = startNegotiation(draftTerms(game, "federal", ME, ["lib"]));
if (attempt("You want a stable majority, so you open talks with the Liberals (SDP + LIB):", session.terms)) terms = session.terms;
else if (!assessTerms(game, session.terms, "lib").accepts) {
  session = acceptCounter(game, session, "lib");
  // The script follows an SDP-led government, so a demand to lead it is refused.
  if (session.terms.headPartyId === ME && attempt(`The Liberals make demands; you accept them (${session.log.at(-1)}):`, session.terms)) terms = session.terms;
}
if (!terms) {
  const old = draftTerms(game, "federal", ME, ["wp"], ["green"]);
  if (attempt("No deal. You try to renew the outgoing arrangement (SDP + WP, Green support):", old)) terms = old;
}
if (!terms) {
  terms = bestProposal(game, "federal", ME);
  if (terms) attempt("You settle for the best arrangement on offer:", terms);
}
// The script adapts to what happens: without a government of its own the SDP goes straight to opposition (section V).
let policy: EnactedPolicy | undefined;
let service: "health" | "education" | "housing" = "health";
let row = (): string => "";
if (!terms) say("\nNo arrangement commands a majority with the SDP at its head. The SDP will not lead the next government.");
else {
  say("\nYou propose the government and whip your MPs to vote for it.");
  advance([
    { type: "proposeGovernment", partyId: ME, terms },
    { type: "setWhip", partyId: ME, target: { kind: "investiture", jurisdictionId: "federal" }, choice: "yes" },
  ]);
}
const formed = game.federal.government;
const leading = !!terms && formed?.leadPartyId === ME && formed.status === "active";
if (terms && !leading) say("\nThe proposal fell short: a partner turned the offer down or the investiture failed. The SDP's term as the governing party is over.");
if (leading && formed) {
say(renderGovernment(game, "federal"));
const partner = formed.partyIds.find((p) => p !== ME) ?? formed.supportPartyIds[0]!;

// ─── III. A funded policy and its consequences ──────────────────────────────────
say(section("III. A funded policy and its consequences"));
const flagshipId = ["hospital-investment", "schools-skills", "affordable-housing"].find((t) => !inForceIn(game, "federal", t, game.turn + 1))!;
say(`Your flagship: the ${flagshipId} bill. To pay for it you also raise income tax by half a point.` +
  "\nThe tax rise is a budget decision and applies at once; the programme starts only after enactment and preparation.");
advance([
  { type: "introduceBill", partyId: ME, jurisdictionId: "federal", templateId: flagshipId },
  { type: "adjustTax", partyId: ME, jurisdictionId: "federal", tax: "incomeTax", change: 0.5 },
]);
const flagship = Object.values(game.bills).find((b) => b.sponsorPartyId === ME && b.templateId === flagshipId && b.status === "introduced")!;
say(renderBill(game, flagship));
say(renderGroupResponses(game));
advance([{ type: "setWhip", partyId: ME, target: { kind: "bill", billId: flagship.id }, choice: "yes" }]);
const decided = game.bills[flagship.id]!;
say(`  Status history: ${decided.statusHistory.map((h) => h.status).join(" → ")}`);
policy = game.policies.find((p) => p.billId === flagship.id);
service = flagship.effects.spending.health ? "health" : flagship.effects.spending.education ? "education" : "housing";
if (policy) {
  say(`  Enacted ${date(game)}; implementation begins quarter ${policy.startTurn}, full strength ${policy.effects.rampQuarters} quarters later.`);
}
row = () => {
  if (!policy) return "";
  const p = game.policies.find((x) => x.billId === flagship.id)!;
  const dept = (budgetOf(game, "federal").spending[service] ?? 0) * 100;
  return `${policyStage(p, game.turn).padEnd(10)} ${(Math.round(policyStrength(p, game.turn) * 100) + "%").padStart(4)}  ${service} spending ${dept.toFixed(2)}% of GDP · ` +
    `capacity ${nationalService(game, service, "capacity").toFixed(1)} · quality ${nationalService(game, service, "quality").toFixed(1)} · ` +
    `satisfaction ${nationalService(game, service, "satisfaction").toFixed(1)} · deficit ${(federalDeficitToGdp(game) * 100).toFixed(1)}% · approval ${game.federal.approval.toFixed(1)}%`;
};
say(`  ${row()}`);

// ─── IV. Governing against your partner ─────────────────────────────────────────
say(section(`IV. Governing against your partner (${short(game, partner)})`));
say(`You now push the SDP's own agenda, over ${short(game, partner)}'s objections, while the flagship is implemented.` +
  "\nPartner satisfaction falls with every bill passed against its vote, with its polling, and with sour relations." +
  `\nEach quarter ends with the flagship's progress: its stage, ${service} capacity (slow to build), quality, satisfaction, the deficit and approval.`);
// The SDP's own agenda, most objectionable to the partner first: bills close to the SDP and far from the partner.
const sdp = game.parties[ME]!.ideology;
const partnerIdeology = game.parties[partner]!.ideology;
const agenda = BILL_TEMPLATES
  .filter((t) => canActOn("federal", t.area) && ideologyDistance(t.ideology, sdp) < 0.6)
  .sort((a, b) => (ideologyDistance(b.ideology, partnerIdeology) - ideologyDistance(b.ideology, sdp)) - (ideologyDistance(a.ideology, partnerIdeology) - ideologyDistance(a.ideology, sdp)))
  .map((t) => t.id);
for (let q = 0; q < 24 && governing(); q++) {
  const actions: Action[] = [];
  // In its first quarter the government also offers the states a joint health programme (a conditional grant).
  if (q === 0) {
    actions.push({ type: "proposeProgramme", partyId: ME, department: "health", grant: 0.3 });
    say("  You offer the states a federal health programme: 0.3pp of each member state's GDP a year, if it adds 0.15pp of its own.");
  }
  // The quarter after, the SDP's own state governments answer it under the NPC rule (the stance used for every state).
  if (q === 1) {
    const answers = intergovernmentalDecisions(game, getScenario(game.scenarioId), game.parties[ME]!).filter((a) => a.type === "answerProgramme");
    actions.push(...answers);
    if (answers.length) say(`  Your ${answers.length} state government(s) answer the health programme invitation.`);
  }
  // The next agenda item that is not law, not before parliament, and not defeated in the last two years.
  const next = agenda.find((t) => !inForceIn(game, "federal", t, game.turn + 1) &&
    !Object.values(game.bills).some((b) => b.templateId === t && b.jurisdictionId === "federal" &&
      (b.status === "introduced" || (b.status === "rejected" && game.turn - b.introducedTurn < 8))));
  if (next) actions.push({ type: "introduceBill", partyId: ME, jurisdictionId: "federal", templateId: next });
  for (const b of Object.values(game.bills)) {
    if (b.status === "introduced" && b.jurisdictionId === "federal" && b.sponsorPartyId === ME) actions.push({ type: "setWhip", partyId: ME, target: { kind: "bill", billId: b.id }, choice: "yes" });
  }
  const before = satisfaction(partner);
  advance(actions);
  const after = satisfaction(partner);
  if (before !== undefined && after !== undefined) say(`  ${short(game, partner)} satisfaction ${Math.round(before)} → ${Math.round(after)}`);
  say(`  Flagship: ${row()}`);
  if (q === 7) say(renderGroupResponses(game));
}
say(renderBudget(game, "federal"));
say(`\nThe government: ${governmentLine(game, "federal")}`);
}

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
  say("\nIn opposition you appoint a shadow cabinet, scrutinise the budget and propose an alternative policy." +
    "\nYou cannot change government spending: the engine rejects it as it would for any opposition party.");
  const alternative = ["social-security", "affordable-housing", "public-transport", "tax-fairness"].find((t) => !inForceIn(game, "federal", t, game.turn + 1)) ?? "fair-wages";
  advance([
    { type: "appointShadowCabinet", partyId: ME, jurisdictionId: "federal", appointments: null },
    { type: "scrutinizeSpending", partyId: ME, jurisdictionId: "federal" },
    { type: "introduceBill", partyId: ME, jurisdictionId: "federal", templateId: alternative },
    { type: "adjustSpending", partyId: ME, jurisdictionId: "federal", department: "health", change: 0.2 },
  ]);
  advance([
    { type: "askQuestion", partyId: ME, jurisdictionId: "federal", area: "healthcare" },
    { type: "tableMotion", partyId: ME, jurisdictionId: "federal", kind: "inquiry", area: "nationalTaxation" },
  ]);
  for (let q = 0; q < 4; q++) advance([], { quiet: true });
}
say("\nThe economy and your policies outlive your government:");
if (policy) {
  const p = game.policies.find((x) => x.billId === policy.billId)!;
  say(`  ${p.title}: ${policyStage(p, game.turn)}, ${service} quality ${nationalService(game, service, "quality").toFixed(1)}, satisfaction ${nationalService(game, service, "satisfaction").toFixed(1)}`);
}
say(renderPolicies(game, "federal"));

say(section("Government history (federal)"));
for (const r of game.governmentHistory.filter((h) => h.jurisdictionId === "federal")) {
  const span = `${r.formedTurn}–${r.endedTurn ?? "now"}`;
  say(`  ${span.padEnd(8)} ${r.partyIds.map((p) => short(game, p)).join("+")}${r.supportPartyIds.length ? ` (supported by ${r.supportPartyIds.map((p) => short(game, p)).join("+")})` : ""}` +
    ` — ${r.endReason ?? "in office"}${r.changes.length ? `; ${r.changes.map((c) => `q${c.turn}: ${c.description}`).join("; ")}` : ""}`);
}
// ─── VI. Crises, news and public attention ──────────────────────────────────────
say(section("VI. Crises, news and public attention"));
say("None of these crises was scripted: each was triggered by conditions in the simulation (a downturn, a weak" +
  "\nintegrity record, a state's flood risk), lasted while those conditions held, and ended through responses or recovery.");
const pick = (test: (c: GameState["crises"][number]) => boolean) =>
  game.crises.filter(test).sort((a, b) => b.peakSeverity - a.peakSeverity)[0];
const showcase = [
  ["An economic crisis", pick((c) => c.category === "economic" || c.category === "international")],
  ["A state emergency", pick((c) => c.category === "disaster" && c.jurisdictionId !== "federal")],
  ["A political scandal", pick((c) => c.category === "political")],
] as const;
for (const [label, c] of showcase) say(c ? `\n${label}:${renderCrisis(game, c)}` : `\n${label}: none in this run (try another --seed).`);
say(renderEventHistory(game));
say(renderNews(game, 2));
say(renderPoliticalReport(game));

// ─── VII. The states ────────────────────────────────────────────────────────────
say(section("VII. The states"));
say("Each state has its own assembly, election calendar, government and opposition. The SDP's position differs from state to state," +
  "\nand its state branches campaign on their own manifestos with their own money.");
say(renderStatesOverview(game));
say(renderBranches(game, ME));
say(renderElectionCalendar(game));
say(renderFederalRelations(game));
const verdicts = game.history.flatMap((r) => r.events).filter((e) => e.kind === "stateElectionVerdict" && e.partyId === ME);
say(`\nWhat state elections did to the SDP nationally (${verdicts.length} notable swings):`);
for (const e of verdicts.slice(-6)) say(`  ${describeEvent(game, e)}`);

// ─── VIII. Veridia in the world ─────────────────────────────────────────────────
say(section("VIII. Veridia in the world"));
say("Foreign affairs are federal: whichever party leads the federal government conducts them, under the same rules as every" +
  "\nforeign government. Parliament ratifies agreements; the opposition questions the government on foreign affairs.");
const mine = game.history.flatMap((r) => r.events).filter((e) =>
  (e.kind === "diplomacy" && e.by === VERIDIA && e.move !== "talks") || (e.kind === "agreementUpdate" && e.status !== "proposed" && involvesVeridia(game, e)));
say(`\nVeridia's agreements and diplomatic acts (routine talks aside): ${mine.length}`);
for (const e of mine.slice(-8)) say(`  ${turnToDate(e.turn, game.startYear).label} ${describeEvent(game, e)}`);
say(renderRelations(game));
say(renderTreaties(game));
say(renderGeopolitics(game));
say(renderInternationalNews(game, 8));

say(`\nCredibility: ${Object.values(game.parties).map((p) => `${p.shortName} ${Math.round(p.credibility)}`).join(", ")}`);
say(`All invariants held for ${game.turn} quarters.`);
