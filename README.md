# Republic of Veridia

A turn-based political strategy and governance simulation. You lead a political
party in a fictional federal parliamentary democracy. You don't control the
country. One turn is one quarter.

Milestones 1 to 7: the simulation engine, parliamentary and coalition gameplay,
an economy with sectors, budgets, public services and delayed policy
consequences, crises and news, federalism and state politics, party internals,
international relations with a simulated world, and a web interface (Next.js).

## Run it

```bash
npm install
npm run dev                               # web interface at http://localhost:3000
npm test                                  # engine, parliament and determinism tests
npm run typecheck
npm run lint                              # oxlint (TypeScript 7 has no JS API, so no typescript-eslint)
npm run build && npm start                # the same, production build
```

## The web interface

Start a game as any party and seed, found a party of your own (name, position, priorities, a founding state or
the whole country, how the founders build it, and its leader, with a live charter of what it would start with),
or continue a saved one. A rail on the left groups the screens; the
bar at the top shows the date, the quarter, your role in the federal parliament, and a button to choose
your moves.

- **Briefing:** in a new game, a guide to the first quarter drawn from your own position; then where you stand in every legislature, what needs your attention (coalition talks,
  crises, offers awaiting an answer, candidate selection, party troubles), the top suggested moves, the country against last
  quarter, national vote intention over time, your score, and every party.
- **Act:** suggested moves first: what your advisers would do this quarter (the moves the game would make for your
  party on autopilot), to queue one by one or all at once, adjust or ignore. Moves of one kind in several places
  (a shadow cabinet in each legislature) are grouped, to add together or one by one. Then every move the engine offers this quarter, by category. Each move has an imperative title
  ("Raise federal income tax by 0.50 points"), a short explanation, whether it acts federally, in a
  state or in the party, the action slots it uses and when it takes effect. Closed moves say why.
  Adjust amounts and choices within the engine's ranges and see the prediction: exact (from the
  rules) or an estimate (it depends on others). The engine checks the whole queue as you build it.
- **Last quarter:** your moves and whether they were carried out, other parties' moves, how the
  country changed and why federal approval moved, and events at home, in the states and abroad.
- **Economy:** GDP, growth, GDP per person, inflation, unemployment, productivity, the central bank
  rate, demand (C + I + G + X − M) and the trade balance, bond markets and what pulls them down,
  sectors, public services nationwide and the electorate, with charts of every recorded quarter.
- **Budgets:** the federal budget and each state's: revenue by tax, spending by department, the
  quarter's accounts (transfers, aid abroad, interest, deficit), debt, and the acts that cost money.
- **States:** each state's government, economy, services and finances, and who does what under the
  constitution.
- **Chamber and order paper:** each legislature as a strip of seats (government side first, the majority
  marked), who governs and with whose confidence, the head of government, the Leader of the Opposition, and
  the votes taken next quarter with the engine's forecast of each division. Whip your members For, Against or
  Abstain right there.
- **Bills:** every bill with its sponsor, area, stage and outcome, filtered by legislature and status. A bill's
  page shows its stages as the engine runs them (introduced; debate, amendments and division the next quarter;
  enacted; in force), what it changes and costs, the cases for and against, the forecast or actual division by
  party, amendments (table one from the page), and how the act is being carried out. Introduce or repeal bills
  from the same screen.
