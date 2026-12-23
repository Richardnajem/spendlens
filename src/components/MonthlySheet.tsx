import { useMemo, useState } from 'react';
import { ArrowRight, Download, Table2 } from 'lucide-react';
import type { CategoryId, Txn } from '../lib/types';
import type { CustomRule, Overrides } from '../lib/storage';
import type { Subscription } from '../lib/subscriptions';
import { categoryOf } from '../lib/parse';
import { CATEGORY_BY_ID } from '../lib/catalog';
import { compact, dayLabel, money, moneyInt, monthLabel, percent } from '../lib/format';
import { shiftMonth } from '../lib/analytics';
import { info as logInfo } from '../lib/logger';
import { Card, Dot, Empty, InfoTip } from './ui';
import { Columns } from './Charts';

type Sort = 'newest' | 'oldest' | 'spent';

const SORT_LABEL: Record<Sort, string> = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  spent: 'Most spent',
};

interface MonthRow {
  month: string;
  label: string;
  shortLabel: string;
  spent: number;
  count: number;
  refund: number;
  refundCount: number;
  net: number;
  largest: number;
  largestMerchant: string | null;
  busiestDay: { day: string; total: number } | null;
  days: number;
  topId: CategoryId | null;
  topLabel: string;
  topColor: string;
  topShare: number;
  previous: number | null;
  delta: number | null;
  cats: Array<{ id: CategoryId; label: string; color: string; total: number; share: number }>;
  merchants: Array<{ key: string; name: string; total: number; count: number }>;
}

function shortMonth(month: string): string {
  const [, mm] = month.split('-');
  return new Date(2000, Number(mm) - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
}

function buildRows(transactions: Txn[], overrides: Overrides, rules: CustomRule[]): MonthRow[] {
  const map = new Map<
    string,
    {
      spent: number;
      count: number;
      refund: number;
      refundCount: number;
      largest: number;
      largestMerchant: string | null;
      days: Map<string, number>;
      cats: Map<string, number>;
      merchants: Map<string, { name: string; total: number; count: number }>;
    }
  >();

  for (const txn of transactions) {
    if (txn.declined) continue;
    const month = txn.day.slice(0, 7);
    const row = map.get(month) ?? {
      spent: 0,
      count: 0,
      refund: 0,
      refundCount: 0,
      largest: 0,
      largestMerchant: null,
      days: new Map<string, number>(),
      cats: new Map<string, number>(),
      merchants: new Map<string, { name: string; total: number; count: number }>(),
    };

    if (txn.kind === 'purchase' || txn.kind === 'fee') {
      row.spent += txn.amount;
      row.count += 1;
      row.days.set(txn.day, (row.days.get(txn.day) ?? 0) + txn.amount);
      if (txn.amount > row.largest) {
        row.largest = txn.amount;
        row.largestMerchant = txn.merchant;
      }
      const category = categoryOf(txn, overrides, rules);
      row.cats.set(category, (row.cats.get(category) ?? 0) + txn.amount);
      const merchant = row.merchants.get(txn.key) ?? { name: txn.merchant, total: 0, count: 0 };
      merchant.total += txn.amount;
      merchant.count += 1;
      row.merchants.set(txn.key, merchant);
    } else if (txn.kind === 'refund') {
      row.refund += txn.amount;
      row.refundCount += 1;
    }
    map.set(month, row);
  }

  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, value]) => {
      const cats = [...value.cats.entries()]
        .map(([id, total]) => ({
          id: id as CategoryId,
          label: CATEGORY_BY_ID[id as CategoryId]?.label ?? 'Needs a category',
          color: CATEGORY_BY_ID[id as CategoryId]?.color ?? '#64748b',
          total,
          share: value.spent > 0 ? total / value.spent : 0,
        }))
        .sort((a, b) => b.total - a.total);
      const top = cats[0];
      const busiest = [...value.days.entries()].sort((a, b) => b[1] - a[1])[0];
      const previous = map.get(shiftMonth(month, -1))?.spent ?? null;
      return {
        month,
        label: monthLabel(month),
        shortLabel: shortMonth(month),
        spent: value.spent,
        count: value.count,
        refund: value.refund,
        refundCount: value.refundCount,
        net: value.spent - value.refund,
        largest: value.largest,
        largestMerchant: value.largestMerchant,
        busiestDay: busiest ? { day: busiest[0], total: busiest[1] } : null,
        days: value.days.size,
        topId: top?.id ?? null,
        topLabel: top?.label ?? '—',
        topColor: top?.color ?? '#64748b',
        topShare: top?.share ?? 0,
        previous,
        delta: previous && previous > 0 ? (value.spent - previous) / previous : null,
        cats,
        merchants: [...value.merchants.entries()]
          .map(([key, merchant]) => ({ key, ...merchant }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 6),
      };
    });
}

