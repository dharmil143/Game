import Link from "next/link";
import { deleteGameAction, newGameAction } from "./actions";
import { listGames, playableParties } from "../server/games";
import { FOUNDING_AREAS, STRATEGY_LABELS, FOUNDING_STRATEGY_IDS, GOVERNING_GUIDE, GOVERNING_GUIDE_INTRO } from "../presentation/index";
import { getScenario } from "../simulation/index";
import { FoundingWizard } from "./FoundingWizard";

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
          <h2>Lead an established party</h2>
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

      <section className="card founding-card guide-card">
        <h2>How to run a government</h2>
        <p className="muted small">{GOVERNING_GUIDE_INTRO}</p>
        <div className="guide-sections">
          {GOVERNING_GUIDE.map((s) => (
            <details key={s.title}>
              <summary>{s.title}</summary>
              <p className="small">{s.intro}</p>
              <div className="guide-columns small">
                <div>
                  <h3 className="guide-good">Helps</h3>
                  <ul>{s.good.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
                <div>
                  <h3 className="guide-bad">Hurts</h3>
                  <ul>{s.bad.map((t) => <li key={t}>{t}</li>)}</ul>
                </div>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="card founding-card">
        <h2>Or found your own party</h2>
        <p className="muted small">A new party starts with no seats, a few thousand members and a small budget. It has to earn recognition, build branches and win elections to matter.</p>
        <FoundingWizard
          states={getScenario("veridia").states.map((s) => ({ id: s.id, name: s.name }))}
          areas={FOUNDING_AREAS}
          strategies={FOUNDING_STRATEGY_IDS.map((id) => ({ id, ...STRATEGY_LABELS[id] }))}
        />
      </section>
    </main>
  );
}
