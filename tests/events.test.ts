import { describe, expect, it } from "vitest";
import {
  blocked,
  budgetOf,
  chanceOf,
  checkInvariants,
  crisisGroupResponses,
  crisisImpulse,
  crisisMoveImpact,
  crisisMoveProblem,
  crisisServicePressure,
  emergencyGrants,
  eventDefinition,
  EVENT_DEFINITIONS,
  findCrisis,
  getScenario,
  governmentOf,
  legislatureOf,
  newsOf,
  placesFor,
  pressureOf,
  processTurn,
  relevance,
  responseProblem,
  responseSpending,
  statesOf,
  type Action,
  type Crisis,
  type GameState,
  type PartyId,
} from "../src/simulation/index.js";
import { createTurnContext, type TurnContext } from "../src/simulation/turn/context.js";
import { startCrisis, triggerEvents } from "../src/simulation/modules/events/triggers.js";
import { canonical, newGame } from "./helpers.js";

const config = getScenario("veridia");
const def = (id: string) => {
  const d = eventDefinition(id);
  if (!d) throw new Error(id);
  return d;
};

/** A crisis that began in the quarter just played (it moves on from the next processTurn). */
function inject(game: GameState, defId: string, key: string, severity: number): { game: GameState; crisis: Crisis } {
  const next = structuredClone(game);
  const place = placesFor(next, def(defId)).find((p) => p.key === key);
  if (!place) throw new Error(`no place ${key} for ${defId}`);
  const ctx = { next, turn: game.turn, events: [] } as unknown as TurnContext;
  const crisis = startCrisis(ctx, def(defId), place, severity);
  return { game: next, crisis };
}

/** A state led by a different party from the federal government, and a game in which its leader is the (passive) human player. */
function stateSetup(seed = "test-seed"): { game: GameState; stateId: string; lead: PartyId } {
  const probe = newGame(seed);
  const federalLead = governmentOf(probe, "federal")?.leadPartyId;
  const state = statesOf(probe).find((s) => {
    const gov = governmentOf(probe, s.id);
    return gov && gov.status === "active" && gov.leadPartyId !== federalLead;
  })!;
  const lead = governmentOf(probe, state.id)!.leadPartyId;
  return { game: newGame(seed, { kind: "existing", partyId: lead }), stateId: state.id, lead };
}

const play = (g: GameState, actions: Action[] = []) => {
  const r = processTurn(g, actions);
  expect(checkInvariants(r.state)).toEqual([]);
  return r;
};

