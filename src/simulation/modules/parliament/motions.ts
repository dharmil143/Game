/**
 * Motions are tabled in one quarter and voted on in the next, so every party
 * (including the human's) sees them coming and can instruct its MPs.
 *
 * - No-confidence: needs an absolute majority of the house. If carried, the
 *   government becomes caretaker and formation begins. The defeated government
 *   cannot be reinstated in those talks (coalition/agreement.ts validateTerms):
 *   an alternative government forms, or a snap election follows. A second
 *   successful no-confidence motion in one parliament dissolves it at once.
 * - Confidence (called by the lead party): needs more yes than no. If lost,
 *   the government falls; if won, partners' satisfaction rises.
 * - Opposition motion (non-binding): if carried, the government is embarrassed.
 * - Inquiry: if established, it reports after `inquiryQuarters`.
 * - Emergency legislation (a government's crisis response): governing parties
 *   +1, support parties +0.6, others 0.2 + 0.8 × severity × attention/100 −
 *   0.6 × distance from the lead party. If it passes it takes effect at once.
 *
 * Stances on bringing the government down ("yes" to no-confidence):
 *   lead party −1; partners −1, or +0.3 once satisfaction is below partnerWithdrawal;
 *   support parties −0.6, or +0.4 below supportWithdrawal;
 *   other parties: −tolerance (the investiture rule applied to the sitting government)
 *     + (45 − approval)/50 + 3 × (current support − last election share) − threshold
 *   so a party that tolerated a government at investiture only turns on it
 *   when its approval falls or the party's own polling rises.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import type { GameState, JurisdictionId, Motion, Party, PolicyArea, VoteChoice, VoteResult } from "../../model/types.js";
import {
  approvalOf,
  governmentOf,
  lastElectionShare,
  pollIn,
} from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { whipsOf } from "../../turn/context.js";
import { ideologyDistance } from "../../core/ideology.js";
import { toleranceStance } from "../coalition/formation.js";
import { endGovernment, noteChange } from "../government/formGovernment.js";
import { callSnapElection } from "../coalition/formation.js";
import { recordDefections } from "../coalition/stability.js";
import { applyImpact, areaPerformance, areaWeight } from "./opposition.js";
import { emergencyVoteResult, findCrisis } from "../events/crises.js";
import { conductVote, type StanceFn } from "./voting.js";

const S = PARAMS.stability;
const O = PARAMS.opposition;

export function motionId(j: JurisdictionId, turn: number, partyId: string, kind: Motion["kind"]): string {
  return `motion-${j}-${turn}-${partyId}-${kind}`;
}

export function noConfidenceStance(game: GameState, j: JurisdictionId): StanceFn {
  const gov = governmentOf(game, j);
  const tolerance = toleranceStance(game, j);
  if (!gov || !tolerance) return () => 0;
  const approval = approvalOf(game, j);
  return (party: Party, ideology) => {
    if (party.id === gov.leadPartyId) return -1;
    const sat = gov.partnerSatisfaction[party.id] ?? 60;
    if (gov.partyIds.includes(party.id)) return sat < S.partnerWithdrawal ? 0.3 : -1;
    if (gov.supportPartyIds.includes(party.id)) return sat < S.supportWithdrawal ? 0.4 : -0.6;
    const opportunity = 3 * (pollIn(game, party.id, j) - lastElectionShare(game, party.id, j));
    return -tolerance(party, ideology) + (45 - approval) / 50 + opportunity - PARAMS.confidence.noConfidenceThreshold;
  };
}

function oppositionMotionStance(game: GameState, motion: Motion): StanceFn {
  const gov = governmentOf(game, motion.jurisdictionId);
  const sponsor = must(game.parties, motion.partyId);
  return (party, ideology) => {
    if (party.id === motion.partyId) return 1;
    if (gov?.partyIds.includes(party.id)) return -0.6;
    if (gov?.supportPartyIds.includes(party.id)) return -0.3;
    return 0.5 - ideologyDistance(ideology, sponsor.ideology) + 0.1;
  };
}

function inquiryStance(game: GameState, prev: GameState, motion: Motion): StanceFn {
  const gov = governmentOf(game, motion.jurisdictionId);
  const sponsor = must(game.parties, motion.partyId);
  const failing = motion.area ? Math.max(0, -areaPerformance(game, prev, motion.jurisdictionId, motion.area)) : 0;
  return (party, ideology) => {
    if (party.id === motion.partyId) return 1;
    if (gov?.partyIds.includes(party.id)) return -0.6;
    if (gov?.supportPartyIds.includes(party.id)) return -0.2 + ((gov.partnerSatisfaction[party.id] ?? 60) < 40 ? 0.4 : 0);
    return 0.2 + failing - 0.3 * ideologyDistance(ideology, sponsor.ideology);
  };
}

function emergencyStance(game: GameState, motion: Motion): StanceFn {
  const gov = governmentOf(game, motion.jurisdictionId);
  const crisis = motion.crisisId ? findCrisis(game, motion.crisisId) : undefined;
  const lead = gov ? must(game.parties, gov.leadPartyId) : null;
  const urgency = crisis ? 0.8 * crisis.severity * (crisis.attention / 100) : 0;
  return (party, ideology) => {
    if (gov?.partyIds.includes(party.id)) return 1;
    if (gov?.supportPartyIds.includes(party.id)) return 0.6;
    return 0.2 + urgency - 0.6 * (lead ? ideologyDistance(ideology, lead.ideology) : 0);
  };
}

/** The vote on a motion: each kind's stance and rule. `prev` is the quarter's opening snapshot (inquiries judge performance with it). */
export function motionVote(game: GameState, prev: GameState, motion: Motion, turn: number, whips: Record<string, VoteChoice> = {}): VoteResult {
  const j = motion.jurisdictionId;
  const opts = { turn, whips };
  switch (motion.kind) {
    case "noConfidence":
      return conductVote(game, j, noConfidenceStance(game, j), { ...opts, rule: "absolute", dissent: false });
    case "confidence": {
      const against = noConfidenceStance(game, j);
      return conductVote(game, j, (p, i) => -against(p, i), { ...opts, rule: "relative", dissent: false });
    }
    case "opposition":
      return conductVote(game, j, oppositionMotionStance(game, motion), { ...opts, rule: "relative", dissent: true });
    case "inquiry":
      return conductVote(game, j, inquiryStance(game, prev, motion), { ...opts, rule: "relative", dissent: true });
    case "emergency":
      return conductVote(game, j, emergencyStance(game, motion), { ...opts, rule: "relative", dissent: true });
  }
}

