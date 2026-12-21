import Link from "next/link";
import { jurisdictionIds, type JurisdictionId } from "../../../simulation/index";
import { budgetView, indicatorChanges, indicatorHistory, money, place, policyRows, statusLabel, type PolicyRow } from "../../../presentation/index";
import { LineChart } from "../Chart";
import { Badge, Delta, FinTable, Ledger, Panel, ScreenHead, share } from "../ui";
import { PackageEditor } from "../Pickers";
import { optionsOf, type MoveScreenProps } from "./common";

const signedMoney = (v: number) => (v >= 0 ? money(v) : `−${money(-v)}`);

/** A government's budget: taxes, departments, the quarter's accounts, debt and the laws that cost money. */
export function Budget({ game, gameId, options, place: requested }: MoveScreenProps & { place?: string }) {
  const ids = jurisdictionIds(game);
  const j: JurisdictionId = ids.includes(requested as JurisdictionId) ? (requested as JurisdictionId) : "federal";
  const b = budgetView(game, j);
  const federal = b.level === "federal";
  const q = b.quarter;
  const revenueTotal = b.taxes.reduce((s, t) => s + t.revenue, 0);
  const spendingTotal = b.departments.reduce((s, d) => s + d.annual, 0);
  const role = statusLabel(game, game.playerPartyId, j);
  const policies = policyRows(game, j).filter((p) => p.stage !== "expired" && p.stage !== "repealed");
  const pkg = optionsOf(options, "setBudgetPackage", (a) => a.jurisdictionId === j)[0];

  const accounts = federal
    ? [
        { label: "Tax revenue", cells: [money(q.revenue)] },
        { label: "Programme spending (departments)", cells: [`−${money(q.programmeSpending)}`], kind: "sub" as const },
        { label: q.transfersLabel, cells: [`−${money(q.transfers)}`], kind: "sub" as const },
        { label: "Aid and dues paid abroad", cells: [`−${money(q.abroad)}`], kind: "sub" as const },
        { label: "Interest on the debt", cells: [`−${money(q.interest)}`], kind: "sub" as const },
      ]
    : [
        { label: "Tax revenue", cells: [money(q.revenue)] },
        { label: q.transfersLabel, cells: [money(q.transfers)] },
        { label: "Programme spending (departments)", cells: [`−${money(q.programmeSpending)}`], kind: "sub" as const },
        { label: "Interest on the debt", cells: [`−${money(q.interest)}`], kind: "sub" as const },
      ];

  return (
    <div className="stack">
      <ScreenHead title={federal ? "The federal budget" : `${b.place} state budget`}>
        {federal
          ? "The federation taxes incomes, profits and spending, pays for defence, welfare and national programmes, and sends money to the states."
          : "States raise some taxes of their own, run schools, hospitals, police and roads, and depend on federal transfers for the rest."}{" "}
        Your party here: <strong>{role}</strong>. {role === "leads the government" ? <Link href={`/game/?id=${gameId}&view=actions&category=budget`}>Change this budget</Link> : "Only the governing party sets the budget; others can propose amendments or scrutinise it."}
      </ScreenHead>

      <nav className="picker" aria-label="Choose a government">
        {ids.map((id) => <Link key={id} href={`/game/?id=${gameId}&view=budget&place=${id}`} aria-current={id === j ? "page" : undefined}>{place(game, id)}</Link>)}
      </nav>

      {pkg && (
        <Panel title="Next year's budget" yours lede={`The annual budget bill is due. Set how far total spending and revenue move (percentage points of GDP) and which department, if any, gets the extra money or is spared cuts. Today the deficit is ${share(q.deficitToGdp, 2)} of GDP and debt ${share(b.debtToGdp)}. Estimate shows the change to the yearly balance and how parliament is expected to vote: a defeated budget is a test of confidence.`}>
          <PackageEditor gameId={gameId} option={pkg} />
        </Panel>
      )}

      <div className="cols">
        <Panel title="At a glance" lede={`Against ${federal ? "national" : `${b.place}'s`} GDP of ${money(b.gdp)} a year.`}>
          <Ledger rows={[
            { label: "Revenue", value: share(b.revenueRatio), note: "Tax collected as a share of GDP." },
            { label: "Programme spending", value: share(b.spendingRatio), note: "Departments' budgets as a share of GDP (transfers and interest not included)." },
            { label: "Deficit (annualised)", value: <span className={q.deficit > 0 ? "bad-text" : "good-text"}>{share(q.deficitToGdp, 2)}</span>, note: q.deficit > 0 ? "Spending above revenue: the gap is borrowed." : "Revenue above spending: debt is paid down.", delta: federal ? <Delta c={indicatorChanges(game).deficitToGdp} digits={2} /> : undefined },
            { label: "Debt", value: money(b.debt) },
            { label: "Debt / GDP", value: share(b.debtToGdp), delta: federal ? <Delta c={indicatorChanges(game).debtToGdp} /> : undefined },
            ...(b.consolidatedSpending !== null ? [{ label: "All government spending, a quarter", value: money(b.consolidatedSpending), note: "Federal plus state spending, with transfers between them counted once." }] : []),
          ]} />
        </Panel>
        <Panel title="The quarter's accounts" lede={`${q.label}. The engine books budgets each quarter; figures are dollars for the quarter.`}>
          <FinTable head={["", "$ this quarter"]} rows={[
            ...accounts,
            { label: q.deficit >= 0 ? "Deficit (borrowed)" : "Surplus", cells: [<span key="d" className={q.deficit > 0 ? "bad-text" : "good-text"}>{signedMoney(-q.deficit)}</span>], kind: "total" as const },
          ]} />
          {federal && q.transfers > 0 && <p className="note">Transfers to the states are paid once and counted once: each state&apos;s budget shows them as transfers received.</p>}
        </Panel>
      </div>

      {federal ? (
        <div className="cols">
          <Panel title="Debt"><LineChart title="Federal debt, % of GDP" series={[{ label: "Debt / GDP", points: indicatorHistory(game).debtToGdp!.points }]} unit="%" /></Panel>
          <Panel title="Deficit"><LineChart title="Federal deficit, % of GDP (annualised; below zero is a surplus)" series={[{ label: "Deficit / GDP", points: indicatorHistory(game).deficitToGdp!.points }]} unit="%" digits={2} zero /></Panel>
        </div>
      ) : (
        <p className="note">Quarter-by-quarter history is recorded for the federation only; state budgets show the latest quarter.</p>
      )}

      <div className="cols">
        <Panel title="Revenue by tax" lede="Rates are set in the budget. Each tax yields its rate times its base, and the base moves with the economy.">
          <FinTable
            head={["Tax", "Rate", "Base a year", "Yield a year", "% of GDP", "Share"]}
            rows={[
              ...b.taxes.map((t) => ({ label: t.label, cells: [share(t.rate), money(t.base), money(t.revenue), share(t.shareOfGdp, 2), share(t.revenue / (revenueTotal || 1), 0)] })),
              { label: "All taxes", cells: ["", "", money(revenueTotal), share(revenueTotal / b.gdp, 1), "100%"], kind: "total" as const },
            ]}
          />
        </Panel>
        <Panel title="Spending by department" lede={federal ? "Welfare is paid to households: a transfer, not a government purchase." : "What the state spends on the services it runs."}>
          <FinTable
            head={["Department", "% of GDP", "$ a year", "Share"]}
            rows={[
              ...b.departments.map((d) => ({ label: d.label, cells: [share(d.ofGdp, 2), money(d.annual), share(d.annual / (spendingTotal || 1), 0)] })),
              { label: "All departments", cells: [share(b.spendingRatio, 1), money(spendingTotal), "100%"], kind: "total" as const },
            ]}
          />
        </Panel>
      </div>

      <Panel title="Laws that change this budget" lede="Enacted acts phase in, run, and can expire. Their cost is part of the spending and revenue above.">
        {policies.length === 0 ? <p className="muted small">No acts in force or in preparation here.</p> : <PolicyTable rows={policies} />}
      </Panel>
    </div>
  );
}

export function PolicyTable({ rows, limit = 12 }: { rows: PolicyRow[]; limit?: number }) {
  const table = (list: PolicyRow[]) => (
    <FinTable
      head={["Act", "Stage", "Phased in", "Net cost a year", "Cost so far"]}
      rows={list.map((p) => ({
        label: <>{p.title} <span className="muted small">({p.area}, enacted {p.enacted})</span></>,
        note: p.timeline,
        cells: [<Badge key="s" tone={p.stage === "inForce" ? "good" : p.stage === "phasingIn" ? "brass" : "neutral"}>{p.stageLabel}</Badge>, share(p.strength, 0), p.netCost >= 0 ? money(p.netCost) : `raises ${money(-p.netCost)}`, money(p.costSoFar)],
      }))}
    />
  );
  return (
    <>
      {table(rows.slice(0, limit))}
      {rows.length > limit && (
        <details className="figures"><summary>{rows.length - limit} more acts</summary>{table(rows.slice(limit))}</details>
      )}
    </>
  );
}
