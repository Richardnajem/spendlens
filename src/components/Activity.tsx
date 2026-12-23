import { useMemo, useState } from 'react';
import { Download, Search, Trash2, X } from 'lucide-react';
import type { Analysis } from '../lib/analytics';
import type { CategoryId, Txn } from '../lib/types';
import type { Overrides, CustomRule } from '../lib/storage';
import { CATEGORIES, CATEGORY_BY_ID, categoryColor } from '../lib/catalog';
import { categoryOf } from '../lib/parse';
import { dayLabel, dayLabelFull, money, moneyInt, weekdayName } from '../lib/format';
import { info as logInfo } from '../lib/logger';
import { Card, Dot, Empty, InfoTip } from './ui';

type Sort = 'newest' | 'oldest' | 'largest' | 'smallest';
type KindFilter = 'spent' | 'refund' | 'payment' | 'transfer' | 'all';

const KIND_LABEL: Record<KindFilter, string> = {
  spent: 'Spending',
  refund: 'Refunds',
  payment: 'Card payments',
  transfer: 'Transfers',
  all: 'Everything',
};

const ORIGIN_LABEL: Record<Txn['origin'], string> = {
  statement: 'stmt',
  sheet: 'sheet',
  capture: 'capture',
  receipt: 'cash',
};

interface Props {
  analysis: Analysis;
  currency: string;
  overrides: Overrides;
  rules: CustomRule[];
  query: string;
  setQuery: (value: string) => void;
  category: CategoryId | 'all';
  setCategory: (value: CategoryId | 'all') => void;
  merchant: string | null;
  clearMerchant: () => void;
  onCategorise: (key: string) => void;
  /** Removes a cash spend recorded from a receipt; ids are `cash-<cash spend id>`. */
  onRemoveCashSpend?: (id: string) => void;
}