function motionWhips(ctx: TurnContext, motionId: string): Record<string, VoteChoice> {
  const out: Record<string, VoteChoice> = {};
  for (const w of whipsOf(ctx)) if (w.target.kind === "motion" && w.target.motionId === motionId) out[w.partyId] = w.choice;
  return out;
}

function voteOn(ctx: TurnContext, motion: Motion): void {
  const j = motion.jurisdictionId;
  const gov = governmentOf(ctx.next, j);
  if (!gov || gov.id !== motion.governmentId || gov.status !== "active") {
    motion.status = "lapsed";
    if (motion.kind === "emergency") emergencyVoteResult(ctx, motion, null);
    return;
  }
  const result = motionVote(ctx.next, ctx.prev, motion, ctx.turn, motionWhips(ctx, motion.id));
  motion.vote = result;
  motion.status = result.passed ? "passed" : "defeated";
  ctx.events.push({ kind: "motionVote", turn: ctx.turn, motionId: motion.id, result });
  consequences(ctx, motion, result.passed);
}

/**
 * Governments brought down by no-confidence since the legislature was last elected.
 * Motions are decided before the elections phase, so a defeat in the very quarter
 * of an election belongs to the old parliament: only later defeats count.
 */
function noConfidenceDefeatsThisTerm(game: GameState, j: JurisdictionId): number {
  const elected = game.elections.filter((e) => e.jurisdictionId === j).at(-1)?.turn ?? -1;
  return game.governmentHistory.filter((g) => g.jurisdictionId === j && g.endReason === "noConfidence" && (g.endedTurn ?? -1) > elected).length;
}

