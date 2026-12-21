import Link from "next/link";
import { deleteGameAction, newGameAction } from "./actions";
import { listGames, maxGames, orphanedSaves, playableParties, sessionDays } from "../server/games";
import { currentSession } from "../server/session";
import { FOUNDING_AREAS, STRATEGY_LABELS, FOUNDING_STRATEGY_IDS, GOVERNING_GUIDE, GOVERNING_GUIDE_INTRO } from "../presentation/index";
import { getScenario } from "../simulation/index";
import { FoundingWizard } from "./FoundingWizard";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<{ full?: string }> }) {
  const session = await currentSession();
  const [games, parties] = [session ? await listGames(session) : [], playableParties()];
  const max = maxGames();
  const full = games.length >= max;
  const { full: refused } = await searchParams;
  const turnedAway = refused === "1" && full;
  const serverFull = refused === "server";
  const orphans = await orphanedSaves();
  return (
    <main className="page">
      <header className="title-hero grained">
        <div className="container title-grid">
          <div className="title-copy">
            <h1>Republic of Veridia</h1>
            <p>Lead a party in a federal parliamentary democracy. One turn is one quarter. You don&apos;t control the country.</p>
          </div>

          <div className="title-actions">
            <section className="new-game">
              <h2>Lead an established party</h2>
              <form action={newGameAction} className="form-row">
                <label>
                  Party
                  <select name="party" defaultValue="sdp" required>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.shortName}), {p.scope}, {p.federalSeats} federal seats
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Seed
                  <input name="seed" defaultValue="veridia" maxLength={64} />
                </label>
                <button type="submit" className="brass" disabled={full}>Start</button>
              </form>
              <p className="note">
                The same seed and the same decisions always give the same history; a different seed gives a different world.
              </p>
            </section>

            <section className="continue">
              <h2>Saved games</h2>
              {!session && <p className="error">Your browser is not keeping this site&apos;s cookie, so games cannot be kept. Allow cookies for this site and reload.</p>}
              {turnedAway && <p className="error">You already have {max} saved {max === 1 ? "game" : "games"}, the most one browser can keep. Delete one to start another.</p>}
              {serverFull && <p className="error">The server is keeping as many games as it can right now. Try again later.</p>}
              <p className="note">
                Kept on this server for this browser only ({games.length} of {max}). Clearing this site&apos;s cookies loses them, and games
                not saved for {sessionDays()} days are removed.
              </p>
              {orphans > 0 && (
                <p className="note">
                  {orphans} {orphans === 1 ? "game" : "games"} saved before games were kept per browser {orphans === 1 ? "is" : "are"} still
                  on this server but not listed here. The README explains how to bring one back.
                </p>
              )}
              {games.length === 0 ? (
                <p className="muted">No saved games yet.</p>
              ) : (
                <ul className="saves">
                  {games.map((g) => (
                    <li key={g.id}>
                      <div>
                        {g.damaged ? (
                          <>
                            <span className="save-name">{g.partyName}</span>
                            <p className="muted small">This save cannot be read. It still counts toward the {max}; delete it to free the space.</p>
                          </>
                        ) : (
                          <>
                            <Link className="save-name" href={`/game/${g.id}`}>{g.partyName}</Link>
                            <dl className="save-facts">
                              <div><dt>Date</dt><dd>{g.date}</dd></div>
                              <div><dt>Turn</dt><dd>{g.turn}</dd></div>
                              <div><dt>Seed</dt><dd>“{g.seed}”</dd></div>
                            </dl>
                          </>
                        )}
                      </div>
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
        </div>
      </header>

      <div className="container title-body">
        <section className="title-section founding-card">
          <header>
            <h2>Or found your own party</h2>
            <p>A new party starts with no seats, a few thousand members and a small budget. It has to earn recognition, build branches and win elections to matter.</p>
          </header>
          <FoundingWizard
            states={getScenario("veridia").states.map((s) => ({ id: s.id, name: s.name }))}
            areas={FOUNDING_AREAS}
            strategies={FOUNDING_STRATEGY_IDS.map((id) => ({ id, ...STRATEGY_LABELS[id] }))}
          />
        </section>

        <section className="title-section guide-card">
          <header>
            <h2>How to run a government</h2>
            <p>{GOVERNING_GUIDE_INTRO}</p>
          </header>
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
      </div>
    </main>
  );
}