export function Activity({
  analysis,
  currency,
  overrides,
  rules,
  query,
  setQuery,
  category,
  setCategory,
  merchant,
  clearMerchant,
  onCategorise,
  onRemoveCashSpend,
}: Props) {
  const [sort, setSort] = useState<Sort>('newest');
  const [kind, setKind] = useState<KindFilter>('spent');

  const all = useMemo(() => {
    const rows = [...analysis.counted, ...analysis.declined, ...analysis.refunds, ...analysis.transfers];
    const seen = new Set<string>();
    return rows.filter((txn) => (seen.has(txn.id) ? false : (seen.add(txn.id), true)));
  }, [analysis.counted, analysis.declined, analysis.refunds, analysis.transfers]);

  const merchantName = useMemo(() => {
    if (!merchant) return null;
    return all.find((txn) => txn.key === merchant)?.merchant ?? merchant;
  }, [merchant, all]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = all.filter((txn) => {
      if (kind === 'spent' && !(txn.kind === 'purchase' || txn.kind === 'fee')) return false;
      if (kind === 'refund' && txn.kind !== 'refund') return false;
      if (kind === 'payment' && txn.kind !== 'payment') return false;
      if (kind === 'transfer' && txn.kind !== 'transfer') return false;
      if (category !== 'all' && categoryOf(txn, overrides, rules) !== category) return false;
      if (merchant && txn.key !== merchant) return false;
      if (!needle) return true;
      return (
        txn.merchant.toLowerCase().includes(needle) ||
        txn.raw.toLowerCase().includes(needle) ||
        txn.day.includes(needle)
      );
    });
    const descending = sort === 'newest' || sort === 'largest';
    return rows.sort((a, b) => {
      if (a.day !== b.day) return descending ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day);
      if (sort === 'largest') return b.amount - a.amount;
      if (sort === 'smallest') return a.amount - b.amount;
      if (sort === 'oldest') return (a.time ?? '').localeCompare(b.time ?? '');
      return (b.time ?? '').localeCompare(a.time ?? '');
    });
  }, [all, category, kind, merchant, overrides, query, rules, sort]);

  const groups = useMemo(() => {
    const map = new Map<string, Txn[]>();
    for (const txn of filtered) {
      const rows = map.get(txn.day) ?? [];
      rows.push(txn);
      map.set(txn.day, rows);
    }
    // Days follow the chosen direction too, so "oldest first" really starts at the beginning.
    const ascending = sort === 'oldest' || sort === 'smallest';
    return [...map.entries()].sort(([a], [b]) => (ascending ? a.localeCompare(b) : b.localeCompare(a)));
  }, [filtered, sort]);

  const countedTotal = filtered
    .filter((txn) => !txn.declined && (txn.kind === 'purchase' || txn.kind === 'fee'))
    .reduce((sum, txn) => sum + txn.amount, 0);
  const refundTotal = filtered.filter((txn) => txn.kind === 'refund').reduce((sum, txn) => sum + txn.amount, 0);
  const transferTotal = filtered.filter((txn) => txn.kind === 'transfer' && !txn.declined).reduce((sum, txn) => sum + txn.amount, 0);

  function exportCsv() {
    const header = ['Date', 'Time', 'Merchant', `Amount (${currency})`, 'Kind', 'Category', 'Source', 'Declined'];
    const lines = filtered.map((txn) => [
      txn.day,
      txn.time ?? '',
      txn.merchant,
      txn.amount.toFixed(2),
      txn.kind,
      CATEGORY_BY_ID[categoryOf(txn, overrides, rules)]?.label ?? 'Needs a category',
      txn.origin,
      txn.declined ? 'yes' : 'no',
    ]);
    const csv = [header, ...lines]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spendlens-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    logInfo('Exported the filtered rows', `${filtered.length} transactions as CSV`);
  }

  const hasFilters = query.trim() !== '' || category !== 'all' || merchant !== null || kind !== 'spent';

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card title="Find a payment" hint="Search by merchant or date, then narrow with a category.">
        <div className="grid gap-2.5 sm:grid-cols-[1.6fr_1fr_1fr]">
          <label className="relative block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              id="activity-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Merchant, or 2026-05…"
              className="field field-search"
              type="search"
            />
          </label>

          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as CategoryId | 'all')}
            className="field"
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            {CATEGORIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>

          <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="field" aria-label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest first</option>
            <option value="smallest">Smallest first</option>
          </select>
        </div>

        <div className="no-scrollbar mt-3 flex items-center gap-1.5 overflow-x-auto">
          {(Object.keys(KIND_LABEL) as KindFilter[]).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setKind(option)}
              className={`pill ${kind === option ? 'pill-active' : ''}`}
            >
              {KIND_LABEL[option]}
            </button>
          ))}
          {merchant && (
            <button type="button" className="pill pill-active" onClick={clearMerchant}>
              {merchantName}
              <X size={12} />
            </button>
          )}
          {hasFilters && (
            <button
              type="button"
              className="pill"
              onClick={() => {
                setQuery('');
                setCategory('all');
                clearMerchant();
                setKind('spent');
                setSort('newest');
              }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Outside the chip scroller: with `ml-auto` inside it the button sat at
            x=424 on a 412 px phone — completely off-screen and untappable. The
            flex row is what lets `ml-auto` right-align it on a wide screen. */}
        <div className="mt-2.5 flex">
          <button
            type="button"
            className="btn w-full justify-center sm:ml-auto sm:w-auto"
            onClick={exportCsv}
            disabled={filtered.length === 0}
          >
            <Download size={14} />
            Export CSV
          </button>
        </div>
      </Card>

      <Card
        title={`${filtered.length} payment${filtered.length === 1 ? '' : 's'}`}
        hint={`${moneyInt(countedTotal, currency)} spent${refundTotal > 0 ? ` · ${moneyInt(refundTotal, currency)} refunded` : ''}${transferTotal > 0 ? ` · ${moneyInt(transferTotal, currency)} transferred` : ''}`}
      >
        {groups.length === 0 ? (
          <Empty>Nothing matches those filters.</Empty>
        ) : (
          <div className="space-y-5">
            {groups.map(([day, rows]) => {
              const dayTotal = rows
                .filter((txn) => txn.kind === 'purchase' || txn.kind === 'fee')
                .reduce((sum, txn) => sum + txn.amount, 0);
              return (
                <section key={day}>
                  <header className="sticky top-[132px] z-10 -mx-2 mb-1 flex items-center justify-between gap-3 rounded-lg bg-[#0a0c15]/85 px-2 py-1.5 backdrop-blur lg:top-[126px]">
                    <div className="flex items-baseline gap-2">
                      <h3 className="text-[12.5px] font-semibold text-white/80">{dayLabel(day)}</h3>
                      <span className="text-[10.5px] uppercase tracking-wider text-white/30">
                        {weekdayName(new Date(day + 'T00:00:00').getDay())}
                      </span>
                    </div>
                    <span className="tnum text-[11.5px] text-white/40">{money(dayTotal, currency)}</span>
                  </header>

                  <ul className="divide-y divide-white/5">
                    {rows.map((txn) => {
                      const currentCategory = categoryOf(txn, overrides, rules);
                      const isCredit = txn.kind === 'refund' || txn.kind === 'payment';
                      return (
                        <li key={txn.id} className="row-hover flex items-center gap-3 rounded-lg px-1 py-2.5">

                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-1.5">
                              {/* Only a row that has a time prints one: statement
                                  rows have none, and a fixed gutter left 40 dp of
                                  em dashes down the whole phone list. */}
                              {txn.time && (
                                <span className="tnum shrink-0 text-[11px] text-white/30">{txn.time}</span>
                              )}
                              <span className="truncate text-[13px] text-white/85">{txn.merchant}</span>
                              {txn.declined && (
                                <span className="chip shrink-0 border-rose-400/25 bg-rose-400/10 text-[9.5px] text-rose-200">
                                  declined
                                </span>
                              )}
                              {txn.kind === 'transfer' && (
                                <span className="chip shrink-0 border-sky-400/25 bg-sky-400/10 text-[9.5px] text-sky-200">
                                  transfer
                                </span>
                              )}
                              <span className="chip shrink-0 border-white/8 text-[9.5px] text-white/30">
                                {txn.manual ? 'manual' : ORIGIN_LABEL[txn.origin]}
                              </span>
                            </p>
                            <button
                              type="button"
                              onClick={() => onCategorise(txn.key)}
                              className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/8 px-2 py-0.5 text-[10.5px] text-white/50 transition hover:border-white/20 hover:text-white/80"
                              title="Change this merchant's category"
                            >
                              <Dot color={categoryColor(currentCategory)} />
                              {CATEGORY_BY_ID[currentCategory]?.short ?? 'Unsorted'}
                            </button>
                          </div>

                          <span
                            className={`tnum shrink-0 text-[13px] font-medium ${
                              txn.declined
                                ? 'text-white/30 line-through'
                                : isCredit
                                  ? 'text-emerald-200/85'
                                  : 'text-white/85'
                            }`}
                          >
                            {isCredit ? '+' : ''}
                            {money(txn.amount, currency)}
                          </span>

                          {txn.origin === 'receipt' && onRemoveCashSpend && (
                            <button
                              type="button"
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-white/25 transition hover:bg-white/5 hover:text-rose-200"
                              onClick={() => onRemoveCashSpend(txn.id.replace(/^cash-/, ''))}
                              aria-label={`Remove the cash spend for ${txn.merchant}`}
                              title="Remove this cash spend (the receipt lines in Pricing stay)"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Card>

      <p className="flex items-center gap-1.5 px-1 text-[11px] text-white/25">
        {analysis.firstDay ? spanLabel(analysis) : 'No dated rows on this tab.'}
        {analysis.firstDay && <InfoTip text="Statements, sheet rows and captures are combined. Transfers and declined attempts are shown but not counted as spending." />}
      </p>
    </div>
  );
}

function spanLabel(analysis: Analysis): string {
  if (!analysis.firstDay || !analysis.lastDay) return 'No data';
  return `${dayLabelFull(analysis.firstDay)} → ${dayLabelFull(analysis.lastDay)}`;
}
