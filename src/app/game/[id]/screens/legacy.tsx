import { goalsView, partyChanges, recordView } from "../../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, BarList, FinTable, Ledger, Panel, ScreenHead, Timeline, share } from "../ui";
import { supportSeries, type ScreenProps } from "./common";

/** What you play for, how the score is worked out, how every party compares, and your record so far. */
export function Legacy({ game }: ScreenProps) {
  const g = goalsView(game);
  const r = recordView(game);
  const fromObjectives = g.objectives.filter((o) => o.achieved).reduce((s, o) => s + o.points, 0);
  const available = g.objectives.reduce((s, o) => s + o.points, 0);
  const next = g.ratings.slice().reverse().find((x) => x.from > g.score);
  const mine = supportSeries(game).filter((s) => s.yours);
  const changes = partyChanges(game);

  return (
    <div className="stack">
      <ScreenHead title="Objectives and legacy">{g.tier}</ScreenHead>

      <div className="cols">
        <Panel title="Your score" yours lede={g.campaignOver ? "The campaign is over: this is the final record." : `${g.quartersLeft} quarters of the ${g.campaignYears}-year campaign remain.`}>
          <p style={{ fontFamily: "var(--font-display)", fontSize: "2.4rem", fontWeight: 600, margin: "0.2rem 0", lineHeight: 1 }}>
            {g.score} <span style={{ fontSize: "1rem", fontWeight: 400 }} className="muted">of 100</span>
          </p>
          <p><Badge tone="brass">{g.rating}</Badge>{next && <span className="small muted"> {next.from - g.score} points to {next.name}</span>}</p>
          <Ledger rows={[
            { label: "Objectives achieved", value: `${fromObjectives} of ${available}` },
            { label: "Legacy", value: `${g.legacy.points.toFixed(1)} of ${g.legacy.max}`, note: `${g.legacy.priorities.filter((p) => p.delivered).length} of ${g.legacy.priorities.length} manifesto priorities delivered.` },
            { label: "Total (rounded)", value: g.score },
          ]} />
          <h3>Ratings</h3>
          <BarList max={100} rows={g.ratings.map((x) => ({ label: x.name, value: Math.max(x.from, 3), text: `from ${x.from}`, tone: x.name === g.rating ? ("yours" as const) : undefined }))} />
        </Panel>
        <Panel title="How the score works" lede="The engine's own rules.">
          <ul className="bullets small">{g.rules.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </Panel>
      </div>

      <div className="cols">
        <Panel title="Objectives" lede="Each counts once, from the quarter it is first achieved.">
          <FinTable
            head={["Objective", "Points", "Status"]}
            rows={g.objectives.map((o) => ({
              label: <>{o.title}<p className="note">{o.description}</p></>,
              cells: [o.points, o.achieved ? <Badge key="a" tone="good">Achieved {o.achieved}</Badge> : o.progress ? <Badge key="p" tone="warn">{o.progress}</Badge> : <Badge key="n">Not yet</Badge>],
            }))}
          />
        </Panel>
        <Panel title="Legacy: your manifesto in law" lede="A priority counts when an act on it is in force that you sponsored, or that passed while you sat in that government.">
          <ul className="plain">
            {g.legacy.priorities.map((p) => <li key={p.area}><Badge tone={p.delivered ? "good" : "neutral"}>{p.delivered ? "Delivered" : "Not yet"}</Badge> {p.area}</li>)}
          </ul>
        </Panel>
      </div>

      <Panel title="Scoreboard" lede="Every party is scored by the same rules.">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Party</th><th className="num">Score</th><th>Rating</th><th className="num">Objectives</th><th className="num">Priorities delivered</th></tr></thead>
            <tbody>
              {g.scoreboard.map((s) => (
                <tr key={s.partyId} className={s.isPlayer ? "player" : undefined}>
                  <td>{s.name}</td><td className="num">{s.score}</td><td>{s.rating}</td><td className="num">{s.objectives}</td><td className="num">{s.priorities}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <h2>Your record</h2>
      <div className="cols">
        <Panel title="Growth" lede="National vote and federal seats since the start.">
          <Ledger rows={[
            { label: "National vote", value: `${r.growth.supportOpening.toFixed(1)}% → ${r.growth.supportNow.toFixed(1)}%`, note: r.growth.peakDate ? `Peak ${r.growth.peakSupport.toFixed(1)}% in ${r.growth.peakDate}.` : undefined },
            { label: "Federal seats", value: `${r.growth.seatsOpening} → ${r.growth.seatsNow}` },
          ]} />
          {mine.length > 0 && <div style={{ marginTop: "0.6rem" }}><LineChart title="Your national vote" series={mine} unit="%" height={150} /></div>}
        </Panel>
        <Panel title="The country on your watch" lede="At the start of the game and now. Your party is one actor among many.">
          <FinTable head={["", "At the start", "Now"]} rows={r.outcomes.map((o) => ({ label: o.label, cells: [o.opening, o.now] }))} />
        </Panel>
      </div>

      <Panel title="Time in each role" lede="Quarters since the start of play.">
        <FinTable head={["Legislature", "Leading", "Coalition partner", "Confidence & supply", "Outside government"]} rows={r.time.map((t) => ({ label: t.place, cells: [t.lead, t.partner, t.support, t.outside] }))} />
      </Panel>

      <div className="cols">
        <Panel title="Governments you were part of">
          {r.governments.length === 0 ? <p className="muted small">Not yet.</p> : (
            <FinTable head={["Where", "Role", "Parties", "From", "To"]} rows={r.governments.map((x) => ({ label: x.place, note: x.ended ?? undefined, cells: [x.role, x.parties, x.from, x.to] }))} />
          )}
        </Panel>
        <Panel title="Elections">
          <FinTable head={["When", "Where", "Vote", "Seats"]} rows={r.elections.map((e) => ({ label: e.date, cells: [e.place, share(e.votes), <>{e.seats}/{e.totalSeats}{e.largest && <> <Badge tone="brass">Largest</Badge></>}</>] }))} />
        </Panel>
      </div>

      <Panel title="How the parties have changed" lede="Splits, breakaways and mergers since the start. They are rare: most campaigns end with the parties they began with.">
        <Timeline
          items={changes.map((c) => ({ date: c.date, text: <>{c.yours && <Badge tone="brass">Your party</Badge>} {c.text}.</> }))}
          empty={<p className="muted small">The same parties as at the start: no splits or mergers yet.</p>}
        />
      </Panel>

      <Panel title="Laws you sponsored" lede="Acts your party put through, newest first.">
        {r.laws.length === 0 ? <p className="muted small">None yet. Introduce a bill under Act, then win the vote next quarter.</p> : (
          <FinTable head={["Act", "Where", "Passed"]} rows={r.laws.map((l) => ({ label: <>{l.title}{l.repeal && <> <Badge>Repeal</Badge></>}</>, cells: [l.place, l.date] }))} />
        )}
      </Panel>
    </div>
  );
}