describe("triggers", () => {
  it("turns a metric into pressure and a chance, and gives no chance without pressure", () => {
    const t = { metric: "serviceQuality" as const, threshold: 42, full: 25, chance: [0.15, 0.5] as const };
    expect(pressureOf(t, 60)).toBe(0);
    expect(pressureOf(t, 25)).toBe(1);
    expect(pressureOf(t, 33.5)).toBeCloseTo(0.5, 9);
    expect(chanceOf(t, 0)).toBe(0);
    expect(chanceOf(t, 1)).toBeCloseTo(0.5, 9);
  });

  it("starts an event only where its condition holds", () => {
    const base = newGame();
    const weak = statesOf(base)[0]!.id;
    let low = 0;
    let elsewhere = 0;
    for (let turn = 0; turn < 30; turn++) {
      const g = structuredClone(base);
      g.turn = turn;
      for (const s of statesOf(g)) s.services.health.quality = s.id === weak ? 10 : 90;
      const ctx = createTurnContext(g, config);
      triggerEvents(ctx);
      for (const c of ctx.next.crises.filter((x) => x.definitionId === "healthcare-shortage")) {
        if (c.stateIds[0] === weak && c.jurisdictionId === weak) low++;
        else elsewhere++;
      }
    }
    expect(low).toBeGreaterThan(5);
    expect(elsewhere).toBe(0);
  });

  it("sets initial severity from pressure", () => {
    const base = newGame();
    const s = statesOf(base)[0]!.id;
    const severities: number[] = [];
    for (let turn = 0; turn < 40 && severities.length < 4; turn++) {
      const g = structuredClone(base);
      g.turn = turn;
      g.states[s]!.services.health.quality = 25;
      const ctx = createTurnContext(g, config);
      triggerEvents(ctx);
      const c = ctx.next.crises.find((x) => x.definitionId === "healthcare-shortage");
      if (c) severities.push(c.severity);
    }
    const d = def("healthcare-shortage");
    for (const v of severities) expect(Math.abs(v - (d.severity.base + d.severity.perPressure))).toBeLessThan(0.2);
  });

  it("blocks duplicates while a crisis runs and during its cooldown", () => {
    const { game, crisis } = inject(newGame(), "flood", statesOf(newGame())[0]!.id, 0.5);
    const flood = def("flood");
    const key = crisis.stateIds[0]!;
    expect(blocked(game, flood, key, game.turn + 1)).toBe(true);
    const g = structuredClone(game);
    const c = findCrisis(g, crisis.id)!;
    c.status = "resolved";
    c.resolvedTurn = g.turn;
    expect(blocked(g, flood, key, g.turn + flood.cooldown - 1)).toBe(true);
    expect(blocked(g, flood, key, g.turn + flood.cooldown)).toBe(false);
    // With every state at maximum flood risk, no second flood starts where one is running.
    for (let turn = 0; turn < 20; turn++) {
      const h = structuredClone(game);
      h.turn = game.turn + turn;
      const ctx = createTurnContext(h, config);
      triggerEvents(ctx);
      expect(ctx.next.crises.filter((x) => x.definitionId === "flood" && x.stateIds[0] === key)).toHaveLength(1);
    }
  });

  it("starts nothing once the cap on running crises is reached", () => {
    let g = newGame();
    const states = statesOf(g).map((s) => s.id);
    for (let i = 0; i < 6; i++) g = inject(g, "flood", states[i]!, 0.5).game;
    for (const s of statesOf(g)) s.services.health.quality = 5;
    const ctx = createTurnContext(g, config);
    triggerEvents(ctx);
    expect(ctx.next.crises).toHaveLength(6);
  });

  it("defines every event with a trigger, except the ones that follow from another", () => {
    for (const d of EVENT_DEFINITIONS) expect(d.trigger !== null || d.id === "minister-resignation").toBe(true);
    expect(new Set(EVENT_DEFINITIONS.map((d) => d.category))).toEqual(new Set(["economic", "social", "political", "disaster", "international"]));
  });
});

describe("lifecycle", () => {
  /** Run a healthcare shortage for some quarters with the state's health quality pinned. */
  function shortage(quality: number, quarters: number, actions: (g: GameState, id: string) => Action[] = () => []) {
    const { game, stateId } = stateSetup();
    let { game: g, crisis } = inject(game, "healthcare-shortage", stateId, 0.4);
    for (let q = 0; q < quarters; q++) {
      g.states[stateId]!.services.health.quality = quality;
      g = play(g, actions(g, crisis.id)).state;
    }
    return { g, c: findCrisis(g, crisis.id)!, stateId };
  }

  it("escalates while its conditions persist and calms when they ease", () => {
    const bad = shortage(5, 3);
    const good = shortage(80, 3);
    expect(bad.c.severity).toBeGreaterThan(0.4);
    expect(bad.c.trace.some((t) => t.status === "escalating")).toBe(true);
    expect(good.c.severity).toBeLessThan(0.4);
    expect(good.c.trace.some((t) => t.status === "stabilizing")).toBe(true);
  });

  it("persists across quarters and resolves within its maximum length", () => {
    const { c, g } = shortage(80, def("healthcare-shortage").maxQuarters + 1);
    expect(c.status).toBe("resolved");
    expect(c.resolvedTurn).not.toBeNull();
    expect(c.trace[0]!.status).toBe("triggered");
    expect(c.trace.at(-1)!.status).toBe("resolved");
    expect(c.trace.filter((t) => t.status === "resolved")).toHaveLength(1);
    expect(c.trace.length).toBe(c.resolvedTurn! - c.startTurn + 1);
    expect(g.history.flatMap((r) => r.events).filter((e) => e.kind === "crisisResolved" && e.crisisId === c.id)).toHaveLength(1);
  });

  it("is calmed by a response, and the response's spending is applied once and reversed once", () => {
    const { game, stateId, lead } = stateSetup();
    const { game: start, crisis } = inject(game, "healthcare-shortage", stateId, 0.5);
    const spend = responseSpending(crisis, "emergencyFunding", stateId)!;
    const before = budgetOf(start, stateId).spending.health ?? 0;
    const respond: Action = { type: "respondToCrisis", partyId: lead, crisisId: crisis.id, response: "emergencyFunding" };
    let helped = play(start, [respond]).state;
    expect((budgetOf(helped, stateId).spending.health ?? 0) - before).toBeCloseTo(spend.pp / 100, 9);
    // The same response again is refused, so the money is not added twice.
    expect(typeof responseProblem(helped, lead, crisis.id, "emergencyFunding")).toBe("string");
    let alone = play(start).state;
    for (let q = 0; q < 3; q++) {
      helped.states[stateId]!.services.health.quality = 30;
      alone.states[stateId]!.services.health.quality = 30;
      helped = play(helped).state;
      alone = play(alone).state;
    }
    expect(findCrisis(helped, crisis.id)!.severity).toBeLessThan(findCrisis(alone, crisis.id)!.severity);
    expect(findCrisis(helped, crisis.id)!.handling).toBeGreaterThan(findCrisis(alone, crisis.id)!.handling);
    for (let q = 0; q < 20 && findCrisis(helped, crisis.id)!.status !== "resolved"; q++) {
      helped.states[stateId]!.services.health.quality = 90;
      helped = play(helped).state;
    }
    const c = findCrisis(helped, crisis.id)!;
    expect(c.status).toBe("resolved");
    expect(c.responses.every((r) => r.endedTurn === c.resolvedTurn)).toBe(true);
    // Reversed: nothing else changes this state's health budget while its leader is a passive player.
    expect(budgetOf(helped, stateId).spending.health ?? 0).toBeCloseTo(before, 9);
  });

  it("runs the same way from the same seed", () => {
    const run = () => {
      let g = newGame("events-determinism");
      for (let q = 0; q < 24; q++) g = processTurn(g, [], { autopilot: true }).state;
      return canonical(g.crises);
    };
    expect(run()).toBe(run());
  });
});

