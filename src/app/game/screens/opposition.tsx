import Link from "next/link";
import { chamberOrder, oppositionView, orderPaper, shadowEditor } from "../../../presentation/index";
import { CriticismPanel, ShadowCabinetEditor } from "../Pickers";
import { OptionMove } from "../Moves";
import { Badge, Empty, Ledger, Panel, ScreenHead } from "../ui";
import { optionsOf, type MoveScreenProps } from "./common";
import { BusinessRow } from "./parliament";

/** The opposition bench: the shadow cabinet against the ministers, where the government is weak, and the tools to hold it to account. */
export function Opposition({ game, gameId, options, place }: MoveScreenProps & { place?: string }) {
  const benches = chamberOrder(game).filter((j) => oppositionView(game, j).inOpposition);
  const href = (p: string) => `/game/?id=${gameId}&view=opposition&place=${p}`;
  if (benches.length === 0) {
    return (
      <div className="stack">
        <ScreenHead title="Opposition">Parties outside government question ministers, scrutinise spending and table motions.</ScreenHead>
        <Empty title="You are not in opposition anywhere">Your party governs or supports the government wherever it holds seats. <Link href={`/game/?id=${gameId}&view=government`}>See your governments</Link></Empty>
      </div>
    );
  }
  const j = benches.includes(place ?? "") ? place! : benches[0]!;
  const v = oppositionView(game, j);
  const questions = optionsOf(options, "askQuestion", (a) => a.jurisdictionId === j);
  const scrutiny = optionsOf(options, "scrutinizeSpending", (a) => a.jurisdictionId === j);
  const motions = optionsOf(options, "tableMotion", (a) => a.jurisdictionId === j && a.kind !== "confidence");
  const noConfidence = motions.filter((o) => (o.action as { kind: string }).kind === "noConfidence");
  const otherMotions = motions.filter((o) => (o.action as { kind: string }).kind !== "noConfidence");
  const shadow = optionsOf(options, "appointShadowCabinet", (a) => a.jurisdictionId === j);
  const criticism = optionsOf(options, "criticismCampaign", (a) => a.jurisdictionId === j);
  const business = orderPaper(game, j);
  const swing = v.poll - v.lastResult;

  return (
    <div className="stack">
      <ScreenHead title="Opposition">
        Holding the government to account: questions and scrutiny wear down its approval, motions put it on the record, and a no-confidence vote can bring it down.
      </ScreenHead>
      {benches.length > 1 && (
        <nav className="picker" aria-label="Legislature">
          {benches.map((x) => <Link key={x} href={href(x)} aria-current={x === j ? "page" : undefined}>{oppositionView(game, x).place}</Link>)}
        </nav>
      )}

      <div className="cols">
        <Panel title={`Your position in ${v.place}`} yours aside={v.official ? <Badge tone="brass">Official opposition</Badge> : undefined}>
          <Ledger rows={[
            { label: "Your poll here", value: `${v.poll.toFixed(1)}%`, note: `Last election ${v.lastResult.toFixed(1)}%`, delta: <span className={swing >= 0 ? "good-text" : "bad-text"}> ({swing >= 0 ? "+" : "−"}{Math.abs(swing).toFixed(1)})</span> },
            { label: "Government", value: v.government.kind ?? "None", note: v.government.kind ? `${v.government.margin >= 0 ? `${v.government.margin} seats above` : `${-v.government.margin} seats short of`} a majority with its supporters` : undefined },
            { label: "Government approval", value: `${Math.round(v.government.approval)}%` },
            ...(v.government.partners.length ? [{ label: "Its partners", value: <ul className="plain small">{v.government.partners.map((p) => <li key={p.party}>{p.party}: {p.mood.toLowerCase()}</li>)}</ul>, note: "As far as can be told from outside" }] : []),
          ]} />
        </Panel>
        <Panel title="Where the government is weak" lede="Areas where public services, the economy or the deficit are going badly. Questions hit hardest where the government is failing and your spokesperson outclasses the minister.">
          {v.weaknesses.length === 0 ? <p className="muted">The government is not clearly failing in any area right now.</p> : (
            <ul className="plain">{v.weaknesses.map((w) => <li key={w.area}><Badge tone={w.tone}>{w.word}</Badge> {w.area}</li>)}</ul>
          )}
          {v.bestQuestion && <p className="note">Your strongest line of questioning now: <strong>{v.bestQuestion}</strong>.</p>}
        </Panel>
      </div>

      <Panel title="Shadow cabinet" lede="Your spokespeople against the ministers they shadow. Performance out of 100; 50 is ordinary.">
        {v.shadow.length === 0 ? <p className="muted">No shadow cabinet appointed; your leader speaks on every area.</p> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Post</th><th>Your spokesperson</th><th className="num">Performance</th><th>Minister</th><th className="num">Performance</th></tr></thead>
              <tbody>
                {v.shadow.map((s) => (
                  <tr key={s.portfolio}>
                    <td>{s.portfolio}</td>
                    <td>{s.name}</td>
                    <td className="num">{s.performance}</td>
                    <td>{s.against}</td>
                    <td className="num">{s.ministerPerformance ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {shadow[0] && (shadow[0].problem ? <p className="note">Not open now: {shadow[0].problem}</p> : (
          <details style={{ marginTop: "0.75rem" }}>
            <summary><strong>Choose your shadow cabinet</strong> <span className="muted">(uses an action slot)</span></summary>
            <div style={{ marginTop: "0.5rem" }}>
              <ShadowCabinetEditor editor={shadowEditor(game, j)} jurisdictionId={j} partyId={game.playerPartyId} />
              <div style={{ marginTop: "0.5rem" }}><OptionMove option={shadow[0]} label="Or let the engine pick the best available" /></div>
            </div>
          </details>
        ))}
      </Panel>

      <Panel title="Scrutiny" lede="Each uses an action slot this quarter.">
        <div className="stack-sm">
          {scrutiny.map((o) => <OptionMove key={o.key} option={o} />)}
          {questions.length > 0 && (
            <details open>
              <summary><strong>Ask a question</strong> <span className="muted">({questions.length} areas)</span></summary>
              <div className="moves" style={{ marginTop: "0.5rem" }}>{questions.map((o) => <OptionMove key={o.key} option={o} compact />)}</div>
            </details>
          )}
          {criticism.length > 0 && (
            <details>
              <summary><strong>Pay for a criticism campaign</strong> <span className="muted">(party money; uses an action slot)</span></summary>
              <p className="small" style={{ marginTop: "0.5rem" }}>Advertising against the government&apos;s record in one area. It lands hardest where the record really is poor; attacking a strong record wastes money and can make your party look opportunistic. The estimate shows the expected impact; the outcome is not certain.</p>
              <CriticismPanel gameId={gameId} options={criticism} />
            </details>
          )}
        </div>
      </Panel>

      <Panel title="Motions" lede="Tabled this quarter, voted next quarter.">
        <div className="stack-sm">
          {noConfidence.map((o) => <OptionMove key={o.key} option={o} />)}
          {otherMotions.length > 0 && (
            <details>
              <summary><strong>Opposition motions and inquiries</strong> <span className="muted">({otherMotions.length})</span></summary>
              <div className="moves" style={{ marginTop: "0.5rem" }}>{otherMotions.map((o) => <OptionMove key={o.key} option={o} compact />)}</div>
            </details>
          )}
        </div>
        {v.motions.length > 0 && (
          <>
            <h3 style={{ marginTop: "1rem" }}>Your motions</h3>
            <ul className="plain small">{v.motions.map((m, i) => <li key={i}><span className="muted">{m.date}</span> {m.title}: {m.status}{m.result ? ` (${m.result})` : ""}</li>)}</ul>
          </>
        )}
      </Panel>

      <Panel title="Upcoming votes" aside={<Link href={`/game/?id=${gameId}&view=parliament&place=${j}`}>Parliament</Link>}>
        {business.length === 0 ? <p className="muted">Nothing is due for a vote next quarter.</p> : <ul className="plain business">{business.map((i, k) => <BusinessRow key={k} item={i} options={options} gameId={gameId} />)}</ul>}
      </Panel>
    </div>
  );
}
