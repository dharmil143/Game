/**
 * npm run play -- [--seed <text>] [--load <file>]
 *
 * Interactive CLI. You lead one party. Each quarter you may queue up to
 * PARAMS.actions.maxActionsPerParty federal and party actions, plus
 * PARAMS.states.maxStateActions in each state (answering coalition offers and
 * programme invitations and whipping your MPs are free), then advance the quarter and read what
 * happened. The menus offer only what your position allows, and every
 * queued action is checked by the engine's own validator before you commit.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import {
  acceptCounter,
  allowedPriorities,
  applyDemand,
  BILL_TEMPLATES,
  canActOn,
  deserializeGame,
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
import { renderBranches, renderElectionCalendar, renderFederalRelations, renderStateDetail, renderStatesOverview } from "./render-states.js";
import {
  PROGRAMME_AREAS,
  actionJurisdiction,
  actionLimit,
  challengeImpact,
  challengeProblem,
  commitment,
  fundsInState,
  grievance,
  programmeStance,
  proposeProblem,
  type DepartmentId,
} from "../src/simulation/index.js";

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
  return `\n${renderTerms(g, t)}\n${responses(g, s).map((a) => renderAssessment(g, a)).join("\n") || "  (no partners yet: a single-party government)"}` +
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
    const refusing = responses(g, s).filter((a) => !a.accepts).map((a) => a.partyId);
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

/** One line per policy option: category, budget cost, timeline, and whether it is already law. */
function templateLabel(g: GameState, j: JurisdictionId, t: (typeof BILL_TEMPLATES)[number]): string {
  const cost = fiscalImpact(g, j, t.effects);
  const fiscal = Math.abs(cost) < 1 ? "no budget cost" : `${cost > 0 ? "costs" : "saves"} ${money(Math.abs(cost))}/yr`;
  const spend = spendingChangePp(t.effects);
  const lag = t.implementationLag ?? PARAMS.parliament.implementationLag;
  const duration = t.effects.durationQuarters === null ? "permanent" : `${t.effects.durationQuarters}q programme`;
  const law = inForceIn(g, j, t.id, g.turn + 1) ? " — ALREADY LAW" : "";
  return `${t.title} [${t.effects.category}] ${fiscal}${spend ? ` (spending ${spend > 0 ? "+" : ""}${spend}pp)` : ""}; starts ${lag}q after enactment, full in ${t.effects.rampQuarters}q, ${duration}${law}`;
}

