import type { CategoryId, Txn } from './types';
import { CATEGORIES, CATEGORY_BY_ID, categoryColor, categoryLabel } from './catalog';
import { categoryOf } from './parse';
import { moneyInt, monthLabel } from './format';
import type { CustomRule } from './storage';

export type MonthFilter = 'all' | string;

export interface MerchantRow {
  key: string;
  name: string;
  category: CategoryId;
  total: number;
  count: number;
  avg: number;
  median: number;
  firstDay: string;
  lastDay: string;
  avgGapDays: number | null;
  monthlyEstimate: number;
}

export interface CategoryRow {
  id: CategoryId;
  label: string;
  color: string;
  total: number;
  count: number;
  avg: number;
  share: number;
  merchantCount: number;
  top: Array<{ name: string; total: number }>;
}

export interface MonthRow {
  month: string;
  label: string;
  shortLabel: string;
  total: number;
  count: number;
}

export interface ChangeRow {
  id: CategoryId;
  label: string;
  color: string;
  current: number;
  previous: number;
  delta: number;
}

export interface Analysis {
  month: MonthFilter;
  counted: Txn[];
  total: number;
  count: number;
  declined: Txn[];
  declinedTotal: number;
  refunds: Txn[];
  refundTotal: number;
  paymentTotal: number;
  paymentCount: number;
  /** Transfers out to people and wallets: recorded, never counted as spending. */
  transfers: Txn[];
  transferTotal: number;
  transferCount: number;
  net: number;
  firstDay: string | null;
  lastDay: string | null;
  dayCount: number;
  avgPerDay: number;
  avgPerTxn: number;
  largest: Txn | null;
  categories: CategoryRow[];
  merchants: MerchantRow[];
  topMerchants: MerchantRow[];
  uncategorised: MerchantRow[];
  recurring: MerchantRow[];
  outliers: Txn[];
  weekdayTotals: number[];
  weekdayCounts: number[];
  buckets: Array<{ label: string; total: number; count: number }>;
  timedCount: number;
  concentration: number;
  months: MonthRow[];
  previousMonthTotal: number | null;
  previousMonthLabel: string | null;
  deltaPct: number | null;
  insights: string[];
  changes: ChangeRow[];
}

