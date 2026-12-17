/**
 * npm run play -- [--seed <text>] [--load <file>]
 *
 * Interactive CLI. You lead one party. Each quarter you may queue up to
 * PARAMS.actions.maxActionsPerParty federal and party actions, plus
 * PARAMS.states.maxStateActions in each state (answering coalition offers and
 * programme invitations and foreign offers and whipping your MPs are free), then advance the quarter and read what
 * happened. The party menu explains your party's internal politics (leadership,
 * factions, candidates, members, money) and offers the actions open to you,
 * each with its predicted cost and consequences; you lead the party, but its
 * factions and politicians follow the same rules as everyone else's. The menus offer only what your position allows, and every
 * queued action is checked by the engine's own validator before you commit.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import {
  acceptCounter,
  availableActions,
  plannedCampaigns,
  plannedQuestions,
  type CampaignPlan,
  type StandingOrders,
  type ActionCategory,
  type ActionOption,
  allowedPriorities,
  applyDemand,
  BILL_TEMPLATES,
  budgetQuarterNext,
  candidateMoves,
  conductVote,
  createBudgetBill,
  createRepealBill,
  billStance,
  implementationCapacity,
  investitureThreshold,
  liveAct,
  opposedTemplates,
  packageProblem,
  repealableActs,
  repealProblem,
  responsibleMinister,
  supplyStance,
  toleranceStance,
  canActOn,
  factionReaction,
  flipCost,
  positionOutcome,
  positionProblem,
  movedIdeology,
  deserializeGame,
  SaveError,
  draftTerms,
  endNegotiation,
  formationOf,
  governmentOf,
  initializeWorld,
  investitureVote,
  jurisdictionIds,
  legislatureOf,
  levelOf,
  NewPartySchema,
  PARAMS,
  partiesOf,
  POLICY_AREAS,
  processTurn,
  responses,
  serializeGame,
  startNegotiation,
  statesOf,
  validateActions,
  validateTerms,
  budgetOf,
  departmentsFor,
  fiscalImpact,
  inForceIn,
  spendingChangePp,
  taxRate,
  taxesFor,
  crisisMoveImpact,
  crisisMoveProblem,
  definitionOf,
  findCrisis,
  getScenario,
  responseProblem,
  responseSpending,
  unresolved,
  CRISIS_MOVES,
  RESPONSE_IDS,
  RESPONSES,
  type Action,
  type AgreementTerms,
  type GameState,
  type JurisdictionId,
  type NegotiationSession,
  type PlayerChoice,
  type PolicyArea,
} from "../src/simulation/index.js";
import {
  billLine,
  describeAction,
  governmentLine,
  place,
  renderAssessment,
  renderBusiness,
  renderFormation,
  renderGovernment,
  renderLegislature,
  renderOverview,
  renderPlayerStatus,
  renderRecentLaws,
  renderStates,
  renderTerms,
  renderTurnReport,
  MOVE_LABELS,
  money,
  person,
  short,
  statusLabel,
} from "./render.js";
import {
  renderBudget,
  renderGroupResponses,
  renderNationalEconomy,
  renderPolicies,
  renderServices,
  renderStateEconomies,
  renderStateEconomy,
} from "./render-economy.js";
import { crisisLabel, renderCrisis, renderCrises, renderEventHistory, renderNews, renderPoliticalReport } from "./render-events.js";
import {
  pendingForVeridia,
  relationLabel,
  renderCountryProfile,
  renderForeignGovernments,
  renderGeopolitics,
  renderInternationalEconomy,
  renderInternationalNews,
  renderRelations,
  renderTrade,
  renderTreaties,
  renderWorldOverview,
} from "./render-world.js";
import {
  AGREEMENT_KINDS,
  agreementAccepted,
  agreementVerdicts,
  aidRoom,
  draftAgreement,
  foreignActionProblem,
  foreignIds,
  nationalGdp,
  ratificationVote,
  relationOf,
  VERIDIA,
  type AgreementDraft,
  type AgreementKind,
} from "../src/simulation/index.js";
import { agreementLabel, nation, organisationName } from "./render.js";
import { renderCampaignReport, renderObjectives, renderScoreboard } from "./render-goals.js";
import { renderBranches, renderElectionCalendar, renderFederalRelations, renderStateDetail, renderStatesOverview } from "./render-states.js";
import {
  renderCandidates,
  renderDisputes,
  renderFactions,
  renderFinances,
  renderInterests,
  renderLeadership,
  renderMembership,
  renderPartyHistory,
  renderPartyOverview,
  renderPoliticianCareer,
  renderPoliticians,
  renderStateLeadership,
} from "./render-party.js";
import {
  PROGRAMME_AREAS,
  actionJurisdiction,
  actionCost,
  actionLimit,
  challengeImpact,
  challengeProblem,
  commitment,
  fundsInState,
  grievance,
  programmeStance,
  proposeProblem,
  type DepartmentId,
  backing,
  campaignRoom,
  challengeLeaderProblem,
  concessionEffects,
  concessionProblem,
  consultedRecently,
  contenders,
  contestShares,
  effectiveDiscipline,
  eligibleFor,
  fundraisingYield,
  ideologyDistance,
  likelyChallenger,
  messageFactor,
  OFFICIAL_POSTS,
  organizationFactor,
  resignProblem,
  SELECTION_APPROACHES,
  selectionProblem,
  slateOutcome,
  wantedPriority,
  type InitiativeKind,
  type OfficialPost,
  type Party,
} from "../src/simulation/index.js";
import { billStake, courtOutcome, courtProblem, INTERESTS, standingOf, type Bill } from "../src/simulation/index.js";
import { interestTag } from "./render.js";

/** A flag on the party menu when something inside the party needs attention. */
function partyAlert(g: GameState): string {
  const party = g.parties[g.playerPartyId]!;
  if (party.contest) return " — LEADERSHIP CONTEST";
  if (likelyChallenger(g, party)) return " — a challenge is brewing";
  const window = [...(party.contestsFederalElections ? ["federal"] : []), ...Object.keys(party.branches)].some((j) => SELECTION_APPROACHES.some((a) => !selectionProblem(g, g.playerPartyId, j, a)));
  return window ? " — candidates to choose" : "";
}

const { values } = parseArgs({ options: { seed: { type: "string", default: "veridia" }, load: { type: "string" } } });
const rl = createInterface({ input: process.stdin, terminal: false });
const lines = rl[Symbol.asyncIterator]();

/** Prompt and read one line. Works with a terminal and with piped input; exits on end of input. */
async function ask(q: string): Promise<string> {
  process.stdout.write(q);
  const next = await lines.next();
  if (next.done) {
    console.log("\nEnd of input.");
    process.exit(0);
  }
  const answer = String(next.value).trim();
  if (!process.stdin.isTTY) console.log(answer);
  return answer;
}

interface Option<T> {
  label: string;
  value: T;
}

async function choose<T>(prompt: string, options: Option<T>[]): Promise<T> {
  options.forEach((o, i) => console.log(`  ${String(i + 1).padStart(2)}. ${o.label}`));
  for (;;) {
    const n = Number.parseInt(await ask(`${prompt} [1-${options.length}]: `), 10);
    const picked = options[n - 1];
    if (picked) return picked.value;
    console.log("  Please enter one of the numbers shown.");
  }
}

async function askNumber(prompt: string, min: number, max: number): Promise<number> {
  for (;;) {
    const n = Number.parseFloat(await ask(`${prompt} (${min} to ${max}): `));
    if (Number.isFinite(n) && n >= min && n <= max) return n;
    console.log("  Out of range.");
  }
}

const BACK = "__back__";
const back = { label: "Back", value: BACK } as const;

// --- Setup -------------------------------------------------------------------------------

async function choosePlayer(seed: string): Promise<PlayerChoice> {
  const preview = initializeWorld({ seed, player: { kind: "existing", partyId: "sdp" } });
  console.log("\nChoose your party:");
  const pick = await choose<string | null>("Party", [
    ...partiesOf(preview).map((p) => ({
      label: `${p.name} (${p.shortName}), ${p.scope}, ${preview.federal.parliament.seats[p.id] ?? 0} federal seats — ${statusLabel(preview, p.id, "federal")}`,
      value: p.id,
    })),
    { label: "Found a new party", value: null },
  ]);
  if (pick) return { kind: "existing", partyId: pick };

  const name = await ask("Party name: ");
  const shortName = (await ask("Abbreviation (2-8 letters): ")).toUpperCase();
  const economic = await askNumber("Economic position, -1 left … +1 right", -1, 1);
  const social = await askNumber("Social position, -1 progressive … +1 conservative", -1, 1);
  const party = NewPartySchema.parse({
    id: shortName.toLowerCase().replace(/[^a-z0-9]/g, "") || "player",
    name, shortName, scope: "national", homeStateId: null,
    ideology: { economic, social },
    priorities: ["education", "healthcare", "economicDevelopment"],
    fiscalStance: Math.max(-1, Math.min(1, economic)),
  });
  return { kind: "new", party };
}

// --- Position ----------------------------------------------------------------------------

/** Jurisdictions where the player holds seats, federal first. */
function seatedIn(g: GameState): JurisdictionId[] {
  return jurisdictionIds(g).filter((j) => (legislatureOf(g, j).seats[g.playerPartyId] ?? 0) > 0);
}

type Role = "talks" | "lead" | "caretaker" | "partner" | "support" | "opposition" | "none";

function roleIn(g: GameState, j: JurisdictionId): Role {
  const me = g.playerPartyId;
  const gov = governmentOf(g, j);
  if (formationOf(g, j)) return "talks";
  if (!gov) return "none";
  if (gov.leadPartyId === me) return gov.status === "active" ? "lead" : "caretaker";
  if (gov.partyIds.includes(me)) return "partner";
  if (gov.supportPartyIds.includes(me)) return "support";
  return "opposition";
}

