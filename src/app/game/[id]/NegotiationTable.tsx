"use client";
/**
 * The coalition negotiating table. The player assembles terms (who joins, who heads the government, who holds which
 * portfolio, the programme, the budget commitment, concessions, duration) and the server answers with the engine's
 * verdict on the terms and the player's *reading* of each party: a party's answer as far as the player can tell,
 * its stated reasons and demands. Conceding a demand is done by the engine (`applyDemand`). Nothing is proposed
 * until the player queues the proposal, which the validator checks again when the quarter is played.
 *
 * This component only edits the form and shows answers; it computes no verdict, vote or valuation itself.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgreementTerms } from "../../../simulation/model/types";
import { negotiateAction, type NegotiationResult } from "../../actions";
import { AddMove } from "./QueueContext";
import { DivisionBar, PartyChip } from "./ui";

type Mode = "formation" | "renegotiation";

export function NegotiationTable({ gameId, jurisdictionId, mode }: { gameId: string; jurisdictionId: string; mode: Mode }) {
  const [res, setRes] = useState<NegotiationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const ask = useCallback((request: unknown) => {
    const mine = ++seq.current;
    setBusy(true);
    void negotiateAction(gameId, request).then((r) => {
      if (mine !== seq.current) return;
      // Keep the last good terms on screen if the server rejects an edit.
      setRes((prev) => (r.terms ? r : prev ? { ...prev, error: r.error } : r));
      setBusy(false);
    });
  }, [gameId]);

  useEffect(() => { ask({ op: "open", jurisdictionId, mode }); }, [ask, jurisdictionId, mode]);

  if (!res) return <p className="muted">Opening the talks…</p>;
  if (!res.terms || !res.view || !res.options) return <p className="note error">{res.error}</p>;
  const { terms, view, options } = res;
  const me = terms.formateurId;
  const edit = (patch: Partial<AgreementTerms>) => ask({ op: "assess", mode, terms: { ...terms, ...patch } });

  const roleOf = (p: string): "partner" | "support" | "out" => (terms.governingPartyIds.includes(p) ? "partner" : terms.supportPartyIds.includes(p) ? "support" : "out");
  const cycle = (p: string) => {
    const r = roleOf(p);
    const partners = terms.governingPartyIds.filter((x) => x !== me && x !== p);
    const support = terms.supportPartyIds.filter((x) => x !== p);
    if (r === "out") partners.push(p);
    else if (r === "partner") support.push(p);
    ask({ op: "draft", jurisdictionId, partners, support });
  };
  const togglePriority = (id: string) => {
    const has = terms.priorities.includes(id as never);
    if (!has && terms.priorities.length >= options.maxPriorities) return;
    edit({ priorities: has ? terms.priorities.filter((a) => a !== id) : [...terms.priorities, id as never] });
  };
  const governing = options.parties.filter((p) => terms.governingPartyIds.includes(p.partyId));
  const action = mode === "formation" ? { type: "proposeGovernment" as const, partyId: me, terms } : { type: "renegotiate" as const, partyId: me, terms };
  const s = view.terms.seats;

  return (
    <div className="table-layout" aria-busy={busy}>
      <div>
        {mode === "formation" && (
          <fieldset className="fieldset">
            <legend>Who is at the table</legend>
            <p className="note">Click a party to invite it into cabinet, click again to ask for confidence and supply only, and again to leave it out. The engine drafts a fair split of posts each time; adjust it below.</p>
            <div className="toggle-row">
              {options.parties.map((p) => {
                const r = p.isPlayer ? "partner" : roleOf(p.partyId);
                return (
                  <button key={p.partyId} type="button" className={`toggle${r === "support" ? " support" : ""}`} aria-pressed={r !== "out"} disabled={p.isPlayer || busy} onClick={() => cycle(p.partyId)}
                    title={p.isPlayer ? "Your party" : `${p.name}: ${p.relation}`}>
                    <span className="sw" style={{ background: `var(--s${p.slot})` }} aria-hidden />
                    {p.party} {p.seats}
                    <span className="small">{p.isPlayer ? "you" : r === "partner" ? "cabinet" : r === "support" ? "support" : p.relation.toLowerCase()}</span>
                  </button>
                );
              })}
            </div>
            <p className="small">
              Governing {s.governing} seats, with support {s.confidence} of {s.total}; {s.majority} needed.{" "}
              <strong className={s.confidence >= s.majority ? "good-text" : "bad-text"}>{s.confidence >= s.majority ? "A majority" : `${s.majority - s.confidence} short`}</strong>
            </p>
          </fieldset>
        )}

        {mode === "formation" && governing.length > 1 && (
          <fieldset className="fieldset">
            <legend>Head of government</legend>
            <div className="toggle-row">
              {governing.filter((p) => p.hasLeader).map((p) => (
                <button key={p.partyId} type="button" className="toggle" aria-pressed={terms.headPartyId === p.partyId} disabled={busy} onClick={() => edit({ headPartyId: p.partyId })}>{p.party}&apos;s leader</button>
              ))}
            </div>
          </fieldset>
        )}

        {governing.length > 1 && (
          <fieldset className="fieldset">
            <legend>Cabinet posts</legend>
            <div className="portfolio-grid">
              {options.portfolios.map((pf) => (
                <label key={pf} style={{ display: "contents" }}>
                  <span>{pf}</span>
                  <select value={terms.portfolios[pf] ?? ""} disabled={busy} onChange={(e) => edit({ portfolios: { ...terms.portfolios, [pf]: e.target.value } })}>
                    {governing.map((p) => <option key={p.partyId} value={p.partyId}>{p.party}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset className="fieldset">
          <legend>Programme ({terms.priorities.length} of up to {options.maxPriorities} priorities)</legend>
          <div className="toggle-row">
            {options.areas.map((a) => {
              const on = terms.priorities.includes(a.id as never);
              return (
                <button key={a.id} type="button" className="toggle" aria-pressed={on} disabled={busy} onClick={() => togglePriority(a.id)}
                  title={a.wantedBy.length ? `In the manifestos of: ${a.wantedBy.join(", ")}` : "No party here lists this"}>
                  {a.label}{a.wantedBy.length > 0 && <span className="small">{a.wantedBy.join(", ")}</span>}
                </button>
              );
            })}
          </div>
          <p className="note">Under each area: the parties whose manifestos list it. To add an area when the programme is full, remove one first.</p>
        </fieldset>

        <fieldset className="fieldset">
          <legend>Budget commitment</legend>
          {(["spendingChange", "taxChange"] as const).map((k) => (
            <label key={k} className="range-row">
              <span>{k === "spendingChange" ? "Spending" : "Revenue"}</span>
              <input type="range" min={-options.budgetLimit} max={options.budgetLimit} step={0.25} value={terms.budget[k]} disabled={busy}
                onChange={(e) => edit({ budget: { ...terms.budget, [k]: Number(e.target.value) } })} />
              <output>{terms.budget[k] >= 0 ? "+" : "−"}{Math.abs(terms.budget[k]).toFixed(2)} pts of GDP</output>
            </label>
          ))}
        </fieldset>

        {terms.supportPartyIds.length > 0 && (
          <fieldset className="fieldset">
            <legend>Concessions to support parties</legend>
            {terms.supportPartyIds.map((p) => {
              const party = options.parties.find((x) => x.partyId === p);
              return (
                <label key={p} className="range-row">
                  <span>{party?.party}</span>
                  <select value={terms.supportConcessions[p] ?? ""} disabled={busy}
                    onChange={(e) => {
                      const next = { ...terms.supportConcessions };
                      if (e.target.value) next[p] = e.target.value as never; else delete next[p];
                      edit({ supportConcessions: next });
                    }}>
                    <option value="">No concession</option>
                    {options.areas.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </label>
              );
            })}
          </fieldset>
        )}

        <fieldset className="fieldset">
          <legend>Duration</legend>
          <label className="range-row">
            <span>Quarters</span>
            <input type="range" min={1} max={Math.max(1, options.maxDuration)} step={1} value={terms.durationQuarters} disabled={busy} onChange={(e) => edit({ durationQuarters: Number(e.target.value) })} />
            <output>{view.terms.duration}</output>
          </label>
        </fieldset>
      </div>

      <div>
        <h3>How the parties read it</h3>
        <p className="note">
          This is your reading of each party, not a certainty: signals are clearer between parties that get on, and after each failed round of talks.
          {view.rounds > 0 && ` ${view.rounds} ${view.rounds === 1 ? "round has" : "rounds have"} failed so far.`}
        </p>
        {res.error && <p className="note error">{res.error}</p>}
        {view.problem && <p className="note error">The engine would not accept these terms as a proposal: {view.problem}.</p>}
        {view.readings.length === 0 && <p className="muted">No other party is part of these terms.</p>}
        {view.readings.map((r) => (
          <div key={r.partyId} className={`reading ${r.verdict}`}>
            <div className="item-head">
              <PartyChip slot={r.slot} name={r.party} />
              <span className="small muted">{r.role === "support" ? "Confidence and supply" : "Cabinet partner"} · {r.relation}</span>
            </div>
            <p><strong>{r.verdictText}</strong> <span className="small muted">({r.clarity.toLowerCase()})</span></p>
            {r.reasons.length > 0 && <ul className="plain small">{r.reasons.map((x) => <li key={x}>{x}</li>)}</ul>}
            {r.demands.length > 0 && (
              <ul className="plain small demands">
                {r.demands.map((d) => (
                  <li key={d.index}>
                    {d.text}{" "}
                    <button type="button" className="small secondary" disabled={busy} onClick={() => ask({ op: "concede", mode, terms, partyId: r.partyId, index: d.index })}>Concede this</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}

        {view.investiture && (
          <div style={{ marginTop: "1.25rem" }}>
            <h3>Investiture vote</h3>
            <DivisionBar d={view.investiture} expected label="If the parties vote as they stand now:" />
          </div>
        )}

        <div className="moves" style={{ marginTop: "1.25rem" }}>
          <AddMove action={action} label={mode === "formation" ? "Put this proposal to the parties" : "Propose these revised terms"} queuedLabel="Proposal queued" disabled={busy || !!view.problem} />
        </div>
        <p className="note">
          {mode === "formation"
            ? "Proposals are answered at the end of the quarter. If every party invited accepts, the investiture vote follows."
            : "Partners answer at the end of the quarter. If they refuse, the current agreement stands."}
        </p>
      </div>
    </div>
  );
}
