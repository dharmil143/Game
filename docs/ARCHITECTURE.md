# Architecture

## Principles

- **The engine is a standalone TypeScript module** (`src/simulation`). It doesn't
  import React, Next.js, Supabase, the filesystem or any AI provider. A frontend
  or API route will call `initializeWorld` and `processTurn` and store the JSON
  it gets back.
- **Pure turns.** `processTurn(prev, playerActions) → { state, record }` never
  mutates its input. `prev` is deep-frozen during the turn, so an accidental
  write throws.
- **Deterministic.** There is no mutable RNG. Every random draw comes from
  `streamFor(seed, turn, ...keys)`, for example `("npc", partyId)` or
  `("support", stateId, partyId)`. A stream depends only on its keys, so results
  don't depend on the order of iteration. Records are always iterated through
  `sortedKeys`. Tests check this by reversing storage order and submission order.
- **Everyone sees the same snapshot.** Every NPC decides from the previous
  quarter's state. All actions are validated against that snapshot in canonical
  order (party id, then submission order), and their effects are additive.
- **The player is not special.** `playerPartyId` is the only marker. Player
  actions go through the same validator as NPC actions. A test runs the same
  game with different human-controlled parties under autopilot and requires
  identical results.
- **Derive, don't store.** National population, GDP, unemployment, national
  polls, party status and the official opposition are computed in `selectors.ts`
  from state-level data. They can't drift out of sync.

## Data categories

| Category | Where | Examples |
|---|---|---|
| Static configuration | `src/simulation/config/` (validated by Zod at load) | country, states, parties, demographic groups, constitutional powers, model coefficients |
| Generated initial data | `modules/world/initialize.ts`, `modules/politicians/` | state GDP in dollars, regional party support, politicians, initial state assemblies and governments |
| Dynamic simulation data | `GameState` (`model/types.ts`) | economy, budgets, debt, approval, support, seats, governments, elections, history |

A saved game refers to its scenario by id (`scenarioId`) and doesn't embed the config.

## Layout

```
src/simulation/
  core/          rng (keyed streams), math (normalise, largest remainder, logit shift), calendar
  config/        Zod schemas, Veridia scenario, powers, portfolios, PARAMS (coefficients)
  model/         domain types
  modules/
    world/         initializeWorld
    parties/       party construction, founding a party, finances/members/factions
    politicians/   seeded generation, leadership ranking
    elections/     D'Hondt, election engine, applying results, scheduling
    coalition/     coalition formation
    government/    government and cabinet formation
    economy/       macro model and public finances
    federal-state/ equalisation transfers
    demographics/  population
    opinion/       approval and vote intention
    states/        public-service indicators
    actions/       action schema, validation, application
    npc/           NPC decision-making
  turn/          turn context and pipeline (PHASES)
  persistence/   serialise / deserialise with checks
  selectors.ts   derived values
  invariants.ts  consistency checks (used by tests, load, CLI)
```

Opposition, parliamentary process (bills, votes) and events/crises have no
modules yet. Their hooks exist: `partyStatus`/`officialOpposition` in
selectors, empty pipeline slots in `turn/processTurn.ts`, and the `Action`
union.

## Turn pipeline (`turn/processTurn.ts`)

1. Check the player owns every action they submitted.
2–3. NPC party and government decisions (`npc/decide.ts`), from the previous snapshot.
4. *Legislation and votes: not yet implemented.*
5. *Coalition changes between elections: not yet implemented.*
6. Validate all actions together and apply the accepted ones.
7. `economy`, then `publicFinances`.
8. `demographics`, `publicServices`, `approval`, `voteIntention`, `partyOrganizations`.
9. *Events and crises: not yet implemented.*
10. `elections`: any federal or state election due this quarter, then coalition and government formation.
11. Append a `TurnRecord` (every action and its outcome, events, headline indicators).

New systems are added as entries in `PHASES`.

## Key decisions (and alternatives considered)

1. **Electoral system: proportional representation, D'Hondt.**
   *Federal:* each state is a multi-member district. Its seats are re-apportioned
   by population at each election (largest remainder), with a 3 % statewide
   threshold. *State assemblies:* one statewide district with a 5 % threshold.
   The opening seat table (65/42/38/22/18/15) fits a PR system with six
   parliamentary parties. State districts also let regional parties win federal
   seats later. Alternatives: single-member districts (needs constituency
   geography that doesn't exist yet) or one national list (gives the states no
   role in federal elections).
2. **Regional parties contest only state elections for now** (`contestsFederalElections: false`).
   This keeps the opening federal parliament exactly as specified. It's one flag
   to change.
3. **Opening governments come from the engine.** Seats are taken from config,
   but the federal government is formed by the coalition engine. The engine picks
   **SDP + LIB (107 seats)**. State assemblies come from an opening election with
   no polling error. Hand-authoring governments would allow results the rules
   would never produce.
4. **Coalition formation is automatic for every party, the player's included.**
   A player-negotiated coalition phase is a planned feature. It will replace the
   acceptance rule for the player's party, not bypass the rules.
5. **Next.js, Supabase and Playwright aren't installed yet.** Milestone 1 is
   engine + CLI, and adding an unused framework would only add surface. The repo
   is laid out so that `create-next-app` can be added at the root with
   `src/app`, importing the engine from `src/simulation`. Persistence is a JSON
   string, which fits a Supabase `jsonb` column.
6. **Individual MPs aren't tracked.** Legislatures store seats per party. Each
   party has a pool of notable politicians (14 federal and 9 per contested state)
   who fill leadership and cabinet posts.

## Equations

Each module's header comment gives its equations, and every coefficient is in
`config/parameters.ts`. In summary:

- **Monetary policy (independent central bank):** Taylor rule with smoothing.
- **Growth:** trend + persistence + fiscal impulse (spending multiplier 0.6,
  tax multiplier 0.4) − monetary drag − debt overhang + shock. National
  component plus a state structural differential and a state shock. National
  GDP is always the sum of state GDPs.
- **Unemployment:** Okun's law plus reversion to each state's natural rate.
- **Inflation:** anchoring to the 3 % target + Phillips curve + fiscal impulse + shock.
- **Budgets:** federal deficit = spending + transfers + interest − revenue.
  State deficit = spending + interest − own revenue − transfer. Equalisation
  transfers favour poorer states.
- **Approval:** economic terms (scaled by the demographic mix's economic
  sensitivity) + reversion − incumbency fatigue + salience of the government's
  priority + change in public services.
- **Vote intention:** multinomial logit per state. Governing parties' log-odds
  follow changes in approval, campaigns add `c·√($ per resident)`, and support
  reverts to a slowly drifting baseline.
- **Regional calibration at start:** demographic affinity to each party, then
  raking so the population-weighted national shares match the configured polls.

## Not simulated (by design, for now)

Individual citizens (demographic groups are used instead), changes in group
composition, legislation, votes of confidence, snap elections, leadership
challenges, scandals and crises, and AI-generated text. No LLM is involved in
any numerical outcome.