const ROLE_HELP: Record<Role, string> = {
  talks: "Coalition talks: negotiate and propose a government of your own, answer offers made to you, whip your MPs for the investiture vote.",
  lead: "Leading the government: introduce bills, set the priority and budget, renegotiate the coalition agreement, call a confidence vote.",
  caretaker: "Caretaker government: no new bills until a government is formed.",
  partner: "Junior partner: your ministers serve under the agreement; whip, move amendments, or withdraw from the coalition.",
  support: "Confidence and supply: whip, move amendments, or withdraw your support (which may bring the government down).",
  opposition: "Opposition: question ministers, scrutinise spending, run criticism campaigns, table motions (including no confidence) and inquiries, move amendments and private members' bills, appoint a shadow cabinet.",
  none: "No government in place.",
};

/** Plain-language explanation of what the player can do in a jurisdiction. */
function explainPosition(g: GameState, j: JurisdictionId): string {
  const offers = formationOf(g, j)?.pendingOffers.filter((o) => o.awaiting.includes(g.playerPartyId)).length ?? 0;
  return `${place(g, j)} (${legislatureOf(g, j).seats[g.playerPartyId] ?? 0} seats): ${ROLE_HELP[roleIn(g, j)]}${offers ? ` ${offers} offer(s) await your answer.` : ""}`;
}

function renderPosition(g: GameState): string {
  const seated = seatedIn(g);
  if (!seated.length) return "\nYour position: you hold no seats yet. Campaign and fundraise to win them at the next elections.";
  const rows = seated.map((j) => {
    const offers = formationOf(g, j)?.pendingOffers.filter((o) => o.awaiting.includes(g.playerPartyId)).length ?? 0;
    return `  ${place(g, j).padEnd(10)} ${String(legislatureOf(g, j).seats[g.playerPartyId] ?? 0).padStart(3)} seats  ${statusLabel(g, g.playerPartyId, j)}${offers ? `  ← ${offers} offer(s) await your answer` : ""}`;
  });
  const roles = [...new Set(seated.map((j) => roleIn(g, j)))];
  return `\nYour position:\n${rows.join("\n")}\n\nWhat you can do:\n${roles.map((r) => `  • ${ROLE_HELP[r]}`).join("\n")}`;
}

// --- Coalition negotiation ---------------------------------------------------------------

function sessionStatus(g: GameState, s: NegotiationSession): string {
  const t = s.terms;
  const invalid = validateTerms(g, t, "formation");
  const investiture = investitureVote(g, t, g.turn + 1);
  return `\n${renderTerms(g, t)}\n${responses(g, s, g.playerPartyId).map((a) => renderAssessment(g, a)).join("\n") || "  (no partners yet: a single-party government)"}` +
    "\n  (Your read of other parties is uncertain: closer relations and more rounds of talks sharpen it. Only their answer is certain.)" +
    `\n  Predicted investiture: ${investiture.passed ? "PASSES" : "FAILS"} ${investiture.yes}–${investiture.no} (${investiture.abstain} abstain)` +
    (invalid ? `\n  ⚠ Not valid: ${invalid}` : "");
}

async function pickParties(g: GameState, j: JurisdictionId, exclude: string[], prompt: string): Promise<string | null> {
  const seats = legislatureOf(g, j).seats;
  const options = partiesOf(g)
    .filter((p) => (seats[p.id] ?? 0) > 0 && !exclude.includes(p.id))
    .map((p) => ({ label: `${p.shortName} (${seats[p.id]} seats)`, value: p.id as string | null }));
  return choose(prompt, [...options, { label: "Back", value: null }]);
}

/** Interactive coalition talks. Returns a proposeGovernment action, or null if abandoned. */
async function negotiate(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const me = g.playerPartyId;
  let s = startNegotiation(draftTerms(g, j, me, []));
  const redraft = (partners: string[], support: string[]) => {
    s = { ...s, terms: draftTerms(g, j, me, partners, support) };
  };
  console.log(`\nCoalition talks in ${place(g, j)}. Each party judges the terms by the same rule the engine uses when you propose them.`);
  for (;;) {
    console.log(sessionStatus(g, s));
    const t = s.terms;
    const partners = t.governingPartyIds.slice(1);
    const refusing = responses(g, s, g.playerPartyId).filter((a) => !a.accepts).map((a) => a.partyId);
    const choice = await choose("Negotiation", [
      { label: "Invite a coalition partner", value: "addPartner" },
      { label: "Seek confidence and supply from a party", value: "addSupport" },
      ...(partners.length || t.supportPartyIds.length ? [{ label: "Drop a party from the talks", value: "drop" }] : []),
      ...(refusing.length ? [{ label: "Meet a party's demands (accept its counter-proposal)", value: "counter" }] : []),
      ...(partners.length ? [{ label: "Give a partner one more cabinet post", value: "portfolio" }] : []),
      ...(partners.length ? [{ label: "Offer a partner the head of government", value: "head" }] : []),
      { label: "Set the programme priorities", value: "priorities" },
      { label: "Set the budget commitments", value: "budget" },
      ...(t.supportPartyIds.length ? [{ label: "Choose a support party's policy concession", value: "concession" }] : []),
      { label: "Propose this government to parliament (queues the action)", value: "propose" },
      { label: "End talks without proposing", value: "end" },
    ]);
    if (choice === "addPartner" || choice === "addSupport") {
      const p = await pickParties(g, j, [...t.governingPartyIds, ...t.supportPartyIds], choice === "addPartner" ? "Partner" : "Supporter");
      if (p) choice === "addPartner" ? redraft([...partners, p], t.supportPartyIds) : redraft(partners, [...t.supportPartyIds, p]);
    } else if (choice === "drop") {
      const p = await choose("Drop", [...partners, ...t.supportPartyIds].map((x) => ({ label: short(g, x), value: x })));
      redraft(partners.filter((x) => x !== p), t.supportPartyIds.filter((x) => x !== p));
    } else if (choice === "counter") {
      const p = await choose("Whose demands", refusing.map((x) => ({ label: short(g, x), value: x })));
      s = acceptCounter(g, s, p);
      console.log(`  ${s.log.at(-1)}`);
    } else if (choice === "portfolio" || choice === "head") {
      const p = await choose("Partner", partners.map((x) => ({ label: short(g, x), value: x })));
      s = { ...s, terms: applyDemand(g, t, p, { kind: choice === "head" ? "headOfGovernment" : "portfolio" }) };
    } else if (choice === "priorities") {
      const allowed = POLICY_AREAS.filter((a) => canActOn(levelOf(j), a));
      const wanted = [...new Set(t.governingPartyIds.flatMap((p) => allowedPriorities(g, p, j)))];
      const picked: PolicyArea[] = [];
      while (picked.length < 4) {
        const a = await choose<PolicyArea | null>(`Priority ${picked.length + 1}`, [
          ...allowed.filter((x) => !picked.includes(x)).map((x) => ({ label: `${x}${wanted.includes(x) ? " (a coalition party's manifesto priority)" : ""}`, value: x as PolicyArea | null })),
          { label: picked.length ? "Done" : "Keep the current priorities", value: null },
        ]);
        if (!a) break;
        picked.push(a);
      }
      if (picked.length) s = { ...s, terms: { ...t, priorities: picked } };
    } else if (choice === "budget") {
      const spendingChange = await askNumber("Committed spending change, pp of GDP", -2, 2);
      const taxChange = await askNumber("Committed tax change, pp of GDP", -2, 2);
      s = { ...s, terms: { ...t, budget: { spendingChange, taxChange } } };
    } else if (choice === "concession") {
      const p = await choose("Support party", t.supportPartyIds.map((x) => ({ label: short(g, x), value: x })));
      const area = await choose("Concession", POLICY_AREAS.filter((a) => canActOn(levelOf(j), a)).map((a) => ({ label: a, value: a })));
      s = { ...s, terms: applyDemand(g, t, p, { kind: "concession", area }) };
    } else if (choice === "propose") {
      const problem = validateTerms(g, t, "formation");
      if (problem) {
        console.log(`  Cannot propose: ${problem}`);
        continue;
      }
      console.log("  Queued. Parliament votes on it when the quarter ends; partners who refuse will block it.");
      return { type: "proposeGovernment", partyId: me, terms: t };
    } else {
      console.log(`  ${endNegotiation(s).log.at(-1)}`);
      return null;
    }
  }
}

/** Revise the agreement of a government the player leads. */
async function renegotiateTerms(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const gov = governmentOf(g, j)!;
  const { id: _id, signedTurn: _signed, seats: _seats, ...current } = gov.agreement;
  let t: AgreementTerms = { ...current, formateurId: g.playerPartyId };
  for (;;) {
    console.log(`\n${renderTerms(g, t)}`);
    for (const p of [...t.governingPartyIds.slice(1), ...t.supportPartyIds]) {
      console.log(`  ${short(g, p)} satisfaction ${Math.round(gov.partnerSatisfaction[p] ?? 0)}/100`);
    }
    const partners = [...t.governingPartyIds.slice(1), ...t.supportPartyIds];
    const choice = await choose("Renegotiation", [
      ...(partners.length ? [{ label: "Meet a partner's demands", value: "counter" }] : []),
      { label: "Set the budget commitments", value: "budget" },
      { label: "Put the revised agreement to the partners (queues the action)", value: "propose" },
      back,
    ]);
    if (choice === "counter") {
      const p = await choose("Partner", partners.map((x) => ({ label: short(g, x), value: x })));
      const s = acceptCounter(g, startNegotiation(t), p);
      t = s.terms;
      console.log(`  ${s.log.at(-1)}`);
    } else if (choice === "budget") {
      t = { ...t, budget: { spendingChange: await askNumber("Spending, pp of GDP", -2, 2), taxChange: await askNumber("Tax, pp of GDP", -2, 2) } };
    } else if (choice === "propose") {
      const problem = validateTerms(g, t, "renegotiation");
      if (problem) console.log(`  Cannot propose: ${problem}`);
      else return { type: "renegotiate", partyId: g.playerPartyId, terms: t };
    } else return null;
  }
}

// --- Action menus ----------------------------------------------------------------------------

