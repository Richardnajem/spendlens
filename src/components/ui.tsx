import { useState, type CSSProperties, type ReactNode } from 'react';

/** A small i button that shows an explanation only when asked. */
export function InfoTip({ text, className = '' }: { text: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={`inline-flex flex-col items-start ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label="More information"
        aria-expanded={open}
        title={text}
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold leading-none transition ${
          open ? 'border-white/35 text-white/80' : 'border-white/15 text-white/40 hover:border-white/30 hover:text-white/75'
        }`}
      >
        i
      </button>
      {open && (
        <span
          role="tooltip"
          className="mt-1.5 block w-64 max-w-[min(18rem,75vw)] rounded-xl border border-white/10 bg-[#12141a] px-3 py-2 text-[11.5px] leading-snug text-white/60"
        >
          {text}
        </span>
      )}
    </span>
  );
}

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
  const [showHint, setShowHint] = useState(false);
  return (
    <section className={`glass rise ${tint ? 'glass-tint' : ''} ${className}`} style={style}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-5 pt-5">
          <div className="flex min-w-0 flex-1 basis-[min(100%,12rem)] items-center gap-1.5">
            {title && <h2 className="eyebrow">{title}</h2>}
            {hint && (
              <button
                type="button"
                onClick={() => setShowHint((value) => !value)}
                aria-label={`About ${title || 'this card'}`}
                aria-expanded={showHint}
                title={hint}
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold leading-none transition ${
                  showHint ? 'border-white/35 text-white/80' : 'border-white/15 text-white/40 hover:border-white/30 hover:text-white/75'
                }`}
              >
                i
              </button>
            )}
          </div>
          {action && <div className="flex max-w-full flex-wrap items-center gap-2">{action}</div>}
        </header>
      )}
      {hint && showHint && (
        <p className="px-5 pt-2 text-[11.5px] leading-snug text-white/50">{hint}</p>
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
