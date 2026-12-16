# Republic of Veridia

A turn-based political strategy and governance simulation. You lead a political
party in a fictional federal parliamentary democracy. You don't control the
country. One turn is one quarter.

This is milestone 1: the simulation engine and a CLI. There is no web interface yet.

## Run it

```bash
npm install
npm run simulate                          # opening position + one quarter, saved to saves/
npm run simulate -- --turns 12 --autopilot --party cu --seed my-seed
npm run simulate -- --load saves/veridia-veridia-t1.json --turns 4
npm run play                              # interactive: choose or found a party and play
npm test                                  # simulation invariants and determinism tests
npm run typecheck
```

`--autopilot` lets the NPC logic play your party as well. Without it, your
party takes no actions in `simulate`.

## Where things are

- `src/simulation/`: standalone engine, no UI, database or network dependencies. Import from `src/simulation/index.ts`.
- `scripts/`: CLI (`simulate.ts`, `play.ts`, `render.ts`).
- `tests/`: Vitest suites.
- `docs/ARCHITECTURE.md`: design, turn pipeline, equations and decisions.
