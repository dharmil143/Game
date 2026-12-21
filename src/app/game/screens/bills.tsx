import Link from "next/link";
import { billRows, billView, chamberOrder, chamberView, divisionSceneWords, divisionStage, place as placeName, type BillRow, type DivisionView } from "../../../presentation/index";
import { DivisionChamber } from "../three/DivisionChamber";
import { OptionMove, WhipChoice } from "../Moves";
import { Badge, DivisionBar, Empty, Ledger, Panel, ScreenHead, StageTrack } from "../ui";
import { optionsOf, whipOption, type MoveScreenProps } from "./common";

const FILTERS = [["all", "All"], ["pending", "Awaiting a vote"], ["passed", "Passed"], ["defeated", "Defeated or lapsed"], ["mine", "Your bills"]] as const;
type Filter = (typeof FILTERS)[number][0];

function keep(b: BillRow, f: Filter): boolean {
  switch (f) {
    case "pending": return b.pending;
    case "passed": return b.status === "enacted";
    case "defeated": return b.status === "rejected" || b.status === "lapsed";
    case "mine": return b.isPlayerSponsor;
    default: return true;
  }
}

const STATUS_TONE: Record<string, "good" | "bad" | "warn" | "neutral" | "brass"> = { introduced: "brass", enacted: "good", rejected: "bad", lapsed: "warn" };

/** One bill: its stages, what it would do, who stands where, and the moves open to the player on it. */
function BillDetail({ game, gameId, options, id }: MoveScreenProps & { id: string }) {
  const b = billView(game, id);
  if (!b) return <Empty title="No such bill">It may belong to another game. <Link href={`/game/?id=${gameId}&view=bills`}>All bills</Link></Empty>;
  const whip = b.pending ? whipOption(options, { kind: "bill", billId: b.id }) : undefined;
  const amend = optionsOf(options, "proposeAmendment", (a) => a.billId === b.id);
  const withdraw = optionsOf(options, "withdrawBill", (a) => a.billId === b.id)[0];
  /** The division acted out in the 3D chamber, seated as the house voted (or is forecast to). */
  const division = (d: DivisionView, forecast: boolean) => {
    const stage = divisionStage(chamberView(game, b.jurisdictionId), d, forecast ? `${b.id}:forecast` : b.id);
    return <DivisionChamber stage={stage} words={divisionSceneWords(b.title, stage, forecast)} />;
  };
  return (
    <div className="stack">
      <p className="small"><Link href={`/game/?id=${gameId}&view=bills&place=${b.jurisdictionId}`}>All bills in {b.place}</Link></p>
      <ScreenHead title={b.title}>{b.description}</ScreenHead>
      <Panel title="Stages" aside={<Badge tone={STATUS_TONE[b.status] ?? "neutral"}>{b.statusLabel}</Badge>} lede={b.pending ? `Introduced ${b.introduced}. Debate, amendments and the division all happen next quarter.` : b.outcome}>
        <StageTrack stages={b.stages} />
      </Panel>

      <div className="cols">
        <Panel title="The bill">
          <Ledger rows={[
            { label: "Sponsor", value: `${b.sponsor}`, note: b.kind },
            { label: "Legislature", value: b.place },
            { label: "Policy area", value: b.area },
            { label: "Minister or spokesperson responsible", value: b.responsible },
            { label: "Introduced", value: b.introduced },
            { label: "Takes effect", value: b.implementation },
            { label: "Cost", value: b.fiscal },
            ...(b.repeals ? [{ label: "Repeals", value: b.repeals }] : []),
          ]} />
        </Panel>
        <Panel title="What it changes">
          {b.effects.length ? <ul className="plain">{b.effects.map((e) => <li key={e}>{e}</li>)}</ul> : <p className="muted">No measurable effects recorded.</p>}
          {(b.benefits.length > 0 || b.disadvantages.length > 0) && (
            <div className="cols" style={{ marginTop: "0.75rem" }}>
              <div><h3>Case for</h3><ul className="plain small">{b.benefits.map((x) => <li key={x}>{x}</li>)}</ul></div>
              <div><h3>Case against</h3><ul className="plain small">{b.disadvantages.map((x) => <li key={x}>{x}</li>)}</ul></div>
            </div>
          )}
        </Panel>
      </div>

      {b.pending && (
        <Panel title="Next quarter's division" lede="The engine's forecast with every party voting its own view. Whips, amendments and events this quarter can change it.">
          {b.expected && <DivisionBar d={b.expected} expected />}
          {b.expected && division(b.expected, true)}
          <div style={{ marginTop: "0.75rem" }}>{whip ? <WhipChoice option={whip} /> : <p className="note">Your party has no vote in this legislature.</p>}</div>
          {withdraw && (
            <div style={{ marginTop: "0.75rem" }}>
              <OptionMove option={withdraw} label="Withdraw the bill" />
              <p className="note">Your party sponsors this bill. Withdrawing it avoids a defeat if the forecast is against you, at a small cost in credibility (larger for a government bill).</p>
            </div>
          )}
        </Panel>
      )}
      {b.division && (
        <Panel title="The division" lede={`Voted ${b.stages.find((s) => s.label === "Division")?.date ?? ""}.`}>
          <DivisionBar d={b.division} />
          {division(b.division, false)}
        </Panel>
      )}

      <Panel title="Amendments" lede="Each kind of amendment can be tabled once per bill. They are voted before the bill itself.">
        {b.amendments.length === 0 ? <p className="muted">None tabled.</p> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Amendment</th><th>Tabled by</th><th>Result</th></tr></thead>
            <tbody>{b.amendments.map((a, i) => <tr key={i}><td>{a.kind}</td><td>{a.party}</td><td>{a.status}</td></tr>)}</tbody>
          </table></div>
        )}
        {amend.length > 0 && <div className="stack-sm" style={{ marginTop: "0.75rem" }}>{amend.map((o) => <OptionMove key={o.key} option={o} />)}</div>}
      </Panel>

      {b.act && (
        <Panel title="The act in practice">
          <Ledger rows={[{ label: "Stage", value: b.act.stage }, { label: "Delivery", value: `${Math.round(b.act.delivery * 100)}%`, note: "How well it is being carried out" }]} />
        </Panel>
      )}
    </div>
  );
}

