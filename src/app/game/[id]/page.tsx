import Link from "next/link";
import { notFound } from "next/navigation";
import { SaveError, jurisdictionIds, legislatureOf, type GameState } from "../../../simulation/index";
import {
  date,
  indicatorRows,
  legislatureView,
  partyRows,
  pct,
  playerView,
  short,
  stateRows,
  turnSummary,
  type LegislatureView,
} from "../../../presentation/index";
import { loadGame } from "../../../server/games";
import { catalogueView } from "../../../server/views";
import { ActionsPanel } from "./ActionsPanel";

export const dynamic = "force-dynamic";

const VIEWS = [
  ["overview", "Overview"],
  ["quarter", "Last quarter"],
  ["actions", "Act"],
  ["parliament", "Legislatures"],
  ["states", "States"],
] as const;
type View = (typeof VIEWS)[number][0];

export default async function GamePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const { id } = await params;
  const { view: requested } = await searchParams;
  const view: View = VIEWS.some(([v]) => v === requested) ? (requested as View) : "overview";

  let game: GameState | null;
  try {
    game = await loadGame(id);
  } catch (e) {
    return (
      <main className="page">
        <h1>This save cannot be loaded</h1>
        <p className="error">{e instanceof SaveError ? e.message : String(e)}</p>
        <Link href="/">Back to the start</Link>
      </main>
    );
  }
  if (!game) notFound();
  const me = game.parties[game.playerPartyId]!;

  return (
    <main className="page">
      <header className="masthead">
        <div>
          <h1>Republic of Veridia</h1>
          <div className="meta">
            {date(game, game.turn)} · {game.turn === 0 ? "opening" : `turn ${game.turn}`} · you lead the <strong>{me.name}</strong> ({me.shortName})
          </div>
        </div>
        <Link href="/" className="small">All games</Link>
      </header>

      <nav className="tabs">
        {VIEWS.map(([v, label]) => (
          <Link key={v} href={`/game/${id}?view=${v}`} aria-current={v === view ? "page" : undefined}>{label}</Link>
        ))}
      </nav>

      {view === "overview" && <Overview game={game} />}
      {view === "quarter" && <Quarter game={game} />}
      {view === "parliament" && <Legislatures game={game} />}
      {view === "states" && <States game={game} />}
      {view === "actions" && <ActionsPanel key={game.turn} gameId={id} turn={game.turn} categories={catalogueView(game)} />}
    </main>
  );
}

