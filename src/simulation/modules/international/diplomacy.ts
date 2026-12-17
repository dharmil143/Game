/**
 * Diplomacy: relations, agreements, sanctions, ambassadors, aid and talks.
 * The same rules apply to every country; Veridia's government acts through
 * player or NPC actions, foreign governments through `foreignPolicyChoice`,
 * and both use `assessAgreement` to judge a deal.
 *
 * Relations (every pair, each quarter; shocks from acts are added on top):
 *   base = alignmentWeight·clamp(1 − ideology distance, −1, 1) + regimeAffinity·(same regime ? 1 : −1)
 *          + tradeRelations·trade intensity + Σ agreementRelations[kind] + sharedOrganisation·shared blocs/pacts
 *          − disputeRelations·dispute intensity − conflictRelations·conflict intensity
 *          − sanctionRelations·[sanctions either way] − recallRelations·recalls − rivalry·[hawkish rivals]
 *          − blocTension·Σ max(0, −relations(ally, other) − 20)/100 over each side's partners and pact allies
 *   r' = r + relationsReversion·(base − r) + talks (talksGain·trust/50·(0.5 + 0.5·(1 − other's hawkishness)), spread over talksQuarters);   trust' = trust + trustReversion·(50 + r/2 − trust) + keptTrust·agreements
 *
 * Assessment of an agreement by country X with partner P (value ≥ needed accepts):
 *   value = relations/100 + (trust − 50)/100 − 0.1·[X unstable] + kind term:
 *     trade        0.4·openness + 0.5·trade intensity − depth·(0.3·max(0, −openness) + 0.2·[protects industry]) + 0.1·[P larger]
 *     partnership  0.4·alignment − 0.3·|hawkishness_X − hawkishness_P|
 *     treaty       with a dispute: 0.4 − 0.4·hawkishness − 0.2·[territorial] − 0.3·intensity; otherwise 0.15 + 0.2·alignment
 *     membership   members' average of the above with the applicant (trade bloc: trade; security: partnership; global: 0.3)
 *   needed: trade, treaty, membership 0.1; partnership 0.25. Sanctions or recalled
 *   ambassadors between them rule a deal out; a security pact requires defence
 *   spending of at least securitySpending of GDP. A near miss on a trade deal
 *   comes with a counter-proposal (a shallower tariff cut).
 *
 * Veridian agreements are staged: proposed in t, answered by the partner and
 * put to a ratification vote (conductVote with `ratificationStance`) in t + 1.
 * Offers from foreign governments are answered by Veridia's lead party the
 * next quarter (an NPC uses assessAgreement for Veridia; a human decides) and
 * ratified the same way.
 */
import { PARAMS } from "../../config/parameters.js";
import type { ScenarioConfig } from "../../config/schema.js";
import { clamp, must } from "../../core/math.js";
import type { Rng } from "../../core/rng.js";
import {
  FEDERAL,
  VERIDIA,
  type Action,
  type AgreementChange,
  type AgreementKind,
  type CountryId,
  type DiplomaticMove,
  type GameState,
  type VoteChoice,
  type Ideology,
  type InternationalAgreement,
  type Party,
} from "../../model/types.js";
import { governmentOf } from "../../selectors.js";
import { addApproval, whipsOf, type TurnContext } from "../../turn/context.js";
import { conductVote, type StanceFn } from "../parliament/voting.js";
import { agreementStake, lobby } from "../interests/stakes.js";
import {
  activeConflict,
  activeDispute,
  agreementBetween,
  aidRoom,
  allCountryIds,
  countryConfig,
  countryName,
  foreignIds,
  inTradeBloc,
  isMember,
  membersOf,
  pairKey,
  pendingBetween,
  profileOf,
  recalled,
  relationOf,
  sameNeighbourhood,
  sanctioning,
  sanctionsBetween,
  sharedOrganisations,
  strategicAlignment,
  tradeIntensity,
  type CountryProfile,
} from "./world.js";

const W = PARAMS.world;

// --- Relations ------------------------------------------------------------------------------

function rivals(a: CountryProfile, b: CountryProfile): boolean {
  const ambitious = (p: CountryProfile) => p.interests.includes("regionalInfluence") || p.interests.includes("globalInfluence");
  const global = (p: CountryProfile) => p.interests.includes("globalInfluence");
  return a.hawkishness > 0.4 && b.hawkishness > 0.4 && ambitious(a) && ambitious(b) && (sameNeighbourhood(a, b) || (global(a) && global(b)));
}

/** Partners (strategic partnerships, security pacts) of `a` other than `b`. */
function alliesOf(game: GameState, config: ScenarioConfig, a: CountryId, b: CountryId): CountryId[] {
  const out = new Set<CountryId>();
  for (const ag of game.world.agreements) {
    if (ag.status === "active" && ag.kind === "partnership" && ag.parties.includes(a)) for (const p of ag.parties) if (p !== a && p !== b) out.add(p);
  }
  for (const o of config.world.organizations) {
    if (o.kind === "security" && isMember(game, o.id, a)) for (const m of membersOf(game, o.id)) if (m !== a && m !== b) out.add(m);
  }
  return [...out].sort();
}

