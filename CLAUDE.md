# Republic of Veridia: working notes

- The engine (`src/simulation`) must stay framework-free: no React, Next.js, Supabase, fs or AI imports. The CLI and any future UI live outside it.
- Never use `Math.random`. Draw from `ctx.rng(...keys)` / `streamFor(seed, turn, ...keys)` with keys that identify the thing being randomised.
- Iterate records with `sortedKeys` (or the `statesOf`/`partiesOf` selectors), never raw `Object.keys` order.
- Phases read decisions from `ctx.prev` (frozen) and write to `ctx.next` only.
- Don't add special cases for `playerPartyId`. The player's party follows NPC rules (a test enforces this). The one human difference (offers wait a quarter for an answer) keys off `ctx.humanPartyIds`, which is empty on autopilot.
- Coalition decisions go through `assessTerms`; votes go through `conductVote` with a stance function. NPCs and the CLI predict with the same functions; never add a parallel heuristic.
- Parliamentary business is staged: bills introduced and motions tabled in quarter t are decided in t + 1; enacted bills act from their implementation quarter.
- Coefficients go in `config/parameters.ts`, scenario data in `config/veridia.ts`, equations in module header comments.
- Don't store anything that can be derived. Add a selector instead.
- Economy: keep GDP = C + I + G + X − M by construction (stored demand shares). Welfare and equalisation transfers are never part of G, and transfers are counted once.
- Crises emerge from triggers in `config/events.ts`, never from a bare random draw. Responses are checked by `responseProblem` (validator, engine, NPCs and CLI alike), spend once through `applyBudgetChanges` and are reversed once at resolution. News is derived from history, never stored.
- Federal grants to states go through `targetedGrants` (counted once each side). Use `prioritiesIn(game, party, jurisdiction)` rather than `manifesto.priorities` when the jurisdiction is known. Action limits are per jurisdiction (`actionLimit`).
- Policies change budgets only through `applyBudgetChanges`, at `startTurn` (and reversed at expiry). Policy stage and strength are derived from the turn.
- Party internals: anything that changes politicians must replace `game.politicians` (derived groupings are cached per record). Party money never touches government budgets.
- Before finishing: `npm run typecheck && npm test`. `checkInvariants` must stay empty.
- See `docs/ARCHITECTURE.md` for the pipeline, equations and decisions.
