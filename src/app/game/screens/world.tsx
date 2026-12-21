import Link from "next/link";
import { money, pct, worldView, type CountryView } from "../../../presentation/index";
import { Badge, Empty, FinTable, Ledger, Panel, ScreenHead, Timeline, share } from "../ui";
import type { ScreenProps } from "./common";

const relTone = (r: number) => (r > 15 ? "good" : r > -15 ? "neutral" : "bad");

function Country({ c }: { c: CountryView }) {
  return (
    <Panel title={c.name} lede={`${c.system} in the ${c.region}${c.neighbour ? ", a neighbour" : ""}. ${c.leader} has led since ${c.leaderSince} (${c.ruling}).${c.nextVote ? ` Next vote ${c.nextVote}.` : ""}`}>
      <div className="cols">
        <Ledger rows={[
          { label: "Relations with Veridia", value: <Badge tone={relTone(c.relations)}>{c.relationWord} ({c.relations >= 0 ? "+" : "−"}{Math.abs(c.relations).toFixed(0)})</Badge>, note: "From −100 (hostile) to +100 (close)." },
          { label: "Trust", value: `${c.trust.toFixed(0)}/100`, note: "Their confidence that Veridia keeps its word." },
          { label: "Strategic alignment", value: `${c.alignment >= 0 ? "+" : "−"}${Math.abs(c.alignment).toFixed(2)}`, note: "How alike the two countries' outlooks and systems are: about −1 (opposed) to +1 (aligned)." },
          { label: "Their tariff on Veridian goods", value: share(c.tariff, 1) },
          { label: "Stability", value: `${c.stability.toFixed(0)}/100` },
          { label: "Military strength", value: `${c.military.toFixed(0)}/100` },
        ]} />
        <Ledger rows={[
          { label: "Population", value: `${(c.population / 1e6).toFixed(1)}M` },
          { label: "GDP", value: money(c.gdp) },
          { label: "Growth / inflation / unemployment", value: `${pct(c.growth)} / ${pct(c.inflation)} / ${pct(c.unemployment)}` },
          { label: "Main industries", value: c.sectors.join(", ") },
          { label: "What it wants", value: c.interests.join(", ") },
          { label: "Outlook", value: `${c.outlook.trade}; ${c.outlook.security.toLowerCase()} on security` },
        ]} />
      </div>
      {c.status.length > 0 && <p className="small"><strong>Between it and Veridia:</strong> {c.status.join("; ")}.</p>}
      <h3>Its politics</h3>
      <FinTable head={["Group", "Support", "Leaning"]} rows={c.groups.map((g) => ({ label: <>{g.name}{g.governing && <> <Badge tone="brass">Governs</Badge></>}</>, cells: [share(g.share, 0), g.leaning] }))} />
      <p className="note">Member of: {c.organisations.join(", ") || "no organisations"}. Agreements: {c.agreements.join("; ") || "none"}.</p>
    </Panel>
  );
}

