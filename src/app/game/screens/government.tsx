import Link from "next/link";
import { governmentOf } from "../../../simulation/index";
import { billRows, chamberOrder, chamberView, coalitionView, policyRows, reshuffleView } from "../../../presentation/index";
import { ReshufflePicker } from "../Pickers";
import { Badge, BarList, Empty, Ledger, Meter, Panel, PartyChip, ScreenHead } from "../ui";
import { PolicyTable } from "./budget";
import type { ScreenProps } from "./common";

/**
 * A government: its head, cabinet and how the posts are shared, its programme, its pending legislation and the
 * acts it is carrying out. Ministers are assigned by the engine from the agreed split of posts (the best
 * available politician of the party holding each post); the split changes only by renegotiating the agreement.
 */
export function Government({ game, gameId, place }: ScreenProps & { place?: string }) {
  const governed = chamberOrder(game).filter((j) => !!governmentOf(game, j));
  if (governed.length === 0) return <Empty title="No governments">No legislature has a government at the moment.</Empty>;
  const j = governed.includes(place ?? "") ? place! : governed[0]!;
  const c = chamberView(game, j);
  const coalition = coalitionView(game, j);
  const g = c.government;
  const pending = billRows(game, j).filter((b) => b.pending && b.kind !== "Private member's bill");
  const acts = policyRows(game, j);
  const href = (p: string) => `/game/?id=${gameId}&view=government&place=${p}`;
  const parties = coalition ? [...coalition.terms.governing] : [];
  const totalPosts = c.cabinet.length || 1;
  const governingSeats = parties.reduce((s, p) => s + p.seats, 0) || 1;
  const leads = governmentOf(game, j)?.leadPartyId === game.playerPartyId;
  const reshuffle = reshuffleView(game, j);

  return (
    <div className="stack">
      <ScreenHead title="Government">
        Who holds office, how the cabinet is shared between parties, and what the government is doing. Each party fills the posts the agreement gives it, and may reshuffle them.
      </ScreenHead>
      <nav className="picker" aria-label="Government">
        {governed.map((x) => <Link key={x} href={href(x)} aria-current={x === j ? "page" : undefined}>{chamberView(game, x).place}</Link>)}
      </nav>

      <div className="cols">
        <Panel title={`${c.place} government`} aside={g.status === "caretaker" ? <Badge tone="warn">Caretaker</Badge> : coalition ? <span className="muted">{coalition.kind}</span> : undefined} yours={leads}>
          <Ledger rows={[
            { label: g.headTitle, value: g.head, note: g.leadParty ? `Leader of the ${g.leadParty}` : undefined },
            { label: "In office since", value: g.since ?? "—" },
            { label: "Programme", value: coalition?.terms.priorities.join(", ") || "—", note: g.priority ? `Current priority: ${g.priority}` : undefined },
            { label: "Budget commitment", value: coalition?.terms.budget ?? "—" },
            { label: "Approval", value: <Meter value={g.approval} text={`${Math.round(g.approval)}%`} /> },
            { label: "Confidence seats", value: `${g.confidenceSeats} of ${c.totalSeats}`, note: `${g.margin >= 0 ? `${g.margin} above` : `${-g.margin} short of`} a majority of ${c.majority}` },
          ]} />
        </Panel>
        <Panel title="Posts and seats" lede="Each governing party's share of cabinet posts against its share of the government's seats.">
          {parties.length === 0 ? <p className="muted">No agreement.</p> : (
            <BarList max={100} rows={parties.flatMap((p) => [
              { label: <PartyChip slot={p.slot} name={`${p.party} posts`} you={p.isPlayer} />, value: (p.portfolios.length / totalPosts) * 100, text: `${p.portfolios.length} of ${c.cabinet.length}`, tone: p.isPlayer ? ("yours" as const) : undefined },
              { label: <span className="muted">{p.party} seats</span>, value: (p.seats / governingSeats) * 100, text: `${Math.round((p.seats / governingSeats) * 100)}%` },
            ])} />
          )}
        </Panel>
      </div>

      <Panel title="Cabinet" lede="All out of 100. Performance is the record of how well a politician's roles have gone (50 is ordinary); popularity is public standing; experience is earned in office, in parliament and in the party.">
        {c.cabinet.length === 0 ? <p className="muted">No cabinet has been appointed.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Post</th><th>Minister</th><th>Party</th><th>Answers for</th><th className="num">Performance</th><th className="num">Popularity</th><th className="num">Experience</th></tr></thead>
              <tbody>
                {c.cabinet.map((m) => (
                  <tr key={m.portfolio} className={m.isPlayer ? "player" : undefined}>
                    <td>{m.portfolio}</td>
                    <td>{m.name}</td>
                    <td>{m.party}</td>
                    <td className="small">{m.areas.join(", ")}</td>
                    <td className="num">{m.performance}</td>
                    <td className="num">{m.popularity}</td>
                    <td className="num">{m.experience}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">The share of posts changes only by renegotiating the coalition agreement{leads ? <> (<Link href={`/game/?id=${gameId}&view=coalition&place=${j}`}>Coalition</Link>)</> : ""}.</p>
      </Panel>

      {reshuffle.length > 0 && (
        <Panel title="Reshuffle your ministers" yours lede="You can move or replace the ministers in your party's posts. Competence decides how well a department is run. Dropping a popular minister costs credibility, and their faction takes it badly. A new minister settles in for two quarters before they can be moved again. Each appointment uses an action slot.">
          <div className="table-wrap">
            <table>
              <thead><tr><th>Post</th><th>Minister now</th><th className="num">Competence</th><th className="num">Performance</th><th>Dropping them costs</th><th>Appoint instead</th></tr></thead>
              <tbody>
                {reshuffle.map((r) => (
                  <tr key={r.portfolio}>
                    <td>{r.portfolio}</td>
                    <td>{r.minister.name}<div className="note">{r.minister.faction}</div></td>
                    <td className="num">{r.minister.competence}</td>
                    <td className="num">{r.minister.performance}</td>
                    <td className="small">{r.dropCost ?? "Nothing much"}</td>
                    <td><ReshufflePicker post={r} jurisdictionId={j} partyId={game.playerPartyId} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <Panel title="Legislation before parliament" aside={<Link href={`/game/?id=${gameId}&view=bills&place=${j}&filter=pending`}>Bills awaiting a vote</Link>}>
        {pending.length === 0 ? <p className="muted">No government bill is awaiting a vote.</p> : (
          <ul className="plain">{pending.map((b) => <li key={b.id}><Link href={`/game/?id=${gameId}&view=bills&bill=${b.id}`}>{b.title}</Link> <span className="small muted">{b.kind}, {b.sponsor}. {b.outcome}.</span></li>)}</ul>
        )}
      </Panel>

      <Panel title="Acts in force and in preparation" lede="Acts passed in this legislature and how far they have phased in.">
        {acts.length === 0 ? <p className="muted">No acts yet.</p> : <PolicyTable rows={acts} />}
      </Panel>
    </div>
  );
}