async function whipMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const me = g.playerPartyId;
  type Target = { label: string; target: Extract<Action, { type: "setWhip" }>["target"] } | null;
  const targets: Option<Target>[] = [
    ...Object.values(g.bills).filter((b) => b.jurisdictionId === j && b.status === "introduced")
      .map((b) => ({ label: `Bill: ${billLine(g, b)}`, value: { label: b.title, target: { kind: "bill" as const, billId: b.id } } })),
    ...Object.values(g.motions).filter((m) => m.jurisdictionId === j && m.status === "tabled")
      .map((m) => ({ label: `Motion: ${m.kind}${m.area ? ` on ${m.area}` : ""} (${short(g, m.partyId)})`, value: { label: m.kind, target: { kind: "motion" as const, motionId: m.id } } })),
    ...(j === "federal" ? pendingForVeridia(g).filter((a) => a.status === "proposed").map((a) => ({ label: `Ratification: ${agreementLabel(g, a.id)}`, value: { label: a.id, target: { kind: "agreement" as const, agreementId: a.id } } })) : []),
    ...(formationOf(g, j) ? [{ label: "The investiture vote on any new government", value: { label: "investiture", target: { kind: "investiture" as const, jurisdictionId: j } } }] : []),
    { label: "Back", value: null },
  ];
  if (targets.length === 1) {
    console.log("  Nothing is awaiting a vote.");
    return null;
  }
  const picked = await choose("Whip on", targets);
  if (!picked) return null;
  const choice = await choose("Instruction", [
    { label: "Vote yes", value: "yes" as const },
    { label: "Vote no", value: "no" as const },
    { label: "Abstain", value: "abstain" as const },
  ]);
  return { type: "setWhip", partyId: me, target: picked.target, choice };
}

async function positionMenu(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const groups = getScenario(g.scenarioId).groups;
  const party = g.parties[me]!;
  const options = candidateMoves(g, groups, me).map((move) => {
    const o = positionOutcome(g, groups, me, move);
    const problem = positionProblem(g, me, move);
    const react = move.kind === "reposition" ? factionReaction(party, party.ideology, movedIdeology(party.ideology, move.axis, move.direction)) : {};
    const unhappy = Object.entries(react).filter(([, v]) => v < -0.5).map(([f]) => f).join(", ");
    const what = move.kind === "reposition" ? `Move ${move.axis} ${move.direction > 0 ? "right/conservative" : "left/liberal"}` : `Headline ${move.area}`;
    const flip = flipCost(g, me, move);
    return {
      label: `${what}: eventual vote ${o.gain >= 0 ? "+" : ""}${o.gain.toFixed(2)} pts${unhappy ? `; irks ${unhappy}` : ""}${flip ? `; flip-flop costs ${flip} credibility` : ""}${problem ? ` — unavailable: ${problem}` : ""}`,
      value: problem ? null : move,
      gain: o.gain,
    };
  }).sort((a, b) => b.gain - a.gain);
  console.log(`\nYour line: economic ${party.ideology.economic.toFixed(2)}, social ${party.ideology.social.toFixed(2)}; voters currently see ${party.perceived.economic.toFixed(2)}, ${party.perceived.social.toFixed(2)}. Headline issues: ${party.manifesto.priorities.join(", ")}.`);
  const move = await choose("Positioning", [...options.map(({ label, value }) => ({ label, value })), { label: "Back", value: null }]);
  if (!move) return null;
  return move.kind === "reposition"
    ? { type: "reposition", partyId: me, axis: move.axis, direction: move.direction }
    : { type: "emphasise", partyId: me, area: move.area };
}

/** One line per policy option: category, budget cost, timeline, and whether it is already law. */
function templateLabel(g: GameState, j: JurisdictionId, t: (typeof BILL_TEMPLATES)[number]): string {
  const cost = fiscalImpact(g, j, t.effects);
  const fiscal = Math.abs(cost) < 1 ? "no budget cost" : `${cost > 0 ? "costs" : "saves"} ${money(Math.abs(cost))}/yr`;
  const spend = spendingChangePp(t.effects);
  const lag = t.implementationLag ?? PARAMS.parliament.implementationLag;
  const duration = t.effects.durationQuarters === null ? "permanent" : `${t.effects.durationQuarters}q programme`;
  const replaces = opposedTemplates(t.id).map((o) => liveAct(g, j, o, g.turn + 1)).filter((p) => p !== undefined).map((p) => p.title);
  const law = inForceIn(g, j, t.id, g.turn + 1) ? " — ALREADY LAW" : replaces.length ? ` — REPLACES ${replaces.join(", ")}` : "";
  const delivery = implementationCapacity(g, getScenario(g.scenarioId), j, responsibleMinister(g, j, t.area), g.turn + 1).capacity;
  const interests = interestTag((def) => def.stakes[t.id] ?? 0);
  return `${t.title} [${t.effects.category}] delivery ~${Math.round(delivery * 100)}%, ${fiscal}${spend ? ` (spending ${spend > 0 ? "+" : ""}${spend}pp)` : ""}; starts ${lag}q after enactment, full in ${t.effects.rampQuarters}q, ${duration}${interests ? `; interests: ${interests}` : ""}${law}`;
}

/** Predicted result of a vote, one line. */
function predicted(g: GameState, j: JurisdictionId, yes: number, no: number, passed: boolean): string {
  return `predicted ${yes}–${no}, ${passed ? "passes" : "fails"}`;
}

async function repealMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const me = g.playerPartyId;
  const interests = (bill: Bill) => {
    const tag = interestTag((def) => billStake(g, bill, def));
    return tag ? `; interests: ${tag}` : "";
  };
  const config = getScenario(g.scenarioId);
  const acts = repealableActs(g, j);
  if (!acts.length) {
    console.log("  No act stands here that could be repealed.");
    return null;
  }
  const options = acts.map((p) => {
    const problem = repealProblem(g, me, j, p.billId);
    const bill = createRepealBill(g, j, me, p.billId, g.turn + 1);
    const vote = conductVote(g, j, billStance(g, config, bill), { turn: g.turn + 1, rule: "relative", dissent: true });
    const saves = -bill.fiscalImpact;
    return {
      label: `${p.title} (enacted ${p.enactedTurn}, ${saves >= 0 ? "saves" : "costs"} ${money(Math.abs(saves))}/yr; ${predicted(g, j, vote.yes, vote.no, vote.passed)}${interests(bill)})${problem ? ` — unavailable: ${problem}` : ""}`,
      value: problem ? BACK : p.billId,
    };
  });
  const id = await choose("Repeal", [...options, back]);
  if (id === BACK) return null;
  return { type: "introduceRepeal", partyId: me, jurisdictionId: j, policyId: id };
}

async function packageMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const me = g.playerPartyId;
  const max = PARAMS.actions.maxBudgetChange;
  const focus = await choose("Spending goes to", [
    { label: "Across the board", value: null as string | null },
    ...departmentsFor(levelOf(j)).map((d) => ({ label: d, value: d as string | null })),
  ]);
  const pkg = {
    spendingChange: await askNumber("Change in spending, pp of GDP", -max, max),
    taxChange: await askNumber("Change in revenue, pp of GDP", -max, max),
    focus: focus as Extract<Action, { type: "setBudgetPackage" }>["package"]["focus"],
  };
  const problem = packageProblem(g, me, j, pkg);
  if (problem) {
    console.log(`  ${problem}`);
    return null;
  }
  const tolerance = toleranceStance(g, j);
  if (tolerance) {
    const bill = createBudgetBill(g, j, g.turn + 1, pkg);
    const vote = conductVote(g, j, supplyStance(tolerance, bill), { turn: g.turn + 1, rule: "relative", dissent: false, threshold: investitureThreshold() });
    console.log(`  Supply vote with this package: ${predicted(g, j, vote.yes, vote.no, vote.passed)}${vote.passed ? "" : " — losing supply brings the government down"}`);
  }
  return { type: "setBudgetPackage", partyId: me, jurisdictionId: j, package: pkg };
}

async function billMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const level = levelOf(j);
  const templates = BILL_TEMPLATES.filter((t) => canActOn(level, t.area));
  const cap = implementationCapacity(g, getScenario(g.scenarioId), j, null, g.turn + 1);
  console.log(`  ${cap.underway} reforms are being implemented here; administration funding is ${Math.round(cap.adminRatio * 100)}% of its opening share. Delivery below is what each act would achieve with its minister now.`);
  const id = await choose("Bill", [...templates.map((t) => ({ label: templateLabel(g, j, t), value: t.id })), back]);
  if (id === BACK) return null;
  const t = templates.find((x) => x.id === id)!;
  console.log(`  ${t.description}
  + ${t.benefits.join("; ")}
  − ${t.disadvantages.join("; ")}`);
  return { type: "introduceBill", partyId: g.playerPartyId, jurisdictionId: j, templateId: id };
}

async function spendingMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const budget = budgetOf(g, j);
  const department = await choose("Department", [
    ...departmentsFor(levelOf(j)).map((d) => ({ label: `${d} (${((budget.spending[d] ?? 0) * 100).toFixed(2)}% of GDP)`, value: d as string })),
    back,
  ]);
  if (department === BACK) return null;
  const max = PARAMS.actions.maxBudgetChange;
  const change = await askNumber("Change, pp of GDP", -max, max);
  return { type: "adjustSpending", partyId: g.playerPartyId, jurisdictionId: j, department: department as never, change };
}

async function taxMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const budget = budgetOf(g, j);
  const tax = await choose("Tax", [
    ...taxesFor(levelOf(j)).map((t) => ({ label: `${t} (rate ${(taxRate(budget, t) * 100).toFixed(2)}%)`, value: t as string })),
    back,
  ]);
  if (tax === BACK) return null;
  const max = PARAMS.actions.maxTaxChange;
  const change = await askNumber("Change in the rate, percentage points", -max, max);
  return { type: "adjustTax", partyId: g.playerPartyId, jurisdictionId: j, tax: tax as never, change };
}