describe("government responses and jurisdiction", () => {
  it("lets only the government responsible respond, within its powers and budget", () => {
    const { game, stateId, lead } = stateSetup();
    const { game: g, crisis } = inject(game, "flood", stateId, 0.4);
    const federalLead = governmentOf(g, "federal")!.leadPartyId;
    expect(typeof responseProblem(g, federalLead, crisis.id, "emergencyFunding")).toBe("string");
    expect(responseProblem(g, lead, crisis.id, "emergencyFunding")).toEqual({ jurisdictionId: stateId });
    expect(typeof responseProblem(g, lead, crisis.id, "investigation")).toBe("string"); // not a response to a flood
    // No room to borrow: a state running a large deficit cannot spend its way out.
    const broke = structuredClone(g);
    broke.states[stateId]!.budget.accounts.deficit = broke.states[stateId]!.economy.gdp / 4 * 0.1;
    expect(responseProblem(broke, lead, crisis.id, "emergencyFunding")).toMatch(/borrow/);
    // A response that costs nothing is still possible.
    expect(responseProblem(broke, lead, crisis.id, "requestAssistance")).toEqual({ jurisdictionId: stateId });
    // A rejected action changes nothing.
    const r = play(g, [{ type: "respondToCrisis", partyId: lead, crisisId: crisis.id, response: "investigation" }]);
    expect(r.record.actions.find((a) => a.action.type === "respondToCrisis")?.status).toBe("rejected");
  });

  it("gives federal assistance to a state only when asked or when the crisis is severe, and counts the grant once", () => {
    const { game, stateId, lead } = stateSetup();
    const { game: g, crisis } = inject(game, "flood", stateId, 0.4);
    const federalLead = governmentOf(g, "federal")!.leadPartyId;
    expect(responseProblem(g, federalLead, crisis.id, "federalAssistance")).toMatch(/not asked/);
    const asked = play(g, [{ type: "respondToCrisis", partyId: lead, crisisId: crisis.id, response: "requestAssistance" }]).state;
    expect(responseProblem(asked, federalLead, crisis.id, "federalAssistance")).toEqual({ jurisdictionId: "federal" });
    const severe = structuredClone(g);
    findCrisis(severe, crisis.id)!.severity = 0.7;
    expect(responseProblem(severe, federalLead, crisis.id, "federalAssistance")).toEqual({ jurisdictionId: "federal" });

    const granted = structuredClone(asked);
    findCrisis(granted, crisis.id)!.responses.push({
      responseId: "federalAssistance", partyId: federalLead, jurisdictionId: "federal", turn: granted.turn,
      effectiveTurn: granted.turn, passed: true, spending: {}, grant: 0.006, endedTurn: null,
    });
    const grants = emergencyGrants(granted);
    expect(grants[stateId]).toBeGreaterThan(0);
    for (const s of statesOf(granted)) if (s.id !== stateId) expect(grants[s.id] ?? 0).toBe(0);
    // Accounts stay consistent (transfers paid = transfers received) with the grant in place.
    expect(checkInvariants(play(granted).state)).toEqual([]);
    const over = structuredClone(granted);
    findCrisis(over, crisis.id)!.status = "resolved";
    expect(emergencyGrants(over)[stateId] ?? 0).toBe(0);
  });
});

