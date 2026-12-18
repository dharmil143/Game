"use client";
/**
 * Editors placed on the screens where the player reads about them: a campaign planner, a paid criticism campaign,
 * the annual budget package, a minister for a post, a shadow cabinet, and a breakaway. Each builds an action from an option the
 * engine's catalogue drafted on the server, asks the engine for its estimate, and queues it; the validator decides.
 */
import { useMemo, useState, useTransition } from "react";
import type { Action } from "../../../simulation/model/types";
import type { OptionView } from "../../../server/views";
import type { PersonRow, ReshufflePost, ShadowEditor } from "../../../presentation/people";
import type { BreakawayOption } from "../../../presentation/partySystem";
import { predictActionAction, type PredictionResult } from "../../actions";
import { Prediction, fieldOf, unitText, withField } from "./ActionsPanel";
import { AddMove } from "./QueueContext";

type Value = string | number | boolean | null;

/** Amount sliders and choice menus for one catalogue option, an estimate on request, and a queue button. */
function OptionEditor({ gameId, option, queueLabel, fields }: { gameId: string; option: OptionView; queueLabel: string; fields?: string[] }) {
  const [draft, setDraft] = useState<Action>(option.action);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [busy, start] = useTransition();
  const show = (f: string) => !fields || fields.includes(f);
  const change = (field: string, value: Value) => {
    setDraft((d) => withField(d, field, value));
    setPrediction(null);
  };
  if (option.problem) return <p className="note">Not open now: {option.problem}</p>;
  return (
    <div className="editor">
      {option.amounts.filter((r) => show(r.field)).map((r) => {
        const v = Number(fieldOf(draft, r.field) ?? 0);
        return (
          <label key={r.field}>
            <span>{r.label}: <strong>{unitText(r.unit, v)}</strong> <span className="muted">({r.minText} to {r.maxText})</span></span>
            <input type="range" min={r.min} max={r.max} step={r.step} value={v} onChange={(e) => change(r.field, Number(e.target.value))} />
          </label>
        );
      })}
      {option.choices.filter((c) => show(c.field)).map((c) => {
        const v = fieldOf(draft, c.field);
        const index = Math.max(0, c.options.findIndex((o) => o.value === v));
        return (
          <label key={c.field}>
            {c.label}
            <select value={index} onChange={(e) => change(c.field, c.options[Number(e.target.value)]!.value)}>
              {c.options.map((o, i) => <option key={i} value={i}>{o.text}</option>)}
            </select>
          </label>
        );
      })}
      <div className="moves">
        <button type="button" className="secondary small" disabled={busy} onClick={() => start(async () => setPrediction(await predictActionAction(gameId, draft)))}>Estimate</button>
        <AddMove action={draft} label={queueLabel} />
      </div>
      <Prediction result={prediction} busy={busy} />
    </div>
  );
}

/** One row per state: amount, issue and voter group, with the engine's estimate. */
export function CampaignPlanner({ gameId, rows }: { gameId: string; rows: Array<{ stateId: string; place: string; note: string; option: OptionView | undefined }> }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="plain planner">
      {rows.map((r) => (
        <li key={r.stateId}>
          <div className="option-head">
            <span><strong>{r.place}</strong> <span className="muted small">{r.note}</span></span>
            {r.option && !r.option.problem
              ? <button type="button" className="secondary small" aria-expanded={open === r.stateId} onClick={() => setOpen(open === r.stateId ? null : r.stateId)}>{open === r.stateId ? "Close" : "Plan a campaign"}</button>
              : <span className="note">{r.option?.problem ?? "No campaign possible here now."}</span>}
          </div>
          {open === r.stateId && r.option && <OptionEditor gameId={gameId} option={r.option} queueLabel="Queue this campaign" />}
        </li>
      ))}
    </ul>
  );
}

