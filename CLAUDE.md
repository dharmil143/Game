# Republic of Veridia: working notes

- The engine (`src/simulation`) must stay framework-free: no React, Next.js, Supabase, fs or AI imports. The CLI and any future UI live outside it.
- Never use `Math.random`. Draw from `ctx.rng(...keys)` / `streamFor(seed, turn, ...keys)` with keys that identify the thing being randomised.
- Iterate records with `sortedKeys` (or the `statesOf`/`partiesOf` selectors), never raw `Object.keys` order.
- Phases read decisions from `ctx.prev` (frozen) and write to `ctx.next` only.
- Don't add special cases for `playerPartyId`. The player's party follows NPC rules (a test enforces this).
- Coefficients go in `config/parameters.ts`, scenario data in `config/veridia.ts`, equations in module header comments.
- Don't store anything that can be derived. Add a selector instead.
- Before finishing: `npm run typecheck && npm test`. `checkInvariants` must stay empty.
- See `docs/ARCHITECTURE.md` for the pipeline, equations and decisions.