/** Veridia's place in the world: relations, trade, agreements, organisations, disputes and conflicts. */
export function World({ game, gameId, country }: ScreenProps & { country?: string }) {
  const w = worldView(game);
  const chosen = w.countries.find((c) => c.id === country) ?? null;
  const link = (id: string | null) => `/game/?id=${gameId}&view=world${id ? `&country=${id}` : ""}`;

  return (
    <div className="stack">
      <ScreenHead title="Veridia in the world">
        Foreign policy belongs to the federal government. Other countries have their own politics and interests: they answer offers in the next quarter, and parliament must ratify what is signed.{" "}
        <Link href={`/game/?id=${gameId}&view=actions&category=foreign`}>Foreign moves</Link>
      </ScreenHead>

      <nav className="picker" aria-label="Choose a country">
        <Link href={link(null)} aria-current={chosen ? undefined : "page"}>Overview</Link>
        {w.countries.map((c) => <Link key={c.id} href={link(c.id)} aria-current={c.id === chosen?.id ? "page" : undefined}>{c.name}</Link>)}
      </nav>

      {chosen ? <Country c={chosen} /> : (
        <>
          <div className="cols">
            <Panel title="Relations" lede="Select a country above for its politics, economy and interests.">
              <FinTable
                head={["Country", "Relations", "Trust", "Tariff", "System"]}
                rows={w.countries.map((c) => ({
                  label: <><Link href={link(c.id)}>{c.name}</Link>{c.status.length > 0 && <p className="note">{c.status.join("; ")}</p>}</>,
                  cells: [<Badge key="r" tone={relTone(c.relations)}>{c.relationWord}</Badge>, c.trust.toFixed(0), share(c.tariff, 1), <span key="s" className="small">{c.system}</span>],
                }))}
              />
            </Panel>
            <Panel title="The world economy" lede={`World demand for Veridia's exports is growing ${pct(w.exportMarketGrowth)} a year. Veridia: growth ${pct(w.veridia.growth)}, inflation ${pct(w.veridia.inflation)}.`}>
              <h3 style={{ marginTop: 0 }}>Commodity prices (100 = normal)</h3>
              <FinTable head={["Commodity", "Price", ""]} rows={w.commodities.map((c) => ({ label: c.name, cells: [c.price.toFixed(0), c.word] }))} />
              {w.healthEmergency && <p className="small"><Badge tone="bad">Health emergency</Badge> {w.healthEmergency}</p>}
            </Panel>
          </div>

          <Panel title="Trade" lede={`Exports ${money(w.trade.exports)}, imports ${money(w.trade.imports)} a year: a ${w.trade.balance >= 0 ? "surplus" : "deficit"} of ${money(Math.abs(w.trade.balance))}.`}>
            <FinTable
              head={["Partner", "Exports to", "Imports from", "Balance", "Share of exports", "Terms"]}
              rows={w.trade.rows.map((r) => ({ label: r.partner, cells: [money(r.exports), money(r.imports), <span key="b" className={r.balance >= 0 ? "good-text" : "bad-text"}>{r.balance >= 0 ? money(r.balance) : `−${money(-r.balance)}`}</span>, share(r.exportShare, 0), r.terms ?? "—"] }))}
            />
          </Panel>

          <div className="cols">
            <Panel title="Veridia's agreements" lede="Treaties in force or awaiting an answer or ratification.">
              {w.agreements.live.length === 0 ? <Empty title="No agreements">The federal government can propose trade deals, partnerships and more under Foreign moves.</Empty> : (
                <FinTable head={["Agreement", "Status", "Term"]} rows={w.agreements.live.map((a) => ({ label: <>{a.label}{a.terms && <p className="note">{a.terms}</p>}</>, cells: [<Badge key="s" tone={a.pending ? "warn" : "good"}>{a.status}</Badge>, <span key="t" className="small">{a.since}{a.term && `; ${a.term}`}</span>] }))} />
              )}
              {w.agreements.past.length > 0 && (
                <details className="figures"><summary>{w.agreements.past.length} past agreements</summary>
                  <FinTable head={["Agreement", "Outcome", "When"]} rows={w.agreements.past.map((a) => ({ label: a.label, cells: [a.status, a.since] }))} />
                </details>
              )}
            </Panel>
            <Panel title="Organisations">
              <FinTable head={["Organisation", "Kind", "Veridia"]} rows={w.organisations.map((o) => ({ label: <>{o.name}<p className="note">{o.members.join(", ")}</p></>, cells: [o.kind, o.veridiaMember ? <Badge key="m" tone="brass">Member</Badge> : "Not a member"] }))} />
            </Panel>
          </div>

          <div className="cols">
            <Panel title="Disputes and conflicts">
              {w.disputes.length === 0 && w.conflicts.length === 0 ? <p className="muted small">No disputes or conflicts.</p> : (
                <FinTable head={["Between", "Intensity", "Since"]} rows={[
                  ...w.conflicts.map((c) => ({ label: <><Badge tone="bad">Conflict</Badge> {c.between}</>, cells: [share(c.intensity, 0), c.since] })),
                  ...w.disputes.map((d) => ({ label: <>{d.between}<p className="note">Over {d.issue}</p></>, cells: [share(d.intensity, 0), d.since] })),
                ]} />
              )}
            </Panel>
            <Panel title="Developments abroad" lede="The last year, newest first.">
              <Timeline items={w.developments} empty={<p className="muted small">Nothing has happened abroad yet.</p>} />
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
