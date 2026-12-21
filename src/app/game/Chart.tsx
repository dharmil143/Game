"use client";
/**
 * A line chart for recorded history (one or more series on one axis), with a crosshair tooltip on hover or
 * keyboard focus, direct labels at the line ends, a legend for two or more series and a table of the figures.
 * The points arrive from src/presentation (turn records); this component only draws them.
 */
import { useId, useState } from "react";

export interface ChartSeries {
  label: string;
  points: Array<{ date: string; value: number }>;
  /** Categorical slot 1–8 (fixed per entity, never by rank). */
  slot?: number;
  yours?: boolean;
}

type Unit = "%" | "$" | "index" | "people";

function fmt(unit: Unit, v: number, digits: number): string {
  if (unit === "%") return `${v.toFixed(digits)}%`;
  if (unit === "people") return `${(v / 1e6).toFixed(2)}M`;
  if (unit === "$") {
    const a = Math.abs(v);
    const s = a >= 1e12 ? `$${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `$${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : `$${Math.round(a).toLocaleString("en-US")}`;
    return v < 0 ? `−${s}` : s;
  }
  return v.toFixed(digits);
}

/** Three round tick values covering [lo, hi]. */
function ticks(lo: number, hi: number): number[] {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.999; v += step) out.push(Number(v.toPrecision(12)));
  return out;
}

const W = 520;
const PAD = { top: 10, right: 96, bottom: 22, left: 56 };

export function LineChart({ title, series, unit, digits = 1, height = 190, zero = false }: { title: string; series: ChartSeries[]; unit: Unit; digits?: number; height?: number; zero?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const id = useId();
  const n = Math.max(0, ...series.map((s) => s.points.length));
  const dates = series.find((s) => s.points.length === n)?.points.map((p) => p.date) ?? [];

  if (n < 2) {
    return (
      <figure className="chart" style={{ margin: 0 }}>
        <figcaption className="chart-title">{title}</figcaption>
        <div className="empty small">This chart fills in as quarters are played: it needs at least two quarters of records.</div>
      </figure>
    );
  }

  const all = series.flatMap((s) => s.points.map((p) => p.value));
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (zero) { lo = Math.min(0, lo); hi = Math.max(0, hi); }
  const t = ticks(lo, hi);
  lo = Math.min(lo, t[0]!);
  hi = Math.max(hi, t[t.length - 1]!);
  const H = height;
  const x = (i: number) => PAD.left + (i / (n - 1)) * (W - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.top - PAD.bottom);
  const colour = (s: ChartSeries) => (s.slot ? `var(--s${s.slot})` : "var(--color-accent)");

  // End labels, nudged apart so they don't collide (only when there are few enough series to read).
  const labelled = series.length <= 4 || series.some((s) => s.yours);
  const ends = series
    .map((s, k) => ({ k, s, y: y(s.points[s.points.length - 1]?.value ?? 0) }))
    .filter((e) => series.length <= 4 || e.s.yours)
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i]!.y - ends[i - 1]!.y < 13) ends[i]!.y = ends[i - 1]!.y + 13;

  function pick(clientX: number, el: SVGSVGElement) {
    const r = el.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.round(((px - PAD.left) / (W - PAD.left - PAD.right)) * (n - 1));
    setHover(Math.max(0, Math.min(n - 1, i)));
  }

  const tipLeft = hover === null ? 0 : (x(hover) / W) * 100;
  const midDate = Math.floor((n - 1) / 2);

  return (
    <figure className="chart" style={{ margin: 0 }}>
      <figcaption className="chart-title" id={`${id}-t`}>{title}</figcaption>
      {series.length >= 2 && (
        <div className="legend" aria-hidden>
          {series.map((s) => <span key={s.label}><span className="sw" style={{ background: colour(s) }} />{s.label}{s.yours ? " (you)" : ""}</span>)}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-labelledby={`${id}-t`}
        tabIndex={0}
        onMouseMove={(e) => pick(e.clientX, e.currentTarget)}
        onMouseLeave={() => setHover(null)}
        onTouchStart={(e) => pick(e.touches[0]!.clientX, e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setHover((h) => Math.max(0, (h ?? n) - 1));
          if (e.key === "ArrowRight") setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
          if (e.key === "Escape") setHover(null);
        }}
        onBlur={() => setHover(null)}
      >
        {t.map((v) => (
          <g key={v}>
            <line className={v === 0 && lo < 0 ? "zero-line" : "grid-line"} x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} />
            <text className="axis-text" x={PAD.left - 6} y={y(v) + 4} textAnchor="end">{fmt(unit, v, unit === "%" && Math.abs(t[1]! - t[0]!) < 1 ? 1 : 0)}</text>
          </g>
        ))}
        {[0, midDate, n - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => (
          <text key={i} className="axis-text" x={x(i)} y={H - 5} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}>{dates[i]}</text>
        ))}
        {series.map((s) => (
          <path key={s.label} className={`series${s.yours ? " yours" : ""}`} stroke={colour(s)}
            d={s.points.map((p, i) => `${i ? "L" : "M"}${x(i + n - s.points.length).toFixed(1)},${y(p.value).toFixed(1)}`).join("")} />
        ))}
        {labelled && ends.map((e) => (
          <text key={e.k} className="end-label" x={W - PAD.right + 6} y={e.y + 4}>
            {series.length > 1 ? `${e.s.label} ` : ""}{fmt(unit, e.s.points[e.s.points.length - 1]!.value, digits)}
          </text>
        ))}
        {hover !== null && (
          <g>
            <line className="cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} />
            {series.map((s) => {
              const p = s.points[hover - (n - s.points.length)];
              return p ? <circle key={s.label} className="dot" cx={x(hover)} cy={y(p.value)} r={4} fill={colour(s)} /> : null;
            })}
          </g>
        )}
        <rect x={PAD.left} y={PAD.top} width={W - PAD.left - PAD.right} height={H - PAD.top - PAD.bottom} fill="transparent" />
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: `${tipLeft}%`, transform: `translateX(${tipLeft > 60 ? "-105%" : "8px"})` }} role="status">
          <div style={{ fontWeight: 650, marginBottom: "0.15rem" }}>{dates[hover]}</div>
          {[...series]
            .map((s) => ({ s, p: s.points[hover - (n - s.points.length)] }))
            .filter((r) => r.p)
            .sort((a, b) => b.p!.value - a.p!.value)
            .map(({ s, p }) => <div key={s.label}><span className="sw" style={{ background: colour(s) }} />{s.label}: {fmt(unit, p!.value, digits)}</div>)}
        </div>
      )}
      <details className="figures">
        <summary>Show the figures</summary>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Quarter</th>{series.map((s) => <th key={s.label} className="num">{s.label}</th>)}</tr></thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d}>
                  <td>{d}</td>
                  {series.map((s) => {
                    const p = s.points[i - (n - s.points.length)];
                    return <td key={s.label} className="num">{p ? fmt(unit, p.value, digits) : "—"}</td>;
                  })}
                </tr>
              )).reverse()}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