/** Bloc politics: siding with someone's adversary costs relations with them. */
function blocTension(game: GameState, config: ScenarioConfig, a: CountryId, b: CountryId): number {
  let out = 0;
  for (const p of alliesOf(game, config, a, b)) out += Math.max(0, -relationOf(game, p, b).relations - 20) / 100;
  for (const p of alliesOf(game, config, b, a)) out += Math.max(0, -relationOf(game, p, a).relations - 20) / 100;
  return W.blocTension * out;
}

/** The level a pair's relations drift towards (see header). */
export function foreignRelationsBase(game: GameState, config: ScenarioConfig, a: CountryId, b: CountryId): number {
  const pa = profileOf(game, config, a);
  const pb = profileOf(game, config, b);
  const distance = Math.hypot(pa.ideology.economic - pb.ideology.economic, pa.ideology.social - pb.ideology.social);
  let base = W.alignmentWeight * clamp(1 - distance, -1, 1) + W.regimeAffinity * (pa.democratic === pb.democratic ? 1 : -1) +
    W.tradeRelations * tradeIntensity(game, pa, pb) + W.sharedOrganisation * sharedOrganisations(game, config, a, b);
  for (const ag of game.world.agreements) {
    if (ag.status === "active" && ag.organizationId === null && ag.parties.includes(a) && ag.parties.includes(b)) base += W.agreementRelations[ag.kind];
  }
  base -= W.disputeRelations * (activeDispute(game, a, b)?.intensity ?? 0) + W.conflictRelations * (activeConflict(game, a, b)?.intensity ?? 0);
  base -= W.sanctionRelations * Math.min(1, sanctionsBetween(game, a, b)) + W.recallRelations * ((recalled(game, a, b) ? 1 : 0) + (recalled(game, b, a) ? 1 : 0));
  if (rivals(pa, pb)) base -= W.rivalry;
  base -= blocTension(game, config, a, b);
  return clamp(base, -100, 100);
}

function shock(ctx: TurnContext, a: CountryId, b: CountryId, relations: number, trust = 0): void {
  const r = ctx.next.world.relations[pairKey(a, b)];
  if (!r) return;
  r.relations = clamp(r.relations + relations, -100, 100);
  r.trust = clamp(r.trust + trust, 0, 100);
}

function updateRelations(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  const ids = allCountryIds(prev);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i]!;
      const b = ids[j]!;
      const key = pairKey(a, b);
      const before = relationOf(prev, a, b);
      const r = must(ctx.next.world.relations, key);
      const talks = prev.world.talks[key] ?? 0;
      const gain = Math.min(talks, W.talksGain / W.talksQuarters);
      if (talks > 0) {
        const left = talks - gain;
        if (left > 0.01) ctx.next.world.talks[key] = left;
        else delete ctx.next.world.talks[key];
      }
      r.relations = clamp(r.relations + W.relationsReversion * (foreignRelationsBase(prev, ctx.config, a, b) - before.relations) + gain, -100, 100);
      const kept = prev.world.agreements.filter((x) => x.status === "active" && x.parties.includes(a) && x.parties.includes(b)).length;
      r.trust = clamp(r.trust + W.trustReversion * (50 + before.relations / 2 - before.trust) + W.keptTrust * kept, 0, 100);
    }
  }
}

// --- Agreements -----------------------------------------------------------------------------

export interface AgreementDraft {
  kind: AgreementKind;
  /** The country proposing. */
  proposer: CountryId;
  /** The other country, or the organisation for a membership. */
  counterpartId: string;
  depth: number;
}

export interface AgreementAssessment {
  countryId: CountryId;
  accepts: boolean;
  value: number;
  needed: number;
  reasons: string[];
  /** A deal this country would accept instead (trade only). */
  counterDepth: number | null;
}

function organisation(config: ScenarioConfig, id: string) {
  return config.world.organizations.find((o) => o.id === id);
}

function kindValue(game: GameState, config: ScenarioConfig, x: CountryProfile, p: CountryProfile, kind: AgreementKind | "security" | "global", depth: number, reasons: string[]): number {
  switch (kind) {
    case "trade": {
      const protectedIndustry = x.interests.includes("protectedIndustry") ? 0.2 : 0;
      const cost = depth * (0.3 * Math.max(0, -x.openness) + protectedIndustry);
      if (cost > 0.15) reasons.push("worried about its industries");
      return 0.4 * x.openness + 0.5 * tradeIntensity(game, x, p) - cost + (p.gdp > x.gdp ? 0.1 : 0);
    }
    case "partnership":
    case "security": {
      const alignment = strategicAlignment(x, p);
      if (alignment < 0) reasons.push("does not share the partner's outlook");
      return 0.4 * alignment - 0.3 * Math.abs(x.hawkishness - p.hawkishness);
    }
    case "treaty": {
      const dispute = activeDispute(game, x.id, p.id);
      if (!dispute) return 0.15 + 0.2 * strategicAlignment(x, p);
      if (x.hawkishness > 0.6) reasons.push("will not compromise on the dispute");
      return 0.4 - 0.4 * x.hawkishness - (x.interests.includes("territory") ? 0.2 : 0) - 0.3 * dispute.intensity;
    }
    case "global":
    case "membership":
      return 0.3;
  }
}