/** Every bill before any legislature, with filters, and the bills the player can introduce. */
export function Bills({ game, gameId, options, place, filter, bill }: MoveScreenProps & { place?: string; filter?: string; bill?: string }) {
  if (bill) return <BillDetail game={game} gameId={gameId} options={options} id={bill} />;
  const order = chamberOrder(game);
  const j = order.includes(place ?? "") ? place : undefined;
  const f: Filter = FILTERS.some(([k]) => k === filter) ? (filter as Filter) : "all";
  const rows = billRows(game, j).filter((b) => keep(b, f));
  const href = (p: string | undefined, fl: Filter) => `/game/?id=${gameId}&view=bills${p ? `&place=${p}` : ""}${fl !== "all" ? `&filter=${fl}` : ""}`;
  const introduce = optionsOf(options, "introduceBill", (a) => !j || a.jurisdictionId === j);
  const repeal = optionsOf(options, "introduceRepeal", (a) => !j || a.jurisdictionId === j);
  const budget = optionsOf(options, "setBudgetPackage", (a) => !j || a.jurisdictionId === j);
  const byPlace = [...new Set(introduce.map((o) => o.place))];

  return (
    <div className="stack">
      <ScreenHead title="Bills">
        Every bill follows the same path: introduced in one quarter, then debated, amended and voted the next. Passed bills take effect from their implementation date.
      </ScreenHead>
      <nav className="picker" aria-label="Legislature">
        <Link href={href(undefined, f)} aria-current={!j ? "page" : undefined}>All legislatures</Link>
        {order.map((x) => <Link key={x} href={href(x, f)} aria-current={x === j ? "page" : undefined}>{placeName(game, x)}</Link>)}
      </nav>
      <nav className="picker filters" aria-label="Filter">
        {FILTERS.map(([k, label]) => <Link key={k} href={href(j, k)} aria-current={k === f ? "page" : undefined}>{label}</Link>)}
      </nav>

      <Panel title={`${rows.length} ${rows.length === 1 ? "bill" : "bills"}`}>
        {rows.length === 0 ? <Empty title="No bills match">Try another filter or legislature.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Bill</th><th>Sponsor</th>{!j && <th>Legislature</th>}<th>Area</th><th>Introduced</th><th>Stage</th><th>Outcome</th><th>Cost</th></tr></thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id} className={b.isPlayerSponsor ? "player" : undefined}>
                    <td><Link href={`/game/?id=${gameId}&view=bills&bill=${b.id}`}>{b.title}</Link><div className="small muted">{b.kind}</div></td>
                    <td>{b.sponsor}</td>
                    {!j && <td>{b.place}</td>}
                    <td>{b.area}</td>
                    <td>{b.introduced}</td>
                    <td><Badge tone={STATUS_TONE[b.status] ?? "neutral"}>{b.statusLabel}</Badge></td>
                    <td className="small">{b.outcome}</td>
                    <td className="small">{b.fiscal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel id="introduce" title="Introduce a bill" lede="Bills your party can put before a legislature this quarter. Each uses an action slot; the vote comes next quarter.">
        {introduce.length + repeal.length + budget.length === 0 ? <Empty title="No bills you can introduce here">Your party needs seats in a legislature to introduce bills there.</Empty> : (
          <div className="stack-sm">
            {budget.map((o) => <OptionMove key={o.key} option={o} />)}
            {byPlace.map((p) => {
              const list = introduce.filter((o) => o.place === p);
              return (
                <details key={p} open={byPlace.length === 1}>
                  <summary><strong>{p}</strong> <span className="muted">({list.length} {list.length === 1 ? "bill" : "bills"})</span></summary>
                  <div className="stack-sm">{list.map((o) => <OptionMove key={o.key} option={o} />)}</div>
                </details>
              );
            })}
            {repeal.length > 0 && (
              <details>
                <summary><strong>Repeal an act</strong> <span className="muted">({repeal.length})</span></summary>
                <div className="stack-sm">{repeal.map((o) => <OptionMove key={o.key} option={o} />)}</div>
              </details>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
