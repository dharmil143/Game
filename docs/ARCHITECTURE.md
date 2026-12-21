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
  Nothing in parliament is random: votes, dissent, coalition decisions and
  collapses follow from the state.
- **Everyone sees the same snapshot.** Every NPC decides from the previous
  quarter's state. All actions are validated against that snapshot in canonical
  order (party id, then submission order), and their effects are additive.
- **The player is not special.** `playerPartyId` is the only marker. Player
  actions go through the same validator as NPC actions. A human party differs in
  one respect only: an offer to join a government waits a quarter for the human's
  answer, where an NPC's answer is computed. Under autopilot there are no human
  parties at all (`humanParties`). Tests run the same game with different
  human-controlled parties under autopilot and require identical results. They
  also check that a human who submits exactly the NPC's choices matches autopilot.
- **Engine and player use the same predictions.** NPCs judge coalition terms with
  `assessTerms` and predict votes with `conductVote` and the real stances. The CLI
  shows the player the same verdicts during negotiation.
- **Derive, don't store.** National population, GDP, unemployment, national
  polls, party status, the official opposition, confidence seats and historical
  relations are computed in `selectors.ts`, or read from config, rather than stored.

## Data categories

| Category | Where | Examples |
|---|---|---|
| Static configuration | `src/simulation/config/` (validated by Zod at load) | country, states, parties, demographic groups, constitutional powers, portfolios, bill templates, model coefficients |
| Generated initial data | `modules/world/initialize.ts`, `modules/politicians/` | state GDP in dollars, regional party support, politicians, initial state assemblies and governments |
| Dynamic simulation data | `GameState` (`model/types.ts`) | economy, budgets, approval, support, seats, governments, coalition agreements, formations, bills, motions, enacted policies, crises, government history, elections, turn history |

A saved game refers to its scenario by id (`scenarioId`) and doesn't embed the config.
`SCHEMA_VERSION` is 15. Saves from schema 13 on are migrated step by step (`persistence/migrate.ts`); older ones are refused, as before (until schema 14 only the exact current version loaded, so no save that used to load is dropped).

## Layout

```
src/simulation/
  core/          rng (keyed streams), math (normalise, largest remainder, logit shift), calendar, ideology distance
  config/        Zod schemas, Veridia scenario, powers and portfolios, bill templates, PARAMS (coefficients)
  model/         domain types
  modules/
    world/         initializeWorld
    parties/       party construction, founding a party, finances/members/factions, credibility and relation drift, state branches (branches.ts),
                   standing orders: routine campaigning and question time (standing.ts),
                   internal politics: factions.ts, leadership.ts, candidates.ts, finance.ts, organizing.ts, internal.ts (phases)
    politicians/   seeded generation and recruits, careers (roles, progression, retirement, vacancies)
    elections/     D'Hondt, election engine, applying results, scheduling
    coalition/     agreements (terms, validation), negotiation (assessTerms, demands),
                   formation (proposals, investiture), stability (satisfaction, withdrawal,
                   renegotiation)
    government/    installing and ending governments, cabinets, government history
    parliament/    voting and dissent, bills and amendments, the legislative process,
                   motions (confidence, opposition, inquiries), opposition scrutiny
    policies/      enacted policies: stages, phase-in, budget changes, expiry
    economy/       demand-side macro model and sectors (update.ts), tax bases,
                   outlays and accounts (fiscal.ts), the finances phase (finances.ts),
                   bond markets, confidence and the credit rating (markets.ts)
    federal-state/ equalisation, targeted grants (grants.ts), joint programmes
                   (programmes.ts), relations and challenges (relations.ts), NPC rules
    demographics/  population and the changing electorate (update.ts), the inequality index (inequality.ts)
    goals/         objectives, legacy and the campaign score (Phase 5; derived, read by nothing in the engine)
    opinion/       demographic group responses (groups.ts), approval and vote intention, protest and issue ownership (challengers.ts)
    services/      public services: capacity, quality, satisfaction
    events/        emergent events and crises: triggers, lifecycle and responses (crises.ts),
                   emergency grants, news and media (derived), NPC crisis decisions
    international/ foreign countries and the world (Milestone 7): shared queries and profiles (world.ts),
                   world economy and trade (economy.ts), foreign politics (politics.ts), disputes,
                   conflicts and emergencies (geopolitics.ts), relations, agreements and acts
                   (diplomacy.ts), Veridia's validation and NPC foreign policy (actions.ts), the phase
    interests/     organised interests (Phase 4): stakes and lobbying (stakes.ts); standing, money,
                   endorsements, grievance and courting, and the phase (interests.ts)
    actions/       action schema, validation, application, and the catalogue of everything a party can do (catalogue.ts)
    npc/           NPC decision-making (decide.ts, party.ts) and each party's derived temperament (strategy.ts)
  turn/          turn context and pipeline (PHASES)
  persistence/   serialise / deserialise; the structure a save must have (shape.ts) and typed SaveErrors
  selectors.ts   derived values
  invariants.ts  consistency checks (used by tests and load)
src/presentation/  plain-language read-outs for any front end, outside the engine (which never imports it):
                   formatting (format.ts), one line per action and event (describe.ts), the turn summary (summary.ts)
```

## Turn pipeline (`turn/processTurn.ts`)

1. Check the player owns every action they submitted.
2. NPC decisions (`npc/decide.ts`), each party from the previous snapshot.
3. Validate all actions together. Apply the accepted ones that act immediately
   (budget, priority, campaigns, fundraising, shadow cabinets, leadership). The
   rest are read by the phases below from `ctx.accepted`.
4. `PHASES`, in order:
   1. `formation`: in every jurisdiction that is forming a government, gather
      proposals and answered offers, check partners, hold the investiture, and
      call a snap election when talks fail.
   2. `coalitionChanges`: renegotiations, then withdrawals.
   3. `motions`: vote on motions tabled last quarter; publish inquiry reports.
   4. `legislation`: debate, amend and vote on bills introduced last quarter (including the budget).
   5. `newBusiness`: introduce this quarter's bills (and the annual budget) and table motions.
   6. `scrutiny`: questions, spending scrutiny, criticism campaigns.
   7. `crises`: this quarter's crisis responses and opposition stands, then every
      running crisis moves on (severity, handling, attention, resolution).
   8. `intergovernmental`: programme answers, offers, conditions and expiry;
      challenges and resistance; federal-state relations.
   9. `world`: the world economy and Veridia's trade links (setting foreign demand
      growth), foreign politics, disputes and conflicts, then diplomacy (Veridia's
      acts, pending agreements and ratification, expiry, foreign decisions, relations).
   10. `interests`: organised interests judge the quarter's votes, sponsored bills, trade deals and sanctions;
       standings move towards their targets; factions tied to an interest share its verdict; endorsements are announced.
   11. `policyEffects`: enacted policies whose implementation quarter has come.
   12. `economy`, `publicFinances` (ending with the bond markets: confidence and rating), `demographics`, `publicServices`.
   13. `events`: new events emerge from this quarter's conditions.
   14. `partyPolitics`: leaders' visits land, politicians retire, leadership contests
       are decided (opened last quarter), resignations and challenges take effect,
       disunity costs support and approval.
   15. `approval`, `voteIntention`, `partyOrganizations` (state branches first, then
       national finances, factions, careers, credibility, relations).
   16. `coalitionSatisfaction`: partner and support party satisfaction.
   17. `elections`: any election due this quarter (a state branch renews its
       manifesto first; parties without chosen candidates get a local slate, and
       slate quality shifts support slightly). Its result ends the sitting government (caretaker) and
       starts coalition talks; a state result has national consequences.
   18. `careers`: incompatible offices are separated, vacant posts filled, benches topped up so every
       party can staff its portfolios, and every change of role written as a `careerChange` event.
5. Append a `TurnRecord` (every action and its outcome, events, headline indicators).

Business is staged across quarters. A bill introduced or a motion tabled in
quarter *t* is voted on in *t + 1*, so every party, the human's included, sees it
coming and can instruct its MPs. Enacted bills take effect at their
implementation quarter (*t + 1 + lag*), and their consequences arrive later still.

## Parliamentary democracy (Milestone 2)

### Governments and coalition agreements