/** How a country judges an agreement with `partnerId` (or, for a membership, the applicant joining its organisation). */
export function assessAgreement(game: GameState, config: ScenarioConfig, countryId: CountryId, draft: AgreementDraft, partnerId: CountryId): AgreementAssessment {
  const x = profileOf(game, config, countryId);
  const p = profileOf(game, config, partnerId);
  const reasons: string[] = [];
  const rel = relationOf(game, countryId, partnerId);
  const org = draft.kind === "membership" ? organisation(config, draft.counterpartId) : undefined;
  const kind = org ? (org.kind === "tradeBloc" ? "trade" : org.kind === "security" ? "security" : "global") : draft.kind;
  let value = rel.relations / 100 + (rel.trust - 50) / 100 - (x.stability < W.unrestStability ? 0.1 : 0) + kindValue(game, config, x, p, kind, draft.depth, reasons);
  if (rel.relations < 0) reasons.push("relations are poor");
  if (rel.trust < 35) reasons.push("does not trust the other side");
  let blocked = false;
  if (sanctionsBetween(game, countryId, partnerId) > 0) { blocked = true; reasons.push("sanctions are in force"); }
  if (recalled(game, countryId, partnerId) || recalled(game, partnerId, countryId)) { blocked = true; reasons.push("ambassadors have been recalled"); }
  if (org?.kind === "security" && partnerId === VERIDIA && (game.federal.budget.spending.defence ?? 0) < W.securitySpending) {
    blocked = true;
    reasons.push(`defence spending is below ${(W.securitySpending * 100).toFixed(1)}% of GDP`);
  }
  const needed = draft.kind === "partnership" ? 0.25 : 0.1;
  const accepts = !blocked && value >= needed;
  let counterDepth: number | null = null;
  if (!accepts && !blocked && draft.kind === "trade" && draft.depth > 0.4) {
    const shallower = Math.max(0.2, draft.depth - 0.3);
    const gain = (draft.depth - shallower) * (0.3 * Math.max(0, -x.openness) + (x.interests.includes("protectedIndustry") ? 0.2 : 0));
    if (value + gain >= needed) counterDepth = Math.round(shallower * 100) / 100;
  }
  value = Math.round(value * 100) / 100;
  return { countryId, accepts, value, needed, reasons, counterDepth };
}

/** Every country that must agree, with its verdict (a membership: each current member). */
export function agreementVerdicts(game: GameState, config: ScenarioConfig, draft: AgreementDraft): AgreementAssessment[] {
  if (draft.kind === "membership") {
    return membersOf(game, draft.counterpartId).filter((m) => m !== draft.proposer).map((m) => assessAgreement(game, config, m, draft, draft.proposer));
  }
  return [assessAgreement(game, config, draft.counterpartId, draft, draft.proposer)];
}

/** A membership needs most members (by number) to agree; other agreements the partner. */
export function agreementAccepted(verdicts: readonly AgreementAssessment[], kind: AgreementKind): boolean {
  if (kind !== "membership") return verdicts.every((v) => v.accepts);
  return verdicts.length === 0 || verdicts.filter((v) => v.accepts).length * 2 > verdicts.length;
}

function partnerIdeology(game: GameState, config: ScenarioConfig, ag: InternationalAgreement): Ideology {
  const other = ag.organizationId ? null : ag.parties.find((p) => p !== VERIDIA);
  return other ? profileOf(game, config, other).ideology : { economic: 0, social: 0 };
}

/**
 * How Veridian parties view ratifying an agreement: governing parties back their own government's deals,
 * and parties weigh what their friendly interests stand to win or lose from opening trade (interests/stakes.ts).
 */
export function ratificationStance(game: GameState, config: ScenarioConfig, ag: InternationalAgreement): StanceFn {
  const gov = governmentOf(game, FEDERAL);
  const org = ag.organizationId ? organisation(config, ag.organizationId) : undefined;
  const partner = partnerIdeology(game, config, ag);
  return (party: Party, ideology: Ideology) => {
    const side = gov && (gov.partyIds.includes(party.id) || gov.supportPartyIds.includes(party.id)) ? 0.5 : -0.1;
    let view: number;
    const tradeView = 0.6 * ideology.economic + 0.2 - 0.4 * Math.max(0, ideology.social - 0.3);
    if (ag.kind === "trade" || org?.kind === "tradeBloc") view = tradeView;
    else if (ag.kind === "partnership") view = 0.5 * (1 - Math.hypot(ideology.economic - partner.economic, ideology.social - partner.social)) - 0.1;
    else if (ag.kind === "treaty") view = 0.3 - 0.3 * Math.max(0, ideology.social);
    else if (org?.kind === "security") view = 0.4 * ideology.social + 0.1;
    else view = 0.3;
    return side + view + lobby(game, party.id, (def) => agreementStake(config, ag, def));
  };
}

function predictRatification(game: GameState, config: ScenarioConfig, ag: InternationalAgreement, ctx?: TurnContext, given: Readonly<Record<string, VoteChoice>> = {}) {
  const whips: Record<string, VoteChoice> = { ...given };
  if (ctx) for (const w of whipsOf(ctx)) if (w.target.kind === "agreement" && w.target.agreementId === ag.id) whips[w.partyId] = w.choice;
  return conductVote(game, FEDERAL, ratificationStance(game, config, ag), { turn: ctx?.turn ?? game.turn + 1, rule: "relative", whips, dissent: true });
}

/** Predicted ratification vote on an agreement (CLI, NPCs and predictAction), with any whips already set. */
export function ratificationVote(game: GameState, config: ScenarioConfig, ag: InternationalAgreement, whips: Readonly<Record<string, VoteChoice>> = {}) {
  return predictRatification(game, config, ag, undefined, whips);
}