async function amendMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const bills = Object.values(g.bills).filter((b) => b.jurisdictionId === j && b.status === "introduced" && b.kind !== "budget");
  if (!bills.length) {
    console.log("  No bills open to amendment.");
    return null;
  }
  const id = await choose("Bill", [...bills.map((b) => ({ label: billLine(g, b), value: b.id })), back]);
  if (id === BACK) return null;
  const kind = await choose("Amendment", [
    { label: "Scale it down (halve its cost and effects)", value: "scaleDown" as const },
    { label: "Expand it (more cost, more effect)", value: "expand" as const },
    { label: "Delay its implementation", value: "delay" as const },
  ]);
  return { type: "proposeAmendment", partyId: g.playerPartyId, billId: id, kind };
}

const areaMenu = (j: JurisdictionId) =>
  choose("Policy area", POLICY_AREAS.filter((a) => canActOn(levelOf(j), a)).map((a) => ({ label: a, value: a })));

async function jurisdictionAction(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const me = g.playerPartyId;
  const gov = governmentOf(g, j);
  const forming = formationOf(g, j);
  const leads = gov?.leadPartyId === me && gov.status === "active";
  const inGov = gov?.status === "active" && (gov.partyIds.includes(me) || gov.supportPartyIds.includes(me));
  const opposition = gov?.status === "active" && !gov.partyIds.includes(me);
  const offers = forming?.pendingOffers.filter((o) => o.awaiting.includes(me)) ?? [];

  console.log(`\n${explainPosition(g, j)}`);
  const kind = await choose("Action", [
    ...(forming ? [{ label: "Negotiate a coalition and propose a government", value: "negotiate" }] : []),
    ...(offers.length ? [{ label: `Answer a coalition offer (${offers.length}) — free`, value: "offer" }] : []),
    { label: "Whip your MPs on a pending vote — free", value: "whip" },
    ...(leads ? [
      { label: "Introduce a government bill", value: "bill" },
      { label: "Set the government's priority", value: "priority" },
      { label: "Change a department's spending", value: "spending" },
      { label: "Change a tax rate", value: "tax" },
      { label: "Adjust the whole budget across the board", value: "budget" },
      { label: "Renegotiate the coalition agreement", value: "renegotiate" },
      { label: "Call a confidence vote", value: "confidence" },
    ] : []),
    ...(inGov && !leads ? [{ label: "Withdraw from the government", value: "withdraw" }] : []),
    { label: "Move an amendment to a bill", value: "amend" },
    ...(!(inGov && !leads) ? [{ label: "Repeal an act in force (big move: 2 slots)", value: "repeal" }] : []),
    ...(leads && budgetQuarterNext(g) ? [{ label: "Set this year's budget package (the budget is presented this quarter)", value: "package" }] : []),
    ...(j === "federal" ? [{ label: "Reposition the party or change its headline issue", value: "position" }] : []),
    ...(opposition ? [
      { label: "Ask questions of a minister", value: "question" },
      { label: "Scrutinise the government's budget", value: "scrutiny" },
      { label: "Run a criticism campaign", value: "criticism" },
      { label: "Table an opposition motion", value: "opposition" },
      { label: "Move for an inquiry", value: "inquiry" },
      { label: "Move no confidence in the government (big move: 2 slots)", value: "noConfidence" },
      { label: "Propose an alternative policy (private member's bill)", value: "bill" },
      { label: "Appoint a shadow cabinet", value: "shadow" },
    ] : []),
    back,
  ]);
  switch (kind) {
    case "negotiate": return negotiate(g, j);
    case "offer": {
      const offer = await choose("Offer", offers.map((o) => ({ label: `${o.agreement.id} from ${short(g, o.agreement.formateurId)}`, value: o })));
      console.log(renderTerms(g, offer.agreement));
      const accept = await choose("Answer", [{ label: "Accept", value: true }, { label: "Decline", value: false }]);
      return { type: "respondToOffer", partyId: me, agreementId: offer.agreement.id, accept };
    }
    case "whip": return whipMenu(g, j);
    case "repeal": return repealMenu(g, j);
    case "package": return packageMenu(g, j);
    case "position": return positionMenu(g);
    case "bill": return billMenu(g, j);
    case "amend": return amendMenu(g, j);
    case "priority": return { type: "setPriority", partyId: me, jurisdictionId: j, area: await areaMenu(j) };
    case "spending": return spendingMenu(g, j);
    case "tax": return taxMenu(g, j);
    case "budget": {
      const max = PARAMS.actions.maxBudgetChange;
      return {
        type: "adjustBudget", partyId: me, jurisdictionId: j,
        spendingChange: await askNumber("Change in spending, pp of GDP", -max, max),
        taxChange: await askNumber("Change in revenue, pp of GDP", -max, max),
      };
    }
    case "renegotiate": return renegotiateTerms(g, j);
    case "confidence": return { type: "tableMotion", partyId: me, jurisdictionId: j, kind: "confidence", area: null };
    case "withdraw": return { type: "withdrawFromGovernment", partyId: me, jurisdictionId: j };
    case "question": return { type: "askQuestion", partyId: me, jurisdictionId: j, area: await areaMenu(j) };
    case "scrutiny": return { type: "scrutinizeSpending", partyId: me, jurisdictionId: j };
    case "criticism": {
      const area = await areaMenu(j);
      const amount = await askNumber("Amount in dollars", 1, Math.max(1, Math.floor(g.parties[me]!.cash)));
      return { type: "criticismCampaign", partyId: me, jurisdictionId: j, area, amount };
    }
    case "opposition":
    case "inquiry": return { type: "tableMotion", partyId: me, jurisdictionId: j, kind, area: await areaMenu(j) };
    case "noConfidence": return { type: "tableMotion", partyId: me, jurisdictionId: j, kind: "noConfidence", area: null };
    case "shadow": return { type: "appointShadowCabinet", partyId: me, jurisdictionId: j, appointments: null };
    default: return null;
  }
}

/** Federal-state business open to the player: offering a programme, answering one, or challenging the federation. */
function federalStateOptions(g: GameState): Option<Action | null>[] {
  const me = g.playerPartyId;
  const config = getScenario(g.scenarioId);
  const out: Option<Action | null>[] = [];
  for (const d of Object.keys(PROGRAMME_AREAS) as DepartmentId[]) {
    if (proposeProblem(g, me, d, 0.3)) continue;
    out.push({ label: `Offer the states a ${d} programme: grant 0.3pp of each member's GDP a year for 12 quarters, states add ${(0.15).toFixed(2)}pp of their own`, value: { type: "proposeProgramme", partyId: me, department: d, grant: 0.3 } });
  }
  for (const p of g.programmes) {
    if (p.endedTurn !== null || p.proposedTurn !== g.turn) continue;
    for (const part of p.participants) {
      if (part.status !== "invited" || g.states[part.stateId]?.government?.leadPartyId !== me) continue;
      const stance = programmeStance(g, config, p, part.stateId, me);
      const note = `the state adds ${commitment(p).toFixed(2)}pp of GDP to ${p.department}, ${p.match.toFixed(2)}pp of it its own money (your advisers: ${stance > 0 ? "worth joining" : "not worth it"})`;
      out.push({ label: `${place(g, part.stateId)}: join the federal ${p.department} programme — ${note} (free)`, value: { type: "answerProgramme", partyId: me, programmeId: p.id, stateId: part.stateId, accept: true } });
      out.push({ label: `${place(g, part.stateId)}: decline the federal ${p.department} programme (free)`, value: { type: "answerProgramme", partyId: me, programmeId: p.id, stateId: part.stateId, accept: false } });
    }
  }
  for (const st of statesOf(g)) {
    if (challengeProblem(g, me, st.id, null)) continue;
    const c = grievance(g, me, st.id, null);
    out.push({ label: `${st.name}: take on the federal government over funding — ${c.credible ? "credible" : "weak"} (${c.reason}); predicted impact ${challengeImpact(g, me, st.id, null).toFixed(2)} (big move: 2 slots)`, value: { type: "challengeFederal", partyId: me, stateId: st.id, policyId: null } });
    for (const pol of g.policies) {
      if (challengeProblem(g, me, st.id, pol.billId)) continue;
      out.push({ label: `${st.name}: refuse to implement ${pol.title} — ${grievance(g, me, st.id, pol.billId).reason}; predicted impact ${challengeImpact(g, me, st.id, pol.billId).toFixed(2)} (big move: 2 slots)`, value: { type: "challengeFederal", partyId: me, stateId: st.id, policyId: pol.billId } });
    }
  }
  return out;
}

async function statesMenu(g: GameState): Promise<void> {
  const what = await choose("Show", [
    { label: "All states: governments, approval, elections, relations", value: "overview" },
    { label: "One state in full: parties and polls, government and cabinet, business, budget, federal relations", value: "state" },
    { label: "Election calendar and polls", value: "calendar" },
    { label: "Federal-state relations and programmes", value: "relations" },
    { label: "Your party's positions and state branches", value: "branches" },
    { label: "State economies (population, GDP, debt)", value: "economies" },
    back,
  ]);
  if (what === "overview") console.log(renderStatesOverview(g));
  else if (what === "state") console.log(renderStateDetail(g, await choose("State", statesOf(g).map((s) => ({ label: s.name, value: s.id })))));
  else if (what === "calendar") console.log(renderElectionCalendar(g));
  else if (what === "relations") console.log(renderFederalRelations(g));
  else if (what === "branches") console.log(renderBranches(g));
  else if (what === "economies") console.log(renderStates(g));
}

/** Counted actions queued, by jurisdiction, against each limit. */
function queueSummary(g: GameState, queued: Action[]): string {
  const counts = new Map<string, number>();
  for (const a of queued) {
    const cost = actionCost(a);
    if (cost === 0) continue;
    const j = actionJurisdiction(g, a);
    counts.set(j, (counts.get(j) ?? 0) + cost);
  }
  const parts = [`federal & party ${counts.get("federal") ?? 0}/${actionLimit("federal")}`,
    ...[...counts.keys()].filter((j) => j !== "federal").sort().map((j) => `${place(g, j)} ${counts.get(j)}/${actionLimit(j)}`)];
  return parts.join(" · ");
}

