import Link from "next/link";
import { notFound } from "next/navigation";
import { SaveError, type GameState } from "../../../simulation/index";
import { coalitionPlaces, coalitionView, crisesView, date, formationView, goalsView, orderPaper, playerView } from "../../../presentation/index";
import { loadGame } from "../../../server/games";
import { currentSession } from "../../../server/session";
import { movesView } from "../../../server/views";
import { ActionsPanel } from "./ActionsPanel";
import { QueueBadge, QueueProvider } from "./QueueContext";
import { Briefing } from "./screens/briefing";
import { Quarter } from "./screens/quarter";
import { Economy } from "./screens/economy";
import { Budget } from "./screens/budget";
import { States } from "./screens/states";
import { Parliament } from "./screens/parliament";
import { Bills } from "./screens/bills";
import { Coalition } from "./screens/coalition";
import { Government } from "./screens/government";
import { Opposition } from "./screens/opposition";
import { Party } from "./screens/party";
import { Organisation } from "./screens/organisation";
import { Elections } from "./screens/elections";
import { Crises } from "./screens/crises";
import { World } from "./screens/world";
import { Legacy } from "./screens/legacy";
import { MapScreen } from "./screens/map";

export const dynamic = "force-dynamic";

/** The screens, grouped as the rail shows them. */
const GROUPS = [
  ["This quarter", [["overview", "Briefing"], ["actions", "Act"], ["quarter", "Last quarter"]]],
  ["Parliament", [["parliament", "Chamber and order paper"], ["bills", "Bills"], ["coalition", "Coalition"], ["government", "Government"], ["opposition", "Opposition"]]],
  ["Country", [["map", "Map"], ["economy", "Economy"], ["budget", "Budgets"], ["states", "States"]]],
  ["Your party", [["party", "Leadership and factions"], ["organisation", "Organisation"], ["elections", "Elections"]]],
  ["Politics", [["crises", "Crises and news"], ["world", "World"]]],
  ["Record", [["legacy", "Objectives and legacy"]]],
] as const;
type View = (typeof GROUPS)[number][1][number][0];
const VIEWS: readonly string[] = GROUPS.flatMap(([, items]) => items.map(([v]) => v));