/** A draft as an agreement record (not yet stored). */
export function draftAgreement(game: GameState, draft: AgreementDraft, turn: number, status: InternationalAgreement["status"]): InternationalAgreement {
  const membership = draft.kind === "membership";
  const dispute = draft.kind === "treaty" ? activeDispute(game, draft.proposer, draft.counterpartId) : undefined;
  const quarters = W.agreementQuarters[draft.kind];
  return {
    id: `intl-${turn}-${draft.kind}-${draft.proposer}-${draft.counterpartId}`,
    kind: draft.kind,
    parties: membership ? [draft.proposer] : [draft.proposer, draft.counterpartId].sort(),
    organizationId: membership ? draft.counterpartId : null,
    proposer: draft.proposer,
    proposedTurn: turn,
    status,
    startTurn: null,
    endTurn: null,
    endedTurn: null,
    terms: {
      tariffCut: draft.kind === "trade" ? clamp(draft.depth, 0.2, 1) : 0,
      durationQuarters: membership || dispute ? null : quarters,
      renewable: !membership && !dispute,
      disputeId: dispute?.id ?? null,
    },
    detail: "",
  };
}

function update(ctx: TurnContext, ag: InternationalAgreement, status: AgreementChange, detail: string): void {
  ag.detail = detail;
  ctx.events.push({ kind: "agreementUpdate", turn: ctx.turn, agreementId: ag.id, status, detail });
}

function activate(ctx: TurnContext, ag: InternationalAgreement): void {
  ag.status = "active";
  ag.startTurn = ctx.turn;
  ag.endTurn = ag.terms.durationQuarters === null ? null : ctx.turn + ag.terms.durationQuarters - 1;
  if (ag.organizationId) {
    const members = (ctx.next.world.organizations[ag.organizationId] ??= []);
    for (const p of ag.parties) if (!members.includes(p)) members.push(p);
    members.sort();
  }
  if (ag.terms.disputeId) {
    const d = ctx.next.world.disputes.find((x) => x.id === ag.terms.disputeId);
    if (d && d.resolvedTurn === null) {
      d.resolvedTurn = ctx.turn;
      d.intensity = 0;
      ctx.events.push({ kind: "worldDevelopment", turn: ctx.turn, change: "disputeResolved", countryIds: [...d.countryIds], refId: d.id, detail: `settled by treaty: ${d.issue}` });
    }
  }
  const [a, b] = ag.parties;
  if (a && b) shock(ctx, a, b, 5, 5);
}

/** Phase: Veridian proposals and foreign offers to Veridia from last quarter are answered and ratified. */
function resolvePending(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const ag of ctx.next.world.agreements) {
    if ((ag.status !== "proposed" && ag.status !== "offered") || ag.proposedTurn >= ctx.turn) continue;
    const before = must(Object.fromEntries(prev.world.agreements.map((x) => [x.id, x])), ag.id);
    if (!ag.parties.includes(VERIDIA) && !ag.organizationId) continue;
    if (ag.status === "offered") {
      const answer = ctx.accepted.find((a): a is Extract<Action, { type: "answerAgreement" }> => a.type === "answerAgreement" && a.agreementId === ag.id);
      if (!answer) {
        ag.status = "rejected";
        ag.endedTurn = ctx.turn;
        update(ctx, ag, "lapsed", "Veridia did not answer the offer");
        continue;
      }
      if (!answer.accept) {
        ag.status = "rejected";
        ag.endedTurn = ctx.turn;
        shock(ctx, VERIDIA, ag.proposer, -W.rejectedRelations);
        update(ctx, ag, "rejected", "Veridia declined the offer");
        continue;
      }
    } else {
      const draft: AgreementDraft = { kind: ag.kind, proposer: VERIDIA, counterpartId: ag.organizationId ?? ag.parties.find((p) => p !== VERIDIA)!, depth: ag.terms.tariffCut };
      const verdicts = agreementVerdicts(prev, ctx.config, draft);
      if (!agreementAccepted(verdicts, ag.kind)) {
        ag.status = "rejected";
        ag.endedTurn = ctx.turn;
        const reasons = verdicts.filter((v) => !v.accepts).flatMap((v) => v.reasons);
        const counter = verdicts.find((v) => v.counterDepth !== null)?.counterDepth;
        update(ctx, ag, "rejected", `${reasons[0] ?? "the terms were not good enough"}${counter ? `; would accept a ${Math.round(counter * 100)}% tariff cut` : ""}`);
        continue;
      }
    }
    const vote = predictRatification(prev, ctx.config, before, ctx);
    ctx.events.push({ kind: "ratificationVote", turn: ctx.turn, agreementId: ag.id, result: vote });
    if (!vote.passed) {
      ag.status = "rejected";
      ag.endedTurn = ctx.turn;
      if (ag.parties.length > 1) shock(ctx, ag.parties[0]!, ag.parties[1]!, -W.rejectedRelations);
      addApproval(ctx, FEDERAL, -1);
      update(ctx, ag, "ratificationFailed", `Parliament refused to ratify it ${vote.yes}–${vote.no}`);
      continue;
    }
    activate(ctx, ag);
    addApproval(ctx, FEDERAL, 0.5);
    update(ctx, ag, "signed", `ratified ${vote.yes}–${vote.no}`);
  }
}