const pp = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}`;

/** Satisfaction changes per faction, in words. */
function factionDeltas(party: Party, deltas: Readonly<Record<string, number>>): string {
  return party.factions.map((f) => `${f.name} ${pp(deltas[f.id] ?? 0)}`).join(", ");
}

async function campaignAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const stateId = await choose("State", [...statesOf(g).filter((s) => party.branches[s.id]).map((s) => ({ label: `${s.name} (limit left ${money(campaignRoom(g, me, s.id))})`, value: s.id })), back]);
  if (stateId === BACK) return null;
  const room = campaignRoom(g, me, stateId);
  console.log(`  Funds: ${money(party.branches[stateId]?.cash ?? 0)} in the branch (spent first), ${money(party.cash)} nationally. Spending limit left this year: ${money(room)}.`);
  console.log(`  Effectiveness ×${(organizationFactor(g, me, stateId) * messageFactor(g, me)).toFixed(2)} (branch organisation, party unity and the leader's popularity).`);
  const max = Math.floor(Math.min(fundsInState(party, stateId), room));
  if (max < 1) return null;
  return { type: "campaign", partyId: me, stateId, amount: await askNumber("Amount in dollars", 1, max) };
}

function describeOrders(g: GameState, orders: StandingOrders): string {
  const c = orders.campaign;
  const plan = c
    ? `campaign ${Math.round(c.share * 100)}% of national cash each quarter, keeping ${money(c.reserve)} back, in ${c.stateIds ? c.stateIds.map((s) => place(g, s)).join(", ") : "every state you contest"} (the most urgent first)${c.branches ? "; branches spend their own funds in the year before their election" : ""}`
    : "no routine campaigning";
  return `${plan}. Question time: ${orders.questions ? "on (ask on the government's weakest area wherever you are in opposition, when it is worth it)" : "off"}.`;
}

/** Standing orders: the routine campaigning and questions done every quarter without action slots. */
async function standingOrdersMenu(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const orders: StandingOrders = structuredClone(party.standingOrders);
  for (;;) {
    console.log(`\nStanding orders (free; changes apply from next quarter):\n  ${describeOrders(g, orders)}`);
    const preview = [...(orders.questions ? plannedQuestions(g, getScenario(g.scenarioId), party, []) : []), ...(orders.campaign ? plannedCampaigns(g, party, orders.campaign, []) : [])];
    console.log(`  If the quarter ended now, your party: ${preview.length ? preview.map((a) => describeAction(g, a)).join("; ") : "nothing"}`);
    const c = orders.campaign;
    const choice = await choose("Change", [
      { label: c ? "Campaign share of national cash per quarter" : "Start campaigning every quarter", value: "share" },
      ...(c ? [
        { label: "Cash kept in reserve", value: "reserve" },
        { label: c.stateIds ? "Campaign in every state you contest" : "Campaign only in chosen states", value: "states" },
        { label: c.branches ? "Stop branches campaigning before their elections" : "Let branches campaign before their elections", value: "branches" },
        { label: "Stop routine campaigning", value: "stop" },
      ] : []),
      { label: orders.questions ? "Turn question time off" : "Turn question time on", value: "questions" },
      { label: "Queue these standing orders", value: "queue" },
      { label: "Back", value: "back" },
    ]);
    if (choice === "back") return null;
    if (choice === "queue") return { type: "setStandingOrders", partyId: me, orders };
    const plan: CampaignPlan = orders.campaign ?? { share: PARAMS.standing.defaultShare, reserve: PARAMS.standing.defaultReserve, stateIds: null, branches: true };
    if (choice === "share") orders.campaign = { ...plan, share: (await askNumber("Percent of national cash", 0, PARAMS.standing.maxShare * 100)) / 100 };
    else if (choice === "reserve") orders.campaign = { ...plan, reserve: await askNumber("Reserve in dollars", 0, 100_000_000) };
    else if (choice === "branches") orders.campaign = { ...plan, branches: !plan.branches };
    else if (choice === "stop") orders.campaign = null;
    else if (choice === "questions") orders.questions = !orders.questions;
    else if (choice === "states") {
      if (plan.stateIds) orders.campaign = { ...plan, stateIds: null };
      else {
        const picked: string[] = [];
        for (;;) {
          const s = await choose("Add a state", [...statesOf(g).filter((x) => party.branches[x.id] && !picked.includes(x.id)).map((x) => ({ label: x.name, value: x.id })), { label: picked.length ? "Done" : "Cancel", value: BACK }]);
          if (s === BACK) break;
          picked.push(s);
        }
        if (picked.length) orders.campaign = { ...plan, stateIds: picked };
      }
    }
  }
}

async function organizeAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const stateId = await choose("Branch", [...Object.keys(party.branches).sort().map((s) => {
    const b = party.branches[s]!;
    return { label: `${place(g, s)}: ${b.members.toLocaleString("en-US")} members, mood ${Math.round(b.memberSatisfaction)}, organisation ${Math.round(b.organization)}, cash ${money(b.cash)}`, value: s };
  }), back]);
  if (stateId === BACK) return null;
  const leader = g.politicians[party.leaderId];
  const visit = PARAMS.internal.visitSupport * ((leader?.popularity ?? 50) - 40) / 50;
  const kind = await choose<InitiativeKind | typeof BACK>("Organise", [
    { label: `Recruitment drive (~$${PARAMS.internal.recruitCost} per new member, over ${PARAMS.internal.initiativeQuarters} quarters)`, value: "recruitment" },
    { label: "Member engagement (raises member mood, so more volunteers and fewer leavers)", value: "engagement" },
    { label: "Organisational investment (offices and staff: raises organisation)", value: "investment" },
    { label: `Leader's visit (${money(PARAMS.internal.visitCost)}; ${leader?.name ?? "the leader"} is ${visit >= 0 ? "an asset" : "a liability"}: support ${pp(visit * 100)} log-odds ×100 next quarter)`, value: "visit" },
    back,
  ]);
  if (kind === BACK) return null;
  if (kind === "visit") return { type: "organize", partyId: me, stateId, kind, amount: PARAMS.internal.visitCost };
  const amount = await askNumber("Amount in dollars", 10_000, Math.max(10_000, Math.floor(fundsInState(party, stateId))));
  return { type: "organize", partyId: me, stateId, kind, amount };
}

async function leadershipAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  console.log(renderLeadership(g, me));
  if (party.contest) {
    const options = party.contest.candidateIds.map((c) => {
      const shares = contestShares(g, party, party.contest!.candidateIds, c);
      return { label: `Endorse ${person(g, c)}${c === party.leaderId ? " (support the leader)" : ""}: predicted ${Math.round((shares[c] ?? 0) * 100)}% with your endorsement`, value: c };
    });
    const c = await choose("Leadership contest", [...options, back]);
    return c === BACK ? null : { type: "endorseCandidate", partyId: me, candidateId: c };
  }
  const challengers = contenders(g, party).slice(0, 6).map((p) => {
    const problem = challengeLeaderProblem(g, me, p.id);
    const win = contestShares(g, party, [party.leaderId, p.id], p.id)[p.id] ?? 0;
    return { label: `Challenge with ${p.name}: backing ${Math.round(backing(g, party, p.id) * 100)}%, ~${Math.round(win * 100)}% with your endorsement${problem ? ` — not possible: ${problem}` : ""}`, value: p.id };
  });
  const resign = resignProblem(g, me);
  const c = await choose("Leadership", [
    ...challengers,
    { label: `Leader stands down: ${person(g, party.deputyLeaderId)} leads in the interim, a contest follows next quarter; credibility −${PARAMS.internal.contestCredibility + PARAMS.internal.changeCredibility}${resign ? ` — not possible: ${resign}` : ""}`, value: "resign" },
    back,
  ]);
  if (c === BACK) return null;
  if (c === "resign") return { type: "resignLeader", partyId: me };
  console.log(`  A contest costs credibility (−${PARAMS.internal.contestCredibility}, −${PARAMS.internal.changeCredibility} more if the leader falls) and factions on the losing side resent it.`);
  return { type: "challengeLeader", partyId: me, candidateId: c };
}

async function factionAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  console.log(renderFactions(g, me));
  const options: Option<Action | null>[] = [];
  for (const f of party.factions) {
    for (const concession of ["consult", "priority"] as const) {
      const problem = concessionProblem(g, me, f.id, concession);
      if (problem) continue;
      const { satisfaction, priorities } = concessionEffects(g, me, f.id, concession);
      const what = concession === "priority" ? `adopt ${wantedPriority(party, f)} (manifesto becomes ${priorities.join(", ")})` : `consult${consultedRecently(g, me, f.id, g.turn + 1) ? " again (half effect)" : ""}`;
      options.push({ label: `${f.name}: ${what} → ${factionDeltas(party, satisfaction)}`, value: { type: "negotiateFaction", partyId: me, factionId: f.id, concession } });
    }
  }
  return choose("Negotiate", [...options, { label: "Back", value: null }]);
}

/** Court an organised interest: each option shows the standing, money, endorsements and faction mood it would bring. */
async function courtAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  console.log(renderInterests(g, me));
  const options = INTERESTS.map((def) => {
    const problem = courtProblem(g, me, def.id);
    const o = courtOutcome(g, me, def.id);
    const rivals = Object.entries(o.standing).filter(([id]) => id !== def.id).map(([id, d]) => `${INTERESTS.find((x) => x.id === id)?.shortName ?? id} ${pp(d)}`).join(", ");
    const gain = o.standing[def.id] ?? 0;
    const label = `${def.name}: standing ${Math.round(standingOf(g, def.id, me))} ${pp(gain)}` +
      `${rivals ? `; ${rivals}` : ""}; interest money ${o.donations >= 0 ? "+" : "−"}${money(Math.abs(o.donations))}/quarter` +
      `${o.endorsements.length ? `; wins its endorsement in ${o.endorsements.map((j) => place(g, j)).join(", ")}` : ""}` +
      `; factions ${factionDeltas(party, o.satisfaction)}${problem ? ` — unavailable: ${problem}` : ""}`;
    return { label, value: problem ? null : ({ type: "courtInterest", partyId: me, interestId: def.id } as Action) };
  });
  return choose("Court", [...options, { label: "Back", value: null }]);
}

