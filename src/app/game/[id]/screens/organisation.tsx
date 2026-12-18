import Link from "next/link";
import { mergersView, money, organisationView, partyView } from "../../../../presentation/index";
import { AddMove } from "../QueueContext";
import { OptionMove } from "../Moves";
import { Badge, FinTable, Ledger, Meter, Panel, ScreenHead, share } from "../ui";
import { optionsOf, type MoveScreenProps } from "./common";

/** The party as an organisation: branches, where to grow next, the road to national status, and money. */
export function Organisation({ game, gameId, options }: MoveScreenProps) {
  const o = organisationView(game);
  const p = partyView(game);
  const fin = p.finances;
  const latest = fin.quarters[0];
  const branchMoves = optionsOf(options, "establishBranch");
  const national = optionsOf(options, "goNational")[0];
  const m = mergersView(game);
  const mergerMoves = optionsOf(options, "proposeMerger");
  const me = game.playerPartyId;
  const act = (c: string) => `/game/${gameId}?view=actions&category=${c}`;

  return (
    <div className="stack">
      <ScreenHead title="Organisation">
        {o.scope === "national" ? "A national party" : `A regional party based in ${o.home}`} with branches in {o.branchCount} {o.branchCount === 1 ? "state" : "states"} and {o.members.toLocaleString("en-US")} members. A party can only campaign and stand where it has a branch.
      </ScreenHead>

      <div className="cols">
        <Panel title="Branches" yours lede="Organisation multiplies what campaign money buys and recruits members. Strongest first.">
          <FinTable
            head={["State", "Members", "Organisation", "Vote now", "Assembly seats", "Election in"]}
            rows={o.branches.map((b) => ({
              label: b.place,
              cells: [b.members.toLocaleString("en-US"), <Meter key="o" value={b.organisation} />, share(b.support), b.seats, b.electionIn === 1 ? "1 quarter" : `${b.electionIn} quarters`],
            }))}
          />
          {o.weakest && <p className="note">Strongest organisation: {o.strongest}. Weakest: {o.weakest}. Organising drives and leader visits are on the <Link href={act("campaign")}>Act screen</Link>.</p>}
        </Panel>

        <Panel title="Money" lede={latest ? `Last quarter, national and branches together.` : "No quarter has been played yet."}>
          <Ledger rows={[
            { label: "Cash (national / branches)", value: `${money(o.cash)} / ${money(o.branchCash)}` },
            { label: "Income a quarter (recent average)", value: money(o.money.income) },
            { label: "Spending a quarter (recent average)", value: money(o.money.spending), note: `Of which running costs ${money(o.money.fixed)}` },
            ...(o.money.runway !== null ? [{ label: "Running costs covered", value: `${o.money.runway.toFixed(1)} quarters`, note: "If all income stopped." }] : []),
            { label: "Standing campaign plan", value: o.money.campaignShare > 0 ? `${share(o.money.campaignShare, 0)} of cash each quarter` : "None", note: `Reserve kept: ${money(o.money.reserve)}` },
            { label: "A fundraising drive would raise", value: money(fin.fundraisingWouldRaise), note: "Costs an action slot." },
          ]} />
          {o.money.notes.length > 0 && <ul className="bullets small">{o.money.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {latest && (
            <details className="figures">
              <summary>Last quarter in full</summary>
              <FinTable head={["", "$"]} rows={[
                ...latest.income.map((r) => ({ label: r.label, cells: [money(r.amount)] })),
                ...latest.spending.map((r) => ({ label: r.label, cells: [`−${money(r.amount)}`], kind: "sub" as const })),
                { label: latest.net >= 0 ? "Saved" : "Overspent", cells: [<span key="n" className={latest.net >= 0 ? "good-text" : "bad-text"}>{money(latest.net)}</span>], kind: "total" as const },
              ]} />
            </details>
          )}
        </Panel>
      </div>

      <Panel
        title="Where to grow next"
        lede="A new branch costs money now and opens at the end of the quarter with a small local team, a few hundred members and a starting vote. It is easier next to a strong branch, where people resemble your voters, where your platform fits, and where voters are fed up. Nothing is guaranteed: the launch can land above or below the estimate."
      >
        {o.prospects.length === 0 ? <p className="muted">The party already has a branch in every state.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>State</th><th>Prospect</th><th>Why</th><th className="num">Cost</th><th className="num">Opening vote</th><th></th></tr></thead>
              <tbody>
                {o.prospects.map((x) => {
                  const move = branchMoves.find((m) => (m.action as { stateId: string }).stateId === x.stateId);
                  return (
                    <tr key={x.stateId}>
                      <td>{x.place}{x.neighbour && <div className="note">Next to a branch</div>}</td>
                      <td><Badge tone={x.prospect >= 0.65 ? "good" : x.prospect >= 0.45 ? "neutral" : x.prospect >= 0.25 ? "warn" : "bad"}>{x.word}</Badge> <Meter value={x.prospect * 100} /></td>
                      <td className="small">{x.reasons.slice(0, 2).join("; ")}.</td>
                      <td className={`num${x.affordable ? "" : " bad-text"}`}>{money(x.cost)}</td>
                      <td className="num">{share(x.opening.expected)} <span className="muted small">({share(x.opening.low)}–{share(x.opening.high)})</span></td>
                      <td>{move && <OptionMove option={move} label="Open a branch" compact />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="note">One new branch a quarter, paid from national funds (branch funds stay with their branches). It uses a party action slot. A cost in red is more than the party holds nationally.</p>
      </Panel>

      {m.incoming.length > 0 && (
        <Panel title="Merger offers waiting for you" yours lede="Accepting joins the two parties into one at the end of the quarter. The larger party (or the national one) keeps its name, leader and manifesto.">
          {m.incoming.map((x) => (
            <div key={x.offerId} className="option">
              <p><strong>{x.from}</strong> proposes a merger. {x.absorber === game.parties[me]?.shortName ? "Your party would absorb theirs." : `${x.absorber} would absorb your party: you would give up your name and leader.`} Answer {x.expires}.</p>
              {x.problem && <p className="note bad-text">It could not go ahead now: {x.problem}.</p>}
              <div className="moves">
                <AddMove action={{ type: "answerMerger", partyId: me, offerId: x.offerId, accept: true }} label="Accept the merger" queuedLabel="Acceptance queued" disabled={!!x.problem} />
                <AddMove action={{ type: "answerMerger", partyId: me, offerId: x.offerId, accept: false }} label="Turn it down" queuedLabel="Refusal queued" secondary />
              </div>
            </div>
          ))}
        </Panel>
      )}

      <Panel
        title="Merging with another party"
        lede="Two parties can become one. They must not be on opposite sides of a government where both sit, and their views must not be too far apart. The other party answers within two quarters; how it decides is its own business. An agreed merger waits for any coalition talks involving the two to end."
      >
        {m.outgoing.length > 0 && <p className="note">Waiting for an answer: {m.outgoing.map((x) => `${x.to} (${x.expires})`).join(", ")}.</p>}
        {m.agreed.length > 0 && <p className="note">Agreed, and waiting for coalition talks involving the parties to end: {m.agreed.map((x) => `${x.from} with ${x.to}`).join(", ")}.</p>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Party</th><th className="num">National vote</th><th className="num">Federal seats</th><th>Views</th><th>Relations</th><th>Who would lead</th><th></th></tr></thead>
            <tbody>
              {m.candidates.map((c) => {
                const move = mergerMoves.find((x) => (x.action as { targetId: string }).targetId === c.partyId);
                return (
                  <tr key={c.partyId}>
                    <td>{c.name} ({c.party})</td>
                    <td className="num">{share(c.vote)}</td>
                    <td className="num">{c.seats}</td>
                    <td>{c.closeness}</td>
                    <td>{c.relations}</td>
                    <td className="small">{c.absorber === "you" ? "You absorb them" : "They absorb you"}</td>
                    <td>{c.problem ? <span className="small muted">{c.problem}</span> : move && <OptionMove option={move} label="Propose" compact />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="note">One merger offer a quarter; it uses a party action slot.</p>
      </Panel>

      {o.national && (
        <Panel title="Becoming a national party" lede={`A regional party can turn national once it has branches in at least ${o.national.branchesNeeded} states and seats outside its home state or in the federal parliament. Its leader moves to federal politics and it recruits a federal team.`}>
          <Ledger rows={[
            { label: "Branches", value: `${o.branchCount} of ${o.national.branchesNeeded} needed` },
            { label: "Voters living outside your home state", value: share(o.national.outside, 0), note: "Other regional parties tend to go national once close to half their voters live elsewhere." },
            { label: "How the factions would take it", value: <ul className="plain small">{o.national.strain.map((t, i) => <li key={i}>{t}</li>)}</ul> },
          ]} />
          {national ? <OptionMove option={national} /> : null}
        </Panel>
      )}
    </div>
  );
}