- **Coalition:** the agreement you govern under (cabinet, posts, programme, budget commitment, concessions,
  duration), each partner's mood and what losing it would mean, partners' votes against the government, and
  walk-outs and renegotiations. During talks: answer offers and build your own proposal at the negotiating
  table. Invite parties into cabinet or as support, choose the head of government, share out posts, set the
  programme, budget and duration, and see how each party reads the terms (its signal, how clear it is, its
  stated reasons and demands) and the forecast investiture vote. Concede a demand with one click; the proposal
  is only made when you queue it. Lead parties renegotiate here too, and partners can walk out. An offer you leave
  unanswered is answered by your advisers (accept or decline, as your party's own rules decide); the offer says which.
- **Government:** each government's head, cabinet (performance, popularity, experience), posts against seats
  for each party, programme, approval, pending bills and its acts. Reshuffle the ministers in your party's posts.
- **Opposition:** your shadow cabinet against the ministers (pick each spokesperson), where the government is
  failing, your strongest line of questioning, partners' moods, questions, scrutiny, paid criticism campaigns
  with an estimate, and motions (including no confidence).
- **Leadership and factions:** leadership and the threat of a challenge, factions (and whether any could walk
  out), organised interests, politicians, the party moves open to you and the party's history. You can also lead
  a breakaway: take one of your factions out, found a new party mid-game and run it from then on.
- **Organisation:** branches, money and where it goes, where the party could open its next branch (and why), the
  road to becoming a national party, and mergers: offers to answer and parties you could propose one to.
- **Elections:** coming elections, strengths and weaknesses, risks and openings, voter groups, a campaign
  planner (an issue and a voter group per state, with the engine's estimate), candidate selection, and results
  against the last election and the polls, district by district.
- **Crises and news:** each running crisis (who is responsible, what it hits, severity and attention
  over time, responses and opposition pressure), the news of the last year and the long record.
- **World:** relations, trade by partner, agreements, organisations, disputes and conflicts, and
  each country's politics and economy.
- **Objectives and legacy:** how the score works, the objectives, your manifesto in law, the
  scoreboard, your record (time in each role, governments, elections and laws) and how the parties have changed
  (splits, breakaways and mergers, which are rare).

Games are saved after every quarter in `saves/web/<session>/` (set `VERIDIA_SAVE_DIR` to put them elsewhere).
There are no accounts: each browser gets its own session (a cookie), sees only its own games and keeps up to
`VERIDIA_MAX_GAMES` (default 10). Clearing the site's cookies loses that browser's games, and a browser's games
are removed once none has been saved for `VERIDIA_SESSION_DAYS` (default 180). A save that cannot be read is
listed as "Damaged save" so it can be deleted.

Games saved before saves were kept per browser sit loose in `saves/web/` and are not listed (the home page says
how many). To bring one back, find your session id (the `veridia_session` cookie, in the browser's developer
tools), then move the file into that session's folder: `mv saves/web/<game>.json saves/web/<session>/`.

### Hosting it

Run one Node server with a persistent disk: `npm ci && npm run build && npm start` (port 3000, or `-p`), with
`VERIDIA_SAVE_DIR` on a volume that survives restarts and deploys. A VPS or a container host with a mounted volume
works; a serverless host such as Vercel does not (games are cached and locked in the server process, and saved to
disk). Serve it over HTTPS and add a rate limit at your proxy or host.

- **Disk:** besides the per-browser limit, the server keeps at most `VERIDIA_MAX_TOTAL_GAMES` games (default
  5000) and removes browsers' games after `VERIDIA_SESSION_DAYS` without a save (default 180). A visitor can
  always clear the cookie for a fresh session, so the server-wide limit and a rate limit are what bound disk use.
- **Secure cookie:** the session cookie is marked Secure when the request is HTTPS or carries
  `x-forwarded-proto: https`. Trust that header only if your proxy sets it (overwriting what clients send); if TLS
  ends at a proxy that does not send it, set `VERIDIA_SECURE_COOKIE=1` to mark the cookie Secure always.

Moves chosen on any screen (a whip on the order paper, a question from the opposition bench, a coalition
proposal) join one queue for the quarter; the button at the top shows how many are queued and whether the
engine will reject any. Readings of other parties are your judgment, not certainties: the game never shows a
party's private valuation of a deal.
The annual budget package is set on Budgets; partners' demands are answered on Coalition; a sponsor withdraws
its bill from the bill's page. Not in the web interface yet: editing standing orders by hand (the web submits
them as the engine drafts them).

## Playing

Each quarter you may take up to four federal or party actions, plus two in each
state. Answering coalition offers and programme invitations and whipping your MPs
are free. The menu lists what your party can do in each
legislature where it holds seats. That depends on your position there:

- **Coalition talks:** negotiate with other parties and see each party's verdict
  on your terms as you change them. Propose a government, answer offers, and
  whip the investiture vote.
- **Leading a government:** introduce bills, set the priority, change a
  department's spending or a tax rate, adjust the whole budget,
  renegotiate the coalition agreement, call a confidence vote.
- **Junior partner or confidence and supply:** whip, amend, or walk out.
- **Opposition:** questions, spending scrutiny, criticism campaigns, opposition
  motions, inquiries, no-confidence motions, amendments, private members' bills,
  and a shadow cabinet.
- **Party:** campaign and fundraise; organise branches (recruitment, engagement,
  investment, leader visits); back or challenge the leader, endorse a candidate in
  a contest, or resign; negotiate with factions; court an organised interest
  (unions, business, farmers, climate groups, the energy industry, seniors); set
  the whip regime; appoint the deputy and party officials; choose candidates
  before elections. Screens show the party overview, leadership (national and
  state), politicians and careers, factions, disputes, candidates, membership,
  finances, organised interests (standing, money, endorsements, grievances) and
  history. Each action
  shows its expected cost and consequences first.
- **Everything you can do this quarter** lists every open move by category and
  says why each closed one is closed (the engine's own validation).
- **Standing orders** (party menu, free): your routine campaigning (a share of
  national cash each quarter, a reserve, chosen states or all, branch spending
  before state elections) and question time run every quarter without using
  action slots, until you change them.
- **Objectives** depend on your party's size: major parties play for power,
  minor national parties for a breakthrough and a place in government, regional
  parties for their home state. Small parties grow on protest against unpopular
  governments and when a crisis hits an issue they own.
- Saves are compact JSON. A damaged or foreign save is refused with the reason.

The main menu's **Economy, budgets, services and policies** item shows:

- the national and state economies (GDP components, sectors, output gap), the
  bond markets (confidence, what weighs on it, the credit rating and the federal
  borrowing spread) and the changing electorate (group shares against the opening,
  immigration and the inequality index);
- budgets (taxes with rates, bases and yields; department spending; accounts and
  debt);
- public services by state;
- enacted policies with their implementation progress, cost and consequences
  since enactment;
- how each demographic group reacted last quarter.

**Objectives and legacy** shows what your party is playing for over the 25-year
campaign: national parties aim to be largest, take power, serve a full term,
enact a flagship reform, steer through a recession, leave sound finances and win
the states (power, terms, finances and states count only when won from another party
during the campaign: keeping office you held at the start is not winning it); regional
parties aim to govern at home and become kingmakers. Legacy
counts the manifesto priorities you have delivered with acts still in force. Every
party is scored the same way, and a scoreboard ranks the rivals. When the campaign
ends, a final report rates your record from Footnote to Legend; play can continue.

If deficits and debt run high, bond markets lose confidence. The rating falls,
borrowing costs rise and a sovereign debt crisis can break out. Over the decades
the electorate ages and urbanises, and migration policy changes who lives in
Veridia.

Parties act on polls, not on the truth. Three polling firms publish every
quarter; each leans a little for or against some parties, and the whole industry
can drift away from the real figures between elections. The parties table shows
the poll average with the firms' range, and each party's style (combative or
constructive, bold or cautious, frugal or free-spending), which follows from its
ideology, its leader, its size and its polls. In coalition talks you see other
parties' likely answers as a range rather than exact scores; better relations and
more rounds of talks sharpen your read. Big moves (a no-confidence motion, a
repeal, a treaty proposal, a challenge to the federation or to a party leader)
take two action slots. Junior partners are judged on the departments they run.

The **States** menu shows each state's overview, the election calendar and
polls, party standings (state and federal polls, branch organisation, cash and
manifesto), the government and cabinet, legislative business, the budget and
services, and federal relations. **Federal-state relations** lets a federal
government offer states a joint programme (a conditional grant). A state
government can join or decline it, or challenge federal funding or a federal
policy, with the predicted impact shown first.

**Foreign affairs** is open to the party leading the federal government (states
have no foreign powers): propose trade agreements, strategic partnerships,
treaties or membership of an organisation (each partner's verdict and parliament's
predicted ratification are shown first), answer offers from abroad, open talks,
pledge humanitarian aid, impose or lift sanctions, recall or restore ambassadors,
and withdraw from agreements. Agreements are answered and ratified the following
quarter. In opposition, question the government on foreign affairs and whip
against agreements when they come to a vote. **The world** shows an overview of
every country, country profiles, foreign governments, the international economy
and commodity prices, Veridia's trade by partner, diplomatic relations, treaties
and organisations, geopolitical events and international news.

The **Crises, news and public attention** item lists running crises (where,
status, severity, duration, attention, handling, responses), each crisis in full,
the news, a political report and resolved events. **Respond to a crisis or take
a stand** offers the responses your government can make, with each one's fit,
cost and delay; in opposition it offers criticism, an alternative plan, a
challenge to inadequate spending, or support, with the expected impact. Crises
are never scripted: they emerge from the state of the economy, services and
politics, plus each state's exposure to floods, droughts and storms.

Policies take effect after a delay: a bill enacted in one quarter is prepared
the next, starts the quarter after, and is felt from the one after that.

Every queued action is checked by the engine's validator on entry, so you see
immediately if it would be rejected. After each quarter you get a report of
votes, rebellions, formations, collapses and scrutiny, followed by the state of
the country.

## Where things are

- `src/simulation/`: standalone engine, no UI, database or network dependencies. Import from `src/simulation/index.ts`.
- `src/presentation/`: plain-language text and view rows for the web interface.
- `src/app/`: the Next.js web interface. `src/server/`: its server-side access to the engine and saves.
- `tests/`: Vitest suites.
- `docs/ARCHITECTURE.md`: design, turn pipeline, parliamentary rules, equations and decisions.
