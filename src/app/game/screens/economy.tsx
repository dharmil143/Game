import Link from "next/link";
import { economyView, indicatorChanges, indicatorHistory, money, nationalServices, pct } from "../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, BarList, Delta, FinTable, Ledger, Meter, Panel, ScreenHead, share, unitValue } from "../ui";
import type { ScreenProps } from "./common";

/** The national economy: output, prices, jobs, demand, sectors, markets and public services, with history. */
export function Economy({ game, gameId }: ScreenProps) {
  const e = economyView(game);
  const h = indicatorHistory(game);
  const c = indicatorChanges(game);
  const services = nationalServices(game);
  const m = e.markets;
  const row = (k: string, note?: string, digits = 1) => ({ label: c[k]!.label, value: unitValue(c[k]!.unit, c[k]!.now, digits), delta: <Delta c={c[k]} />, note });

  return (
    <div className="stack">
      <ScreenHead title="The national economy">
        The economy runs on its own: the government moves it with taxes, spending and laws, slowly and never exactly.
        The central bank is independent. <Link href={`/game/?id=${gameId}&view=actions&category=budget`}>Budget moves</Link>
      </ScreenHead>

      <div className="cols">
        <Panel title="Headline figures" lede="This quarter, and the change on the quarter before.">
          <Ledger rows={[
            { label: "GDP (annual)", value: money(e.gdp), delta: <Delta c={c.gdp} />, note: "Everything produced in Veridia in a year, in today's dollars." },
            row("realGrowth", "Growth after inflation, at an annual rate.", 2),
            row("gdpPerCapita", "GDP divided by the population: a rough measure of living standards.", 0),
            row("unemployment", undefined, 2),
            row("inflation", "The central bank aims for 3%.", 2),
            { label: "Productivity", value: `${money(e.productivity)} a worker`, note: `Output per person in work (${(e.workers / 1e6).toFixed(2)}M people). It rises with investment and skills.` },
            row("policyRate", "Set by the independent central bank to steer inflation.", 2),
          ]} />
        </Panel>
        <div className="panel stack">
          <LineChart title="GDP, annual" series={[{ label: "GDP", points: h.gdp!.points }]} unit="$" />
          <LineChart title="Real growth, annualised" series={[{ label: "Growth", points: h.realGrowth!.points }]} unit="%" digits={2} zero />
        </div>
      </div>

      <div className="cols">
        <Panel title="Jobs and prices">
          <LineChart title="Unemployment and inflation, %" series={[{ label: "Unemployment", points: h.unemployment!.points, slot: 1 }, { label: "Inflation", points: h.inflation!.points, slot: 2 }, { label: "Central bank rate", points: h.policyRate!.points, slot: 7 }]} unit="%" />
        </Panel>
        <Panel title="Living standards">
          <LineChart title="GDP per person" series={[{ label: "GDP per person", points: h.gdpPerCapita!.points }]} unit="$" />
          <Ledger rows={e.macro.filter((r) => ["Output gap", "Price level", "World demand growth"].includes(r.label)).map((r) => ({ label: r.label, value: r.value, note: r.note }))} />
        </Panel>
      </div>

      <div className="cols">
        <Panel title="Where demand comes from" lede="GDP = consumer spending + investment + government purchases + exports − imports. Welfare and transfers are not purchases, so they are not in G.">
          <BarList rows={e.demand.map((d) => ({ label: `${d.label} (${d.code})`, value: d.share, text: `${money(d.amount)} · ${share(d.share)}`, tone: d.code === "M" ? ("bad" as const) : undefined }))} />
          <p className="note" style={{ marginTop: "0.6rem" }}>
            Trade balance (exports − imports): <strong className={e.tradeBalance.amount >= 0 ? "good-text" : "bad-text"}>{money(e.tradeBalance.amount)}</strong> a year, {share(e.tradeBalance.share, 2)} of GDP.{" "}
            <Link href={`/game/?id=${gameId}&view=world`}>Trade by partner</Link>
          </p>
        </Panel>
        <Panel title="Bond markets" lede="Lenders' confidence sets what the federation pays to borrow. It drifts toward a target that debt, deficits, inflation and instability pull down.">
          <Ledger rows={[
            { label: "Confidence", value: <><Meter value={m.confidence} /> {m.nervous && <Badge tone="bad">Nervous</Badge>}</>, note: `Heading toward ${m.target.toFixed(0)} (the target).` },
            { label: "Credit rating", value: m.rating },
            { label: "Federal borrowing rate", value: pct(m.borrowingRate, 2), note: `The central bank rate plus a risk premium of ${pct(m.spread, 2)}.` },
          ]} />
          <h3>What pulls the target down</h3>
          {m.drags.length === 0 ? <p className="muted small">Nothing at the moment.</p> : (
            <BarList rows={m.drags.map((d) => ({ label: d.label, value: d.points, text: `−${d.points.toFixed(1)} pts`, tone: "bad" as const }))} />
          )}
          {m.consolidation > 0.05 && <p className="note">Credit for cutting the deficit: +{m.consolidation.toFixed(1)} points.</p>}
          <div style={{ marginTop: "0.8rem" }}><LineChart title="Bond-market confidence" series={[{ label: "Confidence", points: h.marketConfidence!.points }]} unit="index" digits={0} height={150} /></div>
        </Panel>
      </div>

      <Panel title="Sectors" lede="Output, jobs and productivity by industry, nationwide. Laws and crises act on particular sectors.">
        <FinTable
          head={["Sector", "Output a year", "Share of GDP", "Workers", "Output per worker", "Growth"]}
          rows={e.sectors.map((s) => ({ label: s.label, cells: [money(s.output), share(s.share), `${(s.workers / 1e6).toFixed(2)}M`, money(s.productivity), <span key="g" className={s.growth >= 0 ? "good-text" : "bad-text"}>{pct(s.growth, 1)}</span>] }))}
        />
      </Panel>

      <div className="cols wide">
        <Panel title="Public services, nationwide" lede="The states run schools, hospitals, police and infrastructure; the federation helps pay through transfers and grants. Figures are out of 100, weighted by population.">
          <FinTable
            head={["Service", "Quality", "Capacity", "Satisfaction", "Spending (% of GDP)", "Gap between states"]}
            rows={services.map((s) => ({ label: s.label, cells: [s.quality.toFixed(0), s.capacity.toFixed(0), s.satisfaction.toFixed(0), share(s.funding), s.disparity === null ? "—" : s.disparity.toFixed(0)] }))}
            caption="Gap between states: the best state's quality minus the worst state's, in points."
          />
          <p className="note"><Link href={`/game/?id=${gameId}&view=states`}>Services and finances state by state</Link></p>
        </Panel>
        <Panel title="The electorate" lede={`Voters by group, now against the start of the game. Net migration this quarter: ${Math.round(e.electorate.migration).toLocaleString("en-US")} people.`}>
          <FinTable
            head={["Group", "At the start", "Now"]}
            rows={e.electorate.groups.map((g) => ({ label: g.name, cells: [share(g.opening), share(g.now)] }))}
          />
          <p className="note">Inequality index {e.electorate.inequality.toFixed(1)}{e.electorate.inequalityOpening !== null && ` (${e.electorate.inequalityOpening.toFixed(1)} at the start)`}: 0 is perfect equality.</p>
        </Panel>
      </div>
    </div>
  );
}
