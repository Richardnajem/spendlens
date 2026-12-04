import type { CategoryId, Txn } from './types';
import { categoryOf } from './parse';
import { CATEGORY_BY_ID } from './catalog';
import type { CustomRule } from './storage';

export type Cadence = 'weekly' | 'fortnightly' | 'monthly';

export interface Subscription {
  key: string;
  name: string;
  category: CategoryId;
  color: string;
  amount: number;
  median: number;
  count: number;
  cadence: Cadence;
  avgGapDays: number;
  lastDay: string;
  nextDue: string;
  /** Difference between the latest charge and the usual one. */
  priceChange: number;
  priceChangePct: number;
  monthlyCost: number;
  history: Array<{ day: string; amount: number }>;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function addDays(day: string, days: number): string {
  const date = new Date(day + 'T00:00:00');
  date.setDate(date.getDate() + Math.round(days));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function cadenceFor(gap: number): Cadence | null {
  if (gap >= 5.5 && gap <= 8.5) return 'weekly';
  if (gap >= 12 && gap <= 17) return 'fortnightly';
  if (gap >= 25 && gap <= 36) return 'monthly';
  return null;
}

/**
 * Finds repeat charges that behave like a subscription: at least three
 * payments, a steady interval (weekly, fortnightly or monthly) and a steady
 * amount. A daily coffee habit is not a subscription; `repeat habits` covers
 * that separately. The next date is the observed interval added to the last
 * charge — a measured cadence, not a promise.
 */
export function findSubscriptions(
  txns: Txn[],
  overrides: Record<string, string>,
  rules: CustomRule[] = [],
): Subscription[] {
  const groups = new Map<string, Txn[]>();
  for (const txn of txns) {
    if (txn.declined || (txn.kind !== 'purchase' && txn.kind !== 'fee')) continue;
    const rows = groups.get(txn.key) ?? [];
    rows.push(txn);
    groups.set(txn.key, rows);
  }

  const found: Subscription[] = [];
  for (const [key, rows] of groups) {
    if (rows.length < 3) continue;
    const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
    const days = [...new Set(sorted.map((t) => t.day))];
    if (days.length < 3) continue;

    const gaps: number[] = [];
    for (let i = 1; i < days.length; i += 1) {
      gaps.push((new Date(days[i]).getTime() - new Date(days[i - 1]).getTime()) / 86_400_000);
    }
    const avgGap = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const cadence = cadenceFor(avgGap);
    if (!cadence) continue;

    const amounts = sorted.map((t) => t.amount);
    const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const variance = amounts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / amounts.length;
    const spread = mean > 0 ? Math.sqrt(variance) / mean : 1;
    if (spread > 0.28) continue; // too variable to be a subscription

    const last = sorted[sorted.length - 1];
    const previousMedian = median(amounts.slice(0, -1));
    const priceChange = last.amount - previousMedian;

    found.push({
      key,
      name: last.merchant,
      category: categoryOf(last, overrides, rules),
      color: CATEGORY_BY_ID[categoryOf(last, overrides, rules)]?.color ?? '#64748b',
      amount: last.amount,
      median: median(amounts),
      count: sorted.length,
      cadence,
      avgGapDays: avgGap,
      lastDay: last.day,
      nextDue: addDays(last.day, avgGap),
      priceChange,
      priceChangePct: previousMedian > 0 ? (priceChange / previousMedian) * 100 : 0,
      monthlyCost: last.amount * (30.44 / avgGap),
      history: sorted.map((t) => ({ day: t.day, amount: t.amount })),
    });
  }

  return found.sort((a, b) => b.monthlyCost - a.monthlyCost);
}