A `CoalitionAgreement` records the parties, seats at signing, head of
government, every cabinet portfolio, programme priorities (≤ 4, within the
jurisdiction's powers), budget commitments (±2 pp of GDP), each support
party's policy concession, duration, and derived responsibilities. A `Government`
holds the agreement, its cabinet, its `kind` (majority if governing and support
parties hold a majority), `status` (active or caretaker) and each partner's
satisfaction. Every government gets a `GovernmentRecord` in
`governmentHistory`: formation, end and reason, and mid-term changes.

### Negotiation (`coalition/negotiation.ts`)

`assessTerms(game, terms, party)` is the only rule for valuing an agreement:

- governing party: office (portfolio share ÷ seat share, a bonus for the head of government,
  a cost for serving under a smaller party scaled by the leader's ambition)
  + programme priorities − ideological distance to the government's
  centre − gap to its preferred budget + worst relation with another member.
- support party: base + concession value − ideological distance + relations.
- It accepts when value ≥ reservation. The reservation is the value of
  opposition, plus an electoral term (parties rising in the polls can afford
  opposition), minus formation pressure (0.15 for each failed round of talks).
  A relation at or below −50 between members vetoes the agreement.

Refusals come with reasons and demands (a portfolio, the head of government, a
priority, a budget change, a concession). `counterProposal` applies a party's
demands until it accepts. The CLI negotiation session lets the player add and
drop partners and supporters, meet demands, and edit priorities, budget and
concessions. It shows each party's live verdict and the predicted investiture.

### Formation (`coalition/formation.ts`)

After an election or a fall the outgoing government is caretaker. Each quarter
any party may propose a government. Proposals are ranked by the formateur's
seats, so the largest party gets the first chance but is not guaranteed the
government. Every partner must accept: NPCs answer with `assessTerms`, and a
human answers next quarter (left unanswered, its advisers answer with `assessTerms`: a passive player had made
talks fail into 15–55 snap elections a century, against 2–11 on autopilot). Then comes the investiture: yes > no is enough, so a
minority government can take office if others abstain. MPs judge a proposed government by everyone in it (their
seat-weighted relations with its governing parties, and its seat-weighted centre), not by its head party alone, so a
small, inoffensive party fronting a large party's government gains nothing at investiture; and a party much larger than
the head pays the same subordination cost as a support party as it would as a partner. No party puts a government a
fraction of its size in office: `disproportion` (negotiation.ts) rises from 0 at twice the other governing parties' seats to
1 at four times, and costs a partner or support party `disproportionCost` (whatever its leader's ambition) and an outside
party `investitureDisproportion` of acceptability at investiture and on the budget. Without it a party of 15 seats in 200
could lead the federal government with the largest party's support, or with its votes from outside. NPC formateurs search
coalitions of up to three partners plus an optional support party, and widen the
search as rounds fail. A human who declines (or ignores) an offer is not courted
again by that formateur in the same talks. After three failed rounds a snap
election is called, unless a regular election is due within two quarters.

### Stability (`coalition/stability.ts`)

Each quarter every partner and support party updates its satisfaction:
reversion to 60, ideological incompatibility, bills enacted in its priority
areas (+), bills enacted against its vote (−), its polling against its last
result, government approval, and its relation with the lead party. Below 38
(NPC lead, at most once a year) the lead party renegotiates. Below 25 (partner)
or 20 (support party) an NPC walks out, unless an election is two quarters
away. Supply and confidence votes follow the same thresholds. A party that
walks out, or votes down its own government's budget or confidence, breaks with
it: the mutual relation drops to `min(r, 2·satisfaction − 100) − 30`. This puts
it past the veto, so it will not rejoin at once. Relations revert 3 % a quarter
towards their configured values, so a broken partnership heals in about a term.
Collapse is never random.

### Legislation (`parliament/`)

`DRAFT → INTRODUCED → DEBATE → AMENDMENTS → VOTE → ENACTED / REJECTED`. A bill
lapses if its government leaves office first. Bills come from templates in
`config/bills.ts` and carry a title, description, sponsor, responsible minister,
area, ideological position, effects, fiscal impact, benefits, disadvantages and
an implementation quarter. Only the lead governing party introduces government
bills (junior partners legislate through it), and a caretaker introduces none.
Opposition bills are private members' bills. The fourth quarter of every year
brings an appropriation (budget) bill; losing it means losing supply, and the
government falls.

Voting is per party. A party's stance on a bill sums several terms: policy (distance to the bill's
position, plus manifesto areas), role (government bill bonus, programme
priority, budget-commitment breach, support-party bonus, opposition penalty,
sponsor), electoral (what its own voters think) and relations. It whips yes
above +0.08, no below −0.08, and abstains in between, unless its leadership
(the player) gives a whip instruction. Factions that disagree rebel:
`seats × strength × (1 − discipline) × min(1, 2|view|) × mood`. Rebellions cost
credibility. Amendments (scale down, expand, delay) are voted before the bill:
each kind can change a bill once, the proposer backs its amendment, and the
sponsor defends its bill. After the vote, each party's support moves with the
public's and its own voters' view of the bill, times how it voted. Opposing a
popular bill costs support; opposing an unpopular one gains it. There is no
blanket penalty for voting against the government.

### Confidence (`parliament/motions.ts`)

No-confidence motions need an absolute majority (101 federal seats). A
confidence vote called by the government needs more yes than no. Parties judge
the government by the investiture rule applied to the sitting government. They
turn on it when its approval falls or their own polling rises. Partners and
support parties turn on it when their satisfaction is below the walk-out
threshold. A carried no-confidence motion, a lost confidence vote or a lost
budget makes the government caretaker and opens talks. An alternative government
may form without an election, but not the government that was just voted out
(the same parties in any arrangement), and a second successful no-confidence
motion in one parliament dissolves it for a snap election. The official
opposition moves no confidence only when it would gain: its polling is above its
last result, or the government's approval is below 30.

### Opposition (`parliament/opposition.ts`)

The official opposition is the largest party that neither governs nor supports
the government. Every opposition party can appoint a shadow cabinet. Questions,
spending scrutiny, criticism campaigns, debates, opposition motions and inquiry
reports each have an impact `I`. `I` depends on how the government is actually
performing in the area, the skill gap between spokesperson and minister, and how
much voters care. If `I > 0`, the government loses approval (soft-capped at 2
points a quarter) and the party gains credibility and support. If `I < 0`, the
attack backfires and costs credibility.

### Credibility

Credibility (0–100) is earned by effective scrutiny. It is lost through
backfiring attacks, rebellions and walking out of governments. It reverts 10 % a
quarter towards 50 and adds `0.02 × (credibility − 50)/50` to the party's
log-odds every quarter, so a sustained record carries into the next election.

## Economy, budgets and policy consequences (Milestone 3)

### Economy (`economy/update.ts`)
Each state stores GDP, potential GDP, and the demand shares of consumption,
investment, government purchases, exports and imports, which sum (with imports
negative) to 1. GDP = C + I + G + X − M therefore holds by construction, and
national figures are sums over states. Each quarter:

- C grows with disposable income: it falls with household tax rises (MPC 0.6),
  rises with income support (MPC 0.8), and is held back by interest rates,
  unemployment above the natural rate and inflation.
- I follows the output gap (accelerator), the real interest rate, corporate tax
  changes and policy investment targets.
- X follows world demand, productivity and relative prices. M follows domestic
  demand, prices and customs.
- G is budgeted: state department spending plus the state's population share of
  federal purchases. Welfare, interest and equalisation transfers are excluded
  (welfare reaches GDP as consumption).
- The output gap closes at rate 0.1. Potential grows at the state's structural
  rate plus productivity from investment, services and policy (capped).
- Unemployment follows Okun's law. Inflation is anchored to target, plus the
  Phillips curve, output gap, tariff pass-through and shocks. The central bank
  follows a Taylor rule.

**Sectors.** Each state has shares of output and employment (each summing to 1)
and a growth rate for its six sectors (agriculture, manufacturing, technology,
construction, services, energy). Sector growth = trend + cyclicality × gap −
rate sensitivity × real rate + export exposure × world demand + linked
department spending + policy + shock. Shares are renormalised, so sector output
always sums to state GDP. Productivity, investment and output per sector are
selectors.

### Public finances (`economy/fiscal.ts`, `economy/finances.ts`)
Budgets store tax rates and department spending (fraction of GDP); revenue is
rate × an endogenous base:

- **Federal taxes:** income tax on the wage bill (shrinking with unemployment);
  corporate tax on profits (cyclical); customs on imports; other revenue on GDP.
- **State taxes:** sales tax on consumption, property tax, vehicle fees, other
  revenue.

Outlays are budgeted on planned GDP. Federal welfare rises with unemployment (an
automatic stabiliser). Accounts hold the last quarter's revenue and spending by
tax and department, transfers, interest and the deficit, and debt moves by
exactly the deficit. Equalisation transfers appear once as a federal outlay and
once as state income; `consolidatedSpending` nets them out. Who may levy which
tax and fund which department comes from `config/powers.ts` (`canLevy`,
`canFund`): states cannot levy income tax or fund welfare and defence.

### Public services (`services/update.ts`)
Each state has six services: health, education, infrastructure, safety, housing
and environment. Each service has capacity, quality, satisfaction and an
expectation level.

- **Capacity** moves towards K₀(1 + ε(F·η/F₀ − 1)) at a per-service build rate,
  slowest for infrastructure and housing. Here F is the department spending
  reaching the state (its own plus its population share of federal spending), F₀
  is the opening funding, and η is the efficiency gain from enacted policies.
- **Quality** follows capacity, plus pressures: unemployment for safety,
  polluting sectors for environment, and construction for housing.
- **Satisfaction** compares quality with expectations that adapt slowly, so
  improvements please for a while and then become the norm.
- **Regional disparity** is a selector.

### Policies (`policies/effects.ts`, `config/bills.ts`)
A bill template carries `PolicyEffects`:

- its category;
- budget changes (spending pp of GDP by department, tax rate points);
- macro targets (productivity, investment, consumption, exports, employment,
  inflation);
- sector growth effects and service efficiency gains;
- a phase-in period (`rampQuarters`) and an optional duration.

Jurisdiction follows the bill's policy area and the constitutional powers, and a
policy's budget changes must lie within its level's fiscal powers (checked by a
test for every template).

Timeline: introduced *t*, enacted *t + 1*, in preparation *t + 2*,
implementation begins *t + 3* (budget changes applied once), and effects are felt
from *t + 4*, rising linearly over the phase-in period. A temporary programme's
budget changes are reversed when it ends. Stage and strength are derived from
the turn, never stored. An act still in force cannot be passed again.

Each enacted policy records the conditions at enactment and its cumulative
cost, so the CLI can show consequences against that baseline.

### Opinion (`opinion/groups.ts`)
Each demographic group reacts to what it experienced, weighted by its concerns:
growth, job losses, inflation above tolerance, household taxes, business taxes
and investment, income support, sector performance, and changes in satisfaction
with the services it cares about. Approval is the population-weighted sum over
groups and states, plus the existing non-economic terms. Voters attribute tax
changes to the level that made them. The economy moves approval, but approval
is only one input to vote intention, alongside campaigns, credibility,
parliamentary performance and baseline drift.

### Budget actions
The lead governing party can change one department's spending
(`adjustSpending`, ±1 pp) or one tax rate (`adjustTax`, ±5 points) per
jurisdiction per quarter, within its level's powers. Opposition parties
scrutinise and propose private members' bills, but cannot change the budget.

## Events, crises and news (Milestone 4)

Equations are in the headers of `events/triggers.ts` and `events/crises.ts`;
definitions and responses are data in `config/events.ts`.

- **Emergent, not random.** Each of the 29 definitions (economic, social,
  political, disaster, international) has a trigger: a measured condition turned
  into a pressure p ∈ [0, 1]. Only with p > 0 is there a seeded draw (keyed by
  event and place). Disasters and world shocks use a state's hazard exposure or
  a constant. A minister's resignation has no trigger: it follows from a scandal.
  Cooldowns, one crisis per event and place, `maxPerJurisdiction` and
  `maxActive` keep the number manageable.
- **Lifecycle.** TRIGGERED → ACTIVE → ESCALATING / STABILIZING → RESOLVED. A crisis
  escalates while its conditions persist and calms with time and responses. It
  ends when severity falls below `resolvedBelow`, after `maxQuarters`, or when
  the government, partner or leader it concerns is gone. `Crisis` keeps a
  per-quarter trace.
- **Responses** (`respondToCrisis`) belong to the government responsible, or to
  the other level (assistance, coordination). They are checked by
  `responseProblem` for fit, powers, the spending maximum and a borrowing limit;
  the validator, engine, NPCs and CLI all use it. Spending goes through
  `applyBudgetChanges` once and is reversed once at resolution. Emergency
  legislation is an `emergency` motion voted the next quarter. Federal
  assistance to a state is a derived grant (`emergencyGrants`), counted once as
  a federal transfer and once as state income; it needs the state's request or
  a severe crisis.
- **Opposition** (`crisisOpposition`): criticise, propose an alternative,
  challenge inadequate spending, or back the government. The impact is judged on
  the crisis as it stood when the party spoke (`ctx.prev`). Criticising a
  well-handled crisis backfires; nothing pays by default.
- **Politics.** Groups in affected states judge the government responsible:
  approvalEffect × attention × relevance × (handling − blame × severity),
  within `opinion.crisisCap`. The federation is credited for helping a state and
  blamed for ignoring its request. Scandals cost the party concerned support and
  credibility; leadership crises cost discipline and faction satisfaction;
  badly handled crises and disputes strain coalition partners.
- **Economy and services.** A running crisis adds its impacts, scaled by
  severity × (1 − mitigation), to the policy impulse and to service quality
  pressure. Events triggered by an economic condition do not re-apply that
  condition.
- **News is derived.** `newsOf` writes templated articles from a quarter's
  history events: one per headline, with variants chosen by hash. Nothing is
  stored, so news cannot contradict the record. `mediaProfile` derives
  coverage, sentiment, salience and the regions concerned from a crisis.

## Federalism and state politics (Milestone 5)

Every state already had its own assembly, term, calendar, formation, budget and
opposition under the federal rules (Milestones 1–4). Milestone 5 makes the parties
and the levels interact. Equations are in the headers of `parties/branches.ts`,
`federal-state/*.ts`, `elections/consequences.ts` and `opinion/update.ts`.

- **State branches** (`Party.branches`): cash, organisation (0–100) and a state
  manifesto drawn from the state's group salience, renewed before each state
  election. Members are held per branch; national membership is their sum. A branch is funded by a share of dues and per
  seat and pays for its assembly seats. Campaign effect × (0.5 + org/100).
  `prioritiesIn` is the manifesto that applies in a jurisdiction (agreements,
  bills, satisfaction).
- **Two levels of support.** Federal vote intention in a state is state support
  × exp(`federalLean`), renormalised. The lean follows the difference between
  federal and state approval, so a party can poll differently at each level.
  Polls (`pollOf`) are derived with keyed noise.
- **Actions per jurisdiction.** Federal and party-wide actions share four slots,
  and each state has `maxStateActions` slots, so a party with many positions can
  act in each of them. Every limit is the same for NPCs and the player.
- **Programmes** (`proposeProgramme`, `answerProgramme`): the federal lead offers
  a conditional grant for a shared service. A state joins the next quarter by
  raising its own spending by the grant plus a match (through
  `applyBudgetChanges`), and is paid only while it keeps that spending. The
  increase is reversed once at expiry. Grants and emergency assistance go through
  `targetedGrants`, so each is counted once as federal outlay and once as state
  receipt, never as G twice.
- **Relations and disputes.** `State.federalRelations` (−100..100) reverts to a
  base set by party ties, with shocks from programmes, assistance, ignored
  requests and challenges. Negative relations cost the federal government
  approval in proportion to population. `challengeFederal` raises a funding
  grievance (a poorer-than-average state receiving less than average per
  resident, a deficit above 2%, or an ignored request for help) or refuses a federal policy in a shared area (`resistedBy`, so the
  policy stops reaching that state). A credible challenge helps the state
  government and hurts the federal one; an unfounded one backfires.
- **National consequences** (`elections/consequences.ts`): a state election swing
  moves the party's support in other states (momentum) and its credibility, both
  scaled by the state's population share. Repeated setbacks (falls of 4+ points) within 8 quarters, this one included, cost
  faction satisfaction and can force a leadership change. Popular state
  governments add credibility. State scandals spill over at 0.3. Credibility from
  state opposition and rebellions is weighted by `nationalWeight`. All state
  elections due in a quarter are held before their consequences apply.

## Party organisation and internal politics (Milestone 6)

Equations are in the headers of `parties/factions.ts`, `parties/leadership.ts`,
`parties/candidates.ts`, `parties/branches.ts`, `parties/finance.ts`,
`parties/internal.ts` and `politicians/careers.ts`. Every rule applies to every
party; the player only chooses where an NPC would follow its playbook
(`npc/party.ts`).

- **Politicians** carry experience, popularity, influence, loyalty and performance,
  which drift each quarter towards targets set by their roles and the party's
  standing. Roles (`roleMap`) are derived from offices: leader, deputy, heads of
  government, ministers, state leaders, shadow ministers, party officials
  (chair, treasurer, campaign director, organiser) and legislators. Careers are
  derived from `careerChange` events. Politicians retire with an age hazard and a
  recruit takes their place; a leader retires at 72. Code that changes
  politicians replaces `game.politicians`, because derived groupings are cached
  per record.
- **Benches** (`topUpBenches`, careers phase). A party's minister pool in a legislature (`ministerPool`: active
  politicians at that level and place, officials excluded) is topped up with recruits to min(seats, portfolios) at the
  end of every quarter where it holds seats. Pools open at 14 federal and 9 per state against 12 and 8 portfolios, and
  officials (drawn from them), breakaways and one-for-one successors used to leave benches short for good: some party was
  short somewhere from the first quarter, and a party with a majority but one minister too few could never govern
  alone, so a state with no willing partner went to snap election after snap election.
- **Factions** have a type and policy priorities. Satisfaction reverts to a rest
  level and responds to the manifesto, the party line, coalition compromises,
  the whip regime, standing and leadership. Strength drifts with fortune and the
  leader's faction; influence mixes strength with the politicians in each
  faction. Leadership approval and unity are derived from them.
- **Leadership.** Contests are staged like parliament: opened in *t* (a challenge,
  a resignation with the deputy as interim, a retirement, or a revolt when
  approval collapses) and decided in *t + 1*, by influence-weighted faction
  votes with incumbency and endorsement effects and a run-off. Losing factions
  resent the result; a change costs credibility; a cooldown limits churn.
- **Unity** sets rebellion rates (with the whip regime), coalition partner
  satisfaction and resistance in `assessTerms`, government approval, support,
  and campaign effectiveness.
- **Candidates** are chosen in the four quarters before an election (incumbents,
  local, leadership or open primaries). Approaches differ in quality, cost and
  faction balance; aggrieved factions may dispute a slate. Slate quality shifts
  the result modestly. Regional parties' branches always choose locally.
- **Membership and organising.** Branch members move with support, member
  satisfaction and organising. Recruitment, engagement, investment and leader
  visits are paid now and take effect over the following quarters.
- **Finances.** Dues, donations (capped, higher when governing and before
  elections), fundraising (with fatigue), public funding, administration, seat
  costs, campaigns and organising, recorded per quarter in
  `TurnRecord.partyFinances`. Campaign spending is capped per state at
  `campaignLimitPerResident` per resident over four quarters. Party money never
  touches government budgets.

## International relations and the world (Milestone 7)

Equations are in the headers of `international/economy.ts`, `politics.ts`,
`geopolitics.ts` and `diplomacy.ts`; coefficients in `PARAMS.world`; countries,
relations, organisations and disputes in `config/world.ts`.

- **Countries.** Seven foreign countries (three neighbours, regional powers, two
  global powers), one per government type and more. Each has political groups with
  ideology, trade openness and hawkishness; the ruling groups set its outlook.
  `profileOf` gives every country, Veridia included, the same view; Veridia's
  outlook is its federal government's ideological centre.
- **Foreign politics** follows the system: elections in democracies, managed votes,
  party congresses, royal succession, unrest, coalition collapses, coups and
  revolutions when stability breaks down. Changes of ruling group change policy.
- **World economy.** A shared cycle (with a rare deep crash, about one a century, that spreads to Veridian
  investment and consumption once it is deeper than any ordinary downturn), commodity prices with supply premiums
  (wars and sanctions on exporters), foreign growth, inflation and unemployment.
  Veridia's X and M stay in its own demand model; the world sets foreign demand
  growth and splits the totals by partner, so GDP = C + I + G + X − M is untouched
  and trade is counted once. Market access moves gradually with tariffs, agreements,
  blocs, sanctions and wars. Energy and food prices feed inflation and sectors.
  Aid and organisation dues are federal `accounts.abroad` (never G); customs revenue
  falls with tariff-free imports.
- **Diplomacy.** Relations and trust between every pair revert to a base set by
  alignment, shared organisations, agreements, rivalry, sanctions, recalls and
  disputes, and move with acts and talks. Every government chooses at most one act a
  quarter with `foreignPolicyChoice`, under the same rules: retaliate, lift, restore,
  recall, sanction, talk, give aid, propose agreements, withdraw, change tariffs.
- **Agreements** (trade, strategic partnership, treaty, membership) are judged by
  `assessAgreement`. Veridia's proposals are staged: proposed in *t*, the partner's
  verdict and a ratification vote (`conductVote` with `ratificationStance`, whips
  allowed) in *t + 1*. Foreign offers to Veridia wait a quarter for an answer.
  Agreements run for a term and are renewed only if both sides still want them;
  treaties that settle a dispute are permanent; any party may withdraw at a cost.
- **Foreign affairs are federal.** Only the party leading an active federal
  government acts (`foreignActionProblem`); states never can. An NPC lead uses
  `foreignDecisions`, the same rules as foreign governments, and proposes only what
  parliament would ratify. The opposition questions the government on
  `foreignAffairs` (performance from `foreignAffairsPerformance`) and whips against
  agreements.
- **Events.** Commodity shocks, trade disruption, regional conflict, health
  emergencies, refugee inflows and diplomatic incidents are crises triggered by
  world state; their direct economic effects come through the world economy, so
  the crisis impacts are only the confidence and political fallout. International
  news is derived from history like all news.

## Voter ideology and electoral strategy (Phase 2)

Voters respond to where parties stand, not only to how governments perform.

- **Appeal (`opinion/appeal.ts`).** Each demographic group g has an ideology and issue priorities. Its utility for party p is
  `u_gp = −λ·distance(ideology_g, perceived_p) + κ·issueMatch_gp`. Issue match counts the areas in the party's brand (derived from
  faction priorities) fully and areas it has only put in its manifesto at `borrowedIssue` (0.6). A party's issues in a state are its
  national manifesto plus its branch's state priorities (`issuesIn`), since state support is the normal vote behind both federal and
  state elections. State policy shares are
  `policy_p(s) = Σ_g demographics_g(s) · softmax_p(u_g)`.
