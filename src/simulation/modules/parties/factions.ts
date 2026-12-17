/**
 * Factions and party unity. Influence, support for the leader, leadership
 * approval and unity are derived; only strength and satisfaction are stored.
 *
 *   influence_f      = (1 − w) strength_f + w × (influence of the faction's politicians / the party's)
 *   leaderSupport_f  = satisfaction_f + 15 [leader's own faction] − 40 distance(f, leader's faction)
 *                      + 0.3 (leader popularity − 50) + 0.2 (leader performance − 50)        (0..100)
 *   leadership approval = Σ influence_f × leaderSupport_f
 *   unity            = 0.5 Σ influence_f satisfaction_f + 0.3 approval + 20 (1 − 2 spread) − 10 [contest under way]
 *                      (spread = Σ influence_f × distance(f, centre))
 *
 * Each quarter (partyOrganizations), for every faction:
 *   satisfaction' = s + r (resting − s) + governing bonus + 2 Δreach (pp)
 *                 + priorityWeight (share of its priorities in the manifesto − 0.5)
 *                 − lineCost max(0, distance(f, party line) − 0.3)
 *                 − compromiseCost max(0, distance(f, coalition centre) − 0.5)   (in a coalition)
 *                 − strictCost (0.2 + distance(f, leader's faction)) [strict whip]  + freeGain [free vote]
 *   strength'     = strength + strengthDrift × Δreach (pp) × closeness(f, leader's faction) × strength,
 *                   floored at minStrength and renormalised: success strengthens the leader's wing,
 *                   decline the wings furthest from it
 *   party line'   = line + ideologyDrift × (influence-weighted faction centre − line)
 *   perceived'    = perceived + perceptionLag × (line' − perceived)          (what voters believe; opinion/appeal.ts)
 * Concessions (negotiateFaction): adopting a faction's priority, or consulting it.
 */
import { PARAMS } from "../../config/parameters.js";
import { clamp, must, sortedKeys } from "../../core/math.js";
import { FEDERAL, type Faction, type FactionConcession, type GameState, type Ideology, type Party, type PartyId, type PolicyArea, type WhipRegime } from "../../model/types.js";
import { governmentOf, ideologicalCentre, jurisdictionIds } from "../../selectors.js";
import { ideologyDistance } from "../../core/ideology.js";
import { membersOfParty } from "../politicians/careers.js";

const I = PARAMS.internal;
const P = PARAMS.parties;

/** Each faction's share of a party's politicians' influence, memoised per politicians record. */
const shareCache = new WeakMap<object, Map<PartyId, { weight: Record<string, number>; total: number }>>();
function politicianShares(game: GameState, partyId: PartyId): { weight: Record<string, number>; total: number } {
  let byParty = shareCache.get(game.politicians);
  if (!byParty) {
    byParty = new Map();
    shareCache.set(game.politicians, byParty);
  }
  const hit = byParty.get(partyId);
  if (hit) return hit;
  const weight: Record<string, number> = {};
  let total = 0;
  for (const p of membersOfParty(game, partyId)) {
    weight[p.factionId] = (weight[p.factionId] ?? 0) + p.influence;
    total += p.influence;
  }
  const out = { weight, total };
  byParty.set(partyId, out);
  return out;
}

export function factionInfluence(game: GameState, party: Party): Record<string, number> {
  const { weight, total } = politicianShares(game, party.id);
  const w = I.politicianInfluenceWeight;
  const out: Record<string, number> = {};
  for (const f of party.factions) out[f.id] = (1 - w) * f.strength + w * (total > 0 ? (weight[f.id] ?? 0) / total : f.strength);
  return out;
}

export function leaderFaction(game: GameState, party: Party): Faction | undefined {
  const leader = game.politicians[party.leaderId];
  return party.factions.find((f) => f.id === leader?.factionId);
}

/** Influence-weighted ideological centre of the party's factions. */
export function factionCentre(game: GameState, party: Party, influence = factionInfluence(game, party)): Ideology {
  let economic = 0;
  let social = 0;
  for (const f of party.factions) {
    const w = influence[f.id] ?? 0;
    economic += w * f.ideology.economic;
    social += w * f.ideology.social;
  }
  return { economic, social };
}

