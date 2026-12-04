import { useMemo, useState } from 'react';
import { Download, Table2 } from 'lucide-react';
import type { CategoryId, Txn } from '../lib/types';
import type { CustomRule, Overrides } from '../lib/storage';
import { categoryOf } from '../lib/parse';
import { CATEGORY_BY_ID } from '../lib/catalog';
import { compact, money, moneyInt, monthLabel, percent } from '../lib/format';
import { shiftMonth } from '../lib/analytics';
import { info as logInfo } from '../lib/logger';
import { Card, Dot, Empty } from './ui';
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
  days: number;
  topId: CategoryId | null;
  topLabel: string;
  topColor: string;
  topShare: number;
  previous: number | null;
  delta: number | null;
}

function shortMonth(month: string): string {
  const [, mm] = month.split('-');
  return new Date(2000, Number(mm) - 1, 1).toLocaleDateString('en-GB', { month: 'short' });
}

function buildRows(transactions: Txn[], overrides: Overrides, rules: CustomRule[]): MonthRow[] {
  const map = new Map<
    string,
    { spent: number; count: number; refund: number; refundCount: number; largest: number; days: Set<string>; cats: Map<string, number> }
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
      days: new Set<string>(),
      cats: new Map<string, number>(),
    };
    if (txn.kind === 'purchase' || txn.kind === 'fee') {
      row.spent += txn.amount;
      row.count += 1;
      row.days.add(txn.day);
      row.largest = Math.max(row.largest, txn.amount);
      const category = categoryOf(txn, overrides, rules);
      row.cats.set(category, (row.cats.get(category) ?? 0) + txn.amount);
    } else if (txn.kind === 'refund') {
      row.refund += txn.amount;
      row.refundCount += 1;
    }
    map.set(month, row);
  }

  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, value]) => {
      const top = [...value.cats.entries()].sort((a, b) => b[1] - a[1])[0];
      const topId = (top?.[0] as CategoryId | undefined) ?? null;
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
        days: value.days.size,
        topId,
        topLabel: topId ? (CATEGORY_BY_ID[topId]?.label ?? 'Unsorted') : '—',
        topColor: topId ? (CATEGORY_BY_ID[topId]?.color ?? '#64748b') : '#64748b',
        topShare: top && value.spent > 0 ? top[1] / value.spent : 0,
        previous,
        delta: previous && previous > 0 ? (value.spent - previous) / previous : null,
      };
    });
}

export function MonthlySheet({
  transactions,
  overrides,
  rules,
  currency,
  activeMonth,
  onOpenMonth,
}: {
  transactions: Txn[];
  overrides: Overrides;
  rules: CustomRule[];
  currency: string;
  activeMonth: string | 'all';
  onOpenMonth: (month: string) => void;
}) {
  const [sort, setSort] = useState<Sort>('newest');
  const rows = useMemo(() => buildRows(transactions, overrides, rules), [transactions, overrides, rules]);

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
                color: row.month === activeMonth ? '#c4b5fd' : undefined,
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
        hint="One line per month. Tap a month to open it everywhere; the figures follow the same rules as the totals."
        action={
          <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="field w-auto px-2 py-1.5 text-[12px]" aria-label="Sort months">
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
            <table className="w-full min-w-[640px] border-collapse text-[12px]">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-[0.11em] text-white/35">
                  <th className="px-2 py-2 text-left font-medium">Month</th>
                  <th className="px-2 py-2 text-right font-medium">Spent</th>
                  <th className="px-2 py-2 text-right font-medium">Refunds</th>
                  <th className="px-2 py-2 text-right font-medium">Net</th>
                  <th className="px-2 py-2 text-right font-medium">Payments</th>
                  <th className="px-2 py-2 text-right font-medium">Avg</th>
                  <th className="px-2 py-2 text-left font-medium">Top category</th>
                  <th className="px-2 py-2 text-right font-medium">vs prev</th>
                </tr>
              </thead>
              <tbody>
                {view.map((row) => {
                  const active = row.month === activeMonth;
                  return (
                    <tr
                      key={row.month}
                      onClick={() => onOpenMonth(row.month)}
                      className={`row-hover cursor-pointer border-t border-white/5 ${active ? 'bg-violet-400/[0.07]' : ''}`}
                      title={`Open ${row.label} on the overview`}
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
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right text-emerald-200/70">
                        {row.refund > 0 ? money(row.refund, currency) : '—'}
                      </td>
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right text-white/65">{money(row.net, currency)}</td>
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right text-white/50">{row.count}</td>
                      <td className="tnum whitespace-nowrap px-2 py-2.5 text-right text-white/50">
                        {money(row.count ? row.spent / row.count : 0, currency)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-left">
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
                        className={`tnum whitespace-nowrap px-2 py-2.5 text-right ${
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
                  <td className="tnum px-2 py-2.5 text-right">{money(totals.refund, currency)}</td>
                  <td className="tnum px-2 py-2.5 text-right">{money(totals.net, currency)}</td>
                  <td className="tnum px-2 py-2.5 text-right">{totals.count}</td>
                  <td className="tnum px-2 py-2.5 text-right">{money(totals.count ? totals.spent / totals.count : 0, currency)}</td>
                  <td className="px-2 py-2.5 text-left text-white/35">{compact(average)} avg/mo</td>
                  <td className="px-2 py-2.5" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-white/25">
        <Table2 size={13} className="mt-0.5 shrink-0" />
        A statement wins for the dates it covers, so these months are the bank's own rows. A month with no
        statement is the sheet's rows only.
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