- **Anchors.** `State.policyAnchor` holds the opening policy shares, so the opening distribution carries no shift. Afterwards
  `shift_p = effect · ln(policy_p / anchor_p)`, clamped to ±`maxShift`. `updateStateSupport` reverts towards `ln(baseline) + shift`,
  and the baseline drifts towards `current · exp(−shift)`, so a repositioning moves votes permanently but gradually.
  When a party is founded, `anchorsWithNewParty` extends the anchors so the newcomer starts with no shift and every existing
  party keeps the shift it had built up (up to a common constant, which renormalisation cancels).
- **Perception.** `Party.perceived` lags `Party.ideology` by `perceptionLag` per quarter (in `updateFactions`).
- **Actions (`parties/positioning.ts`).** `reposition {axis, direction}` moves the line by `step`; `emphasise {area}` puts an area first
  in the manifesto (at most four). One move per `cooldown` quarters, read from history. Reversing a recent move within `flipWindow`
  costs `flipCredibility`. Factions' satisfaction shifts by `factionShock × (distance before − after)`.
- **NPCs.** `positioningDecision` is the lowest-priority party-wide decision. Among moves whose predicted gain (`predictedGain`, the same
  function the CLI shows) is at least `npcMinGain`, it takes the best `positionValue = gain − strainWeight·strain + credibilityWeight·credibility`,
  where strain is the influence-weighted squared distance of factions from the line (or the priority-match loss).