export function leaderSupport(game: GameState, party: Party, f: Faction): number {
  const leader = game.politicians[party.leaderId];
  const lf = leaderFaction(game, party);
  return clamp(
    f.satisfaction + (lf?.id === f.id ? 15 : 0) - 40 * (lf ? ideologyDistance(f.ideology, lf.ideology) : 0) +
      0.3 * ((leader?.popularity ?? 50) - 50) + 0.2 * ((leader?.performance ?? 50) - 50),
    0, 100,
  );
}

export function leadershipApproval(game: GameState, party: Party): number {
  const influence = factionInfluence(game, party);
  return party.factions.reduce((a, f) => a + (influence[f.id] ?? 0) * leaderSupport(game, party, f), 0);
}

export function partyUnity(game: GameState, party: Party): number {
  const influence = factionInfluence(game, party);
  const centre = factionCentre(game, party, influence);
  let satisfaction = 0;
  let spread = 0;
  for (const f of party.factions) {
    const w = influence[f.id] ?? 0;
    satisfaction += w * f.satisfaction;
    spread += w * ideologyDistance(f.ideology, centre);
  }
  return clamp(0.5 * satisfaction + 0.3 * leadershipApproval(game, party) + 20 * (1 - 2 * spread) - (party.contest ? 10 : 0), 0, 100);
}

/** Share of a faction's priorities in the party's manifesto. */
export function priorityMatch(party: Party, f: Faction): number {
  return f.priorities.filter((a) => party.manifesto.priorities.includes(a)).length / Math.max(1, f.priorities.length);
}

/** Centre of the coalition the party governs in federally (or its largest state government), if it has partners. */
function coalitionCentre(game: GameState, partyId: PartyId): Ideology | null {
  for (const j of [FEDERAL, ...jurisdictionIds(game).filter((x) => x !== FEDERAL)]) {
    const gov = governmentOf(game, j);
    if (gov?.status === "active" && gov.partyIds.includes(partyId) && gov.partyIds.length > 1) return ideologicalCentre(game, j, gov.partyIds);
  }
  return null;
}

/**
 * Satisfaction a whip regime costs (or gives) a faction each quarter:
 *   strict −strictCost × (0.2 + distance(faction, leader's faction)), free +freeGain, normal 0.
 */
export function regimeMood(game: GameState, party: Party, faction: Faction, regime: WhipRegime): number {
  const lf = leaderFaction(game, party);
  const toLeader = lf ? ideologyDistance(faction.ideology, lf.ideology) : 0;
  return regime === "strict" ? -I.strictCost * (0.2 + toLeader) : regime === "free" ? I.freeGain : 0;
}

/** Quarterly faction moods, strengths and the party line. `reachChange` in points. */
export function updateFactions(game: GameState, party: Party, reachChange: number, governing: boolean): void {
  const lf = leaderFaction(game, party);
  const coalition = coalitionCentre(game, party.id);
  for (const f of party.factions) {
    const toLeader = lf ? ideologyDistance(f.ideology, lf.ideology) : 0;
    const regime = regimeMood(game, party, f, party.whipRegime);
    f.satisfaction = clamp(
      f.satisfaction + P.factionReversion * (I.restingSatisfaction - f.satisfaction) + (governing ? P.factionGoverningBonus : 0) + 2 * reachChange +
        I.priorityWeight * (priorityMatch(party, f) - 0.5) -
        I.lineCost * Math.max(0, ideologyDistance(f.ideology, party.ideology) - 0.3) -
        (coalition ? I.compromiseCost * Math.max(0, ideologyDistance(f.ideology, coalition) - 0.5) : 0) +
        regime,
      0, 100,
    );
    const closeness = lf ? 1 - 2 * Math.min(1, toLeader / 0.8) : 0;
    f.strength = Math.max(I.minStrength, f.strength * (1 + I.strengthDrift * reachChange * closeness));
  }
  normaliseStrengths(party);
  const centre = factionCentre(game, party);
  party.ideology = {
    economic: party.ideology.economic + I.ideologyDrift * (centre.economic - party.ideology.economic),
    social: party.ideology.social + I.ideologyDrift * (centre.social - party.ideology.social),
  };
  // Voters notice a change of line late.
  party.perceived = {
    economic: party.perceived.economic + PARAMS.appeal.perceptionLag * (party.ideology.economic - party.perceived.economic),
    social: party.perceived.social + PARAMS.appeal.perceptionLag * (party.ideology.social - party.perceived.social),
  };
}

