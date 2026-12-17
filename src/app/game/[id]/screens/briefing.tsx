import type { ReactNode } from "react";
import Link from "next/link";
import { jurisdictionIds } from "../../../../simulation/index";
import { crisesView, goalsView, indicatorRows, legislatureView, partyRows, partyView, pct, playerView, worldView, place } from "../../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, Empty, Ledger, Panel } from "../ui";
import { supportSeries, type ScreenProps } from "./common";

/** The start of every quarter: where you stand, what needs attention, and the state of the country. */
export function Briefing({ game, gameId }: ScreenProps) {
  const href = (v: string, extra = "") => `/game/${gameId}?view=${v}${extra}`;
  const you = playerView(game);
  const party = partyView(game);
  const goals = goalsView(game);
  const crises = crisesView(game).running;
  const pending = worldView(game).agreements.live.filter((a) => a.pending);
  const talks = jurisdictionIds(game).filter((j) => legislatureView(game, j).formation);
  const selection = party.candidates.filter((c) => !c.chosen && c.opensIn === null && c.options.length > 0);

  const attention: Array<{ text: ReactNode; tone: "bad" | "warn" | "neutral" }> = [
    ...talks.map((j) => ({ tone: "warn" as const, text: <>Coalition talks are open in {place(game, j)}. <Link href={href("actions", "&category=formation")}>Make or answer an offer</Link>.</> })),
    ...crises.map((c) => ({
      tone: c.severity >= 0.6 || c.status === "escalating" ? ("bad" as const) : ("warn" as const),
      text: <><strong>{c.title}</strong> ({c.where}, {c.severityLabel.toLowerCase()}, {c.statusLabel.toLowerCase()}). {c.responsible} is responsible. <Link href={href("crises")}>See the crisis</Link>.</>,
    })),
    ...pending.map((a) => ({ tone: "warn" as const, text: <>{a.label}: {a.status.toLowerCase()}. <Link href={href("world")}>Review it</Link>.</> })),
    ...selection.map((c) => ({ tone: "neutral" as const, text: <>Candidate selection is open for {c.place} ({c.quartersToElection === 1 ? "1 quarter" : `${c.quartersToElection} quarters`} to the election). <Link href={href("party")}>Choose how to select</Link>.</> })),
    ...party.troubles.map((t) => ({ tone: "warn" as const, text: <>{t} <Link href={href("party")}>Party details</Link>.</> })),
  ];

  return (
    <div className="stack">
      <div className="cols">
        <Panel title="Where you stand" yours lede={`Leader ${you.leader}, deputy ${you.deputy}. Your party is one of several: you govern only where you win.`}>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Legislature</th><th>Your role</th><th className="num">Seats</th><th className="num">Poll</th></tr></thead>
              <tbody>
                {you.position.map((r) => (
                  <tr key={r.jurisdictionId}>
                    <td>{r.place}</td>
                    <td>{r.status === "leads the government" ? <Badge tone="brass">Leads the government</Badge> : r.status.charAt(0).toUpperCase() + r.status.slice(1)}</td>
                    <td className="num">{r.seats}</td>
                    <td className="num">{r.poll ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="note">Cash {you.cash} · {you.members} members · credibility {you.credibility}/100 · discipline {you.discipline}%</p>
        </Panel>

        <Panel title="Needs your attention" lede="Decisions that are open now and events that will judge you.">
          {attention.length === 0 ? (
            <Empty title="Nothing urgent this quarter">No talks, crises or offers are waiting on you. A quiet quarter is a chance to introduce a bill or build up the party.</Empty>
          ) : (
            <ul className="plain">
              {attention.map((a, i) => (
                <li key={i}><Badge tone={a.tone === "neutral" ? "neutral" : a.tone}>{a.tone === "bad" ? "Urgent" : a.tone === "warn" ? "Open" : "Due"}</Badge> {a.text}</li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="cols">
        <Panel title="The country" aside={<Link href={href("economy")}>Full economy</Link>} lede="National figures this quarter, with last quarter's in grey.">
          <Ledger rows={indicatorRows(game).map((r) => ({ label: r.label, value: <>{r.before !== null && r.before !== r.value && <span className="was">{r.before} →</span>}{r.value}</> }))} />
        </Panel>
        <Panel title="National vote intention" aside={<Link href={href("parliament")}>Legislatures</Link>}>
          <LineChart title="Share of the national vote, by quarter" series={supportSeries(game)} unit="%" />
        </Panel>
      </div>

      <Panel title="Your campaign" aside={<Link href={href("legacy")}>Objectives and legacy</Link>} lede={goals.tier}>
        <p>
          Score <strong>{goals.score}</strong> of 100, rated <strong>{goals.rating}</strong>. {goals.objectives.filter((o) => o.achieved).length} of {goals.objectives.length} objectives achieved,
          legacy {goals.legacy.points.toFixed(1)} of {goals.legacy.max}. {goals.campaignOver ? "The campaign is over: the record is written." : `${goals.quartersLeft} quarters remain.`}
        </p>
      </Panel>

      <Panel title="Parties" lede="Polls are a range: the true figure is likely inside it.">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Party</th><th className="num">Poll (range)</th><th className="num">Federal seats</th><th>Federal role</th><th className="num">States led</th><th className="num">Credibility</th><th className="num">Cash</th><th>Style</th></tr>
            </thead>
            <tbody>
              {partyRows(game).map((p) => (
                <tr key={p.id} className={p.isPlayer ? "player" : undefined}>
                  <td>{p.shortName} <span className="muted">{p.name}</span></td>
                  <td className="num">{p.poll ? `${pct(p.poll.average)} (${p.poll.low.toFixed(0)}–${p.poll.high.toFixed(0)})` : "—"}</td>
                  <td className="num">{p.federalSeats}</td>
                  <td>{p.federalStatusLabel.charAt(0).toUpperCase() + p.federalStatusLabel.slice(1)}</td>
                  <td className="num">{p.statesLed}</td>
                  <td className="num">{p.credibility}</td>
                  <td className="num">{p.cash}</td>
                  <td className="small">{p.style}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
