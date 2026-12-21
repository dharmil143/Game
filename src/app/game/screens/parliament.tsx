import Link from "next/link";
import { billRows, chamber3dView, chamberOrder, chamberView, orderPaper, type BusinessItem, type ChamberView } from "../../../presentation/index";
import { ChamberStage } from "../three/ChamberStage";
import type { WhipTarget } from "../../../simulation/index";
import type { OptionView } from "../../../browser/views";
import { WhipChoice } from "../Moves";
import { Badge, DivisionBar, Empty, Ledger, Panel, PartyChip, ScreenHead, SeatStrip } from "../ui";
import { whipOption, type MoveScreenProps } from "./common";

function targetOf(i: BusinessItem): WhipTarget | null {
  if (i.billId) return { kind: "bill", billId: i.billId };
  if (i.motionId) return { kind: "motion", motionId: i.motionId };
  if (i.kind === "investiture") return { kind: "investiture", jurisdictionId: i.jurisdictionId };
  return null;
}

const KIND_WORDS: Record<BusinessItem["kind"], string> = { bill: "Bill", budget: "Budget", motion: "Motion", investiture: "Investiture", election: "Election" };

/** One item of business: what it is, the engine's forecast of the division, and the player's whip. */
export function BusinessRow({ item, options, gameId, showPlace = false }: { item: BusinessItem; options: OptionView[]; gameId: string; showPlace?: boolean }) {
  const target = targetOf(item);
  const whip = target ? whipOption(options, target) : undefined;
  return (
    <li>
      <div className="item-head">
        <span>
          {item.critical ? <Badge tone="bad">{KIND_WORDS[item.kind]}</Badge> : <Badge>{KIND_WORDS[item.kind]}</Badge>}{" "}
          {item.billId ? <Link href={`/game/?id=${gameId}&view=bills&bill=${item.billId}`}><strong>{item.title}</strong></Link> : <strong>{item.title}</strong>}
          {showPlace && <span className="muted"> · {item.place}</span>}
        </span>
        <span className="small muted">Decided {item.decided}</span>
      </div>
      <p className="small">{item.detail}</p>
      {item.expected && <DivisionBar d={item.expected} expected label="If every party votes its own view:" />}
      {whip && <WhipChoice option={whip} />}
    </li>
  );
}

function Summary({ c, gameId }: { c: ChamberView; gameId: string }) {
  const g = c.government;
  const gov = c.blocks.filter((b) => b.side === "lead" || b.side === "partner");
  const support = c.blocks.filter((b) => b.side === "support");
  return (
    <Ledger rows={[
      {
        label: "Government",
        value: g.status === "none" ? "None" : <>{gov.map((b) => <PartyChip key={b.partyId} slot={b.slot} name={b.shortName} you={b.isPlayer} />)}{g.status === "caretaker" && <Badge tone="warn">Caretaker</Badge>}</>,
        note: g.kind ? `${g.kind === "majority" ? "Majority" : "Minority"} government since ${g.since}` : undefined,
      },
      ...(support.length ? [{ label: "Confidence and supply", value: <>{support.map((b) => <PartyChip key={b.partyId} slot={b.slot} name={b.shortName} you={b.isPlayer} />)}</>, note: "Back the government on confidence and the budget without sitting in cabinet" }] : []),
      {
        label: "Confidence seats", value: <>{g.confidenceSeats} of {c.totalSeats} <span className={g.margin >= 0 ? "good-text" : "bad-text"}>({g.margin >= 0 ? `${g.margin} above` : `${-g.margin} short of`} a majority)</span></>,
        note: `${c.majority} seats are a majority`,
      },
      { label: g.headTitle, value: g.head, note: g.priority ? `Priority: ${g.priority}` : undefined },
      { label: "Government approval", value: `${Math.round(g.approval)}%` },
      { label: "Leader of the Opposition", value: c.opposition.party ? <>{c.opposition.leader} <span className="muted">({c.opposition.party})</span></> : "None" },
      { label: "Next election", value: c.nextElection, note: c.quartersToElection <= 4 ? `${c.quartersToElection} ${c.quartersToElection === 1 ? "quarter" : "quarters"} away` : undefined },
      { label: "Your party", value: c.playerRole, note: c.cabinet.length ? <Link href={`/game/?id=${gameId}&view=government&place=${c.jurisdictionId}`}>Cabinet</Link> : undefined },
    ]} />
  );
}