/** Expiring agreements are renewed if every party still wants them, otherwise they lapse. */
function expireAgreements(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const ag of ctx.next.world.agreements) {
    if (ag.status !== "active" || ag.endTurn === null || ag.endTurn >= ctx.turn) continue;
    const [a, b] = ag.parties;
    const willing = ag.terms.renewable && a && b &&
      [a, b].every((x) => assessAgreement(prev, ctx.config, x, { kind: ag.kind, proposer: x === a ? b : a, counterpartId: x, depth: ag.terms.tariffCut }, x === a ? b : a).accepts);
    if (willing && ag.terms.durationQuarters) {
      ag.endTurn = ctx.turn + ag.terms.durationQuarters - 1;
      update(ctx, ag, "renewed", "renewed by both sides");
    } else {
      ag.status = "expired";
      ag.endedTurn = ctx.turn;
      update(ctx, ag, "expired", "allowed to lapse");
    }
  }
}

function withdraw(ctx: TurnContext, ag: InternationalAgreement, by: CountryId): void {
  ag.status = "withdrawn";
  ag.endedTurn = ctx.turn;
  if (ag.organizationId) {
    const members = ctx.next.world.organizations[ag.organizationId] ?? [];
    ctx.next.world.organizations[ag.organizationId] = members.filter((m) => m !== by);
    for (const m of members) if (m !== by) shock(ctx, by, m, -5, -5);
  } else {
    const other = ag.parties.find((p) => p !== by);
    if (other) shock(ctx, by, other, -10, ag.endTurn !== null ? -W.brokenTrust : -W.brokenTrust / 2);
  }
  update(ctx, ag, "withdrawn", `${countryName(ctx.config, by)} withdrew`);
}

/** Leaving an organisation Veridia belongs to without a membership agreement (e.g. a founding membership). */
function leaveOrganisation(ctx: TurnContext, orgId: string, by: CountryId): void {
  const members = ctx.next.world.organizations[orgId] ?? [];
  ctx.next.world.organizations[orgId] = members.filter((m) => m !== by);
  for (const m of members) if (m !== by) shock(ctx, by, m, -5, -5);
  ctx.events.push({ kind: "agreementUpdate", turn: ctx.turn, agreementId: `member-${orgId}`, status: "withdrawn", detail: `left the ${orgId}` });
}

// --- Diplomatic acts (every country, Veridia included) ---------------------------------------

export type ForeignAct =
  | { move: "sanctions" | "liftSanctions" | "recall" | "restore" | "talks"; target: CountryId }
  | { move: "aid"; target: CountryId; annual: number }
  | { move: "tariff"; change: number }
  | { move: "propose"; draft: AgreementDraft }
  | { move: "withdraw"; agreementId: string };

function emitAct(ctx: TurnContext, by: CountryId, target: CountryId, move: DiplomaticMove, detail: string): void {
  ctx.events.push({ kind: "diplomacy", turn: ctx.turn, by, target, move, detail });
}

/** What a bilateral act does at once: relations and trust between the two, talks progress, and how much a running dispute between them eases (if there is one). */
export interface ActImpact {
  relations: number;
  trust: number;
  talks: number;
  dispute: number;
}

/**
 * The immediate impact of a bilateral act (sanctions, ambassadors, talks, aid), from the quarter's opening snapshot:
 *   sanctions −sanctionShock relations, −sanctionTrust trust; lifting them or restoring an ambassador +5 relations;
 *   recall −recallShock; talks progress talksGain × trust/50 × (0.5 + 0.5 × willingness), easing a dispute by
 *   talksDispute × willingness (willingness = 1 − hawkishness); aid +aidRelations × e relations and 3e trust,
 *   e = min(1, annual / (aidScale × recipient GDP)). applyAct applies exactly this; predictions read it.
 */
export function actImpact(game: GameState, config: ScenarioConfig, by: CountryId, act: ForeignAct): ActImpact {
  const none = { relations: 0, trust: 0, talks: 0, dispute: 0 };
  switch (act.move) {
    case "sanctions":
      return { ...none, relations: -W.sanctionShock, trust: -W.sanctionTrust };
    case "liftSanctions":
    case "restore":
      return { ...none, relations: 5 };
    case "recall":
      return { ...none, relations: -W.recallShock };
    case "talks": {
      const trust = relationOf(game, by, act.target).trust;
      const willing = 1 - profileOf(game, config, act.target).hawkishness;
      return { ...none, talks: W.talksGain * (trust / 50) * (0.5 + 0.5 * willing), dispute: W.talksDispute * willing };
    }
    case "aid": {
      const effect = Math.min(1, act.annual / (W.aidScale * profileOf(game, config, act.target).gdp));
      return { ...none, relations: W.aidRelations * effect, trust: 3 * effect };
    }
    default:
      return none;
  }
}

