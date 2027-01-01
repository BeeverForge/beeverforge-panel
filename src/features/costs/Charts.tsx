// The dashboard's charts, drawn here in the panel's own colours: no chart library, nothing fetched.
import { useCallback, useId, useState, type PointerEvent } from "react";
import { money } from "../../live/clock";
import s from "./costs.module.css";

const PAD = { l: 40, r: 8, t: 10, b: 22 };

/** Spend per day as a filled line; every day of the window is on the axis, empty ones at zero. Drawn
 *  at the width it has, so its print is the same size on a phone. A slider laid over the days reads one
 *  out: by a finger, a mouse or the arrow keys. */
export function DayChart({ byDay, note, height = 180 }: { byDay: Record<string, number>; note?: (day: string) => string | null; height?: number }) {
  const id = useId();
  const [at, setAt] = useState<number | null>(null);
  const [W, setW] = useState(600);
  const measure = useCallback((el: HTMLDivElement | null) => {
    if (!el || typeof ResizeObserver !== "function") return;
    const seen = new ResizeObserver(() => el.clientWidth && setW(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  const days = Object.keys(byDay).sort();
  if (!days.length) return <p className={s.none}>No spend in this window.</p>;
  const first = new Date(days[0]!);
  const last = new Date(days[days.length - 1]!);
  const all: string[] = [];
  for (let d = new Date(first); d <= last; d.setUTCDate(d.getUTCDate() + 1)) all.push(d.toISOString().slice(0, 10));
  const vals = all.map((d) => byDay[d] ?? 0);
  const max = Math.max(...vals, 0.01);
  const H = Math.max(height, Math.round(W * 0.3));
  const pad = PAD;
  const x = (i: number) => pad.l + (all.length === 1 ? 0 : (i / (all.length - 1)) * (W - pad.l - pad.r));
  const y = (v: number) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
  const line = vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = `${line}L${x(vals.length - 1)},${H - pad.b}L${x(0)},${H - pad.b}Z`;
  const ticks = [0, max / 2, max];
  const end = all.length - 1;
  const day = (i: number) => [`${all[i]} — ${money(vals[i])}`, note?.(all[i]!)].filter(Boolean).join(" · ");
  // A mouse reads a day by passing over it; a finger and the arrow keys move the slider itself.
  const over = (e: PointerEvent<HTMLInputElement>) => {
    if (e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.min(end, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * end))));
  };
  return (
    <figure className={s.chart}>
      <div className={s.plot} ref={measure}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={`${id}-t`}>
          <title id={`${id}-t`}>{`Spend per day, ${all[0]} to ${all[all.length - 1]}; highest ${money(max)}`}</title>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className={s.grid} />
              <text x={pad.l - 6} y={y(t) + 3} className={s.axis} textAnchor="end">
                ${t.toFixed(t < 10 ? 1 : 0)}
              </text>
            </g>
          ))}
          <path d={area} className={s.area} />
          <path d={line} className={s.line} />
          {at !== null && at <= end && (
            <g>
              <line x1={x(at)} x2={x(at)} y1={pad.t} y2={H - pad.b} className={s.cursor} />
              <circle cx={x(at)} cy={y(vals[at]!)} r={3.5} className={s.point} />
            </g>
          )}
          <text x={pad.l} y={H - 6} className={s.axis}>
            {all[0]}
          </text>
          <text x={W - pad.r} y={H - 6} className={s.axis} textAnchor="end">
            {all[all.length - 1]}
          </text>
        </svg>
        <input
          type="range"
          className={s.days}
          aria-label="Day"
          aria-valuetext={day(Math.min(at ?? end, end))}
          min={0}
          max={end}
          value={Math.min(at ?? end, end)}
          onChange={(e) => setAt(Number(e.target.value))}
          onFocus={() => setAt((cur) => cur ?? end)}
          onBlur={() => setAt(null)}
          onPointerMove={over}
          onPointerLeave={(e) => e.pointerType === "mouse" && document.activeElement !== e.currentTarget && setAt(null)}
        />
      </div>
      <figcaption className={s.caption}>
        {at !== null && at <= end ? day(at) : `${all.length} days · highest day ${money(max)}`}
      </figcaption>
    </figure>
  );
}

/** One measure of the knowledge-map A/B across its arms, on its own scale from zero, with how many
 *  tasks each arm holds beside its figure: a median of three tasks is not one of thirty. */
export function ArmBars({ title, rows }: { title: string; rows: { key: string; label: string; n: number; value: number | null; shown: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0) || 1;
  return (
    <div>
      <h3>{title}</h3>
      <ul className={s.bars}>
        {rows.map((r) => (
          <li key={r.key}>
            <span className={s.barLabel}>{r.label}</span>
            <span className={s.barTrack} aria-hidden="true">
              <span className={s.barFill} style={{ width: `${((r.value ?? 0) / max) * 100}%` }} />
            </span>
            <span className={s.barValue}>
              {r.shown} <span>n = {r.n}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A share of spend as labelled bars: easier to compare than a doughnut. */
export function Bars({ data, note }: { data: Record<string, number>; note?: (key: string) => string | null }) {
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(...rows.map(([, v]) => v), 0.01);
  const total = rows.reduce((t, [, v]) => t + v, 0);
  if (!rows.length) return <p className={s.none}>Nothing in this window.</p>;
  return (
    <ul className={s.bars}>
      {rows.map(([k, v]) => (
        <li key={k}>
          <span className={s.barLabel}>{k}</span>
          <span className={s.barTrack} aria-hidden="true">
            <span className={s.barFill} style={{ width: `${(v / max) * 100}%` }} />
          </span>
          <span className={s.barValue}>
            {money(v)} <span>{total ? Math.round((v / total) * 100) : 0}%</span>
          </span>
          {note && <span className={s.barNote}>{note(k)}</span>}
        </li>
      ))}
    </ul>
  );
}
