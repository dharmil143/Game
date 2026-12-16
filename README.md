# Republic of Veridia

A turn-based political strategy and governance simulation. You lead a political
party in a fictional federal parliamentary democracy. You don't control the
country. One turn is one quarter.

Milestones 1 and 2: the simulation engine, parliamentary and coalition gameplay,
and a CLI. There is no web interface yet.

## Run it

```bash
npm install
npm run play                              # interactive: choose or found a party and play
npm run scenario                          # scripted playthrough: form a government, legislate, lose the house, go into opposition
npm run scenario -- --seed veridia        # same decisions, different world: other outcomes
npm run simulate                          # opening position + one quarter, saved to saves/
npm run simulate -- --turns 12 --autopilot --party cu --seed my-seed
npm run simulate -- --load saves/veridia-veridia-t1.json --turns 4
npm test                                  # engine, parliament and determinism tests
npm run typecheck
```

`--autopilot` lets the NPC logic play your party as well. Without it, your
party takes no actions in `simulate`.

## Playing

Each quarter you may take up to four actions. Answering coalition offers and
whipping your MPs are free. The menu lists what your party can do in each
legislature where it holds seats. That depends on your position there:

- **Coalition talks:** negotiate with other parties and see each party's verdict
  on your terms as you change them. Propose a government, answer offers, and
  whip the investiture vote.
- **Leading a government:** introduce bills, set the priority and budget,
  renegotiate the coalition agreement, call a confidence vote.
- **Junior partner or confidence and supply:** whip, amend, or walk out.
- **Opposition:** questions, spending scrutiny, criticism campaigns, opposition
  motions, inquiries, no-confidence motions, amendments, private members' bills,
  and a shadow cabinet.
- **Party:** campaign, fundraise, change leader.

Every queued action is checked by the engine's validator on entry, so you see
immediately if it would be rejected. After each quarter you get a report of
votes, rebellions, formations, collapses and scrutiny, followed by the state of
the country.

## Where things are

- `src/simulation/`: standalone engine, no UI, database or network dependencies. Import from `src/simulation/index.ts`.
- `scripts/`: CLI (`play.ts`, `scenario.ts`, `simulate.ts`, `render.ts`).
- `tests/`: Vitest suites.
- `docs/ARCHITECTURE.md`: design, turn pipeline, parliamentary rules, equations and decisions.
