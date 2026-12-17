/**
 * Text for choosing actions, shared by every front end: category labels for the catalogue, labels for the
 * fields a player may change, and a plain-language read-out of `predictAction`. The numbers all come from the
 * engine (the catalogue and the prediction); this file only words them.
 */
import {
  interestDefinition,
  type ActionCategory,
  type ActionPrediction,
  type AmountRange,
  type GameState,
  type PredictedEffect,
} from "../simulation/index.js";
import { money, nation, pct, person, place, short, signed } from "./format.js";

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
  amount: "Amount", change: "Change", grant: "Grant", spendingChange: "Spending change", taxChange: "Tax change",
  "package.spendingChange": "Spending change", "package.taxChange": "Tax change", "package.focus": "Focus",
  accept: "Answer", choice: "Choice", depth: "Depth",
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

/** A choice value: accept/decline for booleans, the value itself otherwise. */
export function choiceText(field: string, v: string | number | boolean | null): string {
  if (typeof v === "boolean") return field === "accept" ? (v ? "Accept" : "Decline") : v ? "Yes" : "No";
  if (v === null) return "None";
  return String(v);
}

const MEASURE_LABELS: Record<PredictedEffect["measure"], string> = {
  support: "support", lean: "federal vote", voteShare: "national vote", approval: "government approval", credibility: "credibility",
  cash: "party cash", spending: "government spending", budgetBalance: "budget balance", delivery: "delivery", impact: "impact",
  factionMood: "mood", discipline: "MPs following the whip", standing: "standing", donations: "donations", endorsement: "endorsement",
  candidateShare: "vote share", backing: "backing for a challenge", quality: "candidate quality", relations: "relations", trust: "trust",
  talks: "progress of talks", dispute: "easing of the dispute",
};

const WHEN_LABELS: Record<PredictedEffect["when"], string> = {
  now: "this quarter", next: "next quarter", perQuarter: "each quarter", eventual: "eventually",
};

/** Whose figure an effect moves, in words; null for the acting party itself. */
function targetName(g: GameState, e: PredictedEffect): string | null {
  const id = e.target;
  if (id === null) return null;
  switch (e.measure) {
    case "support": case "lean": case "approval": case "spending": case "budgetBalance": case "endorsement": case "quality":
      return place(g, id);
    case "factionMood":
      for (const p of Object.values(g.parties)) {
        const f = p.factions.find((x) => x.id === id);
        if (f) return `${f.name} (${p.shortName})`;
      }
      return id;
    case "standing": case "donations":
      return interestDefinition(id)?.name ?? id;
    case "candidateShare": case "backing":
      return person(g, id);
    case "relations": case "trust": case "talks": case "dispute":
      return nation(g, id);
    default:
      return g.parties[id]?.shortName ?? id;
  }
}

function valueText(e: PredictedEffect): string {
  switch (e.unit) {
    case "log-odds": return `${signed(e.value, 3)} (log-odds)`;
    case "points": return `${signed(e.value, 1)} points`;
    case "$": return `${e.value >= 0 ? "+" : ""}${money(e.value)}`;
    case "$ a year": return `${e.value >= 0 ? "+" : ""}${money(e.value)} a year`;
    case "pp of GDP": return `${signed(e.value, 2)}pp of GDP`;
    case "share": return pct(e.value * 100, 0);
    case "index": return signed(e.value, 2);
  }
}

/** One predicted effect as a sentence fragment, e.g. "support in Northmark: +0.012 (log-odds) next quarter". */
export function effectText(g: GameState, e: PredictedEffect): string {
  const target = targetName(g, e);
  return `${MEASURE_LABELS[e.measure]}${target ? ` (${target})` : ""}: ${valueText(e)} ${WHEN_LABELS[e.when]}`;
}

const SUBJECT_LABELS: Record<ActionPrediction["votes"][number]["subject"], string> = {
  bill: "Bill", repeal: "Repeal", budget: "Budget", amendment: "Amendment", motion: "Motion", investiture: "Investiture", ratification: "Ratification",
};

export interface PredictionText {
  /** "Expected", "Estimated" or "No prediction", or why it would be rejected. */
  headline: string;
  ok: boolean;
  effects: string[];
  votes: string[];
  verdicts: string[];
}

/** `predictAction`'s result in words. */
export function describePrediction(g: GameState, p: ActionPrediction): PredictionText {
  const headline = p.problem ? `Would be rejected: ${p.problem}`
    : p.certainty === "exact" ? "Expected outcome" : p.certainty === "estimate" ? "Estimated outcome" : "No numeric prediction for this action";
  return {
    headline,
    ok: p.problem === null,
    effects: p.effects.map((e) => effectText(g, e)),
    votes: p.votes.map((v) => `${SUBJECT_LABELS[v.subject]} in ${place(g, v.jurisdictionId)}: ${v.yes} yes, ${v.no} no, ${v.abstain} abstain — ${v.passes ? "passes" : "fails"}`),
    verdicts: p.verdicts.map((v) => {
      const who = v.kind === "party" ? short(g, v.id) : v.kind === "state" ? place(g, v.id) : nation(g, v.id);
      return `${who} ${v.accepts ? "accepts" : "refuses"} (${v.value.toFixed(1)} against ${v.needed.toFixed(1)} needed)${v.reasons.length ? `: ${v.reasons.join("; ")}` : ""}`;
    }),
  };
}