async function disciplineAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const lf = party.factions.find((f) => f.id === g.politicians[party.leaderId]?.factionId);
  const options = (["free", "normal", "strict"] as const).filter((r) => r !== party.whipRegime).map((regime) => {
    const discipline = effectiveDiscipline({ ...party, whipRegime: regime });
    const cost = party.factions.map((f) => {
      const d = lf ? ideologyDistance(f.ideology, lf.ideology) : 0;
      return `${f.name} ${pp(regime === "strict" ? -PARAMS.internal.strictCost * (0.2 + d) : regime === "free" ? PARAMS.internal.freeGain : 0)}/quarter`;
    }).join(", ");
    return { label: `${regime}: discipline ${Math.round(discipline * 100)}% (now ${Math.round(effectiveDiscipline(party) * 100)}%); faction mood ${cost}`, value: { type: "setDiscipline", partyId: me, regime } as Action };
  });
  return choose("Whip", [...options, { label: "Back", value: null }]);
}

async function appointAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const post = await choose<OfficialPost | "deputy" | typeof BACK>("Post", [
    { label: `Deputy leader (now ${person(g, party.deputyLeaderId)}; leads in the interim if the leader goes)`, value: "deputy" },
    ...OFFICIAL_POSTS.map((p) => ({ label: `Party ${p} (now ${person(g, party.officials[p] ?? "")})${p === "treasurer" ? ": competence raises fundraising" : ""}`, value: p })),
    back,
  ]);
  if (post === BACK) return null;
  const pool = eligibleFor(g, party, post).slice(0, 8);
  const id = await choose("Appoint", [...pool.map((p) => ({ label: `${p.name}: competence ${p.competence}, influence ${Math.round(p.influence)}, faction ${party.factions.find((f) => f.id === p.factionId)?.name ?? p.factionId}`, value: p.id })), back]);
  return id === BACK ? null : { type: "appointOfficial", partyId: me, post, politicianId: id };
}

async function selectAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  console.log(renderCandidates(g, me));
  const options: Option<Action | null>[] = [];
  const party = g.parties[me]!;
  for (const j of [...(party.contestsFederalElections ? ["federal"] : []), ...Object.keys(party.branches).sort()]) {
    for (const approach of SELECTION_APPROACHES) {
      if (selectionProblem(g, me, j, approach)) continue;
      const o = slateOutcome(g, me, j, approach);
      options.push({
        label: `${place(g, j)}: ${approach} — quality ${Math.round(o.quality)}; ${factionDeltas(party, o.satisfaction)}${o.disputedBy ? "; DISPUTED" : ""}${o.cost ? `; costs ${money(o.cost)}` : ""}`,
        value: { type: "selectCandidates", partyId: me, jurisdictionId: j, approach },
      });
    }
  }
  if (!options.length) console.log("  No selection is open now.");
  return choose("Choose candidates", [...options, { label: "Back", value: null }]);
}

/**
 * Party management. The screens explain what is happening inside the party;
 * each action shows its predicted cost and consequences before it is queued.
 */
async function partyMenu(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  for (;;) {
    const party = g.parties[me]!;
    const cmd = await choose<string>("Party", [
      { label: "Overview: leader, unity and what is going on", value: "overview" },
      { label: "Leadership and its approval", value: "leadership" },
      { label: "State leaders", value: "stateLeaders" },
      { label: "Important politicians", value: "politicians" },
      { label: "A politician's career", value: "career" },
      { label: "Factions", value: "factions" },
      { label: "Internal disputes", value: "disputes" },
      { label: "Candidate selection", value: "candidates" },
      { label: "Membership and branches", value: "membership" },
      { label: "Finances", value: "finances" },
      { label: "Organised interests: standing, money, endorsements, grievances", value: "interests" },
      { label: "Party history", value: "history" },
      { label: "▸ Standing orders: routine campaigning and question time (free)", value: "standing" },
      { label: "▸ Campaign in a state (on top of the standing plan)", value: "campaign" },
      { label: `▸ Fundraise (about ${money(Math.min(fundraisingYield(g, party), PARAMS.internal.donationCap))})`, value: "fundraise" },
      { label: "▸ Organise in a state: recruit, engage members, invest, leader's visit", value: "organize" },
      { label: party.contest ? "▸ Leadership contest: endorse a candidate" : "▸ Leadership: challenge, or stand down", value: "lead" },
      { label: "▸ Negotiate with a faction", value: "faction" },
      { label: "▸ Court an organised interest", value: "court" },
      { label: `▸ Party discipline (whip now ${party.whipRegime})`, value: "discipline" },
      { label: "▸ Appoint the deputy or a party official", value: "appoint" },
      { label: "▸ Choose candidates", value: "select" },
      back,
    ]);
    switch (cmd) {
      case "overview": console.log(renderPartyOverview(g, me)); break;
      case "leadership": console.log(renderLeadership(g, me)); break;
      case "stateLeaders": console.log(renderStateLeadership(g, me)); break;
      case "politicians": console.log(renderPoliticians(g, me)); break;
      case "career": {
        const top = Object.values(g.politicians).filter((p) => p.partyId === me && p.retiredTurn === null).sort((a, b) => b.influence - a.influence).slice(0, 12);
        const id = await choose("Whose career", [...top.map((p) => ({ label: p.name, value: p.id })), back]);
        if (id !== BACK) console.log(renderPoliticianCareer(g, id));
        break;
      }
      case "factions": console.log(renderFactions(g, me)); break;
      case "disputes": console.log(renderDisputes(g, me)); break;
      case "candidates": console.log(renderCandidates(g, me)); break;
      case "membership": console.log(renderMembership(g, me)); break;
      case "finances": console.log(renderFinances(g, me)); break;
      case "interests": console.log(renderInterests(g, me)); break;
      case "history": console.log(renderPartyHistory(g, me)); break;
      case "campaign": return campaignAction(g);
      case "standing": return standingOrdersMenu(g);
      case "fundraise": return { type: "fundraise", partyId: me };
      case "organize": return organizeAction(g);
      case "lead": return leadershipAction(g);
      case "faction": return factionAction(g);
      case "court": return courtAction(g);
      case "discipline": return disciplineAction(g);
      case "appoint": return appointAction(g);
      case "select": return selectAction(g);
      default: return null;
    }
  }
}

/**
 * Respond to a crisis (as a government) or take a stand on one (in opposition).
 * Only what the engine would accept is offered; each option shows its fit, cost,
 * delay or predicted impact, computed by the engine.
 */
async function crisisAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const groups = getScenario(g.scenarioId).groups;
  const open = unresolved(g);
  if (open.length === 0) {
    console.log("  No crisis is running.");
    return null;
  }
  const id = await choose("Crisis", [...open.map((c) => ({ label: crisisLabel(g, c), value: c.id })), back]);
  if (id === BACK) return null;
  const c = findCrisis(g, id)!;
  console.log(renderCrisis(g, c));
  const options: Array<{ label: string; value: Action | null }> = [];
  const blocked: string[] = [];
  for (const response of RESPONSE_IDS) {
    const check = responseProblem(g, me, id, response);
    const r = RESPONSES[response];
    const fit = definitionOf(c).responses[response] ?? 0;
    if (typeof check === "string") {
      // Explain why a fitting response is out of reach (budget, powers, a pending request), not every non-fit.
      if (fit > 0 && !check.startsWith("only")) blocked.push(`${r.title}: ${check}`);
      continue;
    }
    const spend = responseSpending(c, response, check.jurisdictionId);
    const detail = [
      `fit ${(fit * 100).toFixed(0)}%`,
      spend ? `+${spend.pp}pp of GDP on ${spend.department} until it ends` : r.grant > 0 ? `grant of ${(r.grant * 100).toFixed(1)}% of the states' GDP a year` : "no cost",
      response === "emergencyLegislation" ? "parliament votes next quarter" : r.delay > 0 ? `works after ${r.delay} quarter${r.delay > 1 ? "s" : ""}` : "works at once",
    ].join(", ");
    options.push({ label: `${r.title} (${place(g, check.jurisdictionId)}): ${detail}`, value: { type: "respondToCrisis", partyId: me, crisisId: id, response } });
  }
  for (const move of CRISIS_MOVES) {
    if (crisisMoveProblem(g, me, id, move)) continue;
    const impact = crisisMoveImpact(g, groups, c, me, move);
    const verdict = move === "support" ? "helps the government; earns credibility if it is handling it well"
      : impact > 0.05 ? `predicted to land (impact ${impact.toFixed(2)})` : impact < -0.02 ? `likely to backfire (impact ${impact.toFixed(2)})` : `little effect (impact ${impact.toFixed(2)})`;
    options.push({ label: `${MOVE_LABELS[move][0]!.toUpperCase()}${MOVE_LABELS[move].slice(1)}: ${verdict}`, value: { type: "crisisOpposition", partyId: me, crisisId: id, move } });
  }
  if (blocked.length) console.log(`  Not available to you:\n${blocked.map((b) => `    ${b}`).join("\n")}`);
  if (options.length === 0) {
    console.log("  Your party has no part to play in this crisis. Opposition parties can also move an inquiry, table a motion or run a campaign from the legislature menu.");
    return null;
  }
  return choose("Do", [...options, { label: "Back", value: null }]);
}