function consequences(ctx: TurnContext, motion: Motion, passed: boolean): void {
  const j = motion.jurisdictionId;
  const gov = governmentOf(ctx.next, j);
  if (!gov) return;
  if (motion.kind === "noConfidence" && passed) {
    if (motion.vote) recordDefections(ctx.next, j, motion.vote, "yes");
    ctx.events.push(...endGovernment(ctx.next, j, "noConfidence", ctx.turn));
    if (noConfidenceDefeatsThisTerm(ctx.next, j) >= PARAMS.confidence.defeatsBeforeDissolution) callSnapElection(ctx, j);
  }
  if (motion.kind === "confidence") {
    if (!passed) {
      if (motion.vote) recordDefections(ctx.next, j, motion.vote, "no");
      ctx.events.push(...endGovernment(ctx.next, j, "lostConfidenceVote", ctx.turn));
    }
    else {
      for (const p of sortedKeys(gov.partnerSatisfaction)) gov.partnerSatisfaction[p] = clamp((gov.partnerSatisfaction[p] ?? 60) + 5, 0, 100);
      noteChange(ctx.next, gov, ctx.turn, "won a confidence vote");
    }
  }
  if (motion.kind === "opposition" && passed) {
    // A carried motion is worth an impact of 0.5: −motionApproval approval, +credibility.
    applyImpact(ctx, j, motion.partyId, 0.5, 2 * O.motionApproval, "motionCarried", motion.area, `carried a motion against the government on ${motion.area ?? "its record"}`);
  }
  if (motion.kind === "inquiry" && passed) motion.reportTurn = ctx.turn + O.inquiryQuarters;
  if (motion.kind === "emergency") emergencyVoteResult(ctx, motion, passed);
}

function report(ctx: TurnContext, motion: Motion): void {
  const j = motion.jurisdictionId;
  if (!motion.area || !governmentOf(ctx.next, j)) return;
  const area: PolicyArea = motion.area;
  const impact = areaWeight(ctx.next, ctx.config.groups, j, area) * -areaPerformance(ctx.next, ctx.prev, j, area);
  applyImpact(ctx, j, motion.partyId, impact, O.inquiryApproval, "inquiryReport", area,
    impact > 0 ? `inquiry into ${area} found serious failings` : `inquiry into ${area} cleared the government`);
}

/** Vote on motions tabled last quarter and publish inquiry reports that are due. */
export function processMotions(ctx: TurnContext): void {
  for (const id of sortedKeys(ctx.next.motions)) {
    const motion = must(ctx.next.motions, id);
    if (motion.status === "tabled" && motion.tabledTurn < ctx.turn) voteOn(ctx, motion);
    else if (motion.kind === "inquiry" && motion.status === "passed" && motion.reportTurn === ctx.turn) report(ctx, motion);
  }
}

/** Table motions submitted this quarter. */
export function tableMotions(ctx: TurnContext): void {
  for (const a of ctx.accepted) {
    if (a.type !== "tableMotion") continue;
    const gov = governmentOf(ctx.next, a.jurisdictionId);
    if (!gov) continue;
    const id = motionId(a.jurisdictionId, ctx.turn, a.partyId, a.kind);
    ctx.next.motions[id] = {
      id, kind: a.kind, jurisdictionId: a.jurisdictionId, partyId: a.partyId, area: a.area,
      governmentId: gov.id, tabledTurn: ctx.turn, status: "tabled", vote: null, reportTurn: null,
    };
    ctx.events.push({ kind: "motionTabled", turn: ctx.turn, motionId: id });
  }
}