- **Schema 9** adds `Party.perceived`, `State.policyAnchor`, the two actions and the `positioning` event. `checkInvariants` verifies that
  anchors sum to 1 and cover the same parties as `support`.

## Repeal, implementation and the budget package (Phase 3)

Governments can now undo their predecessors, their reforms depend on the administration, and the
budget is an annual set piece.

- **Repeal (`parliament/statute.ts`, `parliament/bills.ts`).** `introduceRepeal {policyId}` creates a bill carrying the act's
  position, judged inversely: `policy = distance(ideology, act) − policyBase`, `electoral = −electoralWeight × popularity of the act`,
  and its public reaction is the act's, negated. Any party with seats may move one (junior partners act through the government);
  it uses the jurisdiction's bill slot. An enacted repeal sets the act's `endTurn` to `repealLag` quarters later.
- **Replacement (`config/bills.ts` `OPPOSING_ACTS`).** Enacting an act ends any opposing act in force in the same jurisdiction
  when the new one starts (Tax Relief and Tax Fairness, Fair Wages and Employment Flexibility, …).
- **Ending an act (`policies/effects.ts`).** From `endTurn` the stage is `repealed` (derived). The act's budget changes are reversed
  once, in that quarter, if they were made and had not already expired; an act ended before its start never touches the budget.
  `isLive` (neither expired nor repealed) replaces the old "not expired" checks, so a repealed act can be passed again.
- **Implementation capacity (`policies/implementation.ts`).** Fixed at enactment:
  `capacity = clamp(base + competence·(c/100 − ½) − load·max(0, reforms underway − freeLoad) + admin·(admin share/opening share − 1), min, 1)`.
  The act delivers `capacity` of its benefits (`EnactedPolicy.delivery`, applied in `policyImpulse`) and phases in over
  `ramp × (1 + delay·(1 − capacity))` quarters. Budget changes are made in full. Cutting administration saves money and costs capacity.
- **Budget package (`BudgetPackage`).** In the quarter the budget is introduced, the lead party may `setBudgetPackage`
  (spending change, to one department or across the board, and a revenue change, pp of GDP). The appropriation bill carries it,
  every party adds `packageStance = −weight·(|direction − fiscalStance| − |fiscalStance|)` to whether it tolerates the government
  (so a neutral budget changes nothing), and an enacted package becomes a permanent act that changes the budget the quarter after
  the vote. Appropriations cannot be repealed: later packages change the budget instead.
- **Merit and role.** `billMerit` is a party's view of a bill on its merits (policy and electoral terms); `billStance` adds its role
  in parliament (sponsor, government, opposition, relations). Parliament votes with `billStance`; NPCs choose what to legislate by
  `billMerit`, so a government never repeals or replaces an act it values more than the alternative.
- **NPCs (`npc/decide.ts`).** A government legislates the bill or repeal it values most (repeals need merit above `npcRepealStance`,
  an act older than `repealMinAge`, not enacted by its own government, and a predicted majority). Off its programme it only
  proposes acts close to its position. Costly bills wait while the deficit is past its limit. In-year budget changes are for
  deficit emergencies only; the fiscal direction goes into the package, which moves revenue towards
  `opening ratio × (1 − targetSwing × stance)` and stops there, and is shrunk until the supply vote is predicted to pass.
- **Duplicates.** A bill identical to one introduced earlier in the same quarter (same act, or a repeal of the same act) lapses.
- **Schema 10** adds `EnactedPolicy.delivery/endTurn/endedBy`, `Bill.repeals/budgetPackage`, the two actions and the `repealed` stage.

## Organised interests (Phase 4)

Six national blocs (`config/interests.ts`): the Trade Union Congress, the Business Council, the Farmers' Federation,
the Climate Coalition, the Energy and Resources Council and the Seniors' Association. Each has a position, a stake in
each bill template (−1..1), a stake in trade deals and in sanctions, base demographic groups, the faction types tied
to it, quarterly funds and its own crisis. Organised interests are not demographic groups: groups vote, interests act.

- **Standing (`interests/interests.ts`, stored in `GameState.interests`).** Each interest's view of each party, −100..100.
  Each quarter `s' = s + reversion·(target − s) + events`, where
  `target = affinity + legacy·Σ stake × place weight` over the live acts the party sponsored, and
  `affinity = clamp(maxAffinity·(1 − distance/affinityScale), ±maxAffinity)`. Events are the party's MPs' net yes share on each
  bill or treaty × `vote` × stake, the sponsor's `sponsor` × stake, and for the federal lead party (partners half) a trade deal
  signed or sanctions imposed or lifted. A repeal's stake is the repealed act's, negated. A vote is forgiven within a few years;
  a law an interest lives under is not, until it is repealed.
- **Money (`parties/organization.ts`).** Small donors are reach-based as before (`donationsPerPoint` lowered to 20 000). On top,
  each interest gives to the parties above `donateFloor`, weighted by `(s − floor)/(100 − floor) × (1 + access [governing])`, and spends
  all its funds once the weights sum to 1. A small party that an interest loves can therefore out-raise its vote share.
  Recorded as `PartyLedger.interestDonations`, inside the donation cap.
- **Endorsements (derived).** In the `endorseWindow` quarters before an election an interest backs the party it likes most
  there, if its standing is at least `endorseThreshold`. The endorsed party's log-odds move `endorseEffect × base share` a quarter in
  each state (`opinion/update.ts`). New endorsements are logged as `interest` events.
- **Pressure.** `interestGrievance = max(0, −standing of the federal lead party)` is the trigger metric of each interest's own crisis
  (industrial action, an investment freeze, farm blockades, climate protests, energy warnings, pensioner protests), which then runs
  through the ordinary crisis pipeline: impacts, responses, blame and news. Winning the interest back removes the pressure.
- **Lobbying (`interests/stakes.ts`).** `lobby = lobbyWeight × Σ stake × max(0, standing)/100` is added to `billMerit` (so to bill votes
  and to what NPC governments legislate or repeal) and to `ratificationStance`. Parties listen to their friends, which is how an
  unpopular measure can still find a majority.
- **Factions (C6).** Factions whose type an interest names share `factionEcho` × every standing a party wins or loses with it
  through votes, sponsored bills, deals and sanctions. Selling out an ally provokes its wing of the party.
- **Courting.** `courtInterest {interestId}` (once a year for each interest, a federal and party action) adds
  `courtGain × (100 − s)/100`; interests far from it (distance > `rivalDistance`) lose `rivalCost`; tied factions share the change and
  factions far from it lose `courtFaction`. `courtOutcome` predicts standing, money, endorsements won and faction mood for the CLI and
  NPCs alike; an NPC courts the interest whose outcome is worth most if it is worth at least `npcCourtMin`.
- **Schema 11** adds `GameState.interests`, `PartyLedger.interestDonations`, the `courtInterest` action and the `interest` event.

## The long game: markets, the electorate and legacy (Phase 5)

- **Bond markets (`economy/markets.ts`, stored `NationalEconomy.marketConfidence` and `creditRating`).** Confidence (0..100) moves
  `c' = c + adjustment·(target − c) − political shocks + noise`, where
  `target = base − debtWeight·max(0, debt/GDP − debtFree)·100 − deficitWeight·max(0, primary deficit/GDP − deficitFree)·100
  − inflationWeight·max(0, π − inflationFree) − recessionWeight·max(0, −growth) − caretaker + consolidation credit`.
  The deficit is judged before interest, and cutting it over a year earns credit (capped), so a government that consolidates is
  rewarded before the debt falls. Shocks: a federal government falling on confidence, a defeated federal budget, a snap election.
  Below `calm` the federal market rate gains a panic premium `panic·((calm − c)/calm)²`, passed to private rates at `spreadPassThrough`,
  and the rate on rolled-over debt climbs below 50. The rating is read off `ratingFloors` with `ratingMargin` hysteresis, so it does not
  flip-flop; every change is a `creditRating` event.
- **Debt crisis.** The `debt-crisis` event is triggered by `marketStress = 50 − c`. It is `major`: major events are considered first
  and may exceed the crisis caps by one, so a debt crisis is never crowded out. It resolves when confidence recovers to `calm − 5`.
  NPC governments halve their deficit limit while markets are nervous (`npcNervous`) and scale emergency consolidation with the overshoot.
- **The changing electorate (`demographics/update.ts`).** Each state's group mix drifts towards
  `opening × exp(trend·years) × Π(linked sector shares / opening)^elasticity`, so retirees and professionals grow, farmers shrink and
  groups follow the sectors that employ them. Net immigration (base plus the Skilled Migration and Border Security Acts) changes
  population and brings in `migrantMix`. Parties whose voters grow gain through the appeal model.
- **Inequality (`demographics/inequality.ts`, derived and recorded in `IndicatorSnapshot.inequality`).** Moves with unemployment,
  welfare spending and the tax mix; groups that care about welfare lose satisfaction as it rises (`inequalityEffect`).
- **Objectives and legacy (`goals/goals.ts`, derived).** A campaign lasts `campaignQuarters` (25 years; play may go on). National
  parties are scored on being largest, taking power, a full term, a flagship act on their first priority, steering through a recession,
  sound finances and state power; regional parties on their home state, kingmaking and a federal voice. Legacy adds up to `legacy`
  points for the share of manifesto priorities with a live act the party sponsored. Every party is scored the same way (the CLI
  shows the rivals' scoreboard), and nothing in the engine or the NPCs reads the score.
- **Schema 12** adds `NationalEconomy.marketConfidence/creditRating`, the `creditRating` event and the
  `primaryDeficitToGdp`/`marketConfidence`/`inequality` indicators. `checkInvariants` checks confidence and the rating.

## Gameplay refinement and NPC diversity (Phase 6)

- **Polls parties act on (`selectors.ts` `pollsOf`/`pollAverage`/`pollIn`; firms in `config/veridia.ts`).** Three fictional firms
  publish each quarter: `poll ∝ v × exp(house + industry + ε)`. House effects are fixed for the game and centred across firms;
  the industry miss is shared by every firm, zero at each election (pollsters recalibrate on the result) and grows over
  `pollMissQuarters`. The poll average, not true intention, drives every strategic reading: coalition leverage (`assessTerms`),
  no-confidence stances, toppling, partners' satisfaction and the leadership-slump trigger. The CLI shows the same polls and
  never the true figures, so everyone, the player included, can be surprised by an election. Averages are cached on frozen
  snapshots (ctx.prev), and the noise factors are memoised by (seed, turn, cycle, jurisdiction).
- **Temperament (`npc/strategy.ts`, derived).** Aggression, risk and thrift come from each party's ideology, leader (ambition,
  integrity, competence), size and polling against its last result. They scale the NPC thresholds through `lean(t, spread)`:
  questions, scrutiny and amendments (aggression), toppling, repositioning and walking out of a coalition (risk), and cash
  reserves and campaign pace (thrift). The rules are the same for every party; only the inputs differ, so a new leader brings
  a new style. The CLI's parties table shows each party's style.