describe("opposition", () => {
  const setup = () => {
    const { game, stateId, lead } = stateSetup();
    const { game: g, crisis } = inject(game, "healthcare-shortage", stateId, 0.5);
    const gov = governmentOf(g, stateId)!;
    const seats = legislatureOf(g, stateId).seats;
    const opposition = Object.keys(seats)
      .filter((p) => (seats[p] ?? 0) > 0 && !gov.partyIds.includes(p) && !gov.supportPartyIds.includes(p))
      .sort()[0]!;
    return { g, crisis, stateId, lead, opposition };
  };

  it("lets only parties outside the government take a stand", () => {
    const { g, crisis, lead, opposition } = setup();
    expect(crisisMoveProblem(g, lead, crisis.id, "criticise")).toMatch(/governing/);
    expect(crisisMoveProblem(g, opposition, crisis.id, "criticise")).toBeNull();
  });

  it("rewards criticism only when the crisis is badly handled", () => {
    const { g, crisis, opposition } = setup();
    const c = findCrisis(g, crisis.id)!;
    const at = (handling: number) => crisisMoveImpact(g, config.groups, { ...c, handling, attention: 60 }, opposition, "criticise");
    expect(at(-0.6)).toBeGreaterThan(0);
    expect(at(0.6)).toBeLessThan(0);
    expect(crisisMoveImpact(g, config.groups, { ...c, attention: 60 }, opposition, "support")).toBeLessThan(0);
  });

  it("draws attention to the crisis", () => {
    const { g, crisis, opposition } = setup();
    const attack: Action = { type: "crisisOpposition", partyId: opposition, crisisId: crisis.id, move: "criticise" };
    const humanOpp = structuredClone(g);
    humanOpp.playerPartyId = opposition;
    const r = processTurn(humanOpp, [attack]);
    const quiet = processTurn(humanOpp, []);
    const mine = (s: GameState) => findCrisis(s, crisis.id)!.opposition.filter((o) => o.partyId === opposition).length;
    expect(mine(r.state)).toBe(1);
    expect(mine(quiet.state)).toBe(0);
    expect(findCrisis(r.state, crisis.id)!.attention).toBeGreaterThan(findCrisis(quiet.state, crisis.id)!.attention);
  });
});

describe("politics and impacts", () => {
  it("matters most to the groups that care about the area", () => {
    const { crisis } = inject(newGame(), "healthcare-shortage", statesOf(newGame())[0]!.id, 0.5);
    const group = (id: string) => config.groups.find((x) => x.id === id)!;
    expect(relevance(group("retirees"), crisis)).toBeGreaterThan(relevance(group("young-adults"), crisis));
  });

  it("costs a government that handles a crisis badly and credits one that handles it well", () => {
    const s = statesOf(newGame())[0]!.id;
    const { game } = inject(newGame(), "healthcare-shortage", s, 0.5);
    const total = (handling: number) => {
      const g = structuredClone(game);
      g.crises[0]!.handling = handling;
      return Object.values(crisisGroupResponses(g, config.groups, s, "state", g.turn)).reduce((a, b) => a + b, 0);
    };
    expect(total(-0.5)).toBeLessThan(0);
    expect(total(0.9)).toBeGreaterThan(0);
  });

  it("stops every effect once resolved", () => {
    const s = statesOf(newGame())[0]!.id;
    let { game: g } = inject(newGame(), "flood", s, 0.6);
    g = processTurn(g).state;
    expect(crisisServicePressure(g, s, "infrastructure", g.turn)).toBeLessThan(0);
    const c = g.crises.find((x) => x.definitionId === "flood" && x.stateIds[0] === s)!;
    c.status = "resolved";
    expect(crisisServicePressure(g, s, "infrastructure", g.turn)).toBe(0);
    expect(Object.values(crisisImpulse(g, s, g.turn).sectors).every((v) => v === 0)).toBe(true);
    expect(Object.values(crisisGroupResponses(g, config.groups, s, "state", g.turn)).every((v) => v === 0)).toBe(true);
    expect(emergencyGrants(g)[s] ?? 0).toBe(0);
  });
});

