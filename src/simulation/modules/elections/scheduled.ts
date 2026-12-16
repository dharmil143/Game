import { PARAMS } from "../../config/parameters.js";
import { statesOf } from "../../selectors.js";
import type { TurnContext } from "../../turn/context.js";
import { applyElectionResult } from "./applyResult.js";
import { runFederalElection, runStateElection, type VoteNoise } from "./election.js";

/** Hold every election that falls due this turn. Federal and state calendars are independent. */
export function runScheduledElections(ctx: TurnContext): void {
  const { next, turn, config } = ctx;
  const noise: VoteNoise = (j, p) => ctx.rng("election", j, p).normal(0, PARAMS.opinion.electionNoiseSd);

  if (next.federal.nextElectionTurn <= turn) {
    const result = runFederalElection(next, config, noise);
    ctx.events.push(...applyElectionResult(next, result, turn, config.country.federalTermQuarters));
  }
  for (const state of statesOf(next)) {
    if (state.nextElectionTurn > turn) continue;
    const term = config.states.find((s) => s.id === state.id)?.termQuarters ?? 16;
    const result = runStateElection(next, state, config, noise);
    ctx.events.push(...applyElectionResult(next, result, turn, term));
  }
}
