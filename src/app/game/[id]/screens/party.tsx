import Link from "next/link";
import { money, partyView } from "../../../../presentation/index";
import { catalogueView } from "../../../../server/views";
import { Badge, FinTable, Ledger, Meter, Panel, ScreenHead, Timeline, share } from "../ui";
import type { ScreenProps } from "./common";

const lean = (v: number, left: string, right: string) => (Math.abs(v) < 0.1 ? "centre" : `${Math.abs(v) >= 0.5 ? "strongly " : ""}${v < 0 ? left : right}`);

/** Inside your party: leadership, factions, money, members, candidates, allies and the moves open to you. */
export function Party({ game, gameId }: ScreenProps) {
  const p = partyView(game);
  const act = (category: string) => `/game/${gameId}?view=actions&category=${category}`;
  const moves = catalogueView(game).filter((c) => c.category === "party" || c.category === "campaign");
  const fin = p.finances;
  const latest = fin.quarters[0];
  const atRisk = p.contenders.some((c) => c.backing >= p.challengeThreshold);

  return (
    <div className="stack">
      <ScreenHead title={p.name}>{p.scope}. Factions, members and money decide how far your leader can lead. <Link href={act("party")}>Party moves</Link></ScreenHead>

      <div className="cols">
        <Panel title="Leadership" yours>
          {p.leader && <p><strong>{p.leader.name}</strong>{p.leader.age !== null && `, ${p.leader.age}`}, leader {p.leader.inPost}. {p.leader.faction}. Deputy: {p.deputy}.</p>}
          <Ledger rows={[
            { label: "Leader's approval in the party", value: <Meter value={p.approval} />, note: "Factions' backing, weighted by their influence." },
            { label: "Party unity", value: <Meter value={p.unity} />, note: "How close the factions are to the party line." },
            { label: "Public credibility", value: `${Math.round(p.credibility)}/100` },
            { label: "Whip", value: `${p.whip} (discipline ${share(p.discipline, 0)})`, note: "A strict whip adds discipline but upsets factions far from the leader; a free vote does the opposite." },
            ...(p.leader ? [{ label: "Leader's popularity / performance", value: `${p.leader.popularity} / ${p.leader.performance}` }] : []),
            { label: "Members", value: p.members.toLocaleString("en-US") },
            { label: "Cash (national / branches)", value: `${money(p.cash)} / ${money(p.branchCash)}` },
          ]} />
          <p className="note">
            Manifesto priorities: {p.manifesto.join(", ")}. Stance: economically {lean(p.ideology.economic, "left", "right")}, socially {lean(p.ideology.social, "progressive", "conservative")}.
          </p>
        </Panel>

        <Panel title="Is the leader safe?" lede={`A challenger needs the backing of ${share(p.challengeThreshold, 0)} of the party to force a contest.`}>
          {p.troubles.length > 0 ? <ul className="bullets small">{p.troubles.map((t, i) => <li key={i}>{t}</li>)}</ul> : <p className="small"><Badge tone="good">Settled</Badge> Nothing is unsettling the party.</p>}
          {p.contest && (
            <>
              <h3>Leadership contest under way</h3>
              <p className="small">{p.contest.reason}</p>
              <FinTable head={["Candidate", "Expected share"]} rows={p.contest.candidates.map((c) => ({ label: <>{c.name}{c.leader && " (leader)"}{c.endorsed && <> <Badge tone="brass">You back them</Badge></>}</>, cells: [share(c.share, 0)] }))} />
            </>
          )}
          <h3>Possible challengers</h3>
          {p.contenders.length === 0 ? <p className="muted small">No one is positioned to challenge.</p> : (
            <FinTable
              head={["Politician", "Backing now", "Popularity", "Ambition", "Loyalty"]}
              rows={p.contenders.map((c) => ({
                label: <>{c.name} <span className="muted small">{c.faction}, {c.worksIn}</span></>,
                cells: [<span key="b" className={c.backing >= p.challengeThreshold ? "bad-text" : undefined}>{share(c.backing, 0)}</span>, c.popularity, c.ambition, c.loyalty],
              }))}
              caption={atRisk ? "Someone already has enough backing to force a contest." : "Backing is the share they would win against the leader today."}
            />
          )}
        </Panel>
      </div>

      <Panel title="Factions" lede="Each faction weighs the leader by how far its priorities are honoured. Content above 65, uneasy from 45, restless from 30, rebellious below.">
        <FinTable
          head={["Faction", "Strength", "Influence", "Mood", "Backs the leader", "Its priorities"]}
          rows={p.factions.map((f) => ({
            label: <>{f.name} <span className="muted small">{f.type}</span></>,
            cells: [
              share(f.strength, 0), share(f.influence, 0),
              <Badge key="m" tone={f.mood >= 65 ? "good" : f.mood >= 45 ? "neutral" : f.mood >= 30 ? "warn" : "bad"}>{f.moodLabel} ({Math.round(f.mood)})</Badge>,
              <Meter key="b" value={f.backsLeader} />,
              <span key="p" className="small">{f.priorities.map((x) => `${x.area}${x.inManifesto ? "" : " (not in manifesto)"}`).join(", ")}</span>,
            ],
          }))}
        />
      </Panel>

      <div className="cols">
        <Panel title="Money" lede={latest ? `Income and spending in ${latest.date}, national and branches together.` : "No quarter has been played yet."}>
          {latest && (
            <FinTable head={["", "$"]} rows={[
              ...latest.income.map((r) => ({ label: r.label, cells: [money(r.amount)] })),
              ...latest.spending.map((r) => ({ label: r.label, cells: [`−${money(r.amount)}`], kind: "sub" as const })),
              { label: latest.net >= 0 ? "Saved" : "Overspent", cells: [<span key="n" className={latest.net >= 0 ? "good-text" : "bad-text"}>{latest.net >= 0 ? money(latest.net) : `−${money(-latest.net)}`}</span>], kind: "total" as const },
            ]} />
          )}
          <Ledger rows={[
            { label: "Expected small donations next quarter", value: money(fin.nextDonations) },
            { label: "Expected money from organised interests", value: money(fin.nextInterestMoney) },
            { label: "A fundraising drive would raise", value: money(fin.fundraisingWouldRaise), note: "A party move; it costs an action slot." },
            { label: "Legal limits", value: `${money(fin.donationCap)} per donor`, note: `Campaign spending is capped at $${fin.campaignLimitPerResident} per resident in each election.` },
          ]} />
          {fin.quarters.length > 1 && (
            <details className="figures">
              <summary>Earlier quarters</summary>
              <FinTable head={["Quarter", "Income", "Spending", "Net"]} rows={fin.quarters.map((q) => {
                const inc = q.income.reduce((s, r) => s + r.amount, 0);
                const out = q.spending.reduce((s, r) => s + r.amount, 0);
                return { label: q.date, cells: [money(inc), money(out), q.net >= 0 ? money(q.net) : `−${money(-q.net)}`] };
              })} />
            </details>
          )}
        </Panel>

        <Panel title="Where you stand" lede="Your role in each legislature and who leads the party there.">
          <FinTable head={["Legislature", "Role", "Party leader there", "Election in"]} rows={p.positions.map((r) => ({ label: r.place, cells: [r.role, r.leaderThere, r.quartersToElection === 1 ? "1 quarter" : `${r.quartersToElection} quarters`] }))} />
        </Panel>
      </div>

      <Panel title="Candidate selection" lede="Before each election the party chooses how candidates are picked. Better candidates move your vote on election day. Each approach shifts nominations between factions, and a faction that loses out may dispute the slate. If you never choose, local branches pick." aside={<Link href={act("party")}>Select candidates</Link>}>
        <FinTable
          head={["Election", "Status", "Options"]}
          rows={p.candidates.map((c) => ({
            label: <>{c.place} <span className="muted small">in {c.quartersToElection === 1 ? "1 quarter" : `${c.quartersToElection} quarters`}</span></>,
            cells: [
              c.chosen ? <Badge key="s" tone="good">Chosen: {c.chosen.approach}, quality {Math.round(c.chosen.quality)}{c.chosen.disputedBy ? `, disputed by ${c.chosen.disputedBy}` : ""}</Badge> : c.opensIn !== null ? `Opens in ${c.opensIn === 1 ? "1 quarter" : `${c.opensIn} quarters`}` : <Badge key="s" tone="warn">Open now</Badge>,
              c.options.length === 0 ? "—" : (
                <ul key="o" className="plain small" style={{ textAlign: "left" }}>
                  {c.options.map((o) => (
                    <li key={o.approach}>
                      <strong>{o.label}</strong>: quality {Math.round(o.quality)}, {o.voteEffect >= 0 ? "helps" : "costs"} your vote ({o.voteEffect >= 0 ? "+" : "−"}{Math.abs(o.voteEffect).toFixed(1)}){o.cost > 0 && `, costs ${money(o.cost)}`}
                      {o.pleased.length > 0 && `; pleases ${o.pleased.join(", ")}`}{o.dispute && `; ${o.dispute}`}
                      {o.problem && <span className="error"> Not possible: {o.problem}</span>}
                    </li>
                  ))}
                </ul>
              ),
            ],
          }))}
          caption="Vote effect is in the engine's own units (log-odds × 100): +10 adds roughly two points to a party polling 30%."
        />
      </Panel>

      <Panel title="State branches" lede="Branches recruit, organise and campaign in their state. Organisation multiplies what campaign money buys.">
        <FinTable
          head={["State", "Members", "Morale", "Volunteers", "Organisation", "Cash", "Campaign room left", "Leader"]}
          rows={p.branches.map((b) => ({
            label: <>{b.place}{b.underWay.length > 0 && <p className="note">{b.underWay.join("; ")}</p>}</>,
            cells: [b.members.toLocaleString("en-US"), Math.round(b.memberMood), Math.round(b.volunteers).toLocaleString("en-US"), <Meter key="o" value={b.organisation} />, money(b.cash), money(b.campaignRoom), b.leader],
          }))}
        />
      </Panel>

      <Panel title="Organised interests" lede="Unions, business, farmers and others: their standing with you (−100 to +100) decides their money and endorsements.">
        <FinTable
          head={["Interest", "Standing", "Heading to", "Gives you a quarter"]}
          rows={p.interests.map((i) => ({
            label: (
              <>
                <strong>{i.name}</strong>
                <p className="note">{i.description}{i.bestFriend ? ` Closest to ${i.bestFriend}.` : ""}{i.endorses.length > 0 ? ` Endorses ${i.endorses.join(", ")}.` : ""}{i.grievance > 0 ? ` Grievance ${Math.round(i.grievance)}.` : ""}{i.trade ? ` ${i.trade}.` : ""}</p>
                {i.wants.length > 0 && <p className="note">Wants: {i.wants.join(", ")}.</p>}
                {i.fights.length > 0 && <p className="note">Fights: {i.fights.join(", ")}.</p>}
              </>
            ),
            cells: [
              <span key="s" className={i.standing >= 0 ? "good-text" : "bad-text"}>{i.standing >= 0 ? "+" : "−"}{Math.abs(Math.round(i.standing))}</span>,
              Math.round(i.heading), money(i.givesYou),
            ],
          }))}
        />
      </Panel>

      <div className="cols">
        <Panel title="Leading politicians" lede="Your most influential politicians.">
          <FinTable
            head={["Name", "Popularity", "Influence", "Loyalty", "Performance"]}
            rows={p.politicians.map((x) => ({ label: <>{x.name} <span className="muted small">{[x.faction, ...x.roles].filter(Boolean).join(", ")}</span></>, cells: [x.popularity, x.influence, x.loyalty, x.performance] }))}
          />
        </Panel>
        <div className="stack">
          <Panel title="State leaders">
            <FinTable head={["State", "Leader", "Popularity", "Influence", "Could run for leader"]} rows={p.stateLeaders.map((s) => ({ label: s.state, cells: [<>{s.name} <span className="muted small">{s.role}</span></>, s.popularity, s.influence, s.couldRun ? "Yes" : "No"] }))} />
          </Panel>
          <Panel title="Party officials">
            <FinTable head={["Post", "Holder"]} rows={p.officials.map((o) => ({ label: o.post, cells: [o.name] }))} />
          </Panel>
        </div>
      </div>

      <div className="cols">
        <Panel title="Moves open to the party" lede="Party and campaign moves this quarter, from the engine's own list. Queue them on the Act screen.">
          {moves.map((c) => (
            <div key={c.category}>
              <h3>{c.label} <Link className="small" href={act(c.category)} style={{ fontWeight: 400 }}>Open in Act</Link></h3>
              <ul className="plain small">
                {[...new Map(c.options.map((o) => [o.group, o])).values()].map((o) => (
                  <li key={o.group}>
                    {o.problem ? <Badge>Closed</Badge> : <Badge tone="good">Open</Badge>} {o.label}
                    {o.problem && <p className="note">Why not now: {o.problem}</p>}
                    {o.editable && <p className="note">The engine drafts the {o.editable}; this screen submits them as drafted.</p>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Panel>
        <Panel title="Party history" lede="Leadership changes, faction moods, rebellions, endorsements and disputes, newest first.">
          <Timeline items={p.history.slice(0, 40)} empty={<p className="muted small">Nothing has happened inside the party yet.</p>} />
        </Panel>
      </div>
    </div>
  );
}
