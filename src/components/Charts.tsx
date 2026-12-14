import { useId } from 'react';
import { compact, money } from '../lib/format';

/** Area sparkline. Values are daily totals; the shape is the story, not the axis. */
export function Sparkline({
  values,
  color = '#c4b5fd',
  height = 64,
  currency,
  labels,
}: {
  values: number[];
  color?: string;
  height?: number;
  currency?: string;
  labels?: string[];
}) {
  const gradientId = useId().replace(/:/g, '');
  if (values.length === 0) return <div style={{ height }} />;

  const max = Math.max(...values, 1);
  const step = values.length > 1 ? 100 / (values.length - 1) : 100;
  const points = values.map((value, index) => {
    const x = index * step;
    const y = 30 - (value / max) * 26;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const area = `M0,30 L${points.join(' L')} L100,30 Z`;

  return (
    <div className="relative w-full" style={{ height }}>
      {/* The line stops above the date strip: with the two sharing the box the
          first and last date sat on top of the line itself. */}
      <svg
        viewBox="0 0 100 30"
        preserveAspectRatio="none"
        className="absolute inset-x-0 top-0 h-[calc(100%-14px)] w-full"
        role="img"
        aria-label="Daily spending trend"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.42" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill={`url(#${gradientId})`} />
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between text-[10px] text-white/35">
        <span>{labels?.[0] ?? ''}</span>
        <span>{labels?.[labels.length - 1] ?? ''}</span>
      </div>
      <span className="sr-only">
        Peak day {money(max, currency ?? 'AED')}
      </span>
    </div>
  );
}

export interface DonutSegment {
  value: number;
  color: string;
  label: string;
}

/** Category ring. Segments are ordered as given; the hole carries the centre text. */
export function Donut({
  segments,
  size = 168,
  thickness = 16,
  centerTop,
  centerBottom,
  currency = 'AED',
}: {
  segments: DonutSegment[];
  size?: number;
  thickness?: number;
  centerTop: string;
  centerBottom: string;
  currency?: string;
}) {
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={thickness}
        />
        {total > 0 &&
          segments.map((segment, index) => {
            const length = (segment.value / total) * circumference;
            const dash = `${Math.max(length - 2, 0)} ${circumference - Math.max(length - 2, 0)}`;
            const element = (
              <circle
                key={index}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth={thickness}
                strokeDasharray={dash}
                strokeDashoffset={-offset}
                strokeLinecap="round"
              >
                <title>{`${segment.label} · ${money(segment.value, currency)}`}</title>
              </circle>
            );
            offset += length;
            return element;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-white/35">{centerTop}</span>
        <span className="tnum mt-1 text-[15px] font-semibold text-white/90">{centerBottom}</span>
      </div>
    </div>
  );
}

export function Bars({
  rows,
  currency,
  onSelect,
}: {
  rows: Array<{ key: string; label: string; value: number; color: string; meta?: string }>;
  currency: string;
  onSelect?: (key: string) => void;
}) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((row) => {
        const content = (
          <>
            <span className="flex min-w-0 items-center gap-2.5">
              <span
                className="h-7 w-1 shrink-0 rounded-full"
                style={{ backgroundColor: row.color, boxShadow: `0 0 12px ${row.color}66` }}
              />
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-medium text-white/85">{row.label}</span>
                {row.meta && <span className="block truncate text-[11px] text-white/35">{row.meta}</span>}
              </span>
            </span>
            <span className="tnum shrink-0 pl-3 text-[13.5px] font-semibold text-white/85">
              {money(row.value, currency)}
            </span>
          </>
        );
        return (
          <li key={row.key}>
            <div className="relative w-full overflow-hidden rounded-xl">
              <span
                className="absolute inset-y-0 left-0 rounded-xl opacity-[0.16]"
                style={{ width: `${(row.value / max) * 100}%`, backgroundColor: row.color }}
              />
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(row.key)}
                  className="row-hover relative flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left"
                >
                  {content}
                </button>
              ) : (
                <div className="relative flex items-center justify-between gap-2 px-2.5 py-2">{content}</div>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function Columns({
  bars,
  currency,
  height = 132,
  format = 'compact',
}: {
  bars: Array<{ label: string; value: number; color?: string; title?: string }>;
  currency: string;
  height?: number;
  format?: 'compact' | 'money';
}) {
  const max = Math.max(...bars.map((bar) => bar.value), 1);
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {bars.map((bar, index) => {
          const pct = Math.max((bar.value / max) * 100, bar.value > 0 ? 3 : 1.5);
          const isPeak = bar.value === max && max > 0;
          return (
            <div
              key={`${bar.label}-${index}`}
              className="group relative flex-1 rounded-t-[4px] transition-all duration-300"
              style={{
                height: `${pct}%`,
                background: bar.color
                  ? bar.color
                  : isPeak
                    ? 'linear-gradient(180deg, #f0abfc, #8b5cf6)'
                    : 'linear-gradient(180deg, rgba(196,181,253,0.85), rgba(139,92,246,0.32))',
                opacity: bar.value === 0 ? 0.25 : 1,
              }}
              title={bar.title ?? `${bar.label}: ${money(bar.value, currency)}`}
            >
              <span className="pointer-events-none absolute -top-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-[#0b0d18] px-1.5 py-0.5 text-[10px] text-white/80 group-hover:block">
                {format === 'compact' ? compact(bar.value) : money(bar.value, currency)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-white/30">
        <span>{bars[0]?.label}</span>
        {bars.length > 2 && <span>{bars[Math.floor(bars.length / 2)]?.label}</span>}
        <span>{bars[bars.length - 1]?.label}</span>
      </div>
    </div>
  );
}
