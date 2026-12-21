import Link from "next/link";
import { coalitionPlaces, coalitionView, formationView, place as placeName, type TermsView } from "../../../presentation/index";
import { NegotiationTable } from "../NegotiationTable";
import { AnswerMove, OptionMove, WhipChoice } from "../Moves";
import { AddMove } from "../QueueContext";
import type { Action } from "../../../simulation/model/types";
import { Badge, Empty, Ledger, Panel, PartyChip, ScreenHead, Timeline } from "../ui";
import { optionsOf, whipOption, type MoveScreenProps } from "./common";

/** The terms of an agreement or offer, in words. */
export function TermsCard({ t }: { t: TermsView }) {
  return (
    <Ledger rows={[
      { label: "Cabinet", value: <>{t.governing.map((p) => <PartyChip key={p.partyId} slot={p.slot} name={`${p.party} ${p.seats}`} you={p.isPlayer} />)}</>, note: `Formed by the ${t.formateur}` },
      ...(t.support.length ? [{ label: "Confidence and supply", value: <>{t.support.map((p) => <PartyChip key={p.partyId} slot={p.slot} name={`${p.party} ${p.seats}`} you={p.isPlayer} />)}</>, note: t.support.filter((p) => p.concession).map((p) => `${p.party}: concession on ${p.concession!.toLowerCase()}`).join("; ") || undefined }] : []),
      { label: "Seats", value: <>{t.seats.confidence} of {t.seats.total} <span className={t.seats.confidence >= t.seats.majority ? "good-text" : "bad-text"}>({t.seats.confidence >= t.seats.majority ? "majority" : "minority"})</span></>, note: `${t.seats.majority} needed` },
      { label: "Head of government", value: t.head, note: `${t.headParty} leader` },
      { label: "Posts", value: <ul className="plain small">{t.governing.map((p) => <li key={p.partyId}><strong>{p.party}:</strong> {p.portfolios.join(", ") || "none"}</li>)}</ul> },
      { label: "Programme", value: t.priorities.join(", ") },
      { label: "Budget", value: t.budget },
      { label: "Runs for", value: t.duration },
    ]} />
  );
}

