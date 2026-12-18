/**
 * Readable names for the engine's identifiers: policy areas, departments, taxes, sectors, services, party posts,
 * motion kinds and the rest. Every front end shows these rather than the raw ids.
 *
 * `Names` is how the shared describers (describe.ts) name things. `READABLE` uses these labels and leaves out the
 * emoji markers; `RAW` reproduces the words the CLI has always printed (raw ids and emoji), so its output does not
 * change. New front-end text uses READABLE.
 */
import {
  BILL_TEMPLATES,
  formationOf,
  interestDefinition,
  jurisdictionIds,
  type AgreementKind,
  type Bill,
  type DepartmentId,
  type GameState,
  type InitiativeKind,
  type MotionKind,
  type OfficialPost,
  type PolicyArea,
  type SectorId,
  type SelectionApproach,
  type ServiceId,
  type TaxId,
  type WhipRegime,
} from "../simulation/index.js";
import { billLine, date, money, place, short } from "./format.js";

export const AREA_LABELS: Record<PolicyArea, string> = {
  defense: "defence",
  foreignAffairs: "foreign affairs",
  monetaryPolicy: "monetary policy",
  immigration: "immigration",
  nationalTaxation: "national taxation",
  interstateCommerce: "interstate commerce",
  infrastructureStandards: "infrastructure standards",
  statePolice: "state policing",
  regionalInfrastructure: "regional infrastructure",
  agriculture: "agriculture",
  localTransport: "local transport",
  urbanPlanning: "urban planning",
  stateAdministration: "state administration",
  education: "education",
  healthcare: "healthcare",
  environment: "the environment",
  energy: "energy",
  laborStandards: "labour standards",
  disasterManagement: "disaster management",
  economicDevelopment: "economic development",
  welfare: "welfare",
  stateTaxation: "state taxation",
  housing: "housing",
};

export const DEPARTMENT_LABELS: Record<DepartmentId, string> = {
  health: "health",
  education: "education",
  infrastructure: "infrastructure",
  safety: "public safety",
  housing: "housing",
  environment: "environment",
  welfare: "welfare and income support",
  defence: "defence",
  industry: "industry",
  administration: "administration",
};

/** Tax names with what each is levied on (the same words the CLI's budget screen uses). */
export const TAX_LABELS: Record<TaxId, string> = {
  incomeTax: "Personal income tax (on wages)",
  corporateTax: "Corporate tax (on profits)",
  customs: "Customs duties (on imports)",
  otherFederal: "Other federal revenue (on GDP)",
  salesTax: "Sales tax (on consumption)",
  propertyTax: "Property and land tax (on property value)",
  vehicleFees: "Vehicle and registration fees (on vehicle value)",
  otherState: "Other state revenue (on GDP)",
};

/** Short tax names for sentences: "raise income tax". */
export const TAX_NAMES: Record<TaxId, string> = {
  incomeTax: "income tax",
  corporateTax: "corporate tax",
  customs: "customs duties",
  otherFederal: "other federal revenue",
  salesTax: "sales tax",
  propertyTax: "property tax",
  vehicleFees: "vehicle fees",
  otherState: "other state revenue",
};

export const SECTOR_LABELS: Record<SectorId, string> = {
  agriculture: "Agriculture", manufacturing: "Manufacturing", technology: "Technology",
  construction: "Construction", services: "Services", energy: "Energy",
};

export const SERVICE_LABELS: Record<ServiceId, string> = {
  health: "Health care", education: "Schools and education", infrastructure: "Infrastructure",
  safety: "Policing and public safety", housing: "Housing", environment: "Environment",
};

export const POST_LABELS: Record<OfficialPost | "deputy", string> = {
  chair: "party chair", treasurer: "treasurer", campaignDirector: "campaign director", organiser: "chief organiser", deputy: "deputy leader",
};

export const APPROACH_LABELS: Record<SelectionApproach, string> = {
  incumbents: "protect sitting members", local: "let local branches choose", leadership: "leadership picks", open: "open primaries",
};

export const INITIATIVE_LABELS: Record<InitiativeKind, string> = {
  recruitment: "a membership recruitment drive", engagement: "member engagement", investment: "branch offices and staff", visit: "a leader's visit",
};