/** A legislature: who sits where, who governs, and the business it decides next quarter. */
export function Parliament({ game, gameId, options, place }: MoveScreenProps & { place?: string }) {
  const order = chamberOrder(game);
  const j = order.includes(place ?? "") ? place! : order[0]!;
  const c = chamberView(game, j);
  const business = orderPaper(game, j);
  const bills = billRows(game, j).slice(0, 6);
  const href = (extra: string) => `/game/?id=${gameId}&view=${extra}`;

  return (
    <div className="stack">
      <ScreenHead title="Parliament">
        Governments live on the confidence of their legislature. Bills introduced and motions tabled this quarter are debated, amended and voted next quarter.
      </ScreenHead>
      <nav className="picker" aria-label="Legislature">
        {order.map((x) => (
          <Link key={x} href={href(`parliament&place=${x}`)} aria-current={x === j ? "page" : undefined}>{chamberView(game, x).place}</Link>
        ))}
      </nav>

      <Panel
        title={c.title}
        aside={<span className="muted">{c.totalSeats} seats</span>}
        lede={c.formation ? <><Badge tone="warn">Coalition talks</Badge> Round {c.formation.round}, since {c.formation.since}; {c.formation.offers} {c.formation.offers === 1 ? "offer" : "offers"} on the table. <Link href={href(`coalition&place=${j}`)}>Go to the talks</Link></> : undefined}
      >
        <ChamberStage chamber={c} view={chamber3dView(c)}>
          <SeatStrip blocks={c.blocks} total={c.totalSeats} majority={c.majority} label={`Seats in the ${c.title}`} />
          <p className="note">Government side first, underlined in dark; opposition parties are paler. The brass line marks a majority.</p>
        </ChamberStage>
        <div className="table-wrap">
          <table>
            <caption className="sr-only">Seats by party</caption>
            <thead><tr><th>Party</th><th className="num">Seats</th><th>Role</th></tr></thead>
            <tbody>
              {c.blocks.map((b) => (
                <tr key={b.partyId} className={b.isPlayer ? "player" : undefined}>
                  <td><PartyChip slot={b.slot} name={b.shortName} /> <span className="muted">{b.name}</span></td>
                  <td className="num">{b.seats}</td>
                  <td>{b.role}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="cols">
        <Panel title="Government and opposition">
          <Summary c={c} gameId={gameId} />
        </Panel>
        <Panel title="Order paper" lede="Votes taken next quarter. The forecasts are the engine's, with every party voting its own view; moves this quarter can change them." aside={<Link href={href(`bills&place=${j}`)}>Bills</Link>}>
          {business.length === 0 ? (
            <Empty title="Nothing is due for a vote next quarter">Introduce a bill or table a motion this quarter and it is decided next quarter. <Link href={href(`bills&place=${j}#introduce`)}>Introduce a bill</Link></Empty>
          ) : (
            <ul className="plain business">{business.map((i, k) => <BusinessRow key={k} item={i} options={options} gameId={gameId} />)}</ul>
          )}
        </Panel>
      </div>

      <Panel title="Recent bills" aside={<Link href={href(`bills&place=${j}`)}>All bills in {c.place}</Link>}>
        {bills.length === 0 ? <Empty title="No bills yet">No party has introduced a bill here.</Empty> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Bill</th><th>Sponsor</th><th>Introduced</th><th>Stage</th><th>Outcome</th></tr></thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className={b.isPlayerSponsor ? "player" : undefined}>
                    <td><Link href={href(`bills&bill=${b.id}`)}>{b.title}</Link></td>
                    <td>{b.sponsor}</td>
                    <td>{b.introduced}</td>
                    <td>{b.statusLabel}</td>
                    <td className="small">{b.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
