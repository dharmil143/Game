/**
 * Text for choosing actions, shared by every front end: category labels for the catalogue, labels for the
 * fields a player may change, and a plain-language read-out of `predictAction`. The numbers all come from the
 * engine (the catalogue and the prediction); this file only words them.
 */
import {
  federalSupportIn,
  interestDefinition,
  type ActionCategory,
  type ActionPrediction,
  type AmountRange,
  type GameState,
  type PartyId,
  type PolicyArea,
  type PredictedEffect,
} from "../simulation/index.js";
import { money, nation, pct, person, place, short, signed } from "./format.js";
import { areaLabel, capital, readableReason } from "./labels.js";
import { groupLabel } from "./moves.js";

export const CATEGORY_LABELS: Record<ActionCategory, string> = {
  formation: "Forming a government", government: "Running the government", budget: "The budget", legislation: "Bills, amendments and repeals",
  voting: "Whipping votes (free)", opposition: "Holding the government to account", crisis: "Crises", federalState: "Federal-state relations",
  foreign: "Foreign affairs", campaign: "Campaigning and positioning", party: "Your party",
};

/** Catalogue categories in the order a front end lists them. */
export const CATEGORY_ORDER: readonly ActionCategory[] = [
  "formation", "government", "budget", "legislation", "voting", "opposition", "crisis", "federalState", "foreign", "campaign", "party",
];

const FIELD_LABELS: Record<string, string> = {
  amount: "Amount", change: "Change", grant: "Annual grant (% of state GDP)", spendingChange: "Spending change", taxChange: "Revenue change",
  "package.spendingChange": "Spending change", "package.taxChange": "Revenue change", "package.focus": "Department to focus on",
  accept: "Your answer", choice: "How your MPs vote", depth: "Tariff cut",
  "focus.area": "Issue to campaign on", "focus.groupId": "Voters to aim at",
};

/** A readable label for a catalogue amount or choice field. */
export const fieldLabel = (field: string): string => FIELD_LABELS[field] ?? field;

/** A value of a catalogue amount, in its unit. */
export function amountText(unit: AmountRange["unit"], v: number): string {
  switch (unit) {
    case "$": return money(v);
    case "pp of GDP": return `${signed(v, 2)}pp of GDP`;
    case "rate points": return `${signed(v, 2)} points`;
    case "share": return pct(v * 100, 0);
  }
}

const CHOICE_VALUES: Record<string, string> = {
  yes: "Vote for", no: "Vote against", abstain: "Abstain",
  health: "Health", education: "Education", infrastructure: "Infrastructure", safety: "Public safety", housing: "Housing",
  environment: "Environment", welfare: "Welfare and income support", defence: "Defence", industry: "Industry", administration: "Administration",
};

/** A choice value in words: accept/decline, how to vote, a department; never a raw id. */
export function choiceText(field: string, v: string | number | boolean | null, g?: GameState): string {
  if (typeof v === "boolean") return field === "accept" ? (v ? "Accept" : "Decline") : v ? "Yes" : "No";
  if (v === null) return field === "package.focus" ? "No particular department" : field === "focus.area" ? "No particular issue" : field === "focus.groupId" ? "All voters" : "None";
  if (field === "focus.area" && typeof v === "string") return capital(areaLabel(v as PolicyArea));
  if (field === "focus.groupId" && typeof v === "string") return g ? groupLabel(g, v) : capital(v);
  if (typeof v === "number") return field === "depth" ? `${Math.round(v * 100)}%` : String(v);
  return CHOICE_VALUES[v] ?? v;
}

/** What each measure is, for a reader who does not know the model. */
const MEASURE_LABELS: Record<PredictedEffect["measure"], string> = {
  support: "Support at state elections", lean: "Federal vote", voteShare: "National vote share", approval: "Government approval",
  credibility: "Party credibility", cash: "Party money", spending: "Government spending", budgetBalance: "Budget balance",
  delivery: "How much of the act the government can deliver", impact: "Pressure on the government", factionMood: "Faction mood",
  discipline: "MPs following the whip", standing: "Standing with", donations: "Donations each quarter", endorsement: "Endorsement",
  candidateShare: "Leadership vote share", backing: "Party backing for a challenge", quality: "Candidate quality", relations: "Relations",
  trust: "Trust", talks: "Progress of talks", dispute: "Easing of the dispute",
  members: "New members", partnerMood: "Partner's satisfaction", fit: "How well the message fits", seats: "Seats",
};

const WHEN_LABELS: Record<PredictedEffect["when"], string> = {
  now: "this quarter", next: "next quarter", perQuarter: "each quarter it lasts", eventual: "once voters catch up",
};

/** Whose figure an effect moves, in words; null for the acting party itself. */
function targetName(g: GameState, e: PredictedEffect): string | null {
  const id = e.target;
  if (id === null) return null;
  switch (e.measure) {
    case "support": case "lean": case "approval": case "spending": case "budgetBalance": case "endorsement": case "quality": case "members": case "fit": case "seats":
      return place(g, id);
    case "factionMood":
      for (const p of Object.values(g.parties)) {
        const f = p.factions.find((x) => x.id === id);
        if (f) return `${f.name} (${p.shortName})`;
      }
      return "a faction";
    case "standing": case "donations":
      return interestDefinition(id)?.name ?? "an organised interest";
    case "candidateShare": case "backing":
      return person(g, id);
    case "relations": case "trust": case "talks": case "dispute":
      return nation(g, id);
    default:
      return g.parties[id]?.shortName ?? place(g, id);
  }
}