- **Reading other parties in talks (C1, `readAssessment`).** A formateur and the CLI see another party's verdict as the true margin
  plus a misreading `N(0, σ)`, fixed for the talks, with `σ = readSd × clamp(1 − relation/150, 0.4, 1.5) / (1 + readLearning × rounds)`.
  `bestProposal` proposes what it expects partners to accept; partners decide with `assessTerms`, so offers can be refused and the
  CLI shows "likely accepts ± spread" instead of exact scores. The opening government (before play) uses the truth.
- **Big moves (C3, `actionCost`).** A no-confidence motion, a repeal bill, a treaty proposal, a challenge to the federation and a
  leadership challenge use `bigMoveCost` (2) action slots, in validation, NPC planning and the CLI queue alike.
- **Junior partners (C5, `opinion/update.ts` `portfolioCredit`).** Each junior partner's log-odds in a state move by
  `portfolioCredit × Σ salience_s(a) × performance(a)` over the areas of the portfolios it holds, so a well-run ministry pays and
  partners no longer only share the government's losses.
- **Scenario (D3).** `npm run scenario` adapts: if the SDP cannot form or carry a government after the election it goes straight to
  opposition. **Duplication (D6).** The Milestone 1 coalition scorer is gone (`ideologyDistance` lives in `core/ideology.ts`), and the
  foreign relations target is `foreignRelationsBase` at its source.
- No schema change: pollsters are scenario data and everything else is derived.

## Before the web front end

- **Action catalogue (`actions/catalogue.ts`, `availableActions(game, partyId, {available?})`).** Lists every action a party could
  take this quarter as complete `Action` drafts, grouped and categorised, with each draft's cost and jurisdiction and its
  `problem`: the reason `validateActions` gives when it is submitted alone, or null. The catalogue only proposes and the
  validator decides, so a front end never builds actions or rules of its own. Numeric fields carry a default and a range
  (`amounts`), fixed alternatives are `choices`, and terms, budget packages and shadow cabinets carry the engine's own
  suggestion (`bestProposal`/`draftTerms`, `choosePackage`) marked `editable`. Options that fit alone may still clash (slots, money,
  one question per quarter), so the whole queue is validated before submission. A test checks that every action the NPC playbook
  takes over 24 quarters on two seeds appears in the catalogue for that party and jurisdiction. The CLI's "Everything you can do
  this quarter" lists it by category, with the reason each closed move is closed. About 600 options and 16 ms per party.
  Ranges are the validator's own bounds for the current state (`spendingChangeBounds`, `taxChangeBounds`, `spendingRatioBounds`,
  `revenueRatioBounds` in validate.ts; campaign room, funds and `aidLimit` for money), rounded inwards to the step, and each says
  whether 0 is allowed (`zero`: allowed, excluded, or notAll for the two halves of a budget change). Every value from min to max,
  with any choice and the other amounts anywhere in their ranges, passes validation: a test tries the ends, the middle and 0 of
  every range in every combination over 25 quarters on two seeds, and narrowed states (a department nearly cut to zero, a tax at
  its legal maximum, a party short of money). Aid pledges are government money, bounded by `aidLimit` (a share of GDP), not by
  the $1 billion cap on party money.
- **Predictions (`actions/predict.ts`, `predictAction(game, action)`).** One call for every action type: the validator's verdict,
  a certainty (exact, estimate, none), numeric `effects` (measure, target, value, unit, when), the predicted `votes` (bill,
  repeal, budget, amendment, motion, investiture, ratification) and other parties' or countries' `verdicts`. It calls the
  functions the turn uses (billVote, motionVote, investitureVote, ratificationVote, readAssessment, questionImpact and
  impactEffects, campaignShift, positionOutcome, slateOutcome, courtOutcome, concessionEffects, regimeMood, visitSupport,
  actImpact, ...); several were lifted out of the turn's phases for this, unchanged (a check replays games against the previous
  code byte for byte). Plain data; the text belongs to src/presentation. Over four 20-year runs, predicted bill and repeal votes
  matched the result 99% of the time, investitures 99%, partner answers 92% (formateurs read partners with deliberate
  uncertainty), motions decided a quarter later 90%, and question impacts always had the right sign.
- **History and saves (D1).** Turn records never change once written, so `cloneGame` (turn/context.ts) shares them between the
  caller's game, the frozen snapshot and the next state; only the rest of the state is copied (twice) a quarter. The records are
  not frozen (the snapshot freezes everything else and its own history array), so `processTurn` neither mutates nor freezes its
  input and callers may still patch a saved state's records. No phase may write to a past record; the history tests check that
  the input is unchanged after a turn. Readers that take the last few records (`slice(-n)`) rely on `history[i]` being turn `i`,
  which `checkInvariants` enforces. Readers of recent history walk back from the end and stop (`campaignSpent`, `movesOf`, fundraising and courting
  windows). Saves are compact JSON (`serializeGame(game, { pretty: true })` indents). Thirty years in, a quarter takes 70–100 ms
  (it was about 120) outside coalition talks, and a save is about 4.5–5 MB (it was 8). Nothing was dropped from the record: careers and
  news still read the full history.
- **Standing orders (A4, parties/standing.ts, schema 13).** Campaigning and question time were half of all actions, re-entered
  every quarter. Each party now has `standingOrders` (a campaign plan: share of cash, reserve, states or all, branches before
  their elections; question time on or off), set with the free `setStandingOrders` and in force from the next quarter. The turn
  turns them into ordinary campaign and question actions marked `standing` (validated, spent and recorded like any other, using
  no slots; submitted actions cannot carry the flag). NPCs keep their plan in line with their temperament and no longer spend
  slots on either; hand-made campaigns and questions still work, and a hand-made question replaces the standing one there.
  Plans are sized after the party's own actions with the validator's accounting (`fundsLeft`: cash, branch cash, campaign room
  left), and a standing action that still fails is simply not carried out that quarter (left out of the record, not logged as
  a rejection). `checkInvariants` checks every plan's share, reserve and states. Intended change: the NPC campaign target used
  to carry a ±10% random jitter; the plan's target is deterministic (the most urgent state), so parties in a similar position
  now campaign in the same state in the same quarter.
- **Small national parties (opinion/challengers.ts, goals/goals.ts).** Money drove the small parties down: campaigns compound
  the big parties' cash. Two money-free paths now act through log-odds: protest against unpopular governments (larger for
  parties ideologically far from the government, none for parties that governed there in the last four years, or that turned
  down a place in its government in that time or in the current parliament) and ownership of issues in the news (a running
  crisis in an area the party's factions own). Protest against the federal government and ownership of federal crises move a
  state's federal lean; protest against the state government and its own crises move state support: voters punish a
  government at its own elections. (Applied to state support, federal protest had made state legislatures far less stable:
  state budget defeats 10.7 and no-confidence falls 12.8 per 40 years, against 4.5 and 9.8 now; and a party that never
  answered an offer kept the whole bonus, so a passive CU ended on 33% of the vote against 22% for an active one.) NRP now ends a 25-year autopilot run at 7–11%
  (it fell to 5–7%). Objectives scale with size: national parties under 15% of the opening federal seats (and founded parties)
  play for a breakthrough, a place in government, cabinet time, a policy win, a state foothold and double digits rather than
  the premiership, and every party's legacy counts acts passed while it sat in that government. NPC minor parties now score
  10–70 (they scored 0–24, NRP always 0).
- **Presentation (src/presentation).** `describeAction`, `describeEvent`, the formatters and a structured `turnSummary` (own actions
  with outcomes, other parties, events at home, in the states and abroad) moved out of the CLI so a web UI can show the same
  text. The CLI re-exports them. A test keeps both src/simulation and src/presentation free of frameworks, fs, console, process,
  Date.now and Math.random, and the engine free of presentation imports.
- **Loading saves (D2, persistence/save.ts, shape.ts).** `deserializeGame` checks JSON, schema version, scenario, structure (a loose
  Zod shape of the collections and fields the engine relies on, with field paths), the player's party, then the invariants, and
  throws a `SaveError` with a `code` (notJson, version, scenario, structure, inconsistent) and the problems found. A damaged
  file no longer crashes inside the invariants; the CLI reports the error and exits.
- **NPC renegotiation (D7).** A lead party only puts revised coalition terms forward when `validateActions` accepts them (partners
  short of politicians for their portfolios, agreements it did not form). Four 30-year runs now have no rejected NPC actions.

## Web front end (src/app, src/server)

- **Layers.** `src/simulation` (engine) ← `src/presentation` (text and view rows, framework-free) ← `src/server`
  (games and saves, Node only) ← `src/app` (Next.js pages, server actions and a few client components for charts, the queue and the negotiating table). Nothing
  below imports from above. The terminal CLI (`scripts/`) was removed; the web is the only front end. The CLI's overview tables (`render.ts`) read the same rows as the web
  (`indicatorRows`, `partyRows`, `legislatureView`, `stateRows`, `playerView` in presentation/overview.ts), so
  the two cannot drift; the CLI's output was checked byte for byte against the previous code.
- **Choosing moves.** The Act view lists `availableActions` by category (labels in presentation/actions.ts), with
  closed groups and their `problem`. Options of one `group` share a picker. Amounts are sliders over the
  catalogue's own ranges and choices are its own values; composed parts (`editable`: terms, packages,
  appointments, orders) are submitted as the engine drafted them for now. Predictions are `predictAction`
  worded by `describePrediction`. `src/server/queue.ts` checks the queue after every change by the rules the
  quarter will apply, in the same order: an item that does not parse blocks the whole queue (End the quarter is
  disabled), an action in another party's name is rejected (as `checkPlayerOwnership` does; predictions refuse
  it too), and the player's own actions get `validateQueue`'s verdicts: `validateActions`' outcomes, one per item
  in submission order. Slots count accepted moves only.
- **The map** (`presentation/map.ts`, drawn by `VeridiaMap.tsx`). The eight states are built from shared borders:
  each border is one line between two junctions, traced forwards by one state and backwards by the other, so two
  states share a border exactly when the scenario lists them as neighbours (`tests/map.test.ts` checks both ways,
  and that no borders cross). The Highlands is inland, and Centralia, Eastland, Coastland and Riverland meet at a
  single point, as the neighbour lists require. Borders are roughened from a hash of their id, never at random.
  `mapView(game, layer)` fills the states for one layer (who governs, your vote, unemployment, crises) and gives
  each state's facts from `stateRows`; the engine never reads the shapes.
