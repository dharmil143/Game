import Link from "next/link";
import { notFound } from "next/navigation";
import { SaveError, type GameState } from "../../../simulation/index";
import { crisesView, date, goalsView, playerView } from "../../../presentation/index";
import { loadGame } from "../../../server/games";
import { catalogueView } from "../../../server/views";
import { ActionsPanel } from "./ActionsPanel";
import { Briefing } from "./screens/briefing";
import { Quarter } from "./screens/quarter";
import { Economy } from "./screens/economy";
import { Budget } from "./screens/budget";
import { States } from "./screens/states";
import { Legislatures } from "./screens/parliament";
import { Party } from "./screens/party";
import { Crises } from "./screens/crises";
import { World } from "./screens/world";
import { Legacy } from "./screens/legacy";

export const dynamic = "force-dynamic";

/** The screens, grouped as the rail shows them. */
const GROUPS = [
  ["This quarter", [["overview", "Briefing"], ["actions", "Act"], ["quarter", "Last quarter"]]],
  ["Government", [["economy", "Economy"], ["budget", "Budgets"], ["states", "States"], ["parliament", "Legislatures"]]],
  ["Politics", [["party", "Your party"], ["crises", "Crises and news"], ["world", "World"]]],
  ["Record", [["legacy", "Objectives and legacy"]]],
] as const;
type View = (typeof GROUPS)[number][1][number][0];
const VIEWS: readonly string[] = GROUPS.flatMap(([, items]) => items.map(([v]) => v));

type Search = { view?: string; category?: string; place?: string; country?: string };

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const search = await searchParams;
  const view: View = VIEWS.includes(search.view ?? "") ? (search.view as View) : "overview";

  let game: GameState | null;
  try {
    game = await loadGame(id);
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

  return (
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
                  {v === "crises" && crises.length > 0 && <span className={`count${escalating ? " alert" : ""}`} aria-label={`${crises.length} running`}>{crises.length}</span>}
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
            <span className="who">
              Quarter {quarter} of {goals.campaignYears * 4}{goals.campaignOver && " (campaign over)"}<br />
              You lead the <strong>{you.name}</strong>{federal && <>. Federal role: <strong>{federal.status}</strong></>}
            </span>
          </div>
          {view !== "actions" && <Link className="button brass" href={href("actions")}>Choose this quarter&apos;s moves</Link>}
        </header>

        {view === "overview" && <Briefing game={game} gameId={id} />}
        {view === "quarter" && <Quarter game={game} gameId={id} />}
        {view === "economy" && <Economy game={game} gameId={id} />}
        {view === "budget" && <Budget game={game} gameId={id} place={search.place} />}
        {view === "states" && <States game={game} gameId={id} place={search.place} />}
        {view === "parliament" && <Legislatures game={game} gameId={id} />}
        {view === "party" && <Party game={game} gameId={id} />}
        {view === "crises" && <Crises game={game} gameId={id} />}
        {view === "world" && <World game={game} gameId={id} country={search.country} />}
        {view === "legacy" && <Legacy game={game} gameId={id} />}
        {view === "actions" && (
          <ActionsPanel key={`${game.turn}:${search.category ?? ""}`} gameId={id} turn={game.turn} categories={catalogueView(game)} initialCategory={search.category ?? null} />
        )}
      </main>
    </div>
  );
}