/** Days from today to an expected date. Negative means it is already behind us. */
function daysAway(day: string): number {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((new Date(day + 'T00:00:00').getTime() - start) / 86_400_000);
}

/**
 * A date is only "due" when it is still ahead of the last row in the data. If the
 * expected date has already passed inside the statements and no charge landed,
 * the cadence is broken — that charge is not shown as upcoming.
 */
function dueLabel(day: string, coverageEnd: string): { text: string; tone: 'due' | 'soon' | 'beyond' } {
  const days = daysAway(day);
  if (day < coverageEnd) return { text: 'already passed inside the data', tone: 'beyond' };
  if (days < 0) return { text: `expected ${dayLabel(day)} · beyond the last statement`, tone: 'beyond' };
  if (days === 0) return { text: 'expected today', tone: 'due' };
  if (days <= 7) return { text: `in ${days} day${days === 1 ? '' : 's'}`, tone: 'due' };
  return { text: `in ${days} days`, tone: 'soon' };
}

export function MonthlySheet({
  transactions,
  overrides,
  rules,
  currency,
  activeMonth,
  subscriptions,
  onOpenMonth,
}: {
  transactions: Txn[];
  overrides: Overrides;
  rules: CustomRule[];
  currency: string;
  activeMonth: string | 'all';
  subscriptions: Subscription[];
  onOpenMonth: (month: string) => void;
}) {
  const [sort, setSort] = useState<Sort>('newest');
  const rows = useMemo(() => buildRows(transactions, overrides, rules), [transactions, overrides, rules]);

  const newest = rows[rows.length - 1]?.month ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const detailMonth = picked ?? (activeMonth !== 'all' ? activeMonth : newest);
  const detail = rows.find((row) => row.month === detailMonth) ?? null;

  const view = useMemo(() => {
    const copy = [...rows];
    if (sort === 'newest') copy.sort((a, b) => b.month.localeCompare(a.month));
    else if (sort === 'oldest') copy.sort((a, b) => a.month.localeCompare(b.month));
    else copy.sort((a, b) => b.spent - a.spent || b.month.localeCompare(a.month));
    return copy;
  }, [rows, sort]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (sum, row) => ({
          spent: sum.spent + row.spent,
          refund: sum.refund + row.refund,
          net: sum.net + row.net,
          count: sum.count + row.count,
          months: sum.months + (row.spent > 0 ? 1 : 0),
        }),
        { spent: 0, refund: 0, net: 0, count: 0, months: 0 },
      ),
    [rows],
  );

  // Where the data stops: a cadence whose expected date is already inside the
  // statements and produced no charge is broken, not "overdue".
  const coverageEnd = useMemo(
    () => transactions.reduce((max, txn) => (txn.day > max ? txn.day : max), ''),
    [transactions],
  );
  const upcoming = useMemo(
    () =>
      subscriptions
        .filter((subscription) => subscription.nextDue >= coverageEnd)
        .sort((a, b) => a.nextDue.localeCompare(b.nextDue))
        .slice(0, 6),
    [subscriptions, coverageEnd],
  );
  const broken = subscriptions.length - upcoming.length;
  const upcomingCost = upcoming.reduce((sum, subscription) => sum + subscription.monthlyCost, 0);
  const average = totals.months > 0 ? totals.spent / totals.months : 0;
  const peak = rows.reduce<MonthRow | null>((best, row) => (!best || row.spent > best.spent ? row : best), null);

  function exportCsv() {
    const header = [
      'Month',
      `Spent (${currency})`,
      `Refunds (${currency})`,
      `Net (${currency})`,
      'Payments',
      `Average payment (${currency})`,
      `Largest (${currency})`,
      'Active days',
      'Top category',
      'Change vs previous',
    ];
    const lines = rows.map((row) => [
      row.label,
      row.spent.toFixed(2),
      row.refund.toFixed(2),
      row.net.toFixed(2),
      String(row.count),
      (row.count ? row.spent / row.count : 0).toFixed(2),
      row.largest.toFixed(2),
      String(row.days),
      row.topLabel,
      row.delta === null ? '' : `${(row.delta * 100).toFixed(0)}%`,
    ]);
    const csv = [header, ...lines]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spendlens-months-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    logInfo('Exported the monthly sheet', `${rows.length} months as CSV`);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title="Spending per month"
        hint={`${totals.months} month${totals.months === 1 ? '' : 's'} of verified rows · ${moneyInt(totals.spent, currency)} spent in total`}
        action={
          <button type="button" className="pill" onClick={exportCsv} disabled={rows.length === 0}>
            <Download size={12} />
            CSV
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Spent" value={moneyInt(totals.spent, currency)} />
          <Figure label="Refunded" value={moneyInt(totals.refund, currency)} />
          <Figure label="Net" value={moneyInt(totals.net, currency)} />
          <Figure label="Average month" value={moneyInt(average, currency)} />
        </div>

        <div className="mt-5 border-t border-white/6 pt-4">
          {rows.length ? (
            <Columns
              bars={rows.map((row) => ({
                label: row.shortLabel,
                value: row.spent,
                color: row.month === detailMonth ? '#c4b5fd' : undefined,
                title: `${row.label} · ${money(row.spent, currency)}`,
              }))}
              currency={currency}
              height={152}
            />
          ) : (
            <Empty>No spending rows yet.</Empty>
          )}
        </div>

        {peak && (
          <p className="mt-2 text-[11.5px] text-white/40">
            Heaviest month: <span className="text-white/70">{peak.label}</span> · {money(peak.spent, currency)}
            {peak.topId ? ` · mostly ${peak.topLabel}` : ''}
          </p>
        )}
      </Card>

      <Card
        title="The sheet"
        hint="One line per month. Tap a month for its detail; the figures follow the same rules as the totals."
        action={
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as Sort)}
            className="field w-auto px-2 py-1.5 text-[12px]"
            aria-label="Sort months"
          >
            {(Object.keys(SORT_LABEL) as Sort[]).map((option) => (
              <option key={option} value={option}>
                {SORT_LABEL[option]}
              </option>
            ))}
          </select>
        }
      >
        {view.length === 0 ? (
          <Empty>Nothing to put in the sheet yet.</Empty>
        ) : (
          <div className="-mx-1 overflow-x-auto">
            {/* A phone keeps the four figures that answer "how much"; the
              * payment count, average, top category and month-on-month move are
              * still here from tablet width up. */}
            <table className="w-full border-collapse text-[12px] sm:min-w-[640px]">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-[0.11em] text-white/35">
                  <th className="px-2 py-2 text-left font-medium">Month</th>
                  <th className="px-2 py-2 text-right font-medium">Spent</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Refunds</th>
                  <th className="px-2 py-2 text-right font-medium">Net</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Payments</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Avg</th>
                  <th className="hidden px-2 py-2 text-left font-medium sm:table-cell">Top category</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">vs prev</th>
                </tr>
              </thead>
              <tbody>
                {view.map((row) => {
                  const active = row.month === detailMonth;
                  return (
                    <tr
                      key={row.month}
                      onClick={() => setPicked(row.month)}
                      className={`row-hover cursor-pointer border-t border-white/5 ${active ? 'bg-violet-400/[0.07]' : ''}`}
                      title={`Show ${row.label} in detail`}
                    >
                      <td className="whitespace-nowrap px-2 py-2.5 text-left">
                        <span className="flex items-center gap-2">
                          <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-violet-300' : 'bg-transparent'}`} />
                          <span className={active ? 'text-white' : 'text-white/80'}>{row.label}</span>
                          <span className="text-[10px] text-white/25">{row.days}d</span>
                        </span>
                      </td>
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right font-medium text-white/90">
                        {money(row.spent, currency)}
                      </td>
                      <td className="tnum hidden whitespace-nowrap px-2 py-2.5 text-right text-emerald-200/70 sm:table-cell">
                        {row.refund > 0 ? money(row.refund, currency) : '—'}
                      </td>
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right text-white/65">{money(row.net, currency)}</td>
                      <td className="tnum hidden whitespace-nowrap px-2 py-2.5 text-right text-white/50 sm:table-cell">{row.count}</td>
                      <td className="tnum hidden whitespace-nowrap px-2 py-2.5 text-right text-white/50 sm:table-cell">
                        {money(row.count ? row.spent / row.count : 0, currency)}
                      </td>
                      <td className="hidden whitespace-nowrap px-2 py-2.5 text-left sm:table-cell">
                        {row.topId ? (
                          <span className="flex items-center gap-1.5">
                            <Dot color={row.topColor} />
                            <span className="text-white/65">{row.topLabel}</span>
                            <span className="tnum text-[10px] text-white/30">{percent(row.topShare)}</span>
                          </span>
                        ) : (
                          <span className="text-white/25">—</span>
                        )}
                      </td>
                      <td
                        className={`tnum hidden whitespace-nowrap px-2 py-2.5 text-right sm:table-cell ${
                          row.delta === null ? 'text-white/25' : row.delta > 0 ? 'text-rose-200/80' : 'text-emerald-200/80'
                        }`}
                      >
                        {row.delta === null ? '—' : `${row.delta > 0 ? '▲' : '▼'} ${Math.abs(row.delta * 100).toFixed(0)}%`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-white/12 text-[11.5px] text-white/60">
                  <td className="px-2 py-2.5 text-left font-medium text-white/70">All months</td>
                  <td className="tnum px-2 py-2.5 text-right font-semibold text-white/85">{money(totals.spent, currency)}</td>
                  <td className="tnum hidden px-2 py-2.5 text-right sm:table-cell">{money(totals.refund, currency)}</td>
                  <td className="tnum px-2 py-2.5 text-right">{money(totals.net, currency)}</td>
                  <td className="tnum hidden px-2 py-2.5 text-right sm:table-cell">{totals.count}</td>
                  <td className="tnum hidden px-2 py-2.5 text-right sm:table-cell">{money(totals.count ? totals.spent / totals.count : 0, currency)}</td>
                  <td className="hidden px-2 py-2.5 text-left text-white/35 sm:table-cell">{compact(average)} avg/mo</td>
                  <td className="hidden px-2 py-2.5 sm:table-cell" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {detail && (
        <Card
          title={`${detail.label} in detail`}
          hint={`${detail.count} payment${detail.count === 1 ? '' : 's'} · ${detail.days} active day${detail.days === 1 ? '' : 's'} · average ${moneyInt(detail.count ? detail.spent / detail.count : 0, currency)}`}
          action={
            <button type="button" className="pill" onClick={() => onOpenMonth(detail.month)}>
              Open in Overview
              <ArrowRight size={12} />
            </button>
          }
        >
          <div className="grid gap-6 lg:grid-cols-2">
            <section>
              <h3 className="text-[10px] uppercase tracking-[0.13em] text-white/35">Where it went</h3>
              {detail.cats.length === 0 ? (
                <Empty>No counted payments in this month.</Empty>
              ) : (
                <ul className="mt-2 space-y-2">
                  {detail.cats.slice(0, 8).map((category) => (
                    <li key={category.id}>
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="flex min-w-0 items-center gap-2">
                          <Dot color={category.color} />
                          <span className="truncate text-white/70">{category.label}</span>
                        </span>
                        <span className="tnum shrink-0 text-white/80">
                          {moneyInt(category.total, currency)}
                          <span className="ml-1.5 text-[10.5px] text-white/30">{percent(category.share)}</span>
                        </span>
                      </div>
                      <div className="meter mt-1.5 h-1">
                        <span style={{ width: `${Math.max(category.share * 100, 2)}%`, background: category.color }} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {detail.cats.length > 8 && (
                <p className="mt-2 text-[11px] text-white/30">+{detail.cats.length - 8} more categories</p>
              )}
            </section>

            <section>
              <h3 className="text-[10px] uppercase tracking-[0.13em] text-white/35">Biggest merchants</h3>
              {detail.merchants.length === 0 ? (
                <Empty>Nothing counted.</Empty>
              ) : (
                <ul className="mt-2 divide-y divide-white/5">
                  {detail.merchants.map((merchant) => (
                    <li key={merchant.key} className="flex items-center justify-between gap-2 py-2 text-[12px]">
                      <span className="min-w-0">
                        <span className="block truncate text-white/75">{merchant.name}</span>
                        <span className="block text-[10.5px] text-white/30">{merchant.count} payment{merchant.count === 1 ? '' : 's'}</span>
                      </span>
                      <span className="tnum shrink-0 text-white/80">{money(merchant.total, currency)}</span>
                    </li>
                  ))}
                </ul>
              )}

              <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-white/6 pt-3 text-[11.5px]">
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.12em] text-white/30">Largest</dt>
                  <dd className="tnum mt-0.5 text-white/75">
                    {detail.largest > 0 ? money(detail.largest, currency) : '—'}
                  </dd>
                  <dd className="truncate text-[10.5px] text-white/30">{detail.largestMerchant ?? ''}</dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.12em] text-white/30">Busiest day</dt>
                  <dd className="tnum mt-0.5 text-white/75">
                    {detail.busiestDay ? money(detail.busiestDay.total, currency) : '—'}
                  </dd>
                  <dd className="text-[10.5px] text-white/30">
                    {detail.busiestDay ? `${dayLabel(detail.busiestDay.day)} · ${detail.count} payments in the month` : ''}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </Card>
      )}

      <Card
        title="Next up"
        hint="Repeat charges whose expected date is still ahead of the last row — the observed cadence, not a promise."
        action={
          <span className="chip">
            {upcomingCost > 0 ? `${moneyInt(upcomingCost, currency)}/mo` : 'none pending'}
          </span>
        }
      >
        {upcoming.length === 0 ? (
          <Empty>
            No repeat charge is still pending as of the last row ({dayLabel(coverageEnd)}). A cadence that already
            passed inside the statements is not shown as due.
          </Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {upcoming.map((subscription) => {
              const due = dueLabel(subscription.nextDue, coverageEnd);
              return (
                <li key={subscription.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                  <Dot color={subscription.color} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-white/80">{subscription.name}</span>
                    <span className="block text-[10.5px] text-white/35">
                      {subscription.cadence} · next ≈ {dayLabel(subscription.nextDue)} · {due.text}
                    </span>
                  </span>
                  <span
                    className={`chip shrink-0 text-[9.5px] ${
                      due.tone === 'due'
                        ? 'border-rose-400/25 bg-rose-400/10 text-rose-200'
                        : 'border-white/8 text-white/40'
                    }`}
                  >
                    {due.tone === 'due' ? 'due soon' : 'later'}
                  </span>
                  <span className="tnum shrink-0 text-[12.5px] text-white/80">{money(subscription.amount, currency)}</span>
                </li>
              );
            })}
          </ul>
        )}
        {broken > 0 && (
          <p className="mt-2.5 border-t border-white/6 pt-2 text-[10.5px] leading-relaxed text-white/30">
            {broken} repeat charge{broken === 1 ? '' : 's'} did not reappear on {broken === 1 ? 'its' : 'their'}{' '}
            expected date inside the statements — left out rather than shown as due.
          </p>
        )}
      </Card>

      <p className="flex items-center gap-2 px-1 text-[11px] text-white/25">
        <Table2 size={13} className="shrink-0" />
        Statement rows win for the dates they cover.
        <InfoTip text="A month covered by a statement uses the bank's own rows. A month with no statement uses the sheet rows only." />
      </p>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">{label}</p>
      <p className="tnum mt-1 text-[14px] font-semibold text-white/85">{value}</p>
    </div>
  );
}