async function billMenu(g: GameState, j: JurisdictionId): Promise<Action | null> {
  const level = levelOf(j);
  const templates = BILL_TEMPLATES.filter((t) => canActOn(level, t.area));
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
    ...(opposition ? [
      { label: "Ask questions of a minister", value: "question" },
      { label: "Scrutinise the government's budget", value: "scrutiny" },
      { label: "Run a criticism campaign", value: "criticism" },
      { label: "Table an opposition motion", value: "opposition" },
      { label: "Move for an inquiry", value: "inquiry" },
      { label: "Move no confidence in the government", value: "noConfidence" },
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
    out.push({ label: `${st.name}: take on the federal government over funding — ${c.credible ? "credible" : "weak"} (${c.reason}); predicted impact ${challengeImpact(g, me, st.id, null).toFixed(2)}`, value: { type: "challengeFederal", partyId: me, stateId: st.id, policyId: null } });
    for (const pol of g.policies) {
      if (challengeProblem(g, me, st.id, pol.billId)) continue;
      out.push({ label: `${st.name}: refuse to implement ${pol.title} — ${grievance(g, me, st.id, pol.billId).reason}; predicted impact ${challengeImpact(g, me, st.id, pol.billId).toFixed(2)}`, value: { type: "challengeFederal", partyId: me, stateId: st.id, policyId: pol.billId } });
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
    if (a.type === "respondToOffer" || a.type === "setWhip" || a.type === "answerProgramme") continue;
    const j = actionJurisdiction(g, a);
    counts.set(j, (counts.get(j) ?? 0) + 1);
  }
  const parts = [`federal & party ${counts.get("federal") ?? 0}/${actionLimit("federal")}`,
    ...[...counts.keys()].filter((j) => j !== "federal").sort().map((j) => `${place(g, j)} ${counts.get(j)}/${actionLimit(j)}`)];
  return parts.join(" · ");
}

async function partyAction(g: GameState): Promise<Action | null> {
  const me = g.playerPartyId;
  const party = g.parties[me]!;
  const kind = await choose("Party action", [
    { label: "Campaign in a state", value: "campaign" },
    { label: "Fundraise", value: "fundraise" },
    { label: "Change party leader", value: "leader" },
    back,
  ]);
  if (kind === "fundraise") return { type: "fundraise", partyId: me };
  if (kind === "campaign") {
    const stateId = await choose("State", statesOf(g).filter((s) => party.scope === "national" || party.homeStateId === s.id).map((s) => ({ label: s.name, value: s.id })));
    console.log(`  Funds: ${money(party.branches[stateId]?.cash ?? 0)} in the ${stateId} branch (spent first), ${money(party.cash)} nationally.`);
    const amount = await askNumber("Amount in dollars", 1, Math.max(1, Math.floor(fundsInState(party, stateId))));
    return { type: "campaign", partyId: me, stateId, amount };
  }
  if (kind === "leader") {
    const level = party.scope === "national" ? "federal" : "state";
    const candidates = Object.values(g.politicians)
      .filter((p) => p.partyId === me && p.level === level && p.id !== party.leaderId)
      .sort((a, b) => b.competence + b.charisma - (a.competence + a.charisma))
      .slice(0, 6);
    const id = await choose("New leader", [
      ...candidates.map((p) => ({ label: `${p.name} (competence ${Math.round(p.competence)}, charisma ${Math.round(p.charisma)})`, value: p.id })),
      back,
    ]);
    return id === BACK ? null : { type: "changeLeader", partyId: me, politicianId: id };
  }
  return null;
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

async function main(): Promise<void> {
  let game = values.load
    ? deserializeGame(readFileSync(values.load, "utf8"))
    : initializeWorld({ seed: values.seed, player: await choosePlayer(values.seed) });
  console.log(renderOverview(game));

  for (;;) {
    const queued: Action[] = [];
    console.log(renderPosition(game));
    for (;;) {
      const free = queued.filter((a) => a.type === "respondToOffer" || a.type === "setWhip" || a.type === "answerProgramme").length;
      console.log(`\n${short(game, game.playerPartyId)} · ${game.turn === 0 ? "opening" : `turn ${game.turn}`} · queued: ${queueSummary(game, queued)}${free ? ` (+${free} free)` : ""}`);
      const fedState = federalStateOptions(game);
      const seated = seatedIn(game);
      const cmd = await choose<string>("Command", [
        ...seated.map((j) => ({ label: `Act in the ${place(game, j)} legislature`, value: `j:${j}` })),
        ...(unresolved(game).length ? [{ label: `Respond to a crisis or take a stand (${unresolved(game).length} running)`, value: "crisis" }] : []),
        ...(fedState.length ? [{ label: `Federal-state relations: programmes and challenges (${fedState.length} options)`, value: "fedstate" }] : []),
        { label: "Party organisation (campaign, fundraise, leadership)", value: "party" },
        { label: "Crises, news and public attention", value: "crises" },
        { label: "Economy, budgets, services and policies", value: "economy" },
        { label: "Inspect a legislature, government or bill", value: "inspect" },
        { label: "States: politics, elections, governments and federal relations", value: "states" },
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
        const a = await partyAction(game);
        if (a) queued.push(a);
      } else if (cmd === "crisis") {
        const a = await crisisAction(game);
        if (a) {
          queued.push(a);
          checkQueue(game, [a]);
        }
      } else if (cmd === "crises") await crisesMenu(game);
      else if (cmd === "economy") await economyMenu(game);
      else if (cmd === "inspect") await inspect(game);
      else if (cmd === "states") await statesMenu(game);
      else if (cmd === "me") console.log(renderPlayerStatus(game));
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
    console.log(renderOverview(game, before));
  }
}

main().finally(() => rl.close());
