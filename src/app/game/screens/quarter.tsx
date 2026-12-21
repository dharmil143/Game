import Link from "next/link";
import { READABLE, economyView, indicatorChanges, short, turnSummary } from "../../../presentation/index";
import { Badge, Delta, Diverging, Empty, Ledger, Panel, ScreenHead, unitValue } from "../ui";
import type { ScreenProps } from "./common";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What happened last quarter, in the past tense: your moves, everyone else's, events, and what changed. */
export function Quarter({ game, gameId }: ScreenProps) {
  const s = turnSummary(game, game.playerPartyId, game.turn, READABLE);
  if (!s || game.turn === 0) {
    return (
      <>
        <ScreenHead title="Last quarter" />
        <Empty title="No quarter has been played yet">
          The report fills in once a quarter ends. <Link href={`/game/?id=${gameId}&view=actions`}>Choose your moves</Link>, then end the quarter.
        </Empty>
      </>
    );
  }
  const changes = indicatorChanges(game);
  const drivers = economyView(game).approvalDrivers;
  const own = s.own.filter((a) => !a.standing);
  const standing = s.own.filter((a) => a.standing);
  const events = (title: string, lede: string, list: Array<{ text: string }>) => (
    <Panel title={title} lede={lede}>
      {list.length === 0 ? <p className="muted small">Nothing to report.</p> : <ul className="plain small">{list.map((e, i) => <li key={i}>{cap(e.text)}</li>)}</ul>}
    </Panel>
  );

  return (
    <div className="stack">
      <ScreenHead title={`Report for ${s.date}`}>What happened in the quarter just played. Moves were decided together, then the economy and the polls moved.</ScreenHead>
      <div className="cols">
        <Panel title="Your moves" yours>
          {own.length === 0 ? <p className="muted">You made no moves of your own this quarter.</p> : (
            <ul className="plain">
              {own.map((a, i) => (
                <li key={i}>
                  <Badge tone={a.applied ? "good" : "bad"}>{a.applied ? "Carried out" : "Rejected"}</Badge> {cap(a.text)}
                  {a.reason && <p className="note error">Why it was rejected: {a.reason}</p>}
                </li>
              ))}
            </ul>
          )}
          {standing.length > 0 && (
            <details style={{ marginTop: "0.6rem" }}>
              <summary>{standing.length} standing {standing.length === 1 ? "order" : "orders"} also ran (routine campaigning and question time)</summary>
              <ul className="plain small">{standing.map((a, i) => <li key={i}>{cap(a.text)}</li>)}</ul>
            </details>
          )}
        </Panel>
        <Panel title="Other parties' moves">
          {s.others.length === 0 ? <p className="muted">No other party made a move.</p> : s.others.map((o) => (
            <div key={o.partyId}>
              <h3>{short(game, o.partyId)}</h3>
              <ul className="plain small">{o.actions.map((t, i) => <li key={i}>{cap(t)}</li>)}</ul>
            </div>
          ))}
        </Panel>
      </div>

      <div className="cols">
        <Panel title="How the country changed" aside={<Link href={`/game/?id=${gameId}&view=economy`}>Economy</Link>} lede="Each figure against the quarter before.">
          <Ledger rows={["realGrowth", "unemployment", "inflation", "gdpPerCapita", "debtToGdp", "deficitToGdp", "marketConfidence", "federalApproval"].map((k) => {
            const c = changes[k]!;
            return { label: c.label, value: unitValue(c.unit, c.now, c.unit === "%" ? 1 : 0), delta: <Delta c={c} /> };
          })} />
        </Panel>
        <Panel title="Why federal approval moved" lede={`How each group's reaction to the economy and public services moved the federal government's approval (${drivers.net >= 0 ? "+" : "−"}${Math.abs(drivers.net).toFixed(2)} points in all). Scandals, crises and campaigning move it too.`}>
          <Diverging rows={drivers.groups.map((d) => ({ label: d.name, value: d.points, text: `${d.points >= 0 ? "+" : "−"}${Math.abs(d.points).toFixed(2)}` }))} />
        </Panel>
      </div>

      <div className="cols three">
        {events("At home", "Federal politics, parties and the national economy.", s.home)}
        {events("In the states", "State governments, legislatures and local crises.", s.states)}
        {events("Abroad", "Other countries, agreements and the world economy.", s.abroad)}
      </div>
    </div>
  );
}