/** A paid campaign against the government: pick the area, set the amount, see the estimate (impact and risks). */
export function CriticismPanel({ gameId, options }: { gameId: string; options: OptionView[] }) {
  const open = options.filter((o) => !o.problem);
  const [key, setKey] = useState(open[0]?.key ?? "");
  const option = open.find((o) => o.key === key);
  if (open.length === 0) return <p className="note">{options[0]?.problem ? `Not open now: ${options[0].problem}` : "No paid campaign is possible here now."}</p>;
  return (
    <div className="stack-sm">
      <label className="variant">
        Area to attack
        <select value={key} onChange={(e) => setKey(e.target.value)}>
          {open.map((o) => <option key={o.key} value={o.key}>{o.label.replace(/^Spend \S+ attacking the .+? government on /, "")}</option>)}
        </select>
      </label>
      {option && <OptionEditor key={option.key} gameId={gameId} option={option} queueLabel="Queue this campaign" />}
    </div>
  );
}

/** The annual budget package: totals and a department to favour, with the engine's estimate of the effects. */
export function PackageEditor({ gameId, option }: { gameId: string; option: OptionView }) {
  return <OptionEditor gameId={gameId} option={option} queueLabel="Queue this budget" />;
}

const personText = (p: PersonRow) => `${p.name}: competence ${p.competence}, experience ${p.experience}, performance ${p.performance}${p.faction ? `, ${p.faction}` : ""}${p.holds ? ` (now ${p.holds})` : ""}`;

/** Choose a minister for one post. */
export function ReshufflePicker({ post, jurisdictionId, partyId }: { post: ReshufflePost; jurisdictionId: string; partyId: string }) {
  const usable = post.candidates.filter((c) => !c.problem);
  const [id, setId] = useState(usable[0]?.id ?? "");
  if (usable.length === 0) return <span className="note">{post.candidates[0]?.problem ?? "No one else can take this post."}</span>;
  const action: Action = { type: "appointMinister", partyId, jurisdictionId, portfolio: post.portfolio, politicianId: id };
  return (
    <span className="moves">
      <select aria-label={`New ${post.portfolio} minister`} value={id} onChange={(e) => setId(e.target.value)}>
        {usable.map((c) => <option key={c.id} value={c.id}>{personText(c)}</option>)}
      </select>
      <AddMove action={action} label="Appoint" queuedLabel="Appointment queued" secondary />
    </span>
  );
}