export function applyAct(ctx: TurnContext, by: CountryId, act: ForeignAct): void {
  const w = ctx.next.world;
  const prev = ctx.prev as GameState;
  const impact = () => actImpact(prev, ctx.config, by, act);
  switch (act.move) {
    case "sanctions":
      if (sanctioning(ctx.next, by, act.target)) return;
      w.sanctions.push({ by, target: act.target, startTurn: ctx.turn, endTurn: null });
      shock(ctx, by, act.target, impact().relations, impact().trust);
      emitAct(ctx, by, act.target, "sanctions", "imposed sanctions");
      return;
    case "liftSanctions":
      for (const s of w.sanctions) if (s.endTurn === null && s.by === by && s.target === act.target) s.endTurn = ctx.turn;
      shock(ctx, by, act.target, impact().relations);
      emitAct(ctx, by, act.target, "liftSanctions", "lifted sanctions");
      return;
    case "recall":
      if (recalled(ctx.next, by, act.target)) return;
      w.recalls.push({ by, target: act.target, turn: ctx.turn, endTurn: null });
      shock(ctx, by, act.target, impact().relations);
      emitAct(ctx, by, act.target, "recall", "recalled its ambassador");
      return;
    case "restore":
      for (const r of w.recalls) if (r.endTurn === null && r.by === by && r.target === act.target) r.endTurn = ctx.turn;
      shock(ctx, by, act.target, impact().relations);
      emitAct(ctx, by, act.target, "restore", "sent its ambassador back");
      return;
    case "talks": {
      // Talks achieve as much as the other side is willing to give.
      const key = pairKey(by, act.target);
      const { talks, dispute } = impact();
      w.talks[key] = (w.talks[key] ?? 0) + talks;
      const d = w.disputes.find((x) => x.resolvedTurn === null && x.countryIds.includes(by) && x.countryIds.includes(act.target));
      if (d) d.intensity = Math.max(0, d.intensity - dispute);
      emitAct(ctx, by, act.target, "talks", d ? `held talks, easing the dispute over ${d.issue}` : "held talks");
      return;
    }
    case "aid": {
      const { relations, trust } = impact();
      w.aid.push({ donor: by, recipient: act.target, annual: act.annual, startTurn: ctx.turn, endTurn: ctx.turn + W.aidQuarters - 1 });
      shock(ctx, by, act.target, relations, trust);
      emitAct(ctx, by, act.target, "aid", `pledged $${Math.round(act.annual / 1e6)}m a year in humanitarian aid`);
      return;
    }
    case "tariff": {
      const c = w.countries[by];
      if (!c) return;
      c.tariff = clamp(c.tariff + act.change, 0, W.maxTariff);
      emitAct(ctx, by, by, "tariff", `${act.change > 0 ? "raised" : "cut"} its tariffs to ${Math.round(c.tariff * 100)}%`);
      return;
    }
    case "propose": {
      const d = act.draft;
      // The other side may have proposed the same deal this quarter: one agreement only.
      if (actProblem(ctx.next, ctx.config, by, act)) return;
      if (d.counterpartId === VERIDIA) {
        const ag = draftAgreement(prev, d, ctx.turn, "offered");
        w.agreements.push(ag);
        update(ctx, ag, "offered", "offered to Veridia; it answers next quarter");
        return;
      }
      if (by === VERIDIA) {
        const ag = draftAgreement(prev, d, ctx.turn, "proposed");
        w.agreements.push(ag);
        update(ctx, ag, "proposed", "the partner answers and parliament votes next quarter");
        return;
      }
      // Between foreign governments a deal both want is signed at once.
      const ag = draftAgreement(prev, d, ctx.turn, "proposed");
      w.agreements.push(ag);
      activate(ctx, ag);
      update(ctx, ag, "signed", "signed");
      return;
    }
    case "withdraw": {
      const ag = w.agreements.find((x) => x.id === act.agreementId);
      if (ag && ag.status === "active") withdraw(ctx, ag, by);
      else if (act.agreementId.startsWith("member-")) leaveOrganisation(ctx, act.agreementId.slice("member-".length), by);
      return;
    }
  }
}

// --- NPC foreign policy ------------------------------------------------------------------------

function majorEconomy(game: GameState, config: ScenarioConfig, by: CountryId, target: CountryId): boolean {
  return profileOf(game, config, by).gdp >= 0.3 * profileOf(game, config, target).gdp;
}

/** Annual aid a country may still pledge: aidMaxShareOfGdp of its GDP less what it has pledged (the rule actProblem applies). */
export function aidLimit(game: GameState, config: ScenarioConfig, by: CountryId): number {
  return aidRoom(game, by, profileOf(game, config, by).gdp);
}