/**
 * A log-odds shift as a change in vote share, from the share now: shifting one party's log-odds by d in a
 * multinomial logit turns share p into p·e^d / (1 − p + p·e^d). Only the unit changes; the number is the engine's.
 */
function shareShift(p: number, d: number): { from: number; to: number } {
  const to = (p * Math.exp(d)) / (1 - p + p * Math.exp(d));
  return { from: p * 100, to: to * 100 };
}

function shareNow(g: GameState, e: PredictedEffect, partyId: PartyId | null): number | null {
  if (!partyId || !e.target) return null;
  const state = g.states[e.target];
  if (!state) return null;
  return e.measure === "support" ? state.support[partyId] ?? null : e.measure === "lean" ? federalSupportIn(g, state)[partyId] ?? null : null;
}

function valueText(g: GameState, e: PredictedEffect, partyId: PartyId | null): string {
  switch (e.unit) {
    case "log-odds": {
      const p = shareNow(g, e, partyId);
      if (p === null || p <= 0 || p >= 1) return e.value >= 0 ? "up" : "down";
      const { from, to } = shareShift(p, e.value);
      return `${signed(to - from, 2)} points (${from.toFixed(1)}% → ${to.toFixed(1)}%)`;
    }
    case "points": return `${signed(e.value, 1)} points`;
    case "$": return `${e.value >= 0 ? "+" : ""}${money(e.value)}`;
    case "$ a year": return `${e.value >= 0 ? "+" : ""}${money(e.value)} a year`;
    case "pp of GDP": return `${signed(e.value, 2)} percentage points of GDP`;
    case "share": return pct(e.value * 100, e.measure === "support" ? 1 : 0);
    case "index": return e.measure === "fit" ? `×${e.value.toFixed(2)}` : signed(e.value, 2);
    case "count": return `${e.value >= 0 ? "+" : ""}${Math.round(e.value).toLocaleString("en-US")}`;
  }
}

/** One predicted effect as a line, e.g. "Support at state elections in Northland: +0.40 points (31.0% → 31.4%), this quarter". */
export function effectText(g: GameState, e: PredictedEffect, partyId: PartyId | null = null): string {
  const target = targetName(g, e);
  const label = MEASURE_LABELS[e.measure];
  const federal = e.target === "federal" && e.measure !== "standing";
  const subject = federal ? (label.startsWith("Federal") ? label : `Federal ${label.charAt(0).toLowerCase()}${label.slice(1)}`)
    : e.measure === "standing" ? `${label} ${target ?? "an interest"}` : `${label}${target ? ` in ${target}` : ""}`;
  return `${subject}: ${valueText(g, e, partyId)}, ${WHEN_LABELS[e.when]}`;
}

const SUBJECT_LABELS: Record<ActionPrediction["votes"][number]["subject"], string> = {
  bill: "the bill", repeal: "the repeal", budget: "the budget", amendment: "the amendment", motion: "the motion", investiture: "the new government",
  ratification: "ratification",
};

export interface PredictionText {
  /** Rejected (why), or how sure the prediction is. */
  headline: string;
  ok: boolean;
  /** "exact", "estimate" or "none": exact figures follow from the rules and today's situation; estimates depend on others. */
  certainty: ActionPrediction["certainty"];
  /** What the certainty means, in a sentence. */
  certaintyNote: string;
  effects: string[];
  votes: string[];
  verdicts: string[];
}

const CERTAINTY_NOTES: Record<ActionPrediction["certainty"], string> = {
  exact: "Calculated by the game's own rules from the situation now. Other parties' moves and events this quarter can still change the result.",
  estimate: "An estimate: it depends on how other parties, voters or countries respond, which you cannot see exactly.",
  none: "The engine gives no figures for this move; its effects depend on what happens next.",
};

/** `predictAction`'s result in words. `partyId` (the acting party) lets support shifts be shown as vote shares. */
export function describePrediction(g: GameState, p: ActionPrediction, partyId: PartyId | null = null): PredictionText {
  const headline = p.problem ? `Not allowed now: ${p.problem}`
    : p.certainty === "exact" ? "Expected result" : p.certainty === "estimate" ? "Likely result (estimate)" : "No figures for this move";
  return {
    headline,
    ok: p.problem === null,
    certainty: p.certainty,
    certaintyNote: CERTAINTY_NOTES[p.certainty],
    effects: p.effects.map((e) => effectText(g, e, partyId)),
    votes: p.votes.map((v) => `${capital(SUBJECT_LABELS[v.subject])} in the ${place(g, v.jurisdictionId)} legislature: ${v.yes} for, ${v.no} against, ${v.abstain} abstaining. ${v.passes ? "It would pass." : "It would fail."}`),
    verdicts: p.verdicts.map((v) => {
      const who = v.kind === "party" ? short(g, v.id) : v.kind === "state" ? place(g, v.id) : nation(g, v.id);
      // A party's private valuation is never shown, only the answer it signals and the reasons it states.
      return `${who} would ${v.accepts ? "accept" : "refuse"}${v.reasons.length ? `: ${v.reasons.map((r) => readableReason(g, r)).join("; ")}` : ""}.`;
    }),
  };
}