export const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Total spent so far in a month, by category — used by budgets and changes. */
export function categoryTotals(
  txns: Txn[],
  overrides: Record<string, string>,
  rules: CustomRule[],
  month: string,
): Map<CategoryId, number> {
  const totals = new Map<CategoryId, number>();
  for (const txn of txns) {
    if (txn.declined || (txn.kind !== 'purchase' && txn.kind !== 'fee')) continue;
    if (!txn.day.startsWith(month)) continue;
    const category = categoryOf(txn, overrides, rules);
    totals.set(category, (totals.get(category) ?? 0) + txn.amount);
  }
  return totals;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function shortMonth(month: string): string {
  const [, mm] = month.split('-');
  return new Date(2000, Number(mm) - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
}

export function shiftMonth(month: string, delta: number): string {
  const [year, mm] = month.split('-').map(Number);
  const date = new Date(year, mm - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Every month with spending, newest first. */
export function monthsOf(txns: Txn[]): MonthRow[] {
  const map = new Map<string, { total: number; count: number }>();
  for (const txn of txns) {
    if (txn.declined || (txn.kind !== 'purchase' && txn.kind !== 'fee')) continue;
    const month = txn.day.slice(0, 7);
    const row = map.get(month) ?? { total: 0, count: 0 };
    row.total += txn.amount;
    row.count += 1;
    map.set(month, row);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([month, row]) => ({
      month,
      label: monthLabel(month),
      shortLabel: shortMonth(month),
      total: row.total,
      count: row.count,
    }));
}

const HOUR_BUCKETS = [
  { label: 'Late night', from: 0, to: 5 },
  { label: 'Morning', from: 6, to: 11 },
  { label: 'Afternoon', from: 12, to: 16 },
  { label: 'Evening', from: 17, to: 23 },
];

export function analyse(
  txns: Txn[],
  overrides: Record<string, string>,
  month: MonthFilter,
  currency = 'AED',
  rules: CustomRule[] = [],
): Analysis {
  const spent = txns.filter((t) => !t.declined && (t.kind === 'purchase' || t.kind === 'fee'));
  const inMonth = (txn: Txn) => month === 'all' || txn.day.startsWith(month);

  const counted = spent.filter(inMonth);
  const declined = txns.filter((t) => t.declined && inMonth(t));
  const refunds = txns.filter((t) => t.kind === 'refund' && !t.declined && inMonth(t));
  const payments = txns.filter((t) => t.kind === 'payment' && inMonth(t));
  const transfers = txns.filter((t) => t.kind === 'transfer' && !t.declined && inMonth(t));

  const total = counted.reduce((sum, t) => sum + t.amount, 0);
  const declinedTotal = declined.reduce((sum, t) => sum + t.amount, 0);
  const refundTotal = refunds.reduce((sum, t) => sum + t.amount, 0);
  const paymentTotal = payments.reduce((sum, t) => sum + t.amount, 0);
  const transferTotal = transfers.reduce((sum, t) => sum + t.amount, 0);

  const days = new Set(counted.map((t) => t.day));
  const firstDay = counted.length ? counted.reduce((a, t) => (t.day < a ? t.day : a), counted[0].day) : null;
  const lastDay = counted.length ? counted.reduce((a, t) => (t.day > a ? t.day : a), counted[0].day) : null;
  const dayCount = days.size;

  const catMap = new Map<CategoryId, { total: number; count: number; merchants: Map<string, { name: string; total: number }> }>();
  const merchantMap = new Map<string, { name: string; category: CategoryId; amounts: number[]; days: string[] }>();

  for (const txn of counted) {
    const category = categoryOf(txn, overrides, rules);

    const cat = catMap.get(category) ?? { total: 0, count: 0, merchants: new Map() };
    cat.total += txn.amount;
    cat.count += 1;
    const existing = cat.merchants.get(txn.key) ?? { name: txn.merchant, total: 0 };
    existing.total += txn.amount;
    cat.merchants.set(txn.key, existing);
    catMap.set(category, cat);

    const merchant = merchantMap.get(txn.key) ?? { name: txn.merchant, category, amounts: [], days: [] };
    merchant.amounts.push(txn.amount);
    merchant.days.push(txn.day);
    merchantMap.set(txn.key, merchant);
  }

  const merchants: MerchantRow[] = [...merchantMap.entries()].map(([key, value]) => {
    const sortedDays = [...value.days].sort();
    const first = sortedDays[0];
    const last = sortedDays[sortedDays.length - 1];
    const uniqueDays = [...new Set(sortedDays)];
    const spanDays = Math.max(1, (new Date(last).getTime() - new Date(first).getTime()) / 86_400_000 + 1);
    const gaps: number[] = [];
    for (let i = 1; i < uniqueDays.length; i += 1) {
      gaps.push((new Date(uniqueDays[i]).getTime() - new Date(uniqueDays[i - 1]).getTime()) / 86_400_000);
    }
    const merchantTotal = value.amounts.reduce((a, b) => a + b, 0);
    return {
      key,
      name: value.name,
      category: value.category,
      total: merchantTotal,
      count: value.amounts.length,
      avg: merchantTotal / value.amounts.length,
      median: median(value.amounts),
      firstDay: first,
      lastDay: last,
      avgGapDays: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      // Never extrapolate a window shorter than a month upward: with three
      // charges in five days the honest monthly figure is what was observed,
      // not that week multiplied by six.
      monthlyEstimate: (merchantTotal / Math.max(spanDays, 30.44)) * 30.44,
    };
  });

  merchants.sort((a, b) => b.total - a.total);

  const categories: CategoryRow[] = [...catMap.entries()]
    .map(([id, value]) => {
      const top = [...value.merchants.values()].sort((a, b) => b.total - a.total).slice(0, 3);
      return {
        id,
        label: categoryLabel(id),
        color: categoryColor(id),
        total: value.total,
        count: value.count,
        avg: value.total / value.count,
        share: total > 0 ? value.total / total : 0,
        merchantCount: value.merchants.size,
        top,
      };
    })
    .sort((a, b) => b.total - a.total);

  const uncategorised = merchants.filter((m) => m.category === 'uncategorized');
  const recurring = merchants
    .filter((m) => m.count >= 3 && m.avgGapDays !== null && m.avgGapDays <= 12)
    .sort((a, b) => b.monthlyEstimate - a.monthlyEstimate);

  const weekdayTotals = Array.from({ length: 7 }, () => 0);
  const weekdayCounts = Array.from({ length: 7 }, () => 0);
  const bucketTotals = HOUR_BUCKETS.map((b) => ({ label: b.label, total: 0, count: 0 }));
  let timedCount = 0;

  for (const txn of counted) {
    const weekday = new Date(txn.day + 'T00:00:00').getDay();
    weekdayTotals[weekday] += txn.amount;
    weekdayCounts[weekday] += 1;

    if (txn.time) {
      timedCount += 1;
      const hour = Number(txn.time.slice(0, 2));
      const bucket = HOUR_BUCKETS.findIndex((b) => hour >= b.from && hour <= b.to);
      if (bucket >= 0) {
        bucketTotals[bucket].total += txn.amount;
        bucketTotals[bucket].count += 1;
      }
    }
  }

  const outliers: Txn[] = [];
  for (const [key, value] of merchantMap) {
    const med = median(value.amounts);
    if (value.amounts.length < 3) continue;
    for (const txn of counted) {
      if (txn.key !== key) continue;
      if (txn.amount >= med * 2.5 && txn.amount - med >= 100 && !outliers.includes(txn)) outliers.push(txn);
    }
  }
  for (const txn of counted) {
    if (txn.amount >= 1000 && !outliers.includes(txn)) outliers.push(txn);
  }
  outliers.sort((a, b) => b.amount - a.amount);

  const largest = counted.reduce<Txn | null>((best, txn) => (!best || txn.amount > best.amount ? txn : best), null);
  const topFive = merchants.slice(0, 5).reduce((sum, m) => sum + m.total, 0);
  const concentration = total > 0 ? topFive / total : 0;

  const months = monthsOf(txns);
  let previousMonthTotal: number | null = null;
  let previousMonthLabel: string | null = null;
  let deltaPct: number | null = null;
  let changes: ChangeRow[] = [];

  if (month !== 'all') {
    const prev = shiftMonth(month, -1);
    const row = months.find((m) => m.month === prev);
    previousMonthTotal = row ? row.total : null;
    previousMonthLabel = row ? row.label : null;
    if (row && row.total > 0) deltaPct = (total - row.total) / row.total;

    const prevTotals = categoryTotals(txns, overrides, rules, prev);
    const currentByCategory = new Map(categories.map((c) => [c.id, c.total]));
    changes = CATEGORIES.map((category) => {
      const current = currentByCategory.get(category.id) ?? 0;
      const previous = prevTotals.get(category.id) ?? 0;
      return {
        id: category.id,
        label: category.label,
        color: category.color,
        current,
        previous,
        delta: current - previous,
      };
    })
      .filter((row) => row.current > 0 || row.previous > 0)
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
      .slice(0, 6);
  }

  const insights: string[] = [];
  const topCat = categories[0];
  if (topCat) {
    insights.push(
      `${topCat.label} is ${(topCat.share * 100).toFixed(0)}% of spend — ${topCat.merchantCount} merchant${topCat.merchantCount === 1 ? '' : 's'}, ${topCat.count} payment${topCat.count === 1 ? '' : 's'}.`,
    );
  }
  const topMerchant = merchants[0];
  if (topMerchant) {
    insights.push(
      `${topMerchant.name} takes the most money: ${topMerchant.count} payment${topMerchant.count === 1 ? '' : 's'}, ${moneyInt(topMerchant.avg, currency)} on average.`,
    );
  }
  const food = categories
    .filter((c) => c.id === 'dining' || c.id === 'delivery')
    .reduce((sum, c) => sum + c.total, 0);
  if (total > 0 && food > 0) {
    insights.push(`Food and delivery together are ${((food / total) * 100).toFixed(0)}% of everything counted.`);
  }
  const weekendTotal = weekdayTotals[0] + weekdayTotals[6];
  const weekTotal = weekdayTotals.slice(1, 6).reduce((a, b) => a + b, 0);
  if (weekendTotal > 0 && weekTotal > 0) {
    const ratio = weekendTotal / 2 / (weekTotal / 5);
    if (Math.abs(ratio - 1) >= 0.12) {
      insights.push(
        ratio > 1
          ? `Weekends run ${ratio.toFixed(1)}× a weekday on average.`
          : `Weekdays run ${(1 / ratio).toFixed(1)}× a weekend on average.`,
      );
    }
  }
  if (merchants.length > 5) {
    insights.push(`Your top 5 merchants account for ${(concentration * 100).toFixed(0)}% of the total.`);
  }
  if (recurring.length > 0) {
    const recurringTotal = recurring.reduce((sum, m) => sum + m.total, 0);
    const windowDays = firstDay && lastDay ? (new Date(lastDay).getTime() - new Date(firstDay).getTime()) / 86_400_000 + 1 : 1;
    // Same rule as a merchant's monthly estimate: a window shorter than a month
    // is reported as what was seen, never multiplied up to a full month.
    const perMonth = (recurringTotal / Math.max(windowDays, 30.44)) * 30.44;
    insights.push(
      `${recurring.length} repeat habit${recurring.length === 1 ? '' : 's'} account for ${moneyInt(recurringTotal, currency)} — about ${moneyInt(perMonth, currency)} a month on average.`,
    );
  }
  if (refunds.length > 0) {
    insights.push(
      `${refunds.length} refund${refunds.length === 1 ? '' : 's'} put ${moneyInt(refundTotal, currency)} back — net spend is ${moneyInt(total - refundTotal, currency)}.`,
    );
  }
  if (declined.length > 0) {
    insights.push(
      `${declined.length} declined payment${declined.length === 1 ? '' : 's'} (${moneyInt(declinedTotal, currency)}) excluded from the totals — the bank refused ${declined.length === 1 ? 'it' : 'them'}, so no money moved.`,
    );
  }
  if (transfers.length > 0) {
    insights.push(
      `${transfers.length} transfer${transfers.length === 1 ? '' : 's'} out (${moneyInt(transferTotal, currency)}) are recorded separately — a transfer to a person or a wallet is not spending.`,
    );
  }
  if (uncategorised.length > 0) {
    const value = uncategorised.reduce((sum, m) => sum + m.total, 0);
    insights.push(
      `${uncategorised.length} merchant${uncategorised.length === 1 ? '' : 's'} still need a category (${moneyInt(value, currency)}). Tap one to sort it and every past row follows.`,
    );
  }

  return {
    month,
    counted,
    total,
    count: counted.length,
    declined,
    declinedTotal,
    refunds,
    refundTotal,
    paymentTotal,
    paymentCount: payments.length,
    transfers,
    transferTotal,
    transferCount: transfers.length,
    net: total - refundTotal,
    firstDay,
    lastDay,
    dayCount,
    avgPerDay: dayCount > 0 ? total / dayCount : 0,
    avgPerTxn: counted.length > 0 ? total / counted.length : 0,
    largest,
    categories,
    merchants,
    topMerchants: merchants.slice(0, 8),
    uncategorised,
    recurring,
    outliers: outliers.slice(0, 6),
    weekdayTotals,
    weekdayCounts,
    buckets: bucketTotals,
    timedCount,
    concentration,
    months,
    previousMonthTotal,
    previousMonthLabel,
    deltaPct,
    insights,
    changes,
  };
}

/** Daily totals for the sparkline: gaps between transaction days count as zero. */
export function dailySeries(txns: Txn[]): Array<{ day: string; total: number }> {
  if (txns.length === 0) return [];
  const totals = new Map<string, number>();
  for (const txn of txns) {
    if (txn.declined || (txn.kind !== 'purchase' && txn.kind !== 'fee')) continue;
    totals.set(txn.day, (totals.get(txn.day) ?? 0) + txn.amount);
  }
  const days = [...totals.keys()].sort();
  const start = new Date(days[0] + 'T00:00:00');
  const end = new Date(days[days.length - 1] + 'T00:00:00');
  const series: Array<{ day: string; total: number }> = [];
  for (let d = new Date(start); d <= end && series.length < 400; d.setDate(d.getDate() + 1)) {
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    series.push({ day: iso, total: totals.get(iso) ?? 0 });
  }
  return series;
}

export { CATEGORY_BY_ID };
