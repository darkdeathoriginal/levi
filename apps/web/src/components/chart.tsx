'use client';

import type { MetricPoint } from '@levi/telemetry';
import { type PointerEvent, useEffect, useId, useRef, useState } from 'react';
import { axisTicks, formatNumber, segments } from '../lib/scale.ts';

interface Props {
  title: string;
  unit?: string;
  /** Length of the shown time in seconds. It decides how times are written. */
  span: number;
  /** At most two. They share one axis. */
  series: { name: string; points: MetricPoint[] }[];
  limit?: { name: string; value: number };
  area?: boolean;
}

const HEIGHT = 190;
const PAD = { top: 12, right: 12, bottom: 24, left: 44 };
const COLORS = ['var(--series-1)', 'var(--series-2)'];

/** Line chart over time, with a crosshair that names every value, and the same numbers as a table. */
export function Chart({ title, unit = '', span, series, limit, area }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const heading = useId();
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number>();

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const times = series[0]!.points.map((p) => p.time);
  const values = series.flatMap((s) => s.points.flatMap((p) => (p.value === null ? [] : [p.value])));
  const peak = Math.max(0, ...values);
  const empty = values.length === 0;
  // The limit is only worth the space when the data comes near it.
  const showLimit = limit && peak > limit.value * 0.4;
  const ticks = axisTicks(showLimit ? Math.max(peak, limit.value) : peak);
  const top = ticks.at(-1)!;
  const first = times[0] ?? 0;
  const last = times.at(-1) ?? 1;
  const x = (time: number) => PAD.left + ((time - first) / (last - first || 1)) * (width - PAD.left - PAD.right);
  const y = (value: number) => HEIGHT - PAD.bottom - (value / top) * (HEIGHT - PAD.top - PAD.bottom);
  const withUnit = (value: number | null) => (value === null ? 'No data' : `${formatNumber(value)}${unit === '%' ? '%' : unit && ` ${unit}`}`);

  const short = new Intl.DateTimeFormat(undefined, span > 100_000 ? { month: 'short', day: 'numeric' } : { hour: '2-digit', minute: '2-digit', hour12: false });
  const long = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
  const labels = width ? Math.max(2, Math.min(6, Math.floor(width / 90))) : 0;
  const timeTicks = Array.from({ length: labels }, (_, i) => times[Math.round((i / (labels - 1)) * (times.length - 1))]!);

  function move(event: PointerEvent<SVGSVGElement>) {
    const position = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const share = (position - PAD.left) / (width - PAD.left - PAD.right);
    setAt(Math.max(0, Math.min(times.length - 1, Math.round(share * (times.length - 1)))));
  }
  const focused = at !== undefined && at < times.length ? at : undefined;

  return (
    <section className="panel min-w-0 p-4" aria-labelledby={heading}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={heading} className="font-medium">
          {title}
          {unit && <span className="font-normal text-muted"> ({unit})</span>}
        </h2>
        {series.length > 1 && (
          <ul className="flex gap-4 text-[13px] text-muted">
            {series.map((s, i) => (
              <li key={s.name} className="flex items-center gap-1.5">
                <span aria-hidden className="h-0.5 w-4 rounded" style={{ background: COLORS[i] }} />
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div ref={box} className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={empty ? `${title}: no data` : `${title}: highest value ${withUnit(peak)}. Use the arrow keys to read values.`}
            tabIndex={empty ? -1 : 0}
            className="block touch-pan-y"
            onPointerMove={empty ? undefined : move}
            onPointerLeave={() => setAt(undefined)}
            onBlur={() => setAt(undefined)}
            onFocus={() => setAt((old) => old ?? times.length - 1)}
            onKeyDown={(event) => {
              const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
              if (!step) return;
              event.preventDefault();
              setAt((old) => Math.max(0, Math.min(times.length - 1, (old ?? times.length - 1) + step)));
            }}
          >
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke="var(--line)" />
                <text x={PAD.left - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-[12px] tabular-nums">
                  {formatNumber(tick)}
                </text>
              </g>
            ))}
            {timeTicks.map((time, i) => (
              <text
                key={time}
                x={x(time)}
                y={HEIGHT - 6}
                textAnchor={i === 0 ? 'start' : i === timeTicks.length - 1 ? 'end' : 'middle'}
                className="fill-muted text-[12px] tabular-nums"
              >
                {short.format(new Date(time * 1000))}
              </text>
            ))}
            {showLimit && (
              <g>
                <line x1={PAD.left} x2={width - PAD.right} y1={y(limit.value)} y2={y(limit.value)} stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="6 4" />
                <text x={width - PAD.right} y={y(limit.value) + 14} textAnchor="end" className="fill-muted text-[12px]">
                  {limit.name} {withUnit(limit.value)}
                </text>
              </g>
            )}
            {series.map((s, i) =>
              segments(s.points).map((part) => {
                const line = part.map((p) => `${x(p.time).toFixed(1)},${y(p.value).toFixed(1)}`).join(' L');
                const [from, to] = [x(part[0]!.time), x(part.at(-1)!.time)];
                return (
                  <g key={`${s.name} ${part[0]!.time}`}>
                    {area && part.length > 1 && <path d={`M${from},${y(0)} L${line} L${to},${y(0)} Z`} fill={COLORS[i]} opacity={0.1} />}
                    {part.length > 1 ? (
                      <path d={`M${line}`} fill="none" stroke={COLORS[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                    ) : (
                      <circle cx={from} cy={y(part[0]!.value)} r={2.5} fill={COLORS[i]} />
                    )}
                  </g>
                );
              }),
            )}
            {focused !== undefined && (
              <g>
                <line x1={x(times[focused]!)} x2={x(times[focused]!)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--muted)" />
                {series.map((s, i) => {
                  const value = s.points[focused]?.value;
                  return value == null ? null : (
                    <circle key={s.name} cx={x(times[focused]!)} cy={y(value)} r={4} fill={COLORS[i]} stroke="var(--panel)" strokeWidth={2} />
                  );
                })}
              </g>
            )}
          </svg>
        )}
        {empty && width > 0 && <p className="absolute inset-0 grid place-items-center pb-6 text-sm text-muted">No data in this time</p>}
        {focused !== undefined && (
          <div
            role="status"
            className="pointer-events-none absolute top-1 z-10 rounded-md border border-line bg-panel px-3 py-2 text-[13px] whitespace-nowrap shadow-md"
            style={x(times[focused]!) > width / 2 ? { right: width - x(times[focused]!) + 10 } : { left: x(times[focused]!) + 10 }}
          >
            <p className="text-muted">{long.format(new Date(times[focused]! * 1000))}</p>
            {series.map((s, i) => (
              <p key={s.name} className="flex items-center gap-2">
                <span aria-hidden className="h-0.5 w-3 rounded" style={{ background: COLORS[i] }} />
                <span className="font-semibold">{withUnit(s.points[focused]?.value ?? null)}</span>
                <span className="text-muted">{s.name}</span>
              </p>
            ))}
            {showLimit && (
              <p className="text-muted">
                {limit.name} {withUnit(limit.value)}
              </p>
            )}
          </div>
        )}
      </div>
      {/* Only in the browser: the server does not know the reader's time zone. */}
      {!empty && width > 0 && (
        <details className="mt-1 text-[13px]">
          <summary className="text-muted">Show as a table</summary>
          <div className="mt-2 max-h-56 overflow-auto" tabIndex={0} role="group" aria-label={`${title} as a table`}>
            <table className="w-full text-left tabular-nums">
              <thead className="sticky top-0 bg-panel">
                <tr>
                  <th className="py-1 font-medium">Time</th>
                  {series.map((s) => (
                    <th key={s.name} className="py-1 text-right font-medium">
                      {s.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {times.toReversed().map((time, i) => (
                  <tr key={time}>
                    <td>{long.format(new Date(time * 1000))}</td>
                    {series.map((s) => (
                      <td key={s.name} className="text-right">
                        {withUnit(s.points[times.length - 1 - i]?.value ?? null)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {limit && (
              <p className="text-muted">
                {limit.name}: {withUnit(limit.value)}
              </p>
            )}
          </div>
        </details>
      )}
    </section>
  );
}