/** Pick each spokesperson; the engine rejects duplicates and anyone outside the party's pool. */
export function ShadowCabinetEditor({ editor, jurisdictionId, partyId }: { editor: ShadowEditor; jurisdictionId: string; partyId: string }) {
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries(editor.posts.flatMap((p) => (p.current ? [[p.portfolio, p.current]] : []))));
  const byId = useMemo(() => new Map(editor.pool.map((p) => [p.id, p])), [editor.pool]);
  const counts = new Map<string, number>();
  for (const id of Object.values(picks)) counts.set(id, (counts.get(id) ?? 0) + 1);
  const duplicates = [...counts].filter(([, n]) => n > 1).map(([id]) => byId.get(id)?.name ?? "someone");
  const appointments = Object.fromEntries(Object.entries(picks).filter(([, id]) => id));
  const action: Action = { type: "appointShadowCabinet", partyId, jurisdictionId, appointments };
  return (
    <div className="stack-sm">
      <div className="table-wrap">
        <table>
          <thead><tr><th>Post</th><th>Minister</th><th className="num">Their skill</th><th>Your spokesperson</th><th className="num">Skill</th><th className="num">Performance</th><th className="num">Experience</th></tr></thead>
          <tbody>
            {editor.posts.map((p) => {
              const chosen = picks[p.portfolio] ? byId.get(picks[p.portfolio]!) : undefined;
              const stronger = chosen && p.minister ? chosen.skill - p.minister.skill : null;
              return (
                <tr key={p.portfolio}>
                  <td>{p.portfolio}</td>
                  <td className="small">{p.minister ? `${p.minister.name} (${p.minister.party})` : "—"}</td>
                  <td className="num">{p.minister?.skill ?? "—"}</td>
                  <td>
                    <select aria-label={`Spokesperson for ${p.portfolio}`} value={picks[p.portfolio] ?? ""} onChange={(e) => setPicks((x) => ({ ...x, [p.portfolio]: e.target.value }))}>
                      <option value="">No one (the leader speaks)</option>
                      {editor.pool.map((c) => <option key={c.id} value={c.id}>{c.name} (skill {c.skill}{c.faction ? `, ${c.faction}` : ""})</option>)}
                    </select>
                  </td>
                  <td className={`num${stronger === null ? "" : stronger >= 0 ? " good-text" : " bad-text"}`}>{chosen?.skill ?? "—"}</td>
                  <td className="num">{chosen?.performance ?? "—"}</td>
                  <td className="num">{chosen?.experience ?? "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {duplicates.length > 0 && <p className="error small">{duplicates.join(", ")} {duplicates.length === 1 ? "is" : "are"} picked for more than one post; the engine will reject this.</p>}
      <div className="moves"><AddMove action={action} label="Queue this shadow cabinet" queuedLabel="Shadow cabinet queued" /></div>
      <p className="note">Skill is competence and charisma together. Green: your spokesperson is at least as skilled as the minister, so your questions in that area land harder; red: the minister has the edge. Without a spokesperson, your leader answers for every area.</p>
    </div>
  );
}

/**
 * Leading a faction out to found a new party: the faction, the new party's names (suggested, editable), what would
 * go with it, the engine's estimate, and a confirmation before it can be queued, since it cannot be undone.
 */
export function BreakawayEditor({ gameId, partyId, options, note }: { gameId: string; partyId: string; options: BreakawayOption[]; note: string }) {
  const open = options.filter((o) => !o.problem);
  const [factionId, setFactionId] = useState(open[0]?.factionId ?? "");
  const chosen = options.find((o) => o.factionId === factionId);
  const [name, setName] = useState(chosen?.name ?? "");
  const [shortName, setShortName] = useState(chosen?.shortName ?? "");
  const [sure, setSure] = useState(false);
  const [prediction, setPrediction] = useState<PredictionResult | null>(null);
  const [busy, start] = useTransition();
  if (!open.length) return <p className="note">No faction can lead a breakaway now{options[0]?.problem ? `: ${options[0].problem}` : "."}</p>;
  const pick = (id: string) => {
    const o = options.find((x) => x.factionId === id);
    setFactionId(id);
    if (o) { setName(o.name); setShortName(o.shortName); }
    setPrediction(null);
    setSure(false);
  };
  const action: Action = { type: "leadBreakaway", partyId, factionId, name: name.trim(), shortName: shortName.trim() };
  const valid = name.trim().length >= 3 && name.trim().length <= 60 && shortName.trim().length >= 2 && shortName.trim().length <= 8;
  return (
    <div className="editor">
      <label>
        Faction to lead out
        <select value={factionId} onChange={(e) => pick(e.target.value)}>
          {options.map((o) => <option key={o.factionId} value={o.factionId} disabled={!!o.problem}>{o.faction} ({Math.round(o.strength * 100)}% of the party){o.problem ? " (not possible)" : ""}</option>)}
        </select>
      </label>
      <div className="row-2">
        <label>New party name <input value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setPrediction(null); }} /></label>
        <label>Short name <input value={shortName} maxLength={8} onChange={(e) => { setShortName(e.target.value); setPrediction(null); }} /></label>
      </div>
      {chosen && (
        <ul className="plain small">
          <li>Seats it would take: {chosen.seats.length ? chosen.seats.map((x) => `${x.seats} in ${x.place}`).join(", ") : "none"}</li>
          <li>{chosen.politicians} politicians without office go with it; recruits fill the rest</li>
          <li>{chosen.members.toLocaleString("en-US")} members and ${chosen.cash.toLocaleString("en-US")} to start</li>
          <li>Expected national vote about {(chosen.vote * 100).toFixed(1)}%</li>
        </ul>
      )}
      <p className="note">{note}</p>
      <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> I understand this cannot be undone</label>
      <div className="moves">
        <button type="button" className="secondary small" disabled={busy || !valid} onClick={() => start(async () => setPrediction(await predictActionAction(gameId, action)))}>Estimate</button>
        <AddMove action={action} label="Queue the breakaway" queuedLabel="Breakaway queued" disabled={!sure || !valid} />
      </div>
      <Prediction result={prediction} busy={busy} />
    </div>
  );
}
