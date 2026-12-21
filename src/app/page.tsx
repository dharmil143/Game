import { playableParties } from "../browser/games";
import { NewGameForm, SavedGames } from "./SavedGames";
import { FOUNDING_AREAS, STRATEGY_LABELS, FOUNDING_STRATEGY_IDS, GOVERNING_GUIDE, GOVERNING_GUIDE_INTRO } from "../presentation/index";
import { getScenario } from "../simulation/index";
import { FoundingWizard } from "./FoundingWizard";

/** Built once, as static HTML; the parts that read this browser's saves are client components (SavedGames.tsx). */
export default function Home() {
  const parties = playableParties();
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
              <NewGameForm parties={parties} />
              <p className="note">
                The same seed and the same decisions always give the same history; a different seed gives a different world.
              </p>
            </section>

            <section className="continue">
              <h2>Saved games</h2>
              <SavedGames />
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
