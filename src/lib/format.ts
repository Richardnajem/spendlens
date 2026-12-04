const nf = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** AED 5,694.32 */
export function money(value: number, currency = 'AED'): string {
  return `${currency} ${nf.format(value)}`;
}

/** AED 5,694 — for headlines where cents are noise. */
export function moneyInt(value: number, currency = 'AED'): string {
  return `${currency} ${nf0.format(Math.round(value))}`;
}

/** 5.7k / 1.2M — for axis ticks and tight rows. */
export function compact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}k`;
  return value.toFixed(abs % 1 === 0 ? 0 : 2);
}

export function percent(share: number, digits = 0): string {
  return `${(share * 100).toFixed(digits)}%`;
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 2026-04-22 → 22 Apr */
export function dayLabel(day: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return day;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** 2026-04-22 → 22 Apr 2026 */
export function dayLabelFull(day: string): string {
  const m = DAY_RE.exec(day);
  if (!m) return day;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** 2026-04 → April 2026 */
export function monthLabel(month: string): string {
  const [year, mm] = month.split('-');
  const date = new Date(Number(year), Number(mm) - 1, 1);
  return date.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

export function weekdayName(index: number): string {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][index] ?? '';
}

/** "just now", "12s ago", "6 min ago", "3 h ago", "2 days ago" */
export function relativeTime(at: number | null, now = Date.now()): string {
  if (!at) return 'never';
  const secs = Math.max(0, Math.round((now - at) / 1000));
  if (secs < 5) return 'just now';
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
