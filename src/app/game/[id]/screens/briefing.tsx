import type { ReactNode } from "react";
import Link from "next/link";
import { coalitionPlaces, coalitionView, firstQuarterGuide, crisesView, electionsView, goalsView, money, mergersView, organisationView, indicatorRows, orderPaper, parliamentAlerts, partyRows, partyView, pct, playerView, recentlyDecided, worldView, mapView } from "../../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, Empty, Ledger, Panel, PartyChip } from "../ui";
import { BusinessRow } from "./parliament";
import { supportSeries, type MoveScreenProps } from "./common";
import type { OptionView } from "../../../../server/views";
import { SuggestedMoves } from "../Suggestions";
import { VeridiaMap } from "../VeridiaMap";

/** The start of every quarter: where you stand, what needs attention, and the state of the country. */
export function Briefing({ game, gameId, options, suggestions }: MoveScreenProps & { suggestions: OptionView[] }) {
  const href = (v: string, extra = "") => `/game/${gameId}?view=${v}${extra}`;
  const you = playerView(game);
  const party = partyView(game);
  const goals = goalsView(game);
  const crises = crisesView(game).running;
  const pending = worldView(game).agreements.live.filter((a) => a.pending);
  const alerts = parliamentAlerts(game);
  const votes = orderPaper(game).filter((i) => i.playerVotes && i.expected !== null);
  const decided = recentlyDecided(game);
  const coalitions = coalitionPlaces(game).map((j) => coalitionView(game, j)).filter((c) => c !== null);
  const selection = party.candidates.filter((c) => !c.chosen && c.opensIn === null && c.options.length > 0);
  const org = organisationView(game);
  const elections = electionsView(game);
  const nextElection = elections.upcoming[0];
  const lastResult = elections.results[0];
  const prospect = org.prospects[0];
  const mergerOffers = mergersView(game).incoming;
  const demands = coalitions.flatMap((c) => c.demands.filter((d) => d.awaitingYou).map((d) => ({ ...d, place: c.place, j: c.jurisdictionId })));

  const attention: Array<{ text: ReactNode; tone: "bad" | "warn" | "neutral" }> = [
    ...alerts.map((a) => ({ tone: a.tone, text: <>{a.text} <Link href={href(a.view, `&place=${a.jurisdictionId}`)}>{a.view === "coalition" ? "Coalition" : a.view === "bills" ? "Bills" : "Parliament"}</Link>.</> })),
    ...crises.map((c) => ({
      tone: c.severity >= 0.6 || c.status === "escalating" ? ("bad" as const) : ("warn" as const),
      text: <><strong>{c.title}</strong> ({c.where}, {c.severityLabel.toLowerCase()}, {c.statusLabel.toLowerCase()}). {c.responsible} is responsible. <Link href={href("crises")}>See the crisis</Link>.</>,
    })),
    ...pending.map((a) => ({ tone: "warn" as const, text: <>{a.label}: {a.status.toLowerCase()}. <Link href={href("world")}>Review it</Link>.</> })),
    ...demands.map((d) => ({ tone: d.quartersLeft <= 1 ? ("bad" as const) : ("warn" as const), text: <>The {d.party} demands {d.what.charAt(0).toLowerCase() + d.what.slice(1)} ({d.place}). Unanswered, it lapses {d.quartersLeft <= 1 ? "this quarter" : `in ${d.quartersLeft} quarters`}. <Link href={href("coalition", `&place=${d.j}`)}>Answer it</Link>.</> })),
    ...mergerOffers.map((x) => ({ tone: "warn" as const, text: <>{x.from} proposes a merger with your party ({x.absorber} would lead the merged party). Answer {x.expires}. <Link href={href("organisation")}>Answer it</Link>.</> })),
    ...selection.map((c) => ({ tone: "neutral" as const, text: <>Candidate selection is open for {c.place} ({c.quartersToElection === 1 ? "1 quarter" : `${c.quartersToElection} quarters`} to the election). <Link href={href("elections")}>Choose how to select</Link>.</> })),
    ...org.money.notes.map((t) => ({ tone: "neutral" as const, text: <>{t} <Link href={href("organisation")}>Organisation</Link>.</> })),
    ...party.troubles.map((t) => ({ tone: "warn" as const, text: <>{t} <Link href={href("party")}>Party details</Link>.</> })),
  ];

  const guide = firstQuarterGuide(game, suggestions.length);

  return (
    <div className="stack">
      {guide && (
        <Panel title={guide.title} yours lede={guide.lede}>
          <ol className="first-quarter">
            {guide.steps.map((step) => (
              <li key={step.title}>
                <strong>{step.title}.</strong> {step.text}
                {step.view && step.link && <> <Link href={href(step.view)}>{step.link}</Link>.</>}
              </li>
            ))}
          </ol>
        </Panel>
      )}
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
        </Panel>

        <div className="stack">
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
        <Panel title="Who governs where" aside={<Link href={href("map")}>Map</Link>}>
          <VeridiaMap map={mapView(game, "government")} compact title="Map of Veridia: who governs each state" hrefFor={(id) => href("map", `&place=${id}`)} />
        </Panel>
        </div>
      </div>

      <SuggestedMoves gameId={gameId} suggestions={suggestions} limit={5} />

      <Panel title="Your party" lede={`${org.scope === "national" ? "A national party" : `A regional party based in ${org.home}`}: ${org.branchCount} ${org.branchCount === 1 ? "branch" : "branches"}, ${org.members.toLocaleString("en-US")} members, ${money(org.cash + org.branchCash)} in the bank.`}
        aside={<><Link href={href("organisation")}>Organisation</Link> · <Link href={href("elections")}>Elections</Link></>}>
        <Ledger rows={[
          ...(nextElection ? [{ label: "Next election", value: `${nextElection.place} in ${nextElection.quartersAway === 1 ? "1 quarter" : `${nextElection.quartersAway} quarters`}`, note: `Your vote there now ${pct(nextElection.supportNow * 100)}${nextElection.candidatesChosen ? "; candidates chosen" : "; candidates not yet chosen"}` }] : []),
          ...(org.strongest ? [{ label: "Strongest organisation", value: org.strongest, note: org.weakest ? `Weakest: ${org.weakest}` : undefined }] : []),
          ...(lastResult ? [{ label: `Last result (${lastResult.place})`, value: `${lastResult.seats} of ${lastResult.total} seats`, note: lastResult.explanation[1] ?? lastResult.explanation[0] }] : []),
          ...(prospect ? [{ label: "Best place to expand", value: prospect.place, note: `${prospect.word} prospect, ${money(prospect.cost)} to open` }] : []),
          ...(elections.risks[0] ? [{ label: "Biggest electoral risk", value: elections.risks[0] }] : []),
        ]} />
      </Panel>

      <div className="cols">
        <Panel title="Upcoming votes" aside={<Link href={href("parliament")}>Order paper</Link>} lede="Decided next quarter where your party sits. Forecasts are the engine's, with every party voting its own view.">
          {votes.length === 0 ? <Empty title="No votes next quarter">Nothing is before a legislature where you sit. <Link href={href("bills", "#introduce")}>Introduce a bill</Link></Empty> : (
            <ul className="plain business">{votes.slice(0, 4).map((i, k) => <BusinessRow key={k} item={i} options={options} gameId={gameId} showPlace />)}</ul>
          )}
          {votes.length > 4 && <p className="note"><Link href={href("parliament")}>{votes.length - 4} more on the order paper</Link></p>}
        </Panel>
        <div className="stack">
          <Panel title="Your governments" aside={<Link href={href("coalition")}>Coalition</Link>}>
            {coalitions.length === 0 ? <p className="muted">Your party is not in or supporting any government.</p> : (
              <ul className="plain">
                {coalitions.map((c) => (
                  <li key={c.jurisdictionId}>
                    <strong>{c.place}</strong>: {c.kind.toLowerCase()} led by the {c.lead}{c.playerRole !== "lead" && `, you as ${c.playerRole === "support" ? "a support party" : "a partner"}`}.
                    {c.partners.filter((p) => !p.isPlayer).length > 0 && <span className="small"> {c.partners.filter((p) => !p.isPlayer).map((p) => <span key={p.partyId} style={{ marginRight: "0.6rem" }}><PartyChip slot={p.slot} name={p.party} /> <Badge tone={p.tone}>{p.mood}</Badge></span>)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel title="Decided last quarter" aside={<Link href={href("bills")}>All bills</Link>}>
            {decided.length === 0 ? <p className="muted">No bill was decided last quarter.</p> : (
              <ul className="plain small">{decided.slice(0, 6).map((b) => <li key={b.id}><Badge tone={b.status === "enacted" ? "good" : b.status === "rejected" ? "bad" : "warn"}>{b.statusLabel}</Badge> <Link href={href("bills", `&bill=${b.id}`)}>{b.title}</Link> <span className="muted">({b.place}, {b.sponsor})</span></li>)}</ul>
            )}
          </Panel>
        </div>
      </div>

      <div className="cols">
        <Panel title="The country" aside={<Link href={href("economy")}>Full economy</Link>} lede="National figures this quarter, with last quarter's in grey.">
          <Ledger rows={indicatorRows(game).map((r) => ({ label: r.label, value: <>{r.before !== null && r.before !== r.value && <span className="was">{r.before} →</span>}{r.value}</> }))} />
        </Panel>
        <Panel title="National vote intention" aside={<Link href={href("parliament")}>Parliament</Link>}>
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
