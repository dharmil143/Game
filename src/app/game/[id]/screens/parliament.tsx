import Link from "next/link";
import { jurisdictionIds, legislatureOf } from "../../../../simulation/index";
import { legislatureView, type LegislatureView } from "../../../../presentation/index";
import { Badge, Panel, ScreenHead } from "../ui";
import type { ScreenProps } from "./common";

function Legislature({ v, gameId }: { v: LegislatureView; gameId: string }) {
  return (
    <Panel
      title={v.title}
      aside={<span className="muted">{v.totalSeats} seats, {v.majority} for a majority</span>}
      lede={v.formation ? <><Badge tone="warn">Coalition talks</Badge> Round {v.formation.round}, since {v.formation.since}. <Link href={`/game/${gameId}?view=actions&category=formation`}>Your offers</Link></> : undefined}
    >
      <div className="table-wrap">
        <table>
          <thead><tr><th>Party</th><th className="num">Seats</th><th style={{ width: "34%" }}><span className="sr-only">Share of seats</span></th><th>Role</th></tr></thead>
          <tbody>
            {v.seats.map((r) => (
              <tr key={r.partyId} className={r.isPlayer ? "player" : undefined}>
                <td>{r.name}</td>
                <td className="num">{r.seats}</td>
                <td><div className="seatbar" style={{ width: `${(r.seats / v.totalSeats) * 100}%` }} /></td>
                <td>{r.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note" style={{ marginTop: "0.5rem" }}>
        Government: {v.government}. {v.headTitle}: {v.head}{v.priorityLabel && ` (priority: ${v.priorityLabel})`}. Leader of the Opposition: {v.leaderOfOpposition}. Next election {v.nextElection}.
      </p>
    </Panel>
  );
}

/** Every legislature, starting with those where the player's party sits. */
export function Legislatures({ game, gameId }: ScreenProps) {
  const seated = jurisdictionIds(game).filter((j) => (legislatureOf(game, j).seats[game.playerPartyId] ?? 0) > 0);
  const others = jurisdictionIds(game).filter((j) => !seated.includes(j));
  return (
    <div className="stack">
      <ScreenHead title="Legislatures">
        Governments need the confidence of their legislature. Bills introduced this quarter are voted on next quarter. Your party is highlighted.
      </ScreenHead>
      <div className="cols">{seated.map((j) => <Legislature key={j} v={legislatureView(game, j)} gameId={gameId} />)}</div>
      {others.length > 0 && (
        <>
          <h2>Where you hold no seats</h2>
          <div className="cols">{others.map((j) => <Legislature key={j} v={legislatureView(game, j)} gameId={gameId} />)}</div>
        </>
      )}
    </div>
  );
}