export const AGREEMENT_KIND_LABELS: Record<AgreementKind, string> = {
  trade: "trade agreement", partnership: "strategic partnership", treaty: "treaty", membership: "membership",
};

export const MOTION_LABELS: Record<MotionKind, string> = {
  noConfidence: "motion of no confidence", confidence: "confidence motion", opposition: "opposition motion", inquiry: "motion for an inquiry",
  emergency: "emergency motion",
};

export const AMENDMENT_LABELS: Record<"scaleDown" | "expand" | "delay", string> = {
  scaleDown: "scale down", expand: "expand", delay: "delay",
};

export const REGIME_LABELS: Record<WhipRegime, string> = {
  free: "free votes", normal: "a normal whip", strict: "a strict whip",
};

export const WHIP_LABELS: Record<"yes" | "no" | "abstain", string> = { yes: "for", no: "against", abstain: "to abstain" };

/** Initial capital, for a label that starts a sentence or a table cell. */
export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const areaLabel = (a: PolicyArea): string => AREA_LABELS[a] ?? a;
export const departmentLabel = (d: DepartmentId): string => DEPARTMENT_LABELS[d] ?? d;
export const templateTitle = (id: string): string => BILL_TEMPLATES.find((t) => t.id === id)?.title ?? id;
export const interestName = (id: string): string => interestDefinition(id)?.name ?? id;

/** How the describers name things. */
export interface Names {
  /** Emoji marker before an event line ("" when left out). */
  icon(emoji: string): string;
  area(a: PolicyArea): string;
  department(d: DepartmentId): string;
  tax(t: TaxId): string;
  state(g: GameState, id: string): string;
  template(id: string): string;
  approach(a: SelectionApproach): string;
  motion(k: MotionKind): string;
  amendment(k: "scaleDown" | "expand" | "delay"): string;
  regime(r: WhipRegime): string;
  post(p: OfficialPost | "deputy"): string;
  initiative(k: InitiativeKind): string;
  /** "trade agreement", "treaty" (without an article). */
  agreementKind(k: AgreementKind): string;
  /** A bill in one line: title, kind, sponsor, area, cost, start. */
  bill(g: GameState, b: Bill): string;
  /** Final pass over a whole line, for words the engine writes itself (event summaries and details). */
  text(line: string): string;
  /** A pending coalition offer by its agreement id. */
  offer(g: GameState, agreementId: string): string;
}

/** The CLI's words: raw ids and emoji, exactly as it has always printed them. */
export const RAW: Names = {
  icon: (emoji) => emoji,
  area: (a) => a,
  department: (d) => d,
  tax: (t) => t,
  state: (_g, id) => id,
  template: (id) => id,
  approach: (a) => a,
  motion: (k) => k,
  amendment: (k) => k,
  regime: (r) => r,
  post: (p) => (p === "deputy" ? "deputy leader" : `party ${p}`),
  initiative: (k) => k,
  agreementKind: (k) => `${k} agreement`,
  bill: (g, b) => billLine(g, b),
  text: (line) => line,
  offer: (_g, id) => `offer ${id}`,
};

/** Readable labels, no emoji. */
export const READABLE: Names = {
  icon: () => "",
  area: areaLabel,
  department: departmentLabel,
  tax: (t) => TAX_NAMES[t] ?? t,
  state: (g, id) => place(g, id),
  template: templateTitle,
  approach: (a) => APPROACH_LABELS[a] ?? a,
  motion: (k) => MOTION_LABELS[k] ?? k,
  amendment: (k) => AMENDMENT_LABELS[k] ?? k,
  regime: (r) => ({ free: "free votes", normal: "normal", strict: "strict" })[r] ?? r,
  post: (p) => POST_LABELS[p] ?? p,
  initiative: (k) => INITIATIVE_LABELS[k] ?? k,
  agreementKind: (k) => AGREEMENT_KIND_LABELS[k] ?? k,
  bill: (g, b) => readableBillLine(g, b),
  text: (line) => humanise(line),
  offer: (g, id) => offerLabel(g, id),
};

