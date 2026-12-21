import Link from "next/link";
import { money, pct, policyRows, responsibilities, stateEconomyView, stateRows, statusLabel } from "../../../presentation/index";
import { Badge, BarList, FinTable, Ledger, Meter, Panel, ScreenHead, share } from "../ui";
import { PolicyTable } from "./budget";
import type { ScreenProps } from "./common";

/** The eight states: who governs, how they are doing, what they pay for, and what the federation does instead. */
export function States({ game, gameId, place }: ScreenProps & { place?: string }) {
  const rows = stateRows(game);
  const chosen = rows.find((r) => r.id === place) ? place! : null;
  const link = (id: string | null) => `/game/?id=${gameId}&view=states${id ? `&place=${id}` : ""}`;

  return (
    <div className="stack">
      <ScreenHead title="The states">
        Veridia is a federation. Each state has its own legislature, government, budget and elections, and runs most public services.
      </ScreenHead>
      <nav className="picker" aria-label="Choose a state">
        <Link href={link(null)} aria-current={chosen ? undefined : "page"}>All states</Link>
        {rows.map((r) => <Link key={r.id} href={link(r.id)} aria-current={r.id === chosen ? "page" : undefined}>{r.name}</Link>)}
      </nav>
      {chosen ? <StateDetail {...{ game, gameId }} id={chosen} /> : <Overview {...{ game, gameId }} />}
    </div>
  );
}