- **The map as a landscape** (`presentation/map3d.ts` and `presentation/terrain.ts`, drawn by
  `three/MapScene.tsx` with three.js through @react-three/fiber). `buildTerrain(terrainFacts(game))` makes the
  land: a heightfield with biomes, a river, lakes, forests, farmland and the capitals with their ports. The
  geography (ranges, the river's course, lakes, town sites) is placed by hand like the map's borders. What grows on
  it follows the live economy: farmland with agriculture's share, forest thinned by technology, towns sized by
  population, towers by technology. All of it comes from hashes of position, never random, and a feature appears
  under a threshold, so a larger share only adds. The land is built in the browser from a few numbers per state
  (the server sends the facts, not the terrain; about 80 ms), which is why the map's pure geometry lives in
  `mapShapes.ts` with no engine imports. Layers move off height: each tints the states as the flat map fills them,
  and scale layers stand a pillar beside each capital as tall as the reading (`pillarOf`). Land colours are tokens
  (`--terrain-*`). `MapStage` shows the server-rendered SVG first, loads the scene lazily, and keeps the SVG when
  WebGL is missing or the player picks Flat (remembered per browser). Token colours are resolved in the browser
  (`three/colours.ts`), since three.js cannot read `color-mix()`. Labels are plain elements laid over the canvas and
  moved each frame, not drei's `<Html>` (a React root per label, which failed to fill and to unmount). Frames are
  drawn on demand; reduced motion snaps layer changes. Plans: `docs/plans/3d.md`, `docs/plans/terrain.md`.
- **The chamber in 3D** (`presentation/chamber3d.ts`, drawn by `three/ChamberScene.tsx` on the Parliament
  screen). `chamber3dView(chamberView)` seats one member per seat on a horseshoe facing the Speaker: the
  government side in chamberView's order from the Speaker's right, vacancies on the curve, then the opposition
  smallest first, so the largest opposition party faces the lead party. It reads only the chamber's blocks, so
  splits and mergers need nothing special. Benches and members are two instanced meshes; pointing at either names
  the party. The seat strip stays under the scene in both modes, since it carries the majority line. Both 3D
  stages share `three/stage.tsx` (WebGL check, the 3D / flat switch, remembered per browser).
- **Divisions in 3D** (`divisionStage` in presentation/chamber3d.ts, played by `three/DivisionChamber.tsx` on the
  bill screen, for the forecast and the result). The house is seated from the division itself (each party's votes
  add up to the seats it held then), so a vote from before an election, split or merger is drawn with the members
  who cast it. Which members rebelled is not recorded, so rebels are picked by a hash of the division and the
  seat. On play, members step down to the floor and walk to the aye lobby (Speaker's right) or the no lobby
  (left); abstainers stay seated. Reduced motion shows the end state.
- **3D look and handling** (`three/lighting.tsx`). Both scenes render without tone mapping (`flat`) under one
  light rig summing to π on an upward face, so a top face shows its token colour (measured 4–11 from the flat
  map's fill in RGB distance; the darkest fills come out a little lighter, about 23; walls and sides are shaded). OrbitControls turns touch scrolling off on its
  element; `LetPageScroll` hands vertical drags back to the page, so a phone can scroll past a scene. The 3D
  map's state links stay in the tab order and appear as a strip under the map when one has focus. Words for
  the stages live in `presentation/stage3d.ts`, imported directly by the client components (never the index,
  which would bring the engine into the browser). The 3D code is about 250 KB gzipped, loaded only on the map,
  Parliament and bill screens.
- **Server actions are the only way in** (`src/app/actions.ts`), and treat their input as untrusted: save ids
  must be server-made UUIDs, a queue must parse with `ActionSchema` or is refused whole, and `processTurn`
  then checks ownership and validity as for any player. `advanceGame` takes the turn the page showed and
  refuses a stale one, and runs one quarter at a time per game, so a double click plays one quarter.
- **Sessions, not accounts.** `src/proxy.ts` gives each visitor a random session id (a UUID in an httpOnly,
  SameSite=Lax cookie, Secure over HTTPS, kept a year) on the first request, and puts it on that request too.
  Every page and server action reads it (`server/session.ts`) and passes it to the game service as the owner; it
  never comes from an action's arguments, and a test checks that every action touching a game reads it. The store
  keys every save by owner and id, so another session's game id is simply not found. Session and game ids must be
  strict UUIDs (`isUuid`), which also keeps them safe as folder and file names. A session keeps at most
  `VERIDIA_MAX_GAMES` games (default 10), checked and created under a per-session lock so parallel starts cannot
  overshoot; full, the home page says so and Start is disabled. Unreadable saves are listed as damaged, so they
  count and can be deleted. Clearing the cookie loses the games (there is nothing to sign back in to). Saves from
  before sessions, loose in the top folder, belong to nobody: they are not listed, and the home page counts them.
- **Disk.** New sessions cost nothing, so the per-session cap alone does not bound disk use. The server also keeps
  at most `VERIDIA_MAX_TOTAL_GAMES` (default 5000, `ServerFullError`), and `sweep` removes sessions with no save in
  `VERIDIA_SESSION_DAYS` (default 180). The sweep runs at most hourly, when a game is created, and recounts the
  total, which creations and deletions keep up to date in between.
- **Hosting.** One long-running Node server (`npm run build && npm start`) with a persistent disk for
  `VERIDIA_SAVE_DIR`: a VPS, or a container host with a mounted volume. Not serverless (Vercel and the like): the
  parsed-game cache and per-game locks live in the process, and the file store needs a disk that outlives a request.
  Put it behind HTTPS (the session cookie is then Secure) and a request rate limit at the proxy or host. The proxy
  reads HTTPS from `x-forwarded-proto`, which is only trustworthy when the front proxy overwrites it;
  `VERIDIA_SECURE_COOKIE=1` forces Secure.
- **Saves.** One folder per session and one file per game: the metadata (party, turn, date, seed) as a JSON line, then `serializeGame`'s
  JSON, written to a temporary file and renamed into place, so the list and the game never disagree. Saving is
  compare-and-set on the turn (`save(meta, json, expectedTurn)`, `StaleSaveError`). The file store checks and
  then renames, which is atomic only within one process; a database store must do both in one statement.
- **Cache (one process).** The last few parsed games are cached on `globalThis` (which survives dev reloads),
  since parsing and checking a late save costs more than a quarter. A cached game is used only while the store
  holds the same turn (a cheap read of the metadata line). Cached games are shared between requests and never
  changed; outside production they are deep-frozen so a stray write throws. Locks are per process too, so
  several instances need a store with an atomic compare-and-set.
- **Framework-free layers, checked twice.** `tsconfig.engine.json` type-checks src/simulation and
  src/presentation with ES2022 only (no DOM or Node types; `structuredClone` is the one host global, declared in
  types/engine-globals.d.ts), and the purity test bans framework, Node and browser globals there.
- **Build.** The engine imports its modules ESM-style (`./format.js`) for tsx and Node. Turbopack, Next 16's
  default, cannot map those to `.ts`, so `dev` and `build` run with `--webpack` and `next.config.ts` sets
  webpack's `extensionAlias`.
- **Queue in the browser.** The queued moves live in `localStorage` per game and turn, so a reload keeps them;
  playing the quarter clears them.

### Parliament and coalitions (Phase 9)

- **Views.** `presentation/parliament.ts`: `chamberView` (seat blocks by side, government, cabinet, official
  opposition, formation), `billRows`/`billView` (stages from the bill's own `statusHistory` and the engine's
  staging: introduced in t; debate, amendments and division in t + 1; enacted; in force by `policyStage`),
  `orderPaper` (tabled motions, introduced bills, pending offers, the budget, elections), `divisionView`,
  `oppositionView` (shadow cabinet, weaknesses from `areaPerformance`/`fiscalPerformance` in words, the
  `bestQuestionArea` NPCs use), `parliamentAlerts` and `recentlyDecided`. `presentation/coalition.ts`:
  `coalitionView` (terms, partner moods from the stability thresholds, seats without each partner,
  disagreements derived from recorded divisions, the government's change log), `formationView`,
  `negotiationView` and `tableOptions`. Forecasts call `billVote`, `motionVote` and `investitureVote` with the
  arguments `predictAction` uses.
- **What a player is told about other parties.** Only `readAssessment` (the viewer's noisy reading): a verdict,
  how clear the signals are (from its `spread`), stated reasons (`readableReason`, with distances stripped) and
  stated demands. Never `assessTerms`' value or reservation, never `counterProposal` (it reads the true
  assessment), and partner satisfaction only as a mood word. `describePrediction` no longer prints a party's
  valuation.
- **Negotiation** (`src/server/negotiation.ts`, `negotiateAction`): `open` starts from the catalogue's own
  proposal or the agreement in force, `draft` calls `draftTerms`, `assess` returns `negotiationView`, and
  `concede` applies the party's stated demand with `applyDemand`. Terms from the browser must parse as a
  `proposeGovernment`/`renegotiate` action in the player's name; `validateTerms` flags anything out of bounds,
  and the proposal is made only by queueing the action, which the validator checks again at the turn.
- **One queue.** `QueueContext.tsx` holds the quarter's queue (localStorage per game and turn) for every screen;
  `AddMove`, `WhipChoice` and `AnswerMove` (Moves.tsx) queue catalogue options from where the player reads about
  them. A later whip on the same vote, proposal for the same talks or answer to the same offer replaces the
  earlier one. The page builds the catalogue once and passes options to the screens.
- **Suggested moves** (`actions/suggest.ts`, `suggestedMoves`; `movesView` in views.ts; Suggestions.tsx on Act and the
  Briefing). With some 1,000 open moves a quarter for a major party, the player is shown what the party's own rules
  (`decideForParty`, drawn from the same `npcStream` the turn uses) would do: the moves autopilot would submit. A move is
  suggested only when it is an instance of a catalogue option (the same action with amounts within range and choices among
  the option's values), so suggestions never go beyond what the player could build by hand and never carry another party's
  private valuation: a renegotiation drafted from a partner's exact demands is dropped, while the catalogue's own proposal
  (`bestProposal`, from the formateur's reading) is kept. Standing orders are not suggested. Tests check that suggestions are
  what autopilot submits and pass the validator as one queue.
- **Added in Phase 10** (see below): reshuffles, bill withdrawal and partner demands outside renegotiation. The
  coalition's record (`GovernmentRecord.changes`) now also notes demands and answers; disagreements in divisions
  are still derived, not stored.

## Party building, expansion and electoral strategy (Phase 10)

- **Branches decide where a party stands.** `contestsState(party, s)` is `party.branches[s] !== undefined`; the old
  scope rule survives only as `foundingState` for set-up. Nothing is permanently regional or national: `scope`
  and `homeStateId` describe where a party started and change when it turns national.
- **Expansion** (`parties/expansion.ts`, action `establishBranch`, phase `expansion` after elections). The prospect
  of a state, 0..1, is `0.4·appeal + 0.25·neighbour + 0.2·similarity + 0.15·discontent` (weights in
  `PARAMS.expansion`): appeal is the party's policy share there (`policyShares` with its position and the state's
  priorities) against its mean share where it stands; neighbour is the best organisation of a branch in a
  bordering state (`StateConfig.neighbours`, symmetric); similarity is the cosine of demographic mixes against
  its branches above 0.85, rescaled; discontent is how far state approval is below 55. A branch costs
  `150,000 + 0.05 × population` from national funds now and opens at the end of the quarter with
  `cadre × (0.5 + prospect)` members, a small team of recruited politicians (the best becomes state leader), and
  an opening share `(minShare + shareRange × prospect) × e^N(0, openingSd)` inserted into support, baseline,
  structural support and the policy anchor (`withNewcomer`, then `anchorsWithNewParty`). One branch a quarter.
- **Going national** (`goNational`): allowed with at least `nationalBranches` branches and seats outside the home
  state or in the federal parliament. The party recruits a federal team, its leader moves to federal politics
  (`installLeader`), state governments it heads pass to its state leaders, regionalist factions lose
  `nationalStrain` satisfaction and the others gain half that, and credibility rises by `credibilityGain`. NPCs
  decide by the same rules: expansion with chance `npcChance` when the best prospect reaches `npcMinProspect`,
  cash covers `npcCashMultiple` × the cost and a branch is organised to `npcMinOrganisation`; going national once
  `npcNationalOutside` of their voters live outside the home state (`outsideShare`).
- **Founding** (`NewPartySchema`): optional `leaderName` and `strategy` (`PARAMS.founding`: balanced, grassroots,
  professional, publicity) scale `NEW_PARTY`'s members, cash and opening vote and set starting credibility
  (`foundingStart`). The web previews a founding by founding the party in a preview world (`foundingPreview`).
- **Campaign messages** (`campaign.focus`, `opinion/update.ts` `campaignFit`): area fit
  `1 + 0.5 × (relative salience × belief − 1)` (salience from the state's groups' priorities × the number of areas
  they name; belief 1 for the brand, `borrowedIssue` for the manifesto or state priorities, 0.3 otherwise), group
  fit `1 + 0.35 × (share × groups − 1) × max(0, 1 − distance / 2)`, fit = clamp(product, 0.5, 1.6). Support moves
  with reach = dollars × fit² (`ctx.effects.campaignReach`), so the effect scales by fit; ledgers, limits and
  organisation use the dollars spent (`campaignSpend`). Standing campaigns have no focus (fit 1).
- **Reshuffles** (`government/reshuffle.ts`, `appointMinister`): a governing party fills posts the agreement gives
  it from its `ministerPool`; never the head's post; a minister settles for `settleQuarters`. A minister moved
  from another post leaves it to `refillCabinet`. Dropping a minister costs credibility
  `popularCost × max(0, popularity − 50) / 10` and their faction `droppedFaction × influence / 10`. Party
  officials are never ministers (the pool and `refillCabinet` exclude them). NPC parties do not reshuffle.
- **Bill withdrawal** (`parliament/withdrawal.ts`, `withdrawBill`): the sponsor withdraws an introduced, non-budget
  bill before its division; status `withdrawn`, a note in its history, and a credibility cost (1.5 government,
  0.5 private).
- **Partner demands** (`coalition/demands.ts`, `Government.demands`): after satisfaction is updated, an NPC partner
  below `threshold` raises, with chance `chance × (threshold − s) / threshold`, the first of its own
  `assessTerms` demands (never the head of government; concessions only for support parties), unless one is
  pending, it answered one within `cooldown` quarters or an election is two quarters away. The lead answers
  (`answerDemand`, free) before coalition changes: met (agreement changed by `applyDemand`, cabinet rebuilt if
  posts move, +`acceptedBoost`), refused (−`refusedCost`), or left to lapse after `answerQuarters`
  (−`lapsedCost`). NPC leads meet a demand when `assessTerms` of the changed terms still accepts. Human partners
  raise none automatically (they renegotiate or walk out), as offers wait a quarter for humans.
- **Federal results by state.** `ElectionResult.byState` stores each district's shares and seats (federal elections
  from schema 14), for results and swings by state.
- **Saves.** Schema 14. `persistence/migrate.ts` runs one step per version before checking: 13 → 14 adds empty
  `demands` to governments and vacates a party post held by someone who is also a minister (a state the old
  cabinet code could produce). A v13 fixture (`tests/fixtures/save-v13.json.gz`) is migrated in the tests.
- **Web.** Screens `organisation.tsx` (branches, money, prospects with reasons and the opening range, the road to
  national status) and `elections.tsx` (coming elections, strengths, risks and openings, voter groups by
  `groupAppeal`, a campaign planner with message fit per state, candidate selection, results against the
  previous election and the polls, district by district). `Pickers.tsx` holds the editors: campaign planner,
  criticism campaign, budget package, reshuffle and shadow cabinet; each builds a catalogue action, asks
  `predictAction` for the estimate and queues it. Views: `presentation/organisation.ts`, `elections.ts`,
  `people.ts`, `founding.ts`. The home page founds a party (`FoundingWizard.tsx`).

## Splits, breakaways, mergers and NPC reshuffles (Phase 11)

The set of parties can change in play, rarely: across ten 15-year autopilot runs, two factions walked out and three
small parties merged into a larger one; most runs had neither. Everything below applies to every party; the
player's party follows the same rules.

- **Unrest and walkouts (parties/splits.ts).** `Faction.unrest` counts consecutive quarters below
  `splits.unrestBelow` satisfaction (updated once a quarter, after satisfaction moves). A faction walks out with
  chance `splits.chance` a quarter when all of these hold: unrest ≥ `unrestQuarters`, strength ≥ `minStrength`,
  distance from the party line ≥ `minDistance`, it is not the leader's own faction, the party has another
  faction and no leadership contest, no coalition talks run where the party sits, and no party split or merged in
  the last `cooldown` quarters. At most one a quarter. `splitRisk` is the same test for the leadership's eyes.
- **What a split takes.** For a faction of strength s: seats round(seats × s × `seatShare`) in each legislature
  where the party sits (leaving it at least one), vote intention × s × `voteShare`, members × s × `memberShare`,
  cash × s × `cashShare`, and the faction's politicians who hold no party or government office. The new party has
  the faction's views and priorities, one founding faction, credibility `newCredibility`, relations
  `splitRelation` with the party it left (others see it as they saw that party), a leader, deputy and state
  leaders from its politicians by standing (recruits where too few), and the scenario's name for a faction of
  that type (`breakawayNames`, the first not yet used). Party ids for parties founded in play are `p<turn>`.
  A government the party belonged to is reclassified (`reclassifyGovernments`): it can lose its majority.
- **Breakaway (`leadBreakaway`).** The same split, chosen by the party's leadership with names of its choosing;
  two action slots; the player's control follows the founders (`playerPartyId` becomes the new party). NPC
  parties never choose one. `breakawayProblem` keeps the walkout's fixed conditions (never the leader's own
  faction, another faction left behind, no contest, no talks where the party sits), needs strength ≥
  `breakawayMinStrength` instead of unrest, and refuses a party that split, merged or was founded by a split in the
  last `cooldown` quarters (`partyChangedRecently`), so breakaways cannot be chained. The global cooldown that gates
  walkouts does not apply: a split elsewhere does not block it.
- **Records stay whole.** Splits and mergers remap every politician of the parties involved, retired ones too:
  `checkInvariants` requires every politician's party and faction to exist and faction ids to be unique within a
  party. A merger renames an absorbed faction whose id clashes (`<absorbed>-<id>`; ids are unique by construction,
  so this is a guard) and adds the absorbed factions to the absorber's chosen slates (weighted by vote share), so an
  election before the next selection does not pull them towards nothing. Proposals made in the same quarter are
  handled in proposer-id order.
- **Mergers (parties/mergers.ts).** `proposeMerger` in quarter t; the other party answers in t + 1 or t + 2
  (`answerMerger`, free) or the offer lapses. The rule (`mergerProblem`): lines at most `maxDistance` apart, not on
  opposite sides of the federal government if both sit in parliament (in a state the merged party governs where
  either governed), no leadership contest, no other offer involving either. Each party decides with `assessMerger` (closeness, relations, its own weakness; the absorber
  gains the other's voters, less dilution); NPCs answer through the same action. An accepted merger completes
  once no coalition talks involve the parties (at most `maxWait` quarters, the rule checked again). The national
  party absorbs a regional one, otherwise the larger: it keeps id, name, leader, manifesto and offices; the other's
  politicians, factions (strengths weighted by vote), branches, money, seats, vote and government places join it;
  pending bills and motions pass to it. The absorbed id is kept in `GameState.formerParties` so past results name it.
  NPC parties propose only when small, to a close party on fair terms that both would accept, with chance
  `npcChance` a quarter and a `cooldown` after any split or merger.
- **NPC reshuffles (npc/decide.ts `reshuffleDecision`).** With chance `npcReshuffle.chance` a quarter, a governing
  NPC party replaces a minister in one of its posts whose performance is below `performanceBelow` with the
  strongest pool member outside the cabinet, if that politician's standing is `margin` higher. Same
  `appointMinister` action, validation and costs as the player's.
- **Saves.** Schema 15: 14 → 15 adds `unrest: 0` to factions and empty `formerParties` and `mergerOffers`
  (fixture `tests/fixtures/save-v14.json.gz`, written by the schema 14 engine).
- **Presentation and web.** `presentation/partySystem.ts`: walkout risk per faction, breakaway options with
  what each would take, merger candidates (public facts only: closeness, relations, size, who would lead; never
  the other party's own assessment), offers, and `partyChanges` (the family tree). Short names fall back to
  `formerParties`. Colour slots follow the party (`partySlots`): opening parties keep theirs and a party founded
  in play takes one freed by a merger. Screens: factions table and breakaway editor (Leadership and factions),
  mergers panel (Organisation), alerts (Briefing), "How the parties have changed" (Objectives and legacy).

### Balance from long runs (Phase 12)

An audit ran 1,200 autopilot quarters (seeds × parties × autopilot or a passive player) and found four problems,
each fixed with a measured change (8 seeds × 100 quarters after, `PARAMS` comments name the levers):

- **Minor parties no one governs with could not score.** NRP never joined a federal government in any run, so four
  of its seven objectives were closed and it ended on 10–14 (Footnote). A minor party now has an outsider's route:
  *policy win* also counts an act on its first priority passed with its votes, and *swing vote* (on the winning side
  of a federal bill vote decided by fewer votes than it cast) replaces *steady hands*, which needed a seat in
  government through a recession. The Contender floor moved from 25 to 22: a passive player scores 0–20 (20 when it drifts to largest party), a Footnote.
- **The economy never went wrong.** Debt stayed at 51–69% of GDP and the rating at AA or A in every run, because
  the world cycle is mild (sd ≈ 0.9 pp) and reaches Veridia only through exports. A global crash
  (`world.crashChance`, `crashShock`, its own random stream) and financial contagion past `contagionFloor` now give
  about one deep bust a century; in the runs it pushed debt to 75–90% and the rating to BBB or BB, and the bond
  market spiral (markets.ts) finally comes into play.
- **The party system never moved.** No walkout in 1,200 quarters (faction satisfaction below 20 for four quarters
  running almost never happens) and mergers blocked by opposite sides in *any* of nine legislatures. Unrest now
  starts below 28 and a walkout needs three quarters of it; the merger rule looks at the federal parliament only
  (in a state the merged party governs where either did). Splits or mergers now happen in about seven of eight
  centuries.
- **Crises** were checked and left alone: 16–25 of the 70–110 a century are federal, the rest state-level.

A second audit (10 seeds × autopilot and passive, 2,000 quarters, `checkInvariants` every quarter: no violations) led to:

- **Winning office, not keeping it.** The SDP scored 78–100 in every run, mostly from objectives it met by holding
  the government it led at the start (state power at quarter 7, a full term by 17). Take power, a full term, sound
  finances and state power now count only governments the party won from another party during the campaign (a run
  of its governments counts from the one that took over: `wonGovernments` in goals/goals.ts). One rule for every
  party; the SDP now scores 41–100 (mean 80, was 92), the others are unchanged.
- **Advisers answer for a silent player** in coalition talks (`advisersAnswer` = `assessTerms`, formation.ts), shown
  on the Coalition screen before the deadline. Snap elections with a passive player fell from 15–55 to 2–31 a
  century. The trade-off: a passive party now joins governments its advisers accept, so it can score (5–50).
- **The Contender floor is 22**: a party that drifts to largest without a move scores 20 (largest + some legacy).
- **The sovereign debt crisis** can start at confidence 50 (a junk rating), not 40, at 15% a quarter rising to 90%;
  confidence stays above 50 in most centuries, so it remains rare.
- **A state challenge is forecast as approval** (`challengeApprovalEffects`, used by the turn and `predictAction`),
  not as "impact", which reads as pressure on the government and had the opposite sign for this move.

### Gameplay clarity (Phase 8)

- **Words for players, one place.** `presentation/labels.ts` holds every label table (areas, departments, taxes,
  sectors, services, posts, motions, regimes, agreement kinds) and the `Names` abstraction. `describeAction`,
  `describeEvent` and `turnSummary` take a `Names`: `RAW` (the default) words things as the CLI always has, so
  its output is byte-identical (checked against the previous code over 60 quarters on two seeds); `READABLE`
  (the web) uses labels, drops emoji, and `humanise`s identifiers inside engine-written text. History stays in
  the past tense.
- **Moves are instructions.** `presentation/moves.ts` `describeMove` covers every action type in an exhaustive
  switch: an imperative title, an explanation (what it does, costs and risks) and its timing (now, next quarter,
  at implementation). The catalogue view, the queue and predictions all use the same title.
  `describePrediction` says whether a prediction is exact (the rules and today's situation) or an estimate
  (others' responses), and turns log-odds into vote shares.
- **Screen views.** `economy.ts` (economy, budgets, state economies, services, policies, history series,
  quarter-on-quarter changes with a better/worse verdict, the constitution's division of powers), `party.ts`,
  `events.ts` (crises, news, the timeline), `world.ts` and `goals.ts` (score, scoreboard, record) read the engine
  and return plain rows. They only add up what the engine stores per state or per quarter; nothing re-runs an
  equation. Budget rows reconcile exactly with the engine's accounts (a test checks it).
- **History.** Charts read `history[].indicators` (national figures), `nationalSupport`, `groupResponses` and
  `partyFinances`. Turn records hold no per-state or per-tax history, so state budgets show the latest quarter
  only; recording more would change the save format.
- **Screens.** `src/app/game/[id]/page.tsx` is the frame (rail, dispatch bar); each screen is a server component
  in `screens/`, built from `ui.tsx` (panels, ledgers, financial tables, bars, badges, timelines, empty states)
  and `Chart.tsx`, the one other client component: an SVG line chart with a crosshair tooltip (mouse, touch and
  arrow keys), end labels, a legend and a table of the figures. Party colours are fixed by party id.
  `?view=actions&category=…` opens Act at a category, so screens link to their moves.

## Key decisions (and alternatives considered)

1. **Electoral system: proportional representation, D'Hondt.**
   *Federal:* each state is a multi-member district. Its seats are re-apportioned
   by population at each election (largest remainder), with a 3 % statewide
   threshold. *State assemblies:* one statewide district with a 5 % threshold.
   The opening seat table (65/42/38/22/18/15) fits a PR system with six
   parliamentary parties. Alternatives: single-member districts (needs
   constituency geography that doesn't exist yet) or one national list (gives the
   states no role in federal elections).
2. **Regional parties contest federal elections** (`contestsFederalElections: true`
   for HRL and CPA). Their configured federal seats stay 0, so the opening
   200-seat table is exactly as specified. They can win federal seats from the
   first federal election, through their home state's district. National poll
   shares are configured among national parties, and the regional vote is added
   on top. Turning the flag off restores the Milestone 1 behaviour.
3. **Opening governments come from the engine.** Seats are taken from config; each
   government is formed by the NPC formation rules at the start, which predates
   the player. The federal result is **SDP + WP with confidence and supply from
   GRN (105 seats)**. (Milestone 1's scorer chose SDP + LIB; the negotiation
   model prefers a closer ideological fit.) Hand-authored governments would allow
   results the rules would never produce.
4. **The investiture needs more yes than no, and no confidence needs an absolute
   majority.** This is the common parliamentary pattern. It allows tolerated
   minority governments, and stops a government falling to a hostile but divided
   opposition through abstentions.
5. **Supply follows confidence.** Budget votes use the confidence stance without
   dissent, not the policy stance. Otherwise minority governments would lose
   their budget every year over policy details.
6. **Human offers wait one quarter.** A human party answers an offer the following
   quarter, because NPCs decide from the previous snapshot. Lower-ranked
   proposals wait with it. NPC leads never renegotiate agreements that involve a
   human party, which would require the human's consent in person.
7. **Coalition talks converge.** Formation pressure and a widening partner search
   let grand coalitions or tolerated minorities form against a dominant but
   isolated party, instead of repeated snap elections.
8. **The engine runs on the server.** The web interface (Next.js, `src/app`) keeps
   the game state on the server and sends the browser only view data and text;
   a late game is ~5 MB, and the engine and its config stay out of the bundle.
   Saves go through a `SaveStore` (`src/server/store.ts`); the file store is for
   local play, and a Supabase store can implement the same interface (the save is
   a JSON string, which fits a `jsonb` column). Supabase and Playwright aren't
   installed yet.
9. **Individual MPs aren't tracked.** Legislatures store seats per party. Votes are
   counted per party, with faction rebels. Each party has a pool of notable
   politicians who fill leadership, cabinet and shadow posts. Their competence and
   charisma decide debates and questions, and their ambition shapes coalition
   demands.

## Equations

Each module's header comment gives its equations, and every coefficient is in
`config/parameters.ts`. In summary:

- **Monetary policy (independent central bank):** Taylor rule with smoothing.
- **GDP:** Y = C + I + G + X − M per state, from component growth equations (see
  "Economy" above and the header of `economy/update.ts`). National GDP is always
  the sum of state GDPs, and state GDP the sum of sector output.
- **Unemployment:** Okun's law plus reversion to each state's natural rate.
- **Inflation:** anchoring to the 3 % target + Phillips curve + output gap +
  tariff pass-through + shock.
- **Budgets:** revenue = Σ rate × base. Federal deficit = spending + transfers +
  interest − revenue. State deficit = spending + interest − own revenue −
  transfer. Debt changes by the deficit. Equalisation transfers favour poorer
  states.
- **Services:** capacity → K₀(1 + ε(F·η/F₀ − 1)) at a build rate; quality →
  capacity + pressures; satisfaction from quality against adapting expectations.
- **Approval:** population-weighted demographic group responses + reversion −
  incumbency fatigue + salience of the government's priority + soft-capped
  parliamentary effects.
- **Vote intention:** multinomial logit per state. Governing parties' log-odds
  follow changes in approval, campaigns add `c·room·√($ per resident)` with
  `room = 1 − ln(support/baseline)⁺/liftCap` (campaigns persuade the persuadable),
  credibility adds `0.02·(c − 50)/50`, parliamentary votes and scrutiny shift
  support, challengers gain `protestEffect·max(0, protestApproval − A)/protestApproval·min(1, distance/2)`
  from each government they are outside (none if they governed there within `protestMemory` quarters, or declined a place
  in its government in that time or in the current parliament, which before a jurisdiction's first election runs from
  turn 0; every partner that refuses an offer is recorded, and a refusal over the price counts like any other, since voters
  see a party that stayed out, not the terms it was offered) and
  `ownershipEffect·severity·attention/100` for each running crisis in an area they own (opinion/challengers.ts): in the
  state's federal lean for the federal government and federal crises, in state support for the state's own,
  and support reverts to a baseline that drifts towards current support
  and is pulled towards the state's structural support
  (`b' ∝ b^(1−d−s)·current^d·structural^s`), so a sustained lead shifts the
  normal vote partly but cannot ratchet without limit.
- **Scrutiny balance:** areas without an indicator are judged on the people
  alone (no approval feedback); a question repeated from last quarter has half
  the force; questions in one legislature in a quarter share attention (1/√n).
  `tests/gameplay-health.test.ts` guards these properties over decades.
- **Regional calibration at start:** demographic affinity to each party, then
  raking so the population-weighted national shares match the configured polls.
- **Parliament:** see the sections above and the headers of
  `coalition/negotiation.ts`, `coalition/formation.ts`, `coalition/stability.ts`,
  `parliament/bills.ts`, `parliament/voting.ts`, `parliament/motions.ts` and
  `parliament/opposition.ts`.

## Not simulated (by design, for now)

Individual citizens (demographic groups are used instead), financial markets beyond
federal bond confidence, state bond markets, exchange
rates and capital flows, military operations and alliances beyond relations, foreign domestic detail beyond
political groups, migration between states, sector-level prices, state borrowing limits, individual MPs and constituencies,
an independent party founded mid-game from outside the existing parties (a breakaway is the mid-game route), courts, the upper house, and AI-generated text. No LLM is involved
in any numerical outcome.
