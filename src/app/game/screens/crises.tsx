import Link from "next/link";
import { crisesView, eventTimeline, money, newsFeed, type CrisisView } from "../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, Empty, FinTable, Panel, ScreenHead, Timeline, share } from "../ui";
import type { ScreenProps } from "./common";

/** A whole number with its sign; zero shows as 0, never −0. */
const signedWhole = (v: number) => { const r = Math.round(v); return r === 0 ? "0" : `${r > 0 ? "+" : "−"}${Math.abs(r)}`; };

const tone = (c: CrisisView) => (c.status === "resolved" ? "neutral" : c.severity >= 0.6 || c.status === "escalating" ? "bad" : c.status === "stabilizing" ? "good" : "warn");

function Crisis({ c, gameId }: { c: CrisisView; gameId: string }) {
  const sev = c.severity >= 0.6 ? "sev-high" : c.severity >= 0.3 ? "sev-mid" : "";
  return (
    <article className={`crisis ${sev}`}>
      <div className="panel-head">
        <h3 style={{ margin: 0, fontSize: "1.05rem" }}>{c.title}</h3>
        <span><Badge tone={tone(c)}>{c.statusLabel}</Badge> <Badge>{c.category}</Badge></span>
      </div>
      <p className="small">{c.description}</p>
      <div className="facts">
        <div><span>Where</span><strong>{c.where}</strong></div>
        <div><span>Responsible</span><strong>{c.responsible}</strong></div>
        <div><span>Severity</span><strong>{c.severityLabel}</strong> ({share(c.severity, 0)}, peak {share(c.peakSeverity, 0)})</div>
        <div><span>Running</span><strong>{c.quarters} {c.quarters === 1 ? "quarter" : "quarters"}</strong>, since {c.began}</div>
        <div><span>Public attention</span><strong>{Math.round(c.attention)}/100</strong>, {c.coverage.toLowerCase()} coverage</div>
        <div><span>People affected</span><strong>{(c.affectedPopulation / 1e6).toFixed(1)}M</strong></div>
        <div><span>Handling so far</span><strong>{signedWhole(c.handling)}</strong> ({c.sentiment})</div>
        <div><span>Neutralised by responses</span><strong>{share(c.mitigationNow, 0)} now</strong>{c.mitigationCommitted > c.mitigationNow && `, ${share(c.mitigationCommitted, 0)} once all take effect`}</div>
        {c.outputLost > 0 && <div><span>Output lost</span><strong>{money(c.outputLost)}</strong></div>}
        {c.responseCost > 0 && <div><span>Spent on responses</span><strong>{money(c.responseCost)}</strong></div>}
      </div>
      <p className="small"><strong>What it hits:</strong> {c.hits.join(", ") || "public mood"}.{c.judgedOn && <> It counts toward the government’s record on {c.judgedOn.toLowerCase()}.</>}</p>
      <p className="small"><strong>Politics:</strong> {c.implications}</p>
      <p className="small"><strong>How it ends:</strong> {c.outcome ?? c.resolution}{c.ended && ` (${c.ended})`}</p>
      {c.concerns && <p className="small"><Badge tone="warn">Concern</Badge> {c.concerns}</p>}
      {c.trace.length >= 2 && (
        <LineChart title="Severity and attention, each quarter (0–100)" height={140} unit="index" digits={0}
          series={[{ label: "Severity", points: c.trace.map((t) => ({ date: t.date, value: t.severity * 100 })), slot: 8 }, { label: "Attention", points: c.trace.map((t) => ({ date: t.date, value: t.attention })), slot: 1 }]} />
      )}
      <div className="cols" style={{ marginTop: "0.6rem" }}>
        <div>
          <h3>Responses</h3>
          {c.responses.length === 0 ? <p className="muted small">No government has responded yet.{c.status !== "resolved" && <> <Link href={`/game/?id=${gameId}&view=actions&category=crisis`}>Respond</Link> if you are in government there.</>}</p> : (
            <FinTable head={["Response", "Result"]} rows={c.responses.map((r) => ({ label: <>{r.title}<p className="note">{r.party}, {r.place}, {r.date}</p></>, cells: [r.result] }))} />
          )}
        </div>
        <div>
          <h3>Opposition pressure</h3>
          {c.opposition.length === 0 ? <p className="muted small">No party has pressed the government on it.</p> : (
            <FinTable head={["Move", "Impact"]} rows={c.opposition.map((o) => ({ label: <>{o.party}: {o.move}<p className="note">{o.date}</p></>, cells: [o.impact.toFixed(1)] }))} />
          )}
        </div>
      </div>
    </article>
  );
}

/** Crises under way, the news, and the long record of what has happened. */
export function Crises({ game, gameId }: ScreenProps) {
  const { running, resolved } = crisesView(game);
  const news = newsFeed(game, 4);
  return (
    <div className="stack">
      <ScreenHead title="Crises and news">
        Crises grow out of conditions: a slump, an underfunded service, a dry year. The government responsible is judged on its response, and the opposition can press it.
      </ScreenHead>

      <Panel title="Crises under way" aside={<Link href={`/game/?id=${gameId}&view=actions&category=crisis`}>Crisis moves</Link>}>
        {running.length === 0 ? <Empty title="No crises right now">When one starts it appears here, with who is responsible and what it is doing to the country.</Empty> : running.map((c) => <Crisis key={c.id} c={c} gameId={gameId} />)}
      </Panel>

      <div className="cols">
        <Panel title="The news" lede="Headlines from the last four quarters, written from what happened.">
          {news.every((q) => q.stories.length === 0) ? <p className="muted small">No news yet: the first quarter has not been played.</p> : news.map((q) => (
            <div key={q.date}>
              <h3>{q.date}</h3>
              <ul className="plain">
                {q.stories.map((s, i) => (
                  <li key={i}>
                    <strong>{s.headline}</strong>{s.where && <span className="muted small"> · {s.where}</span>}{s.international && <> <Badge>Abroad</Badge></>}
                    <p className="note">{s.summary}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Panel>
        <Panel title="The record" lede="Elections, governments, laws, crises and credit ratings, newest first.">
          <Timeline items={eventTimeline(game, 50)} />
        </Panel>
      </div>

      {resolved.length > 0 && (
        <Panel title="Resolved crises" lede="How past crises ended and who handled them.">
          <FinTable
            head={["Crisis", "Where", "Peak severity", "Handling", "Ended"]}
            rows={resolved.map((c) => ({ label: <>{c.title}<p className="note">{c.outcome ?? c.resolution}</p></>, cells: [c.where, share(c.peakSeverity, 0), signedWhole(c.handling), c.ended ?? "—"] }))}
          />
        </Panel>
      )}
    </div>
  );
}