function Overview({ game, gameId }: ScreenProps) {
  const r = responsibilities();
  return (
    <>
      <Panel title="State by state" lede="Select a state above for its economy, services and finances.">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>State</th><th className="num">Population</th><th className="num">GDP</th><th className="num">Unemployment</th><th className="num">Growth</th><th className="num">Debt / GDP</th><th>Government</th><th>Chief Minister</th><th className="num">Approval</th><th>Your role</th><th>Next election</th></tr>
            </thead>
            <tbody>
              {stateRows(game).map((s) => (
                <tr key={s.id}>
                  <td><Link href={`/game/?id=${gameId}&view=states&place=${s.id}`}>{s.name}</Link></td>
                  <td className="num">{s.population}</td><td className="num">{s.gdp}</td><td className="num">{s.unemployment}</td>
                  <td className="num">{s.growth}</td><td className="num">{s.debtToGdp}</td><td>{s.government}</td><td>{s.chiefMinister}</td>
                  <td className="num">{s.approval}</td><td className="small">{statusLabel(game, game.playerPartyId, s.id)}</td><td>{s.nextElection}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Who does what" lede="The constitution divides the work. A government can only legislate, spend and tax in its own fields; where both may act, both often do.">
        <div className="cols three">
          {r.areas.map((g) => (
            <div key={g.level}>
              <h3 style={{ marginTop: 0 }}>{g.level}</h3>
              <ul className="bullets small">{g.areas.map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          ))}
        </div>
        {r.independent.length > 0 && <p className="note">Neither level controls {r.independent.join(", ").toLowerCase()}: it belongs to the independent central bank.</p>}
        <div className="cols" style={{ marginTop: "0.8rem" }}>
          <div>
            <h3>Departments each level funds</h3>
            <FinTable head={["Department", "Federal", "States"]} rows={r.departments.map((d) => ({ label: d.label, cells: [d.federal ? "Yes" : "No", d.state ? "Yes" : "No"] }))} />
          </div>
          <div>
            {r.taxes.map((t) => (
              <div key={t.level}>
                <h3>{t.level} taxes</h3>
                <ul className="bullets small">{t.taxes.map((x) => <li key={x}>{x}</li>)}</ul>
              </div>
            ))}
            <p className="note">The federation shares its revenue with the states through equalisation transfers and targeted grants.</p>
          </div>
        </div>
      </Panel>
    </>
  );
}

function StateDetail({ game, gameId, id }: ScreenProps & { id: string }) {
  const s = stateEconomyView(game, id)!;
  const row = stateRows(game).find((r) => r.id === id)!;
  const b = s.budget;
  const role = statusLabel(game, game.playerPartyId, id);
  const policies = policyRows(game, id).filter((p) => p.stage !== "expired" && p.stage !== "repealed");
  return (
    <>
      <div className="cols">
        <Panel title={s.name} yours={role === "leads the government"} lede={`${row.government}. Chief Minister ${row.chiefMinister}. Next election ${row.nextElection}. Your party here: ${role}.`}>
          <Ledger rows={[
            { label: "GDP (annual)", value: money(s.gdp) },
            { label: "GDP per resident", value: money(s.perResident) },
            { label: "Real growth", value: pct(s.growth, 2) },
            { label: "Output gap", value: pct(s.outputGap * 100, 2), note: "Negative: slack and joblessness. Positive: overheating." },
            { label: "Unemployment", value: pct(s.unemployment, 2), note: `The rate the state settles at with no slack is about ${pct(s.naturalUnemployment, 1)}.` },
            { label: "Relations with the federation", value: `${s.federalRelations >= 0 ? "+" : "−"}${Math.abs(s.federalRelations).toFixed(0)}`, note: "From −100 to +100. The warmer they are, the readier the state is to join federal programmes; below zero it may resist federal laws." },
            { label: "Government approval", value: row.approval },
          ]} />
        </Panel>
        <Panel title="State finances" aside={<Link href={`/game/?id=${gameId}&view=budget&place=${id}`}>Full budget</Link>} lede={b.quarter.label}>
          <Ledger rows={[
            { label: "Revenue", value: share(b.revenueRatio), note: "Own taxes as a share of the state's GDP." },
            { label: "Transfers from the federation", value: money(b.quarter.transfers), note: "Equalisation and grants this quarter." },
            { label: "Programme spending", value: share(b.spendingRatio) },
            { label: b.quarter.deficit >= 0 ? "Deficit (annualised)" : "Surplus (annualised)", value: <span className={b.quarter.deficit > 0 ? "bad-text" : "good-text"}>{share(Math.abs(b.quarter.deficitToGdp), 2)}</span> },
            { label: "Debt", value: `${money(b.debt)} (${share(b.debtToGdp)} of GDP)` },
          ]} />
          <h3>Where the money goes</h3>
          <BarList rows={b.departments.map((d) => ({ label: d.label, value: d.annual, text: money(d.annual) }))} />
        </Panel>
      </div>

      <Panel title="Public services" lede="Run by the state. Out of 100. Spending is the share of the state's GDP; efficiency above 1 means each dollar goes further than usual.">
        <FinTable
          head={["Service", "Quality", "Capacity", "Satisfaction", "Spending", "Efficiency"]}
          rows={s.services.map((v) => ({ label: v.label, cells: [<Meter key="q" value={v.quality} />, v.capacity.toFixed(0), v.satisfaction.toFixed(0), share(v.funding, 1), v.efficiency.toFixed(2)] }))}
        />
      </Panel>

      <div className="cols">
        <Panel title="Where demand comes from">
          <BarList rows={s.demand.map((d) => ({ label: `${d.label} (${d.code})`, value: d.share, text: `${money(d.amount)} · ${share(d.share)}`, tone: d.code === "M" ? ("bad" as const) : undefined }))} />
        </Panel>
        <Panel title="Industries" lede="Laws in force push particular sectors; the last column is that push, in points of annual growth.">
          <FinTable
            head={["Sector", "Output", "Share", "Growth", "Push from laws"]}
            rows={s.sectors.map((x) => ({ label: x.label, cells: [money(x.output), share(x.share), pct(x.growth, 1), x.policyEffect === 0 ? "—" : <Badge key="p" tone={x.policyEffect > 0 ? "good" : "bad"}>{x.policyEffect > 0 ? "+" : "−"}{Math.abs(x.policyEffect).toFixed(2)} pts</Badge>] }))}
          />
        </Panel>
      </div>

      <Panel title={`Laws in ${s.name}`} lede="State acts in force or being prepared.">
        {policies.length === 0 ? <p className="muted small">No state acts in force or in preparation.</p> : <PolicyTable rows={policies} />}
      </Panel>
    </>
  );
}