/** Problems with an act, the same for every country (Veridia's validator adds its own checks). */
export function actProblem(game: GameState, config: ScenarioConfig, by: CountryId, act: ForeignAct): string | null {
  if ("target" in act) {
    if (act.target === by) return "a country cannot act against itself";
    if (act.target !== VERIDIA && !game.world.countries[act.target]) return `unknown country ${act.target}`;
  }
  switch (act.move) {
    case "sanctions":
      if (sanctioning(game, by, act.target)) return "sanctions are already in force";
      if (inTradeBloc(game, config, by, act.target)) return "members of a trade bloc may not sanction one another";
      return null;
    case "liftSanctions":
      return sanctioning(game, by, act.target) ? null : "there are no sanctions to lift";
    case "recall":
      return recalled(game, by, act.target) ? "the ambassador has already been recalled" : null;
    case "restore":
      return recalled(game, by, act.target) ? null : "the ambassador is in post";
    case "talks": {
      if (recalled(game, by, act.target) || recalled(game, act.target, by)) return "talks need ambassadors in post";
      const recent = game.history.slice(-W.talksCooldown).some((r) => r.events.some((e) => e.kind === "diplomacy" && e.move === "talks" && e.by === by && e.target === act.target));
      return recent ? `talks were held within the last ${W.talksCooldown} quarters` : null;
    }
    case "aid": {
      if (act.annual <= 0) return "aid must be positive";
      if (sanctioning(game, by, act.target)) return "aid cannot go to a country under your sanctions";
      const room = aidLimit(game, config, by);
      return act.annual > room ? `aid pledges are capped at ${(W.aidMaxShareOfGdp * 100).toFixed(1)}% of GDP ($${Math.round(room / 1e6)}m a year left)` : null;
    }
    case "tariff":
      return by === VERIDIA ? "Veridia sets its tariffs through customs" : null;
    case "propose": {
      const d = act.draft;
      if (d.kind === "membership") {
        const org = organisation(config, d.counterpartId);
        if (!org) return `unknown organisation ${d.counterpartId}`;
        if (isMember(game, org.id, by)) return "already a member";
        if (game.world.agreements.some((x) => x.status === "proposed" && x.organizationId === org.id && x.parties.includes(by))) return "an application is already pending";
        return null;
      }
      if (d.counterpartId === by) return "a country cannot sign with itself";
      if (d.counterpartId !== VERIDIA && !game.world.countries[d.counterpartId]) return `unknown country ${d.counterpartId}`;
      if (agreementBetween(game, by, d.counterpartId, d.kind)) return `a ${d.kind} agreement is already in force`;
      if (pendingBetween(game, by, d.counterpartId, d.kind)) return "a proposal is already pending";
      const turnedDown = game.world.agreements.some((x) => x.kind === d.kind && x.status === "rejected" && x.parties.includes(by) && x.parties.includes(d.counterpartId) &&
        game.turn - (x.endedTurn ?? x.proposedTurn) < W.proposalCooldown);
      if (turnedDown) return `a similar proposal was turned down less than ${W.proposalCooldown} quarters ago`;
      if (d.kind === "trade" && inTradeBloc(game, config, by, d.counterpartId)) return "trade is already tariff-free in their common bloc";
      if (d.kind === "trade" && (d.depth < 0.2 || d.depth > 1)) return "a tariff cut must be between 20% and 100%";
      if (sanctionsBetween(game, by, d.counterpartId) > 0) return "sanctions are in force";
      if (recalled(game, by, d.counterpartId) || recalled(game, d.counterpartId, by)) return "ambassadors have been recalled";
      return null;
    }
    case "withdraw": {
      if (act.agreementId.startsWith("member-")) return isMember(game, act.agreementId.slice("member-".length), by) ? null : "not a member";
      const ag = game.world.agreements.find((x) => x.id === act.agreementId);
      return ag && ag.status === "active" && ag.parties.includes(by) ? null : "no such agreement in force";
    }
  }
}

/**
 * What a government would do abroad this quarter (at most one act), the same
 * rules for every country. Retaliation for new sanctions comes first; other
 * moves are considered with chance npcActionChance, in a fixed order.
 */