async function crisesMenu(g: GameState): Promise<void> {
  const what = await choose("Show", [
    { label: "Running crises (national and state)", value: "crises" },
    { label: "One crisis in full", value: "crisis" },
    { label: "Recent news", value: "news" },
    { label: "Political report", value: "report" },
    { label: "Event history and outcomes", value: "history" },
    back,
  ]);
  if (what === "crises") console.log(renderCrises(g));
  else if (what === "crisis") {
    const all = [...g.crises].reverse().slice(0, 20);
    if (all.length === 0) console.log("  Nothing has happened yet.");
    else console.log(renderCrisis(g, await choose("Crisis", all.map((c) => ({ label: crisisLabel(g, c), value: c })))));
  } else if (what === "news") console.log(renderNews(g));
  else if (what === "report") console.log(renderPoliticalReport(g));
  else if (what === "history") console.log(renderEventHistory(g));
}

async function economyMenu(g: GameState): Promise<void> {
  const what = await choose("Show", [
    { label: "National economy (GDP components, sectors, rates)", value: "national" },
    { label: "State economies", value: "states" },
    { label: "One state's economy, sectors and services", value: "state" },
    { label: "A government's budget (taxes, departments, deficit, debt)", value: "budget" },
    { label: "Public services", value: "services" },
    { label: "Enacted policies: progress and consequences", value: "policies" },
    { label: "How demographic groups reacted last quarter", value: "groups" },
    back,
  ]);
  if (what === "national") console.log(renderNationalEconomy(g));
  else if (what === "states") console.log(renderStateEconomies(g));
  else if (what === "state") console.log(renderStateEconomy(g, await choose("State", statesOf(g).map((s) => ({ label: s.name, value: s.id })))));
  else if (what === "budget") console.log(renderBudget(g, await choose("Government", jurisdictionIds(g).map((j) => ({ label: place(g, j), value: j })))));
  else if (what === "services") console.log(renderServices(g));
  else if (what === "policies") console.log(renderPolicies(g));
  else if (what === "groups") console.log(renderGroupResponses(g));
}

async function inspect(g: GameState): Promise<void> {
  const where = await choose("Which legislature", jurisdictionIds(g).map((j) => ({ label: `${place(g, j)} — ${governmentLine(g, j)}`, value: j })));
  const what = await choose("Show", [
    { label: "Seats and roles", value: "seats" },
    { label: "Government, cabinet and coalition agreement", value: "gov" },
    { label: "Bills and motions awaiting a vote", value: "business" },
    { label: "Recent votes", value: "laws" },
    ...(formationOf(g, where) ? [{ label: "Coalition talks and offers", value: "formation" }] : []),
  ]);
  console.log(
    what === "seats" ? renderLegislature(g, where)
      : what === "gov" ? renderGovernment(g, where)
      : what === "business" ? renderBusiness(g, where)
      : what === "laws" ? renderRecentLaws(g, where)
      : renderFormation(g, where),
  );
}

// --- Foreign affairs ---------------------------------------------------------------------------

async function worldMenu(g: GameState): Promise<void> {
  const what = await choose("Show", [
    { label: "World overview", value: "overview" },
    { label: "A country's profile", value: "country" },
    { label: "Foreign governments", value: "governments" },
    { label: "International economy and commodity prices", value: "economy" },
    { label: "Veridia's trade by partner", value: "trade" },
    { label: "Diplomatic relations", value: "relations" },
    { label: "Treaties, agreements and organisations", value: "treaties" },
    { label: "Geopolitical events: disputes, conflicts, emergencies", value: "events" },
    { label: "International news", value: "news" },
    back,
  ]);
  if (what === "overview") console.log(renderWorldOverview(g));
  else if (what === "country") console.log(renderCountryProfile(g, await choose("Country", foreignIds(g).map((id) => ({ label: nation(g, id), value: id })))));
  else if (what === "governments") console.log(renderForeignGovernments(g));
  else if (what === "economy") console.log(renderInternationalEconomy(g));
  else if (what === "trade") console.log(renderTrade(g));
  else if (what === "relations") console.log(renderRelations(g));
  else if (what === "treaties") console.log(renderTreaties(g, true));
  else if (what === "events") console.log(renderGeopolitics(g));
  else if (what === "news") console.log(renderInternationalNews(g));
}

/** The partners' verdicts and parliament's predicted vote on a draft, from the engine's own functions. */
function draftVerdict(g: GameState, draft: AgreementDraft): string {
  const config = getScenario(g.scenarioId);
  const verdicts = agreementVerdicts(g, config, draft);
  const vote = ratificationVote(g, config, draftAgreement(g, draft, g.turn + 1, "proposed"));
  const lines = verdicts.map((v) => `    ${nation(g, v.countryId)}: ${v.accepts ? "would accept" : "would refuse"} (value ${v.value.toFixed(2)} vs ${v.needed.toFixed(2)} needed)${v.reasons.length ? ` — ${v.reasons.join("; ")}` : ""}${v.counterDepth ? `; would take a ${Math.round(v.counterDepth * 100)}% cut` : ""}`);
  return `  ${agreementAccepted(verdicts, draft.kind) ? "Partners likely to agree" : "Partners likely to refuse"}:
${lines.join("\n")}
  Predicted ratification: ${vote.passed ? "PASSES" : "FAILS"} ${vote.yes}–${vote.no} (${vote.abstain} abstain). The answer and the vote come next quarter.`;
}


/** Foreign affairs: the federal government's lead party acts; everyone else watches (and scrutinises from the legislature menu). */
async function foreignAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const config = getScenario(g.scenarioId);
  const lead = foreignActionProblem(g, { type: "diplomaticTalks", partyId: me, countryId: foreignIds(g)[0]! });
  if (lead?.startsWith("only") || lead?.startsWith("a caretaker")) {
    console.log(`  ${lead[0]!.toUpperCase()}${lead.slice(1)}. In opposition, question the government on foreignAffairs, scrutinise it, or whip against agreements when they come to a vote.`);
    return null;
  }
  const ok = (a: Action) => foreignActionProblem(g, a) === null;
  const kind = await choose("Foreign affairs", [
    ...(pendingForVeridia(g).some((a) => a.status === "offered") ? [{ label: "Answer an offer from abroad (free)", value: "answer" }] : []),
    { label: "Propose an agreement, treaty or membership (big move: 2 slots)", value: "propose" },
    { label: "Open diplomatic talks", value: "talks" },
    { label: "Humanitarian aid", value: "aid" },
    { label: "Sanctions (impose or lift)", value: "sanctions" },
    { label: "Ambassadors (recall or restore)", value: "ambassador" },
    { label: "Withdraw from an agreement or organisation", value: "withdraw" },
    back,
  ]);
  if (kind === BACK) return null;
  const country = async (filter: (id: string) => boolean, extra: (id: string) => string = () => "") => {
    const ids = foreignIds(g).filter(filter);
    if (ids.length === 0) { console.log("  No country qualifies."); return null; }
    return choose<string | null>("Country", [...ids.map((id) => ({ label: `${nation(g, id)} — relations ${relationLabel(relationOf(g, VERIDIA, id).relations)}${extra(id)}`, value: id })), { label: "Back", value: null }]);
  };
  switch (kind) {
    case "answer": {
      const offer = await choose<string | null>("Offer", [...pendingForVeridia(g).filter((a) => a.status === "offered").map((a) => ({ label: `${agreementLabel(g, a.id)}${a.kind === "trade" ? ` (${Math.round(a.terms.tariffCut * 100)}% tariff cut)` : ""}`, value: a.id })), { label: "Back", value: null }]);
      if (!offer) return null;
      const ag = g.world.agreements.find((a) => a.id === offer)!;
      const vote = ratificationVote(g, config, ag);
      console.log(`  Accepting puts it to parliament next quarter: predicted ${vote.passed ? "PASSES" : "FAILS"} ${vote.yes}–${vote.no}.`);
      const accept = await choose("Answer", [{ label: "Accept", value: true }, { label: "Decline", value: false }]);
      return { type: "answerAgreement", partyId: me, agreementId: offer, accept };
    }
    case "propose": {
      const k = await choose<AgreementKind>("Kind", AGREEMENT_KINDS.map((x) => ({ label: { trade: "Trade agreement (tariff cuts both ways)", partnership: "Strategic partnership", treaty: "Treaty (settles a dispute, or general cooperation)", membership: "Join an international organisation" }[x], value: x })));
      let counterpartId: string | null;
      if (k === "membership") {
        const orgs = config.world.organizations.filter((o) => ok({ type: "proposeAgreement", partyId: me, kind: k, counterpartId: o.id, depth: 0 }));
        if (orgs.length === 0) { console.log("  There is no organisation Veridia can apply to."); return null; }
        counterpartId = await choose<string | null>("Organisation", [...orgs.map((o) => ({ label: `${organisationName(g, o.id)} (${o.kind}; dues ${(o.duesShareOfGdp * 100).toFixed(2)}% of GDP a year = ${money(o.duesShareOfGdp * nationalGdp(g))})`, value: o.id })), { label: "Back", value: null }]);
      } else counterpartId = await country((id) => ok({ type: "proposeAgreement", partyId: me, kind: k, counterpartId: id, depth: 0.5 }));
      if (!counterpartId) return null;
      let depth = 0;
      if (k === "trade") {
        for (const d of [0.25, 0.5, 0.75, 1]) console.log(`
  ${Math.round(d * 100)}% tariff cut:
${draftVerdict(g, { kind: k, proposer: VERIDIA, counterpartId, depth: d })}`);
        depth = await choose("Tariff cut", [0.25, 0.5, 0.75, 1].map((d) => ({ label: `${Math.round(d * 100)}%`, value: d })));
      } else console.log(draftVerdict(g, { kind: k, proposer: VERIDIA, counterpartId, depth: 0 }));
      const go = await choose("Propose it?", [{ label: "Yes", value: true }, { label: "No", value: false }]);
      return go ? { type: "proposeAgreement", partyId: me, kind: k, counterpartId, depth } : null;
    }
    case "talks": {
      const id = await country((x) => ok({ type: "diplomaticTalks", partyId: me, countryId: x }), (x) => ` · trust ${relationOf(g, VERIDIA, x).trust.toFixed(0)}`);
      if (id) console.log("  Talks improve relations gradually over the next quarters, more with trusting and less hawkish partners, and can ease a dispute.");
      return id ? { type: "diplomaticTalks", partyId: me, countryId: id } : null;
    }
    case "aid": {
      const room = aidRoom(g, VERIDIA, nationalGdp(g));
      const id = await country((x) => ok({ type: "humanitarianAid", partyId: me, countryId: x, amount: 1e6 }), (x) => ` · stability ${Math.round(g.world.countries[x]!.stability)}`);
      if (!id) return null;
      const amounts = [0.1, 0.25, 0.5].map((f) => Math.round((f * room) / 1e6) * 1e6).filter((v) => v > 0);
      if (amounts.length === 0) { console.log("  The aid budget is fully pledged."); return null; }
      const amount = await choose("Aid a year (for a year, paid from the federal budget outside G)", amounts.map((v) => ({ label: money(v), value: v })));
      return { type: "humanitarianAid", partyId: me, countryId: id, amount };
    }
    case "sanctions": {
      const id = await country((x) => ok({ type: "sanctions", partyId: me, countryId: x, impose: true }) || ok({ type: "sanctions", partyId: me, countryId: x, impose: false }));
      if (!id) return null;
      const impose = ok({ type: "sanctions", partyId: me, countryId: id, impose: true });
      console.log(impose
        ? `  Sanctions cut trade with ${nation(g, id)} (exports and imports both), hit relations and trust, and invite retaliation; their economy suffers in proportion to Veridia's weight.`
        : `  Lifting sanctions restores trade access gradually and eases relations.`);
      const go = await choose(impose ? "Impose sanctions?" : "Lift sanctions?", [{ label: "Yes", value: true }, { label: "No", value: false }]);
      return go ? { type: "sanctions", partyId: me, countryId: id, impose } : null;
    }
    case "ambassador": {
      const id = await country((x) => ok({ type: "ambassador", partyId: me, countryId: x, recall: true }) || ok({ type: "ambassador", partyId: me, countryId: x, recall: false }));
      if (!id) return null;
      const recall = ok({ type: "ambassador", partyId: me, countryId: id, recall: true });
      console.log(recall ? "  Recalling the ambassador signals displeasure: relations fall and talks and new agreements stop until restored." : "  Restoring the ambassador reopens talks.");
      return { type: "ambassador", partyId: me, countryId: id, recall };
    }
    case "withdraw": {
      const mine = g.world.agreements.filter((a) => a.status === "active" && a.parties.includes(VERIDIA));
      const orgs = config.world.organizations.filter((o) => ok({ type: "withdrawAgreement", partyId: me, agreementId: `member-${o.id}` }));
      const options = [
        ...mine.filter((a) => ok({ type: "withdrawAgreement", partyId: me, agreementId: a.id })).map((a) => ({ label: agreementLabel(g, a.id), value: a.id as string | null })),
        ...orgs.map((o) => ({ label: `Leave the ${o.name}`, value: `member-${o.id}` as string | null })),
      ];
      if (options.length === 0) { console.log("  Nothing to withdraw from."); return null; }
      const id = await choose("Withdraw from", [...options, { label: "Back", value: null }]);
      if (id) console.log("  Withdrawing breaks a commitment: relations and trust with the partners fall, and trade terms end.");
      return id ? { type: "withdrawAgreement", partyId: me, agreementId: id } : null;
    }
  }
  return null;
}