type Search = { view?: string; layer?: string; category?: string; place?: string; country?: string; bill?: string; filter?: string };

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const search = await searchParams;
  const view: View = VIEWS.includes(search.view ?? "") ? (search.view as View) : "overview";

  let game: GameState | null;
  try {
    const session = await currentSession();
    game = session ? await loadGame(session, id) : null;
  } catch (e) {
    return (
      <main className="page">
        <header className="masthead"><h1>This save cannot be loaded</h1></header>
        <p className="error">{e instanceof SaveError ? e.message : String(e)}</p>
        <Link href="/">Back to your saved games</Link>
      </main>
    );
  }
  if (!game) notFound();

  const you = playerView(game);
  const goals = goalsView(game);
  const crises = crisesView(game).running;
  const escalating = crises.some((c) => c.status === "escalating" || c.severity >= 0.6);
  const federal = you.position.find((p) => p.jurisdictionId === "federal");
  const quarter = game.turn + 1;
  const href = (v: string, extra = "") => `/game/${id}?view=${v}${extra}`;
  const { categories, suggestions } = movesView(game);
  const options = categories.flatMap((c) => c.options);
  // Rail counts: votes the player can whip on next quarter, and talks waiting on the player.
  const votes = orderPaper(game).filter((i) => i.playerVotes && i.expected).length;
  const awaiting = coalitionPlaces(game).reduce((n, j) => n + (formationView(game, j)?.offers.filter((o) => o.awaitingYou).length ?? 0)
    + (coalitionView(game, j)?.demands.filter((d) => d.awaitingYou).length ?? 0), 0);
  const talks = coalitionPlaces(game).some((j) => !!formationView(game, j));
  const counts: Record<string, { n: number; label: string; alert: boolean } | undefined> = {
    crises: crises.length ? { n: crises.length, label: `${crises.length} running`, alert: escalating } : undefined,
    parliament: votes ? { n: votes, label: `${votes} votes next quarter`, alert: false } : undefined,
    organisation: game.mergerOffers.some((m) => m.toId === game.playerPartyId && m.agreedTurn === null) ? { n: game.mergerOffers.filter((m) => m.toId === game.playerPartyId && m.agreedTurn === null).length, label: "merger offer awaiting your answer", alert: true } : undefined,
    coalition: awaiting ? { n: awaiting, label: `${awaiting} offers or demands awaiting your answer`, alert: true } : talks ? { n: 1, label: "talks open", alert: false } : undefined,
  };

  return (
    <QueueProvider key={`${id}:${game.turn}`} gameId={id} turn={game.turn}>
    <div className="frame">
      <aside className="rail">
        <Link href={href("overview")} className="crest">
          Republic of Veridia
          <small>{you.name}</small>
        </Link>
        <nav aria-label="Screens">
          {GROUPS.map(([name, items]) => (
            <div className="group" key={name}>
              <div className="group-name">{name}</div>
              {items.map(([v, label]) => (
                <Link key={v} href={href(v)} aria-current={v === view ? "page" : undefined}>
                  <span>{label}</span>
                  {counts[v] && <span className={`count${counts[v]!.alert ? " alert" : ""}`} aria-label={counts[v]!.label}>{v === "coalition" && !awaiting ? "•" : counts[v]!.n}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <Link href="/" className="exit">All saved games</Link>
      </aside>

      <main className="main">
        <header className="dispatch">
          <div className="when">
            <span className="date">{date(game, game.turn)}</span>
            <span className="turn">
              <span className="who">Quarter {quarter} of {goals.campaignYears * 4}{goals.campaignOver && " (campaign over)"}</span>
              <span className="progress" aria-hidden><span style={{ width: `${Math.min(100, (quarter / (goals.campaignYears * 4)) * 100)}%` }} /></span>
              <span className="who">You lead the <strong>{you.name}</strong></span>
            </span>
          </div>
          <dl className="hud-stats" aria-label="Your party">
            {federal && <div><dt>Federal role</dt><dd>{federal.status.charAt(0).toUpperCase() + federal.status.slice(1)}</dd></div>}
            <div><dt>Cash</dt><dd>{you.cash}</dd></div>
            <div><dt>Members</dt><dd>{you.members}</dd></div>
            <div><dt>Credibility</dt><dd>{you.credibility}<small>/100</small></dd></div>
            <div><dt>Discipline</dt><dd>{you.discipline}%</dd></div>
          </dl>
          {view !== "actions" && <QueueBadge href={href("actions")} />}
        </header>

        {view === "overview" && <Briefing game={game} gameId={id} options={options} suggestions={suggestions} />}
        {view === "quarter" && <Quarter game={game} gameId={id} />}
        {view === "map" && <MapScreen game={game} gameId={id} layer={search.layer} place={search.place} />}
        {view === "economy" && <Economy game={game} gameId={id} />}
        {view === "budget" && <Budget game={game} gameId={id} options={options} place={search.place} />}
        {view === "states" && <States game={game} gameId={id} place={search.place} />}
        {view === "parliament" && <Parliament game={game} gameId={id} options={options} place={search.place} />}
        {view === "bills" && <Bills game={game} gameId={id} options={options} place={search.place} filter={search.filter} bill={search.bill} />}
        {view === "coalition" && <Coalition game={game} gameId={id} options={options} place={search.place} />}
        {view === "government" && <Government game={game} gameId={id} place={search.place} />}
        {view === "opposition" && <Opposition game={game} gameId={id} options={options} place={search.place} />}
        {view === "party" && <Party game={game} gameId={id} />}
        {view === "organisation" && <Organisation game={game} gameId={id} options={options} />}
        {view === "elections" && <Elections game={game} gameId={id} options={options} />}
        {view === "crises" && <Crises game={game} gameId={id} />}
        {view === "world" && <World game={game} gameId={id} country={search.country} />}
        {view === "legacy" && <Legacy game={game} gameId={id} />}
        {view === "actions" && (
          <ActionsPanel key={`${game.turn}:${search.category ?? ""}`} gameId={id} categories={categories} suggestions={suggestions} initialCategory={search.category ?? null} />
        )}
      </main>
    </div>
    </QueueProvider>
  );
}
