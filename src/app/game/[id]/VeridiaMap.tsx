/**
 * The map of Veridia as SVG: each state a link, filled by the layer the presentation layer chose, with its name,
 * the layer's reading, and markers for your branches, crises and elections close at hand. Display only: shapes,
 * fills and words all arrive from mapView.
 */
import type { CSSProperties } from "react";
import Link from "next/link";
import type { MapFill, MapView } from "../../../presentation/index";

/** A fill as CSS, through the tokens: party slots toned toward the ground, scales mixed from the ground up. */
export function fillOf(f: MapFill): string {
  if (f.kind === "party") return `color-mix(in oklab, var(--s${f.slot}) 72%, var(--color-paper))`;
  if (f.kind === "scale") {
    const share = Math.round(8 + f.value * 78);
    return `color-mix(in oklab, ${f.tone === "brass" ? "var(--color-accent)" : "var(--color-no)"} ${share}%, var(--color-paper-3))`;
  }
  return "var(--color-paper-3)";
}

export function VeridiaMap({ map, hrefFor, selected, compact = false, title }: { map: MapView; hrefFor: (stateId: string) => string; selected?: string | null; compact?: boolean; title: string }) {
  const chosen = map.states.find((s) => s.id === selected);
  return (
    <svg viewBox={map.viewBox} className={`map${compact ? " compact" : ""}`} role="group" aria-label={title}>
      <path className="shallows" d={map.coast} aria-hidden />
      <path className="landmass" d={map.coast} aria-hidden />
      {map.states.map((s, i) => (
        <Link key={s.id} href={hrefFor(s.id)} className="map-state" aria-label={`${s.name}: ${s.caption}`} aria-current={s.id === selected ? "true" : undefined} style={{ "--i": i } as CSSProperties}>
          <path className="shape" d={s.d} style={{ fill: fillOf(s.fill) }} />
        </Link>
      ))}
      {chosen && <path className="selected-outline" d={chosen.d} aria-hidden />}
      <g className="map-labels" aria-hidden>
        {map.states.map((s) => (
          <g key={s.id} transform={`translate(${s.label[0]} ${s.label[1]})`}>
            <text className="state-name" y={compact ? 0 : -10}>{s.name}</text>
            {!compact && <text className="state-caption" y={14}>{s.caption}</text>}
            <g transform={`translate(0 ${compact ? 22 : 38})`}>
              {s.crisis && <circle className={`crisis-ring${s.crisis.severe ? " severe" : ""}`} r={compact ? 14 : 11} />}
              <circle className={`capital${s.yourBranch ? " yours" : ""}`} r={compact ? 7 : 5} />
              {s.electionSoon && <rect className="ballot" x={compact ? 14 : 11} y={compact ? -7 : -5} width={compact ? 14 : 10} height={compact ? 14 : 10} transform={`rotate(45 ${compact ? 21 : 16} 0)`} />}
            </g>
          </g>
        ))}
      </g>
    </svg>
  );
}

/** The key: party colours or the scale's two ends, then the markers. */
export function MapLegend({ legend }: { legend: MapView["legend"] }) {
  return (
    <div className="map-legend">
      {legend.kind === "parties" ? (
        <div className="legend">
          {legend.items.map((p) => <span key={p.name}><span className="sw" style={{ background: `color-mix(in oklab, var(--s${p.slot}) 72%, var(--color-paper))` }} aria-hidden />{p.name}{p.you ? " (you)" : ""}</span>)}
          <span><span className="sw" style={{ background: "var(--color-paper-3)" }} aria-hidden />No government</span>
        </div>
      ) : (
        <div className="scale-key">
          <span>{legend.title}</span>
          <span className="scale-low">{legend.low}</span>
          <span className={`scale-bar ${legend.tone}`} aria-hidden />
          <span>{legend.high}</span>
        </div>
      )}
      <div className="marker-key small">
        <span><svg viewBox="-8 -8 16 16" aria-hidden><circle className="capital yours" r={5} /></svg>Your branch</span>
        <span><svg viewBox="-8 -8 16 16" aria-hidden><circle className="capital" r={5} /></svg>Capital</span>
        <span><svg viewBox="-8 -8 16 16" aria-hidden><rect className="ballot" x={-4} y={-4} width={8} height={8} transform="rotate(45)" /></svg>Election within a year</span>
        <span><svg viewBox="-12 -12 24 24" aria-hidden><circle className="crisis-ring still" r={9} /></svg>Crisis</span>
      </div>
    </div>
  );
}