export function normaliseStrengths(party: Party): void {
  for (const f of party.factions) f.strength = Math.max(I.minStrength, f.strength);
  const total = party.factions.reduce((a, f) => a + f.strength, 0);
  for (const f of party.factions) f.strength /= total;
}

/** Move faction strengths towards new shares (a newly elected caucus), by weight w. */
export function pullStrengths(party: Party, shares: Readonly<Record<string, number>>, w: number): void {
  for (const f of party.factions) f.strength += w * ((shares[f.id] ?? 0) - f.strength);
  normaliseStrengths(party);
}

// --- Concessions -------------------------------------------------------------------

/** The policy a faction would have the party adopt: its first priority missing from the manifesto. */
export function wantedPriority(party: Party, f: Faction): PolicyArea | null {
  return f.priorities.find((a) => !party.manifesto.priorities.includes(a)) ?? null;
}

export function consultedRecently(game: GameState, partyId: PartyId, factionId: string, turn = game.turn): boolean {
  // history[i] is turn i (checkInvariants), so the last 6 records cover any 4-quarter window ending at turn ≤ game.turn + 1.
  return game.history.slice(-6).some((r) => turn - r.turn < 4 && r.events.some((e) => e.kind === "factionDeal" && e.partyId === partyId && e.factionId === factionId));
}

export function concessionProblem(game: GameState, partyId: PartyId, factionId: string, concession: FactionConcession): string | null {
  const party = must(game.parties, partyId);
  const f = party.factions.find((x) => x.id === factionId);
  if (!f) return `no faction ${factionId} in ${party.shortName}`;
  if (concession === "priority" && !wantedPriority(party, f)) return `the manifesto already carries the ${f.name}' priorities`;
  return null;
}

/**
 * The effect of a concession on each faction's satisfaction, and the manifesto
 * it would leave. Adopting a priority adds it to the manifesto; when the
 * manifesto is full (four), the priority the factions care least about (by
 * influence) is dropped. Factions that shared the dropped priority, or do not
 * want the new one, lose.
 */
export function concessionEffects(game: GameState, partyId: PartyId, factionId: string, concession: FactionConcession): { satisfaction: Record<string, number>; priorities: PolicyArea[] } {
  const party = must(game.parties, partyId);
  const f = must(Object.fromEntries(party.factions.map((x) => [x.id, x])), factionId);
  const satisfaction: Record<string, number> = {};
  if (concession === "consult") {
    satisfaction[f.id] = I.consultGain * (consultedRecently(game, partyId, factionId, game.turn + 1) ? 0.5 : 1);
    const far = party.factions.filter((x) => x.id !== f.id).sort((a, b) => ideologyDistance(b.ideology, f.ideology) - ideologyDistance(a.ideology, f.ideology))[0];
    if (far) satisfaction[far.id] = -I.consultGain / 3;
    return { satisfaction, priorities: party.manifesto.priorities };
  }
  const area = wantedPriority(party, f);
  const current = party.manifesto.priorities;
  // With a full manifesto, the priority the party's factions care least about makes way (the last of equals).
  const influence = factionInfluence(game, party);
  const backing = (a: PolicyArea) => party.factions.reduce((s, x) => s + (x.priorities.includes(a) ? influence[x.id] ?? 0 : 0), 0);
  const dropped = current.length >= 4 ? [...current].reverse().sort((a, b) => backing(a) - backing(b))[0] : undefined;
  const priorities = area ? [...current.filter((a) => a !== dropped), area] : current;
  for (const x of party.factions) {
    if (x.id === f.id) satisfaction[x.id] = I.priorityGain;
    else satisfaction[x.id] = -I.priorityCost * ((dropped && x.priorities.includes(dropped) ? 1 : 0) + (area && !x.priorities.includes(area) ? 0.5 : 0));
  }
  return { satisfaction, priorities };
}