function save(g: GameState): void {
  mkdirSync("saves", { recursive: true });
  const file = `saves/veridia-${g.seed}-t${g.turn}.json`;
  writeFileSync(file, serializeGame(g));
  console.log(`  Saved to ${file}`);
}

/** The engine's verdict on the queued actions, so nothing fails silently at the end of the quarter. */
function checkQueue(g: GameState, queued: Action[]): void {
  const outcomes = validateActions(g, queued);
  for (const o of outcomes) console.log(`  ${o.status === "applied" ? "✓" : "✗"} ${describeAction(g, o.action)}${o.status === "applied" ? "" : ` — would be rejected: ${o.reason}`}`);
}

const CATEGORY_LABELS: Record<ActionCategory, string> = {
  formation: "Forming a government", government: "Running the government", budget: "The budget", legislation: "Bills, amendments and repeals",
  voting: "Whipping votes (free)", opposition: "Holding the government to account", crisis: "Crises", federalState: "Federal-state relations",
  foreign: "Foreign affairs", campaign: "Campaigning and positioning", party: "Your party",
};

/** Every option the engine's catalogue lists, by category: what you can do now, and why the rest is closed. */
async function catalogueMenu(g: GameState): Promise<Action | null> {
  const options = availableActions(g, g.playerPartyId);
  const byCategory = new Map<ActionCategory, ActionOption[]>();
  for (const o of options) byCategory.set(o.category, [...(byCategory.get(o.category) ?? []), o]);
  const category = await choose<ActionCategory | null>("Everything you can do this quarter", [
    ...[...byCategory].map(([c, list]) => ({ label: `${CATEGORY_LABELS[c]}: ${list.filter((o) => !o.problem).length} open, ${list.filter((o) => o.problem).length} closed`, value: c })),
    { label: "Back", value: null },
  ]);
  if (!category) return null;
  const list = byCategory.get(category)!;
  const closed = new Map<string, string>();
  for (const o of list) if (o.problem && !list.some((x) => x.group === o.group && !x.problem)) closed.set(o.group, o.problem);
  if (closed.size) console.log(`\nClosed:\n${[...closed].map(([group, why]) => `  ${group}: ${why}`).join("\n")}`);
  const open = list.filter((o) => !o.problem);
  if (!open.length) return null;
  const pick = await choose<ActionOption | null>("Queue", [
    ...open.map((o) => ({ label: `${describeAction(g, o.action)}${o.cost === 0 ? " (free)" : o.cost > 1 ? ` (${o.cost} slots)` : ""}${o.editable || o.amounts.length || o.choices.length ? " (as drafted)" : ""}`, value: o })),
    { label: "Back", value: null },
  ]);
  return pick?.action ?? null;
}

async function main(): Promise<void> {
  let game: GameState;
  if (values.load) {
    try {
      game = deserializeGame(readFileSync(values.load, "utf8"));
    } catch (e) {
      console.log(e instanceof SaveError ? `Cannot load ${values.load}. ${e.message}` : `Cannot read ${values.load}: ${e instanceof Error ? e.message : String(e)}`);
      return;
    }
  } else game = initializeWorld({ seed: values.seed, player: await choosePlayer(values.seed) });
  console.log(renderOverview(game));

  for (;;) {
    const queued: Action[] = [];
    console.log(renderPosition(game));
    for (;;) {
      const free = queued.filter((a) => a.type === "respondToOffer" || a.type === "setWhip" || a.type === "answerProgramme" || a.type === "answerAgreement" || a.type === "setStandingOrders").length;
      console.log(`\n${short(game, game.playerPartyId)} · ${game.turn === 0 ? "opening" : `turn ${game.turn}`} · queued: ${queueSummary(game, queued)}${free ? ` (+${free} free)` : ""}`);
      const fedState = federalStateOptions(game);
      const seated = seatedIn(game);
      const cmd = await choose<string>("Command", [
        ...seated.map((j) => ({ label: `Act in the ${place(game, j)} legislature`, value: `j:${j}` })),
        ...(unresolved(game).length ? [{ label: `Respond to a crisis or take a stand (${unresolved(game).length} running)`, value: "crisis" }] : []),
        ...(fedState.length ? [{ label: `Federal-state relations: programmes and challenges (${fedState.length} options)`, value: "fedstate" }] : []),
        { label: `Your party: leadership, factions, candidates, members, money${partyAlert(game)}`, value: "party" },
        { label: "Everything you can do this quarter, and why the rest is closed", value: "catalogue" },
        { label: "Crises, news and public attention", value: "crises" },
        { label: "Economy, budgets, services and policies", value: "economy" },
        { label: `Foreign affairs: act abroad (federal government)${pendingForVeridia(game).some((a) => a.status === "offered") ? " ⚑ offer awaiting an answer" : ""}`, value: "foreign" },
        { label: "The world: countries, trade, relations, treaties, events, news", value: "world" },
        { label: "Inspect a legislature, government or bill", value: "inspect" },
        { label: "States: politics, elections, governments and federal relations", value: "states" },
        { label: `Objectives and legacy${game.turn >= PARAMS.goals.campaignQuarters ? " (campaign over)" : ""}`, value: "goals" },
        { label: "Show your party", value: "me" },
        ...(queued.length ? [{ label: "Review queued actions", value: "review" }, { label: "Clear queued actions", value: "clear" }] : []),
        { label: "End the quarter", value: "end" },
        { label: "Save", value: "save" },
        { label: "Quit", value: "quit" },
      ]);
      if (cmd.startsWith("j:")) {
        const a = await jurisdictionAction(game, cmd.slice(2));
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "fedstate") {
        const a = await choose("Do", [...fedState, { label: "Back", value: null }]);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "party") {
        const a = await partyMenu(game);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "crisis") {
        const a = await crisisAction(game);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "catalogue") {
        const a = await catalogueMenu(game);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "foreign") {
        const a = await foreignAction(game);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "world") await worldMenu(game);
      else if (cmd === "crises") await crisesMenu(game);
      else if (cmd === "economy") await economyMenu(game);
      else if (cmd === "inspect") await inspect(game);
      else if (cmd === "states") await statesMenu(game);
      else if (cmd === "me") console.log(renderPlayerStatus(game));
      else if (cmd === "goals") console.log(renderObjectives(game) + "\n\n" + renderScoreboard(game));
      else if (cmd === "review") checkQueue(game, queued);
      else if (cmd === "clear") queued.length = 0;
      else if (cmd === "save") save(game);
      else if (cmd === "quit") return;
      else break;
    }
    const before = game.history[game.history.length - 1]?.indicators;
    game = processTurn(game, queued).state;
    console.log(renderTurnReport(game));
    console.log(renderNews(game, 1));
    if (game.turn === PARAMS.goals.campaignQuarters) console.log(renderCampaignReport(game));
    console.log(renderOverview(game, before));
  }
}

main().finally(() => rl.close());