/** "the SDP's offer of an SDP + WP government in Federal". */
export function offerLabel(g: GameState, agreementId: string): string {
  for (const j of jurisdictionIds(g)) {
    const o = formationOf(g, j)?.pendingOffers.find((x) => x.agreement.id === agreementId);
    if (o) {
      const a = o.agreement;
      const who = a.governingPartyIds.map((p) => short(g, p)).join(" + ");
      return `the ${short(g, a.formateurId)} offer of a ${who} government in ${place(g, a.jurisdictionId)}`;
    }
  }
  return "a coalition offer";
}

const BILL_KINDS: Record<string, string> = { government: "government bill", private: "private member's bill", budget: "budget", repeal: "repeal" };

/** "Fair Wages Act (government bill, SDP): labour standards, fiscally neutral, in effect from Q3 2028". */
export function readableBillLine(g: GameState, b: Bill): string {
  const fiscal = b.fiscalImpact === 0 ? "no net cost" : `${b.fiscalImpact > 0 ? "costs" : "saves"} ${money(Math.abs(b.fiscalImpact))} a year`;
  const start = b.kind === "budget" ? "" : `, in effect from ${date(g, b.implementationTurn)}`;
  return `${b.title} (${BILL_KINDS[b.kind] ?? b.kind}, ${short(g, b.sponsorPartyId)}): ${areaLabel(b.area)}, ${fiscal}${start}`;
}

/** Engine identifiers that can turn up inside text the engine writes, and their words. */
const IN_TEXT: Record<string, string> = {
  ...AREA_LABELS, ...TAX_NAMES, phasingIn: "phasing in", inForce: "in force",
  noConfidence: "no-confidence motion", lostConfidenceVote: "lost confidence vote", budgetDefeat: "budget defeat",
};

/** Replace engine identifiers inside a line of engine-written text with readable words. */
export function humanise(line: string): string {
  return line.replace(/\b[a-z]+[A-Z][A-Za-z]*\b/g, (w) => IN_TEXT[w] ?? w);
}

/** A party's categorical colour slot (1–8), fixed by party id so a party keeps its colour on every screen. */
export function partySlot(g: GameState, partyId: string): number {
  return partySlots(g)[partyId] ?? 1;
}

/** Parties founded in play (splits and breakaways, ids p<turn>), oldest first. */
const FOUNDED_IN_PLAY = /^p(\d+)(?:-(\d+))?$/;

/**
 * Colour slots that follow the party, never its rank: the parties of the opening keep theirs for the whole game,
 * and a party founded in play takes the slot of one that has merged away if there is one, else the next in turn.
 */
export function partySlots(g: GameState): Record<string, number> {
  const all = [...Object.keys(g.parties), ...Object.keys(g.formerParties ?? {})];
  const opening = all.filter((id) => !FOUNDED_IN_PLAY.test(id)).sort();
  const turnOf = (id: string) => { const m = FOUNDED_IN_PLAY.exec(id)!; return Number(m[1]) * 1000 + Number(m[2] ?? 0); };
  const founded = all.filter((id) => FOUNDED_IN_PLAY.test(id)).sort((a, b) => turnOf(a) - turnOf(b));
  const out: Record<string, number> = {};
  opening.forEach((id, i) => { out[id] = (i % 8) + 1; });
  const freed = opening.filter((id) => !g.parties[id]).map((id) => out[id]!);
  founded.forEach((id, i) => {
    const reuse = g.parties[id] ? freed.shift() : undefined;
    out[id] = reuse ?? ((opening.length + i) % 8) + 1;
  });
  return out;
}

/**
 * Engine reasons and validation messages in a player's words: party and state ids become names, identifiers
 * become words, and internal figures (an ideological "distance") are dropped.
 */
export function readableReason(g: GameState, text: string): string {
  let out = text.replace(/\s*\(distance [-\d.]+\)/g, "");
  const ids = [...Object.keys(g.parties), ...Object.keys(g.states)].sort((a, b) => b.length - a.length);
  for (const id of ids) {
    const name = g.parties[id]?.shortName ?? g.formerParties?.[id]?.shortName ?? g.states[id]?.name ?? id;
    out = out.replace(new RegExp(`\\b${id}\\b`, "g"), name);
  }
  out = out.replace(/\bfederal is\b/g, "the federation is").replace(/\bfederal has\b/g, "the federation has");
  return capital(humanise(out));
}