function Overview({ game }: { game: GameState }) {
  const you = playerView(game);
  return (
    <>
      <div className="grid">
        <section className="card">
          <h2>Your party</h2>
          <p>
            Leader <strong>{you.leader}</strong> · Deputy {you.deputy}<br />
            Cash {you.cash} · {you.members} members · Credibility {you.credibility}/100 · Discipline {you.discipline}%
          </p>
          <table>
            <thead><tr><th>Where</th><th>Status</th><th className="num">Seats</th><th className="num">Poll</th></tr></thead>
            <tbody>
              {you.position.map((r) => (
                <tr key={r.jurisdictionId}><td>{r.place}</td><td>{r.status}</td><td className="num">{r.seats}</td><td className="num">{r.poll ?? "—"}</td></tr>
              ))}
            </tbody>
          </table>
          <h3>Factions</h3>
          <ul className="plain small">
            {you.factions.map((f) => <li key={f.name}>{f.name}: {f.strength}% of the party, mood {f.mood}</li>)}
          </ul>
          <p className="small muted">Manifesto priorities: {you.priorities.join(", ")}</p>
        </section>

        <section className="card">
          <h2>The country</h2>
          <table>
            <tbody>
              {indicatorRows(game).map((r) => (
                <tr key={r.label}>
                  <td>{r.label}</td>
                  <td className="num">{r.before !== null && r.before !== r.value && <span className="was">{r.before} →</span>}{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="card" style={{ marginTop: "1rem" }}>
        <h2>Parties</h2>
        <table>
          <thead>
            <tr>
              <th>Party</th><th className="num">Poll (range)</th><th className="num">Federal seats</th><th>Federal status</th>
              <th className="num">States led</th><th className="num">Credibility</th><th className="num">Cash</th><th>Style</th>
            </tr>
          </thead>
          <tbody>
            {partyRows(game).map((p) => (
              <tr key={p.id} className={p.isPlayer ? "player" : undefined}>
                <td>{p.shortName} <span className="muted">{p.name}</span></td>
                <td className="num">{p.poll ? `${pct(p.poll.average)} (${p.poll.low.toFixed(0)}–${p.poll.high.toFixed(0)})` : "—"}</td>
                <td className="num">{p.federalSeats}</td>
                <td>{p.federalStatusLabel}</td>
                <td className="num">{p.statesLed}</td>
                <td className="num">{p.credibility}</td>
                <td className="num">{p.cash}</td>
                <td className="small">{p.style}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div style={{ marginTop: "1rem" }}><Legislature v={legislatureView(game, "federal")} /></div>
    </>
  );
}

function Quarter({ game }: { game: GameState }) {
  const s = turnSummary(game);
  if (!s || game.turn === 0) return <section className="card"><p className="muted">Nothing has happened yet. Queue your moves under “Act”, then end the quarter.</p></section>;
  const events = (title: string, list: Array<{ text: string }>) =>
    list.length > 0 && (
      <section className="card">
        <h2>{title}</h2>
        <ul className="plain">{list.map((e, i) => <li key={i}>{e.text}</li>)}</ul>
      </section>
    );
  return (
    <>
      <div className="grid">
        <section className="card">
          <h2>Your actions · {s.date}</h2>
          {s.own.length === 0 ? <p className="muted">You took no actions.</p> : (
            <ul className="plain">
              {s.own.map((a, i) => (
                <li key={i}>
                  <span className={`pill ${a.applied ? "good" : "bad"}`}>{a.applied ? "done" : "rejected"}</span>{" "}
                  {a.text}{a.standing && <span className="muted small"> (standing order)</span>}
                  {a.reason && <div className="small error">{a.reason}</div>}
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <h2>Other parties</h2>
          {s.others.length === 0 ? <p className="muted">No other party acted.</p> : s.others.map((o) => (
            <div key={o.partyId}>
              <h3>{short(game, o.partyId)}</h3>
              <ul className="plain small">{o.actions.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          ))}
        </section>
      </div>
      <div className="grid" style={{ marginTop: "1rem" }}>
        {events("At home", s.home)}
        {events("In the states", s.states)}
        {events("Abroad", s.abroad)}
      </div>
    </>
  );
}

function Legislature({ v }: { v: LegislatureView }) {
  return (
    <section className="card">
      <h2>{v.title} <span className="muted small">{v.totalSeats} seats, majority {v.majority}</span></h2>
      <table>
        <thead><tr><th>Party</th><th className="num">Seats</th><th style={{ width: "35%" }}></th><th>Role</th></tr></thead>
        <tbody>
          {v.seats.map((r) => (
            <tr key={r.partyId} className={r.isPlayer ? "player" : undefined}>
              <td>{r.name}</td>
              <td className="num">{r.seats}</td>
              <td><div className="bar" style={{ width: `${(r.seats / v.totalSeats) * 100}%` }} /></td>
              <td>{r.role}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small">
        Government: {v.government}<br />
        {v.headTitle}: {v.head}{v.priority && ` · priority: ${v.priority}`}<br />
        Leader of the Opposition: {v.leaderOfOpposition}<br />
        {v.formation && <>Coalition talks: round {v.formation.round}, since {v.formation.since}<br /></>}
        Next election: {v.nextElection}
      </p>
    </section>
  );
}

function Legislatures({ game }: { game: GameState }) {
  const seated = jurisdictionIds(game).filter((j) => (legislatureOf(game, j).seats[game.playerPartyId] ?? 0) > 0);
  const others = jurisdictionIds(game).filter((j) => !seated.includes(j));
  return (
    <>
      <div className="grid">{seated.map((j) => <Legislature key={j} v={legislatureView(game, j)} />)}</div>
      {others.length > 0 && (
        <>
          <h3>Where you hold no seats</h3>
          <div className="grid">{others.map((j) => <Legislature key={j} v={legislatureView(game, j)} />)}</div>
        </>
      )}
    </>
  );
}

function States({ game }: { game: GameState }) {
  return (
    <section className="card">
      <h2>States</h2>
      <table>
        <thead>
          <tr>
            <th>State</th><th className="num">Pop.</th><th className="num">GDP</th><th className="num">Unemp.</th><th className="num">Growth</th>
            <th className="num">Debt/GDP</th><th>Government</th><th>Chief Minister</th><th className="num">Approval</th><th>Election</th>
          </tr>
        </thead>
        <tbody>
          {stateRows(game).map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td><td className="num">{s.population}</td><td className="num">{s.gdp}</td><td className="num">{s.unemployment}</td>
              <td className="num">{s.growth}</td><td className="num">{s.debtToGdp}</td><td>{s.government}</td><td>{s.chiefMinister}</td>
              <td className="num">{s.approval}</td><td>{s.nextElection}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