export function foreignPolicyChoice(game: GameState, config: ScenarioConfig, id: CountryId, rng: Rng): ForeignAct | null {
  const me = profileOf(game, config, id);
  const others = allCountryIds(game).filter((o) => o !== id);
  const ok = (act: ForeignAct) => (actProblem(game, config, id, act) === null ? act : null);
  // Retaliation against sanctions imposed last quarter.
  for (const o of others) {
    const fresh = game.world.sanctions.some((s) => s.endTurn === null && s.by === o && s.target === id && s.startTurn === game.turn);
    if (fresh && !sanctioning(game, id, o) && rng.next() < W.retaliation * (0.3 + me.hawkishness)) {
      const act = ok({ move: "sanctions", target: o });
      if (act) return act;
    }
  }
  if (rng.next() >= W.npcActionChance) return null;
  for (const o of others) {
    const r = relationOf(game, id, o);
    if (sanctioning(game, id, o)) {
      const long = game.world.sanctions.some((s) => s.endTurn === null && s.by === id && s.target === o && game.turn - s.startTurn >= 12);
      if (r.relations > W.npcLiftRelations || (long && !sanctioning(game, o, id))) { const act = ok({ move: "liftSanctions", target: o }); if (act) return act; }
    }
    if (recalled(game, id, o) && r.relations > W.npcRestoreRelations) { const act = ok({ move: "restore", target: o }); if (act) return act; }
    const dispute = activeDispute(game, id, o);
    const incident = (dispute?.intensity ?? 0) > 0.6 || activeConflict(game, id, o) || sanctioning(game, o, id);
    if (r.relations < W.npcRecallRelations && incident && !recalled(game, id, o)) { const act = ok({ move: "recall", target: o }); if (act) return act; }
    // Sanction a hostile country in a dispute or war with us, or at war with one of our allies.
    const alliedWar = r.relations < W.npcAllySanctionRelations && alliesOf(game, config, id, o).some((x) => activeConflict(game, o, x));
    const ownFight = r.relations < W.npcSanctionRelations && ((dispute?.intensity ?? 0) >= 0.5 || activeConflict(game, id, o));
    if ((ownFight || alliedWar) && me.hawkishness >= 0.4 && majorEconomy(game, config, id, o)) {
      const act = ok({ move: "sanctions", target: o });
      if (act) return act;
    }
  }
  for (const o of others) {
    const r = relationOf(game, id, o);
    const them = profileOf(game, config, o);
    const dispute = activeDispute(game, id, o);
    const important = tradeIntensity(game, me, them) > 0.1 || sameNeighbourhood(me, them);
    if (((dispute && dispute.intensity > 0.35) || (important && r.relations < 0 && !sanctioning(game, id, o))) && rng.next() < 1 - me.hawkishness) {
      const act = ok({ move: "talks", target: o });
      if (act) return act;
    }
  }
  for (const o of others) {
    const them = profileOf(game, config, o);
    const r = relationOf(game, id, o);
    if (them.stability < W.npcAidStability && r.relations > 10 && me.gdp / me.population > 20_000) {
      const act = ok({ move: "aid", target: o, annual: Math.round(W.npcAidShare * me.gdp) });
      if (act) return act;
    }
  }
  for (const o of others) {
    const them = profileOf(game, config, o);
    const r = relationOf(game, id, o);
    const tryDeal = (draft: AgreementDraft): ForeignAct | null => {
      if (actProblem(game, config, id, { move: "propose", draft })) return null;
      const mine = assessAgreement(game, config, id, draft, o);
      const theirs = agreementVerdicts(game, config, draft);
      return mine.accepts && agreementAccepted(theirs, draft.kind) ? { move: "propose", draft } : null;
    };
    const dispute = activeDispute(game, id, o);
    if (dispute && dispute.intensity < 0.5 && r.relations > 0 && r.trust > 40) { const act = tryDeal({ kind: "treaty", proposer: id, counterpartId: o, depth: 0 }); if (act) return act; }
    if (r.relations >= W.npcTradeRelations && me.openness > 0) { const act = tryDeal({ kind: "trade", proposer: id, counterpartId: o, depth: me.openness > 0.5 ? 1 : 0.6 }); if (act) return act; }
    if (r.relations >= W.npcPartnershipRelations && strategicAlignment(me, them) > 0.3) { const act = tryDeal({ kind: "partnership", proposer: id, counterpartId: o, depth: 0 }); if (act) return act; }
  }
  for (const ag of game.world.agreements) {
    if (ag.status !== "active" || ag.organizationId || !ag.parties.includes(id)) continue;
    const other = ag.parties.find((p) => p !== id)!;
    if (relationOf(game, id, other).relations < -20) return { move: "withdraw", agreementId: ag.id };
  }
  if (id !== VERIDIA) {
    const c = must(game.world.countries, id);
    const cfg = countryConfig(config, id);
    if (me.openness < 0 && c.economy.growth < cfg.potentialGrowth - 1 && c.tariff < Math.min(W.maxTariff, cfg.tariff + W.tariffCreep)) return { move: "tariff", change: W.tariffStep };
    if (me.openness > 0.3 && c.tariff > cfg.tariff) return { move: "tariff", change: -Math.min(W.tariffStep, c.tariff - cfg.tariff) };
  }
  return null;
}

/** Veridia's foreign-affairs actions as acts (for the shared rules). */
export function actOf(a: Action): ForeignAct | null {
  switch (a.type) {
    case "proposeAgreement":
      return { move: "propose", draft: { kind: a.kind, proposer: VERIDIA, counterpartId: a.counterpartId, depth: a.depth } };
    case "withdrawAgreement":
      return { move: "withdraw", agreementId: a.agreementId };
    case "sanctions":
      return { move: a.impose ? "sanctions" : "liftSanctions", target: a.countryId };
    case "ambassador":
      return { move: a.recall ? "recall" : "restore", target: a.countryId };
    case "diplomaticTalks":
      return { move: "talks", target: a.countryId };
    case "humanitarianAid":
      return { move: "aid", target: a.countryId, annual: a.amount };
    default:
      return null;
  }
}

/** The action that carries out an act for a Veridian party (NPC governments use the same rules as foreign ones). */
export function actionOf(partyId: string, act: ForeignAct): Action | null {
  switch (act.move) {
    case "propose":
      return { type: "proposeAgreement", partyId, kind: act.draft.kind, counterpartId: act.draft.counterpartId, depth: act.draft.depth };
    case "withdraw":
      return { type: "withdrawAgreement", partyId, agreementId: act.agreementId };
    case "sanctions":
    case "liftSanctions":
      return { type: "sanctions", partyId, countryId: act.target, impose: act.move === "sanctions" };
    case "recall":
    case "restore":
      return { type: "ambassador", partyId, countryId: act.target, recall: act.move === "recall" };
    case "talks":
      return { type: "diplomaticTalks", partyId, countryId: act.target };
    case "aid":
      return { type: "humanitarianAid", partyId, countryId: act.target, amount: act.annual };
    case "tariff":
      return null;
  }
}

/** Phase step: Veridia's actions, pending agreements, expiry, foreign decisions, then relations. */
export function processDiplomacy(ctx: TurnContext): void {
  const prev = ctx.prev as GameState;
  for (const a of ctx.accepted) {
    const act = actOf(a);
    if (act) applyAct(ctx, VERIDIA, act);
  }
  resolvePending(ctx);
  expireAgreements(ctx);
  for (const id of foreignIds(prev)) {
    const act = foreignPolicyChoice(prev, ctx.config, id, ctx.rng("foreign", id));
    if (act) applyAct(ctx, id, act);
  }
  updateRelations(ctx);
}
