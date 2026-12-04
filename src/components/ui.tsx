import type { CSSProperties, ReactNode } from 'react';

export function Card({
  children,
  className = '',
  title,
  hint,
  action,
  delay = 0,
  tint = false,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
  hint?: string;
  action?: ReactNode;
  delay?: number;
  tint?: boolean;
}) {
  const style: CSSProperties = delay ? { animationDelay: `${delay}ms` } : {};
  return (
    <section className={`glass rise ${tint ? 'glass-tint' : ''} ${className}`} style={style}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-5 pt-5">
          <div className="min-w-0 flex-1 basis-[min(100%,12rem)]">
            {title && <h2 className="eyebrow">{title}</h2>}
            {hint && <p className="mt-1.5 text-[13px] leading-snug text-white/45">{hint}</p>}
          </div>
          {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      <div className="px-5 pb-5 pt-4">{children}</div>
    </section>
  );
}

export function Pill({
  active = false,
  onClick,
  children,
  title,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`pill ${active ? 'pill-active' : ''}`}
    >
      {children}
    </button>
  );
}

export function Stat({
  label,
  value,
  sub,
  align = 'left',
}: {
  label: string;
  value: string;
  sub?: string;
  align?: 'left' | 'right';
}) {
  return (
    <div className={align === 'right' ? 'text-right' : ''}>
      <p className="text-[10.5px] font-medium uppercase tracking-[0.13em] text-white/40">{label}</p>
      <p className="tnum mt-1.5 text-[15px] font-semibold text-white/90">{value}</p>
      {sub && <p className="mt-0.5 text-[11.5px] text-white/40">{sub}</p>}
    </div>
  );
}

/** Currency, whole units and cents sized separately — one focal number. */
export function BigMoney({ value, currency }: { value: number; currency: string }) {
  const [whole, cents] = value.toFixed(2).split('.');
  const grouped = new Intl.NumberFormat('en-US').format(Number(whole));
  return (
    <p className="hero-amount tnum">
      <span className="currency">{currency}</span>
      <span className="whole">{grouped}</span>
      <span className="cents">.{cents}</span>
    </p>
  );
}

export function Dot({ color }: { color: string }) {
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: color, boxShadow: `0 0 10px ${color}88` }}
    />
  );
}

export function Delta({ value }: { value: number | null }) {
  if (value === null) return null;
  const up = value > 0;
  const flat = Math.abs(value) < 0.005;
  if (flat) return <span className="chip">No change</span>;
  return (
    <span
      className={`chip ${up ? 'border-rose-400/25 bg-rose-400/10 text-rose-200' : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-200'}`}
    >
      {up ? '▲' : '▼'} {Math.abs(value * 100).toFixed(0)}%
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-white/10 px-4 py-6 text-center text-[13px] text-white/40">
      {children}
    </div>
  );
}