/** Coalitions the player is part of or forming: the agreement, how partners feel, talks and renegotiation. */
export function Coalition({ game, gameId, options, place }: MoveScreenProps & { place?: string }) {
  const places = coalitionPlaces(game);
  const href = (p: string) => `/game/?id=${gameId}&view=coalition&place=${p}`;
  if (places.length === 0) {
    return (
      <div className="stack">
        <ScreenHead title="Coalition">Coalitions form after elections when no party wins a majority, and partners can be invited in later by renegotiating.</ScreenHead>
        <Empty title="You are not in a coalition or in talks">Your party neither governs with partners nor supports a government anywhere, and no talks are open where you hold seats. <Link href={`/game/?id=${gameId}&view=parliament`}>See each parliament</Link></Empty>
      </div>
    );
  }
  const j = places.includes(place ?? "") ? place! : places[0]!;
  const forming = formationView(game, j);
  const coalition = coalitionView(game, j);
  const propose = optionsOf(options, "proposeGovernment", (a) => a.terms.jurisdictionId === j)[0];
  const renegotiate = optionsOf(options, "renegotiate", (a) => a.terms.jurisdictionId === j)[0];
  const withdraw = optionsOf(options, "withdrawFromGovernment", (a) => a.jurisdictionId === j)[0];
  const confidence = optionsOf(options, "tableMotion", (a) => a.jurisdictionId === j && a.kind === "confidence")[0];
  const investiture = whipOption(options, { kind: "investiture", jurisdictionId: j });

  return (
    <div className="stack">
      <ScreenHead title="Coalition">
        What your party has agreed with others, how your partners feel about it, and the talks under way. Readings of other parties are your judgment, not certainties.
      </ScreenHead>
      {places.length > 1 && (
        <nav className="picker" aria-label="Legislature">
          {places.map((p) => <Link key={p} href={href(p)} aria-current={p === j ? "page" : undefined}>{placeName(game, p)}</Link>)}
        </nav>
      )}

      {forming && (
        <Panel title={`Government formation in ${forming.place}`} aside={<Badge tone="warn">Round {forming.round}</Badge>}
          lede={<>Talks since {forming.since}. {forming.roundsBeforeElection > 0 ? `${forming.roundsBeforeElection} more failed ${forming.roundsBeforeElection === 1 ? "round" : "rounds"} and a new election is called (unless one is due soon).` : "If this round fails, a new election is called (unless one is due soon)."}{forming.caretaker && ` Meanwhile a ${forming.caretaker} carries on.`}</>}>
          {forming.offers.length === 0 ? <p className="muted">No offers are on the table.</p> : (
            <div className="stack-sm">
              {forming.offers.map((o) => {
                const answer = optionsOf(options, "respondToOffer", (a) => a.agreementId === o.id)[0];
                return (
                  <div key={o.id} className="reading">
                    <div className="item-head">
                      <strong>Offer from the {o.from}</strong>
                      <span className="small muted">Made {o.made}; waiting on {o.awaiting.join(", ")}</span>
                    </div>
                    <TermsCard t={o.terms} />
                    {o.ifUnanswered && <p className="small muted">{o.ifUnanswered}</p>}
                    {o.awaitingYou && answer && <AnswerMove option={answer} yes="Accept this offer" no="Decline" />}
                  </div>
                );
              })}
            </div>
          )}
          {investiture && forming.offers.length > 0 && <div style={{ marginTop: "0.75rem" }}><WhipChoice option={investiture} label="Your whip on the investiture" /></div>}
        </Panel>
      )}

      {forming && propose && (
        <Panel title="Make your own proposal" lede="Build terms and see how each party reads them before you put them on the table. You may make one proposal per quarter here.">
          <NegotiationTable gameId={gameId} jurisdictionId={j} mode="formation" />
        </Panel>
      )}
      {forming && !propose && <p className="note">Your party cannot make a proposal here this quarter.</p>}

      {coalition && (
        <>
          <Panel title={`${coalition.kind} in ${coalition.place}`} aside={coalition.status === "caretaker" ? <Badge tone="warn">Caretaker</Badge> : <span className="muted">Agreement signed {coalition.signed}</span>}
            lede={coalition.playerRole === "lead" ? "Your party leads this government." : coalition.playerRole === "partner" ? `You sit in cabinet under the ${coalition.lead}.` : coalition.playerRole === "support" ? `You keep the ${coalition.lead} government in office on confidence and supply.` : undefined}>
            <TermsCard t={coalition.terms} />
          </Panel>

          <Panel title="Partners" lede="How each partner feels about the government, and what losing it would mean. Partners who are unhappy for long enough walk out.">
            {coalition.partners.length === 0 ? <p className="muted">This government has no partners.</p> : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Party</th><th>Role</th><th className="num">Seats</th><th className="num">Posts</th><th>Mood</th><th>If it left</th></tr></thead>
                  <tbody>
                    {coalition.partners.map((p) => (
                      <tr key={p.partyId} className={p.isPlayer ? "player" : undefined}>
                        <td><PartyChip slot={p.slot} name={p.party} you={p.isPlayer} /></td>
                        <td>{p.role === "support" ? "Confidence and supply" : "Cabinet partner"}</td>
                        <td className="num">{p.seats}</td>
                        <td className="num">{p.portfolios}</td>
                        <td><Badge tone={p.tone}>{p.mood}</Badge></td>
                        <td className="small">{p.without} seats with confidence: {p.stillMajority ? "still a majority" : <strong className="bad-text">the government loses its majority</strong>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {coalition.demands.length > 0 && (
            <Panel title="Partners' demands" yours={coalition.playerRole === "lead"} lede="An unhappy partner can press one demand between renegotiations. The lead party meets it (the agreement changes and the partner is pleased) or refuses (the partner is less happy). A demand left unanswered for two quarters lapses and costs more goodwill than a refusal. Answering uses no action slot.">
              <ul className="plain">
                {coalition.demands.map((d) => {
                  const answer = optionsOf(options, "answerDemand", (a) => a.demandId === d.id)[0];
                  return (
                    <li key={d.id} className="reading">
                      <div className="item-head"><strong>{d.party}: {d.what}</strong><span className="small muted">Raised {d.made}; {d.quartersLeft === 0 ? "lapses this quarter" : `answer within ${d.quartersLeft} ${d.quartersLeft === 1 ? "quarter" : "quarters"}`}</span></div>
                      {answer ? (
                        answer.problem ? <p className="note">{answer.problem}</p> : (
                          <span className="moves">
                            <AddMove action={{ ...(answer.action as Extract<Action, { type: "answerDemand" }>), accept: true }} label="Meet the demand" queuedLabel="Meeting it" />
                            <AddMove action={{ ...(answer.action as Extract<Action, { type: "answerDemand" }>), accept: false }} label="Refuse" queuedLabel="Refusing" secondary />
                          </span>
                        )
                      ) : <p className="note">{d.awaitingYou ? "You cannot answer this now." : `The ${coalition.lead} decides.`}</p>}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <div className="cols">
            <Panel title="Disagreements" lede="Government bills and budgets in the last two years where a partner did not vote with the lead party.">
              {coalition.disagreements.length === 0 ? <p className="muted">Partners have voted with the government every time.</p> : (
                <ul className="plain small">{coalition.disagreements.map((d, i) => <li key={i}><span className="muted">{d.date}</span> The {d.party} {d.how} on <em>{d.title}</em>.</li>)}</ul>
              )}
            </Panel>
            <Panel title="The coalition's record" lede="Walk-outs, renegotiations, partners' demands and how they were answered, newest first.">
              <Timeline items={coalition.changes} empty="No partner has left or rejoined, no demands have been made, and the terms have not been renegotiated." />
            </Panel>
          </div>

          {(renegotiate || withdraw || confidence) && (
            <Panel title="Managing the coalition">
              <div className="stack-sm">
                {withdraw && (
                  <div>
                    <OptionMove option={withdraw} />
                    <p className="note">{coalition.partners.find((p) => p.isPlayer)?.stillMajority === false ? "Without your seats the government becomes a minority and must win votes case by case." : "The government keeps a majority without you."} Walking out wrecks relations with the lead party for years, and leaving a government voters still approve of costs your party credibility.</p>
                  </div>
                )}
                {confidence && <OptionMove option={confidence} />}
              </div>
              {renegotiate && (
                <>
                  <h3 style={{ marginTop: "1rem" }}>Renegotiate the agreement</h3>
                  <p className="note">The same parties and head of government; posts, programme, budget and duration can change. Partners who refuse keep the current terms.</p>
                  <NegotiationTable gameId={gameId} jurisdictionId={j} mode="renegotiation" />
                </>
              )}
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
