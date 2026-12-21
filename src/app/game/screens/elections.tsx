import Link from "next/link";
import { electionsView, money, partyView } from "../../../presentation/index";
import { CampaignPlanner } from "../Pickers";
import { Badge, BarList, FinTable, Panel, ScreenHead, share } from "../ui";
import { optionsOf, type MoveScreenProps } from "./common";

const quarters = (n: number) => (n === 1 ? "1 quarter" : `${n} quarters`);
const swing = (v: number | null) => (v === null ? "—" : <span className={v >= 0 ? "good-text" : "bad-text"}>{v >= 0 ? "+" : "−"}{(Math.abs(v) * 100).toFixed(1)}</span>);

/** Electoral strategy: the coming elections, where the party is strong and weak, campaign planning, candidates and results. */
export function Elections({ game, gameId, options }: MoveScreenProps) {
  const v = electionsView(game);
  const p = partyView(game);
  const campaigns = optionsOf(options, "campaign");
  const act = (c: string) => `/game/?id=${gameId}&view=actions&category=${c}`;

  return (
    <div className="stack">
      <ScreenHead title="Elections">
        Everything here is an estimate from today&apos;s polls and the engine&apos;s own measures. Voters weigh your record, your platform, your leader and local organisation as well as money; a campaign moves votes most where you have room to grow.
      </ScreenHead>

      <Panel title="Coming elections" yours>
        <FinTable
          head={["Election", "In", "Your vote now", "Last time", "Candidates"]}
          rows={v.upcoming.map((u) => ({
            label: u.place,
            cells: [
              quarters(u.quartersAway), share(u.supportNow),
              u.last ? `${share(u.last.share)}, ${u.last.seats} of ${u.last.total} seats` : "Did not stand",
              u.candidatesChosen ? <Badge key="c" tone="good">Chosen</Badge> : <Badge key="c" tone={u.quartersAway <= 2 ? "warn" : "neutral"}>Not yet</Badge>,
            ],
          }))}
        />
      </Panel>

      <div className="cols">
        <Panel title="Strengths and weaknesses">
          <ul className="bullets small">{v.strengths.map((t, i) => <li key={`s${i}`} className="good-text">{t}</li>)}{v.weaknesses.map((t, i) => <li key={`w${i}`}>{t}</li>)}</ul>
          {(v.risks.length > 0 || v.opportunities.length > 0) && (
            <>
              {v.risks.length > 0 && <><h3>Risks</h3><ul className="bullets small">{v.risks.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
              {v.opportunities.length > 0 && <><h3>Openings</h3><ul className="bullets small">{v.opportunities.map((t, i) => <li key={i}>{t}</li>)}</ul></>}
            </>
          )}
        </Panel>
        <Panel title="Voter groups" lede="The share of each group that would choose you on policy alone, where you stand. A guide to your platform's reach, not a poll.">
          <BarList max={Math.max(0.01, ...v.groups.map((g) => g.appeal)) * 100} rows={v.groups.map((g) => ({ label: g.name, value: g.appeal * 100, text: share(g.appeal), tone: "yours" as const }))} />
        </Panel>
      </div>

      <Panel
        title="Campaign planner"
        lede="A campaign can carry a message: an issue, a voter group, or both. Money goes further on an issue that matters in the state and that voters believe is yours, aimed at a large group close to you. A poor fit wastes money. Use Estimate to see the engine's figures before you queue."
        aside={<Link href={act("campaign")}>Standing campaign plan</Link>}
      >
        <div className="table-wrap">
          <table>
            <thead><tr><th>State</th><th className="num">Vote now</th><th className="num">Since last election</th><th className="num">Organisation</th><th className="num">Room left</th><th>Best message here</th><th>Weakest message</th></tr></thead>
            <tbody>
              {v.states.map((s) => (
                <tr key={s.stateId}>
                  <td>{s.place}{s.inPlan && <div className="note">In your standing plan</div>}</td>
                  <td className="num">{share(s.support)}</td>
                  <td className="num">{swing(s.sinceElection)}</td>
                  <td className="num">{Math.round(s.organisation)}</td>
                  <td className="num">{money(s.campaignRoom)}</td>
                  <td className="small">{s.bestIssue.label} (×{s.bestIssue.fit.toFixed(2)}){s.bestGroup && `; ${s.bestGroup.label} (×${s.bestGroup.fit.toFixed(2)})`}</td>
                  <td className="small muted">{s.worstIssue.label} (×{s.worstIssue.fit.toFixed(2)})</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="note">×1.00 is a general campaign. The figure multiplies the campaign&apos;s effect on votes; the money spent is the same.</p>
        <CampaignPlanner
          gameId={gameId}
          rows={v.states.map((s) => ({
            stateId: s.stateId,
            place: s.place,
            note: `${share(s.support)} now, ${money(s.campaignRoom)} room left this year`,
            option: campaigns.find((o) => (o.action as { stateId: string }).stateId === s.stateId),
          }))}
        />
      </Panel>

      <Panel title="Candidate selection" lede="Before each election the party chooses how candidates are picked. Better candidates move your vote on election day; each approach shifts nominations between factions, and a faction that loses out may dispute the slate. If you never choose, local branches pick." aside={<Link href={act("party")}>Select candidates</Link>}>
        <FinTable
          head={["Election", "Status", "Options"]}
          rows={p.candidates.map((c) => ({
            label: <>{c.place} <span className="muted small">in {quarters(c.quartersToElection)}</span></>,
            cells: [
              c.chosen ? <Badge key="s" tone="good">Chosen: {c.chosen.approach}, quality {Math.round(c.chosen.quality)}{c.chosen.disputedBy ? `, disputed by ${c.chosen.disputedBy}` : ""}</Badge> : c.opensIn !== null ? `Opens in ${quarters(c.opensIn)}` : <Badge key="s" tone="warn">Open now</Badge>,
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

      <Panel title="Results" lede="The last election in each legislature where you stood, against the one before and against the polls the quarter before the vote.">
        {v.results.length === 0 ? <p className="muted">No election has been held since the game began.</p> : v.results.map((r) => (
          <div key={`${r.jurisdictionId}-${r.date}`} className="result">
            <h3>{r.place}, {r.date}</h3>
            <ul className="bullets small">{r.explanation.map((t, i) => <li key={i}>{t}</li>)}</ul>
            {r.byState.length > 0 && (
              <details className="figures">
                <summary>State by state</summary>
                <FinTable
                  head={["District", "Vote", "Change", "Seats", "Change"]}
                  rows={r.byState.map((s) => ({
                    label: s.place,
                    cells: [share(s.share), swing(s.previous === null ? null : s.share - s.previous), s.seats, s.previousSeats === null ? "—" : `${s.seats - s.previousSeats >= 0 ? "+" : "−"}${Math.abs(s.seats - s.previousSeats)}`],
                  }))}
                />
              </details>
            )}
          </div>
        ))}
      </Panel>
    </div>
  );
}