describe("decades of crises on several seeds", () => {
  const SEEDS = ["events-a", "events-b", "events-c"];
  const QUARTERS = 64;
  const runs = SEEDS.map((seed) => {
    let g = newGame(seed);
    const problems: string[] = [];
    const resolvedAt = new Map<string, string>();
    const changedAfterResolution: string[] = [];
    const lostRunning: string[] = [];
    for (let q = 0; q < QUARTERS; q++) {
      const running = g.crises.filter((c) => c.status !== "resolved").map((c) => c.id);
      g = processTurn(g, [], { autopilot: true }).state;
      problems.push(...checkInvariants(g).map((p) => `${g.turn}: ${p}`));
      for (const id of running) {
        const c = findCrisis(g, id);
        if (!c || c.trace.at(-1)?.turn !== g.turn) lostRunning.push(id);
      }
      for (const c of g.crises) {
        const snap = JSON.stringify(c);
        if (resolvedAt.has(c.id) && resolvedAt.get(c.id) !== snap) changedAfterResolution.push(c.id);
        if (c.status === "resolved" && !resolvedAt.has(c.id)) resolvedAt.set(c.id, snap);
      }
    }
    return { seed, g, problems, changedAfterResolution, lostRunning };
  });

  it.each(runs)("keeps every invariant ($seed)", ({ problems }) => {
    expect(problems).toEqual([]);
  });

  it.each(runs)("starts events only from triggers or the event they follow from ($seed)", ({ g }) => {
    const resignations = new Set(g.history.flatMap((r) => r.events).flatMap((e) => (e.kind === "ministerResigned" ? [e.turn] : [])));
    for (const c of g.crises) {
      if (def(c.definitionId).trigger === null) expect(resignations.has(c.startTurn)).toBe(true);
    }
    expect(g.crises.length).toBeGreaterThan(5);
    expect(g.crises.length).toBeLessThan(QUARTERS * 1.5);
  });

  it.each(runs)("keeps running crises going and leaves resolved ones untouched ($seed)", ({ lostRunning, changedAfterResolution }) => {
    expect(lostRunning).toEqual([]);
    expect(changedAfterResolution).toEqual([]);
  });

  it.each(runs)("reports news that matches the record ($seed)", ({ g }) => {
    for (const record of g.history) {
      const crisisEvents = new Set(record.events.flatMap((e) => ("crisisId" in e ? [e.crisisId] : [])));
      const news = newsOf(g, record.turn);
      expect(new Set(news.map((n) => n.headline)).size).toBe(news.length);
      for (const n of news) {
        expect(n.turn).toBe(record.turn);
        if (!n.crisisId) continue;
        expect(crisisEvents.has(n.crisisId)).toBe(true);
        const c = findCrisis(g, n.crisisId)!;
        expect(c.startTurn).toBeLessThanOrEqual(record.turn);
        if (n.headline.endsWith("is over")) expect(c.resolvedTurn).toBe(record.turn);
      }
    }
  });

  it.each(runs)("stays stable ($seed)", ({ g }) => {
    expect(g.federal.approval).toBeGreaterThan(5);
    expect(g.federal.approval).toBeLessThan(95);
    for (const s of statesOf(g)) expect(s.economy.unemployment).toBeLessThan(20);
    expect(g.crises.filter((c) => c.status !== "resolved").length).toBeLessThanOrEqual(7);
  });
});

describe("a sovereign debt crisis", () => {
  // marketStress = 50 − bond-market confidence: the crisis becomes possible once confidence falls into junk territory.
  const debt = EVENT_DEFINITIONS.find((d) => d.id === "debt-crisis")!;
  const chanceAt = (confidence: number) => chanceOf(debt.trigger!, pressureOf(debt.trigger!, 50 - confidence));

  it("can break out once confidence falls below 50, rarely at first and almost surely in a collapse", () => {
    expect(chanceAt(55)).toBe(0);
    expect(chanceAt(50)).toBe(0);
    expect(chanceAt(48)).toBeGreaterThan(0.15);
    expect(chanceAt(48)).toBeLessThan(0.3);
    expect(chanceAt(25)).toBeCloseTo(0.9);
  });
});
