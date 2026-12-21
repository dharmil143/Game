"use client";
/**
 * Found a party: identity, position, priorities, reach, how the founders build it, and its leader. The charter on
 * the right is the engine's own reading of the draft (the party founded in a preview world, in the browser).
 */
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { FoundingPreview } from "../presentation/founding";
import { foundPartyAction, previewFoundingAction } from "./client";

interface Props {
  states: Array<{ id: string; name: string }>;
  areas: Array<{ id: string; label: string }>;
  strategies: Array<{ id: string; name: string; text: string }>;
}

const lean = (v: number, left: string, right: string) => (Math.abs(v) < 0.1 ? "centre" : `${Math.abs(v) >= 0.5 ? "strongly " : Math.abs(v) < 0.25 ? "slightly " : ""}${v < 0 ? left : right}`);

function idFor(shortName: string): string {
  const base = shortName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+/, "").replace(/-+$/, "");
  return (base.length >= 2 ? base : `p-${base}`).slice(0, 16);
}

export function FoundingWizard({ states, areas, strategies }: Props) {
  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [scope, setScope] = useState<"regional" | "national">("regional");
  const [home, setHome] = useState(states[0]?.id ?? "");
  const [economic, setEconomic] = useState(0);
  const [social, setSocial] = useState(0);
  const [fiscal, setFiscal] = useState(0);
  const [priorities, setPriorities] = useState<string[]>([]);
  const [strategy, setStrategy] = useState("balanced");
  const [leader, setLeader] = useState("");
  const [seed, setSeed] = useState("veridia");
  const [preview, setPreview] = useState<FoundingPreview | null>(null);
  const [pending, setPending] = useState(false);
  const [founding, startFounding] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const seq = useRef(0);

  const party = useMemo(() => ({
    id: idFor(shortName),
    name: name.trim(),
    shortName: shortName.trim(),
    scope,
    homeStateId: scope === "regional" ? home : null,
    ideology: { economic, social },
    priorities,
    fiscalStance: fiscal,
    strategy,
    ...(leader.trim() ? { leaderName: leader.trim() } : {}),
  }), [name, shortName, scope, home, economic, social, priorities, fiscal, strategy, leader]);

  useEffect(() => {
    const mine = ++seq.current;
    setPending(true);
    const t = setTimeout(() => {
      void previewFoundingAction(party).then((p) => {
        if (mine !== seq.current) return;
        setPreview(p);
        setPending(false);
      });
    }, 350);
    return () => clearTimeout(t);
  }, [party]);

  const toggle = (a: string) => setPriorities((p) => (p.includes(a) ? p.filter((x) => x !== a) : p.length >= 5 ? p : [...p, a]));

  return (
    <form
      className="founding"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startFounding(async () => {
          try {
            router.push(`/game/?id=${await foundPartyAction(seed, party)}`);
          } catch (err) {
            setError(err instanceof Error ? err.message : String(err));
          }
        });
      }}
    >
      <div className="founding-steps">
        <fieldset>
          <legend><span className="step">1</span> Name</legend>
          <div className="form-row">
            <label className="grow">Party name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="e.g. Civic Renewal" required /></label>
            <label>Short name<input value={shortName} onChange={(e) => setShortName(e.target.value)} maxLength={8} placeholder="CIV" required style={{ width: "7rem" }} /></label>
          </div>
        </fieldset>

        <fieldset>
          <legend><span className="step">2</span> Where you stand</legend>
          <label className="slider">
            <span>Economy: <strong>{lean(economic, "left", "right")}</strong></span>
            <input type="range" min={-1} max={1} step={0.05} value={economic} onChange={(e) => setEconomic(Number(e.target.value))} aria-valuetext={lean(economic, "left", "right")} />
            <span className="ends"><span>State and redistribution</span><span>Markets and low taxes</span></span>
          </label>
          <label className="slider">
            <span>Society: <strong>{lean(social, "progressive", "conservative")}</strong></span>
            <input type="range" min={-1} max={1} step={0.05} value={social} onChange={(e) => setSocial(Number(e.target.value))} aria-valuetext={lean(social, "progressive", "conservative")} />
            <span className="ends"><span>Progressive</span><span>Conservative</span></span>
          </label>
          <label className="slider">
            <span>Public finances: <strong>{lean(fiscal, "spend more", "balance the books")}</strong></span>
            <input type="range" min={-1} max={1} step={0.05} value={fiscal} onChange={(e) => setFiscal(Number(e.target.value))} />
          </label>
        </fieldset>

        <fieldset>
          <legend><span className="step">3</span> What you campaign on <span className="muted small">({priorities.length} of up to 5)</span></legend>
          <p className="small muted">The first three become your founding faction&apos;s causes: the issues voters believe you on.</p>
          <div className="chips">
            {areas.map((a) => (
              <button key={a.id} type="button" className={`chip${priorities.includes(a.id) ? " on" : ""}`} aria-pressed={priorities.includes(a.id)} onClick={() => toggle(a.id)}
                disabled={!priorities.includes(a.id) && priorities.length >= 5}>
                {priorities.includes(a.id) && <span className="order">{priorities.indexOf(a.id) + 1}</span>}{a.label}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend><span className="step">4</span> Reach</legend>
          <div className="choice-row" role="radiogroup" aria-label="Reach">
            <label className={scope === "regional" ? "on" : ""}><input type="radio" name="scope" checked={scope === "regional"} onChange={() => setScope("regional")} /> <strong>Regional</strong><span className="small">One state first. Concentrated money and members; branches elsewhere come later.</span></label>
            <label className={scope === "national" ? "on" : ""}><input type="radio" name="scope" checked={scope === "national"} onChange={() => setScope("national")} /> <strong>National</strong><span className="small">Every state from day one, with the same resources spread thin.</span></label>
          </div>
          {scope === "regional" && (
            <label className="inline">Founding state <select value={home} onChange={(e) => setHome(e.target.value)}>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          )}
        </fieldset>

        <fieldset>
          <legend><span className="step">5</span> How the founders build it</legend>
          <div className="choice-row" role="radiogroup" aria-label="Founding strategy">
            {strategies.map((s) => (
              <label key={s.id} className={strategy === s.id ? "on" : ""}>
                <input type="radio" name="strategy" checked={strategy === s.id} onChange={() => setStrategy(s.id)} /> <strong>{s.name}</strong><span className="small">{s.text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend><span className="step">6</span> Leader and world</legend>
          <div className="form-row">
            <label className="grow">Founding leader<input value={leader} onChange={(e) => setLeader(e.target.value)} maxLength={40} placeholder="Leave blank for a generated name" /></label>
            <label>Seed<input name="seed" value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={64} style={{ width: "9rem" }} /></label>
          </div>
        </fieldset>
      </div>

      <aside className="charter" aria-live="polite">
        <div className="charter-head">
          <span className="charter-kind">Founding charter</span>
          <h3>{name.trim() || "Your new party"}{shortName.trim() && <span className="muted"> ({shortName.trim()})</span>}</h3>
        </div>
        {!preview ? <p className="muted small">Reading your draft…</p> : !preview.ok ? (
          <>
            <p className="small">Still needed:</p>
            <ul className="bullets small">{preview.problems.map((p) => <li key={p}>{p}</li>)}</ul>
          </>
        ) : (
          <div className={pending ? "stale" : undefined}>
            <dl className="charter-figures">
              <div><dt>Members</dt><dd>{preview.start!.members.toLocaleString("en-US")}</dd></div>
              <div><dt>Money</dt><dd>{preview.start!.cash}</dd></div>
              <div><dt>Opening vote</dt><dd>{(preview.start!.support * 100).toFixed(1)}%</dd></div>
              <div><dt>Credibility</dt><dd>{preview.start!.credibility}/100</dd></div>
            </dl>
            <h4>Voters your platform reaches</h4>
            <ul className="plain small reach">
              {preview.groups.slice(0, 4).map((g) => <li key={g.name}><span>{g.name}</span><span className="bar" style={{ width: `${Math.min(100, g.appeal * 300)}%` }} /><span className="num">{(g.appeal * 100).toFixed(0)}%</span></li>)}
            </ul>
            <p className="note">Share of each group that would choose you on policy alone, where you stand. The hardest to reach: {preview.groups.at(-1)?.name.toLowerCase()}.</p>
            {preview.rivals.length > 0 && (
              <>
                <h4>Nearest rivals</h4>
                <ul className="plain small">{preview.rivals.map((r) => <li key={r.name}>{r.name}, {r.distance}</li>)}</ul>
              </>
            )}
            <h4>Starting out</h4>
            <ul className="bullets small">{preview.consequences.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </div>
        )}
        <button type="submit" disabled={!preview?.ok || pending || founding}>{founding ? "Founding…" : "Found the party and begin"}</button>
        {error && <p className="error">{error}</p>}
      </aside>
    </form>
  );
}
