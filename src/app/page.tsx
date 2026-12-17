import Link from "next/link";
import { deleteGameAction, newGameAction } from "./actions";
import { listGames, playableParties } from "../server/games";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [games, parties] = [await listGames(), playableParties()];
  return (
    <main className="page">
      <header className="masthead">
        <div>
          <h1>Republic of Veridia</h1>
          <div className="meta">Lead a party in a federal parliamentary democracy. One turn is one quarter. You don&apos;t control the country.</div>
        </div>
      </header>

      <div className="grid">
        <section className="card">
          <h2>New game</h2>
          <form action={newGameAction} className="form-row">
            <label>
              Party
              <select name="party" defaultValue="sdp" required>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.shortName}) · {p.scope}, {p.federalSeats} federal seats
                  </option>
                ))}
              </select>
            </label>
            <label>
              Seed
              <input name="seed" defaultValue="veridia" maxLength={64} />
            </label>
            <button type="submit">Start</button>
          </form>
          <p className="muted small">
            The same seed and the same decisions always give the same history; a different seed gives a different world.
          </p>
        </section>

        <section className="card">
          <h2>Saved games</h2>
          {games.length === 0 ? (
            <p className="muted">No saved games yet.</p>
          ) : (
            <ul className="plain">
              {games.map((g) => (
                <li key={g.id} className="option-head">
                  <span>
                    <Link href={`/game/${g.id}`}>{g.partyName}</Link>
                    <span className="muted small"> · {g.date} · turn {g.turn} · seed “{g.seed}”</span>
                  </span>
                  <form action={deleteGameAction}>
                    <input type="hidden" name="id" value={g.id} />
                    <button type="submit" className="danger small">Delete</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
