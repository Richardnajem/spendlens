import { useEffect, useMemo, useState } from 'react';
import { ClipboardCopy, Download, Minus, Plus, RefreshCw, RotateCcw, ScanLine, Search, Send, Star, Tags, Trash2, TrendingUp } from 'lucide-react';
import {
  basketCheapest,
  basketTotal,
  priceComparisons,
  priceSpreads,
  priceEvidence,
  unitPrice,
  unitSuffix,
  type BasketLine,
  type ExtraPrice,
  type PriceItem,
} from '../lib/pricing';
import { usePricing } from '../lib/usePricing';
import { GROCERY_CATEGORIES, groceryColor } from '../lib/item-catalog';
import { groupReceipts, matchReceipt, type ReceiptGroup } from '../lib/receipt-match';
import type { StoredReceiptEntry, WatchEntry } from '../lib/storage';
import type { CashSpend } from '../lib/types';
import type { Txn } from '../lib/types';
import { dayLabel, money, moneyInt, percent, relativeTime } from '../lib/format';
import { info as logInfo } from '../lib/logger';
import { Card, Dot, Empty, InfoTip } from './ui';
import { Columns } from './Charts';
import { ReceiptSheet } from './ReceiptSheet';

type Sort = 'name' | 'price' | 'bought' | 'dearer';

const SORT_LABEL: Record<Sort, string> = {
  name: 'A–Z',
  price: 'Highest price',
  bought: 'Most bought',
  dearer: 'Rising most',
};

export function PricingView({
  sheetId,
  currency,
  lines,
  setLines,
      receipts,
    onAddReceipt,
    cashScanIds,
  itemCategories,
  onSetCategory,
  transactions,
  watchlist,
  onToggleWatch,
  onSetWatchMax,
  canPush,
  onPushReceipts,
  onOpenSettings,
  /** Increments when the Overview's receipt widget asks for the reader. */
  openReceipt = 0,
  focusKey,
  onFocusHandled,
}: {
  sheetId: string;
  currency: string;
  lines: BasketLine[];
  setLines: (lines: BasketLine[]) => void;
  receipts: StoredReceiptEntry[];
  onAddReceipt: (entries: StoredReceiptEntry[], cash: CashSpend | null) => void;
  /** Cash receipts already counted as spending, so a scan says so instead of "no card row". */
  cashScanIds: string[];
  itemCategories: Record<string, string>;
  onSetCategory: (key: string, category: string) => void;
  transactions: Txn[];
  watchlist: WatchEntry[];
  onToggleWatch: (item: PriceItem) => void;
  onSetWatchMax: (key: string, max: number | null) => void;
  canPush: boolean;
  onPushReceipts: () => void;
  onOpenSettings: () => void;
  openReceipt?: number;
  /** An item opened from the global search. */
  focusKey?: string | null;
  onFocusHandled: () => void;
}) {
  const extras: ExtraPrice[] = useMemo(
    () => receipts.map((entry) => ({ item: entry.item, price: entry.price, qty: entry.qty, store: entry.store, day: entry.day })),
    [receipts],
  );
  const pricing = usePricing(sheetId, extras, itemCategories);

  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [category, setCategory] = useState<string>('all');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  useEffect(() => {
    if (openReceipt > 0) setReceiptOpen(true);
  }, [openReceipt]);

  useEffect(() => {
    if (!focusKey) return;
    setSelectedKey(focusKey);
    setQuery('');
    setCategory('all');
    onFocusHandled();
  }, [focusKey, onFocusHandled]);

  const itemMap = useMemo(() => new Map(pricing.items.map((item) => [item.key, item])), [pricing.items]);
  const categories = useMemo(
    () => [...new Set(pricing.items.map((item) => item.category))].sort((a, b) => a.localeCompare(b)),
    [pricing.items],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = pricing.items.filter((item) => {
      if (category !== 'all' && item.category !== category) return false;
      if (!needle) return true;
      return (
        item.name.toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle) ||
        item.stores.some((store) => store.toLowerCase().includes(needle))
      );
    });
    const copy = [...rows];
    if (sort === 'price') copy.sort((a, b) => b.price - a.price);
    else if (sort === 'bought') copy.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    else if (sort === 'dearer') copy.sort((a, b) => (b.changePct ?? -1) - (a.changePct ?? -1));
    else copy.sort((a, b) => a.name.localeCompare(b.name));
    return copy;
  }, [category, pricing.items, query, sort]);

  const selected = selectedKey ? itemMap.get(selectedKey) ?? null : null;
  const dearer = useMemo(
    () => pricing.items.filter((item) => item.dearer).sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0)),
    [pricing.items],
  );
  const suggestions = useMemo(() => pricing.items.filter((item) => item.suggestion), [pricing.items]);
  const comparisons = useMemo(() => priceComparisons(pricing.items, 10), [pricing.items]);
  const spreads = useMemo(() => priceSpreads(pricing.items, 8), [pricing.items]);
  const basketGap = useMemo(() => basketCheapest(lines, itemMap), [lines, itemMap]);
  const other = pricing.items.filter((item) => item.category === 'Other/Misc' || item.category === 'Uncategorised');

  const total = basketTotal(lines, itemMap);
  const units = lines.reduce((sum, line) => sum + line.qty, 0);
  const edited = lines.filter((line) => line.price !== null).length;
  const receiptObservations = pricing.items.reduce(
    (sum, item) => sum + item.observations.filter((observation) => observation.source === 'receipt').length,
    0,
  );

  const watchKeys = useMemo(() => new Set(watchlist.map((entry) => entry.key)), [watchlist]);
  const groups = useMemo(() => groupReceipts(receipts), [receipts]);
  const watched = useMemo(
    () =>
      watchlist
        .map((entry) => ({ entry, item: itemMap.get(entry.key) ?? null }))
        .sort((a, b) => a.entry.name.localeCompare(b.entry.name)),
    [watchlist, itemMap],
  );
  const alerts = watched.filter(({ entry, item }) => {
    if (!item?.latest) return false;
    if (entry.max !== null) return item.latest.price >= entry.max;
    return item.dearer;
  }).length;

  const status = (() => {
    if (pricing.phase === 'live') return `Live · ${relativeTime(pricing.fetchedAt)}`;
    if (pricing.phase === 'cached') return `Saved copy · ${relativeTime(pricing.fetchedAt)}`;
    if (pricing.phase === 'loading') return 'Reading the price log…';
    if (pricing.phase === 'empty') return 'Nothing read yet';
    return 'Read failed';
  })();

  function add(item: PriceItem) {
    const existing = lines.find((line) => line.key === item.key);
    if (existing) {
      setLines(lines.map((line) => (line.key === item.key ? { ...line, qty: line.qty + 1 } : line)));
      return;
    }
    setLines([...lines, { key: item.key, name: item.name, qty: 1, price: null }]);
  }

  function changeQty(key: string, delta: number) {
    setLines(
      lines
        .map((line) => (line.key === key ? { ...line, qty: Math.max(0, line.qty + delta) } : line))
        .filter((line) => line.qty > 0),
    );
  }

  function setPrice(key: string, value: string) {
    const amount = Number(value);
    setLines(
      lines.map((line) =>
        line.key === key ? { ...line, price: value.trim() === '' || !Number.isFinite(amount) ? null : amount } : line,
      ),
    );
  }

  function addGroupToBasket(group: ReceiptGroup) {
    const next = [...lines];
    for (const line of group.lines) {
      const key = line.item.trim().toUpperCase();
      const item = itemMap.get(key);
      const index = next.findIndex((row) => row.key === key);
      if (index >= 0) {
        next[index] = { ...next[index], qty: next[index].qty + Math.max(1, line.qty) };
      } else {
        // An item the price log does not know yet keeps the receipt's own price,
        // labelled in the basket as the user's number rather than a usual price.
        next.push({ key, name: line.item, qty: Math.max(1, line.qty), price: item ? null : line.price });
      }
    }
    setLines(next);
    logInfo('Receipt added to the basket', `${group.lines.length} lines from ${group.store || 'a scan'}`);
  }

  function exportCsv() {
    const header = ['Item', `Usual price (${currency})`, `Lowest (${currency})`, `Highest (${currency})`, 'Purchases', 'Shop', 'Category'];
    const rows = visible.map((item) => [
      item.name,
      item.price.toFixed(2),
      item.min.toFixed(2),
      item.max.toFixed(2),
      String(item.count),
      item.stores[0] ?? '',
      item.category,
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spendlens-prices-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    logInfo('Exported the price list', `${visible.length} items as CSV`);
  }

  async function copyShoppingList() {
    const grouped = new Map<string, string[]>();
    for (const line of lines) {
      const item = itemMap.get(line.key);
      const aisle = item?.category || 'Other';
      const rows = grouped.get(aisle) ?? [];
      rows.push(`${line.name}  ×${line.qty}`);
      grouped.set(aisle, rows);
    }
    const text = [
      `SpendLens shopping list · ${money(total, currency)}`,
      '',
      ...[...grouped.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([aisle, rows]) => `${aisle}\n${rows.map((row) => `- [ ] ${row}`).join('\n')}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      logInfo('Shopping list copied', `${lines.length} lines grouped into ${grouped.size} aisles`);
    } catch {
      // Clipboard permission can be refused; the fallback still copies.
      const area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      logInfo('Shopping list copied', 'via the fallback selector');
    }
  }

  function exportBasket() {
    const header = ['Item', 'Qty', `Unit (${currency})`, `Line total (${currency})`];
    const rows = lines.map((line) => {
      const unit = unitPrice(line, itemMap);
      return [line.name, String(line.qty), unit.toFixed(2), (unit * line.qty).toFixed(2)];
    });
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spendlens-basket-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    logInfo('Exported the basket', `${lines.length} lines as CSV`);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title="What things cost"
        hint={`Every item in the “${pricing.tab}” tab with its usual price — the median of what you actually paid for it.`}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="pill" onClick={() => setReceiptOpen(true)}>
              <ScanLine size={12} />
              Scan receipt
            </button>
            <button type="button" className="pill" onClick={() => void pricing.refresh()} disabled={pricing.loading}>
              <RefreshCw size={12} className={pricing.loading ? 'spin' : ''} />
              {status}
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Items" value={pricing.stats ? String(pricing.stats.items) : '—'} />
          <Figure label="Purchases read" value={pricing.stats ? String(pricing.stats.used) : '—'} />
          <Figure label="Categories" value={String(categories.length)} />
          <Figure label="From receipts" value={String(receiptObservations)} />
        </div>

        {pricing.error && (
          <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/[0.07] px-3 py-2 text-[12px] leading-snug text-amber-100/90">
            {pricing.error}
            {pricing.items.length > 0
              ? ` Showing the saved list, ${relativeTime(pricing.fetchedAt)} old — nothing was replaced by a guess.`
              : ' Nothing is shown rather than a made-up price.'}
          </p>
        )}

        {receipts.length > 0 && (
          <p className="mt-3 text-[10.5px] leading-relaxed text-white/30">
            {receipts.length} receipt line{receipts.length === 1 ? '' : 's'} added on this device are merged into the
            prices and marked “receipt” in each item's history. They are not written to the sheet.
          </p>
        )}
      </Card>

      <Card
        title="Basket"
        hint={`${lines.length} item${lines.length === 1 ? '' : 's'} · ${units} unit${units === 1 ? '' : 's'} · priced at the usual prices above`}
        action={<span className="chip">{moneyInt(total, currency)}</span>}
      >
        {lines.length === 0 ? (
          <Empty>Nothing in the basket yet — add an item from the list below.</Empty>
        ) : (
          <>
            <ul className="divide-y divide-white/5">
              {lines.map((line) => {
                const item = itemMap.get(line.key);
                const unit = unitPrice(line, itemMap);
                return (
                  <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] text-white/85">{line.name}</span>
                      <span className="block text-[10.5px] text-white/35">
                        {item ? `${item.category} · ${priceEvidence(item)}` : 'no longer in the price log'}
                        {line.price !== null && ' · price edited by you'}
                      </span>
                    </span>

                    <span className="flex shrink-0 items-center gap-1">
                      <button type="button" className="btn px-2 py-1" onClick={() => changeQty(line.key, -1)} aria-label={`One fewer ${line.name}`}>
                        <Minus size={12} />
                      </button>
                      <span className="tnum w-6 text-center text-[12.5px] text-white/80">{line.qty}</span>
                      <button type="button" className="btn px-2 py-1" onClick={() => changeQty(line.key, 1)} aria-label={`One more ${line.name}`}>
                        <Plus size={12} />
                      </button>
                    </span>

                    <label className="flex shrink-0 items-center gap-1.5">
                      <span className="sr-only">{`${line.name} price`}</span>
                      <input
                        className={`field w-[86px] px-2 py-1 text-right text-[12px] ${line.price !== null ? 'text-amber-100' : ''}`}
                        type="number"
                        min="0"
                        step="0.25"
                        inputMode="decimal"
                        value={unit}
                        onChange={(event) => setPrice(line.key, event.target.value)}
                        title={line.price === null ? 'Usual price from the sheet' : 'Edited price'}
                      />
                    </label>

                    <span className="tnum w-[86px] shrink-0 text-right text-[12.5px] font-medium text-white/85">
                      {money(unit * line.qty, currency)}
                    </span>

                    <button
                      type="button"
                      className="shrink-0 rounded-lg p-1.5 text-white/30 transition hover:bg-white/5 hover:text-rose-200"
                      onClick={() => setLines(lines.filter((row) => row.key !== line.key))}
                      aria-label={`Remove ${line.name}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
              <p className="tnum text-[18px] font-semibold text-white/90">{money(total, currency)}</p>
              <p className="text-[11px] text-white/35">
                {edited > 0 ? `${edited} price${edited === 1 ? '' : 's'} edited by you` : 'at the usual prices'}
              </p>
              {basketGap.saving > 0.005 && (
                <p className="w-full text-[11px] text-emerald-200/70">
                  At each item's cheapest recorded shop: {money(basketGap.cheapest, currency)} —{' '}
                  {money(basketGap.saving, currency)} less than the usual prices.
                  {basketGap.withoutShop.length > 0 &&
                    ` (${basketGap.withoutShop.length} line${basketGap.withoutShop.length === 1 ? '' : 's'} with no shop on record kept the usual price.)`}
                </p>
              )}
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={() => void copyShoppingList()}
                  title="Copy the list, grouped by aisle"
                >
                  <ClipboardCopy size={13} />
                  Copy list
                </button>
                <button type="button" className="btn px-2.5" onClick={exportBasket} title="Export the basket as CSV">
                  <Download size={13} />
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setLines(lines.map((line) => ({ ...line, price: null })))}
                  disabled={edited === 0}
                >
                  <RotateCcw size={13} />
                  Reset prices
                </button>
                <button type="button" className="btn" onClick={() => setLines([])}>
                  <Trash2 size={13} />
                  Clear
                </button>
              </div>
            </div>
          </>
        )}
      </Card>

      <Card
        title={selected ? `${selected.name} · price history` : 'Price history'}
        hint={
          selected
            ? `${selected.count} purchase${selected.count === 1 ? '' : 's'} · usual ${money(selected.price, currency)} · every price in the log`
            : 'Tap an item in the list to see every price it was bought at.'
        }
        action={
          selected && selected.observations.length > 1 ? (
            <span
              className={`chip ${
                selected.dearer
                  ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
                  : 'border-emerald-300/20 bg-emerald-300/5 text-emerald-200/80'
              }`}
            >
              <TrendingUp size={11} />
              {selected.changePct === null
                ? 'no earlier price'
                : `${selected.changePct > 0 ? '+' : ''}${percent(selected.changePct, 1)} last`}
            </span>
          ) : undefined
        }
      >
        {!selected ? (
          <Empty>Pick an item to see its prices over time, the shops it came from and whether it has crept up.</Empty>
        ) : (
          <div className="space-y-4">
            <Columns
              bars={selected.observations.map((observation, index) => ({
                label: observation.day ? dayLabel(observation.day) : '—',
                value: observation.price,
                color: observation.source === 'receipt' ? '#67e8f9' : undefined,
                title: `${observation.day ?? observation.raw} · ${money(observation.price, currency)} · ${observation.store || 'no shop'}${observation.source === 'receipt' ? ' · from a receipt' : ''} (${index + 1}/${selected.observations.length})`,
              }))}
              currency={currency}
              height={140}
            />

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Figure label="Usual" value={money(selected.price, currency)} />
              <Figure label="Lowest–highest" value={`${money(selected.min, currency)} – ${money(selected.max, currency)}`} />
              <Figure
                label="Cheapest shop"
                value={selected.cheapest ? `${selected.cheapest.store || 'unknown'} · ${money(selected.cheapest.price, currency)}` : '—'}
              />
              <Figure
                label={selected.size ? `Per unit (${selected.size.label})` : 'Per unit'}
                value={selected.unitPrice ? `${money(selected.unitPrice, currency)} ${unitSuffix(selected.size!.unit)}` : 'size not in the name'}
                note={
                  selected.cheapestUnit
                    ? `cheapest ${selected.cheapestUnit.store || 'unknown'} · ${money(selected.cheapestUnit.price, currency)} ${unitSuffix(selected.size!.unit)}`
                    : selected.size
                      ? undefined
                      : 'no unit price is invented without a size'
                }
              />
            </div>

            <ul className="divide-y divide-white/5">
              {[...selected.observations].reverse().map((observation, index) => (
                <li key={`${observation.day}-${observation.price}-${index}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-[12px]">
                  <span className="tnum w-[92px] shrink-0 text-white/45">
                    {observation.day ? dayLabel(observation.day) : 'no date'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-white/70">{observation.store || 'shop not recorded'}</span>
                  <span
                    className={`chip shrink-0 text-[9px] ${
                      observation.source === 'receipt' ? 'border-cyan-300/25 text-cyan-100/80' : 'border-white/8 text-white/35'
                    }`}
                  >
                    {observation.source}
                  </span>
                  <span className="tnum w-[86px] shrink-0 text-right font-medium text-white/85">
                    {money(observation.price, currency)}
                  </span>
                </li>
              ))}
            </ul>

            <p className="text-[10.5px] leading-relaxed text-white/30">
              Dates are read day-first (DD/MM/YYYY), the log's own convention — proven by its rows whose first number
              is above 12 (13/02/2026, 25/01/2026). A row whose date cannot be read keeps its price but is not placed
              on the timeline.
            </p>
          </div>
        )}
      </Card>

      {dearer.length > 0 && (
        <Card
          title="What got dearer"
          hint="Latest price at least 10% above the median of that item's earlier prices. Compared like for like, not inflation-adjusted."
        >
          <ul className="divide-y divide-white/5">
            {dearer.slice(0, 8).map((item) => (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => setSelectedKey(item.key)}
                  className="row-hover flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-1.5 py-2.5 text-left"
                >
                  <Dot color={groceryColor(item.category)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] text-white/80">{item.name}</span>
                    <span className="block text-[10.5px] text-white/35">
                      usual {money(item.price, currency)} · last {item.latest ? money(item.latest.price, currency) : '—'}
                      {item.latest?.store ? ` at ${item.latest.store}` : ''}
                    </span>
                  </span>
                  <span className="chip shrink-0 border-rose-400/25 bg-rose-400/10 text-[10px] text-rose-200">
                    +{percent(item.changePct ?? 0, 0)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card
        title="Categories"
        hint={`${pricing.items.length - other.length} of ${pricing.items.length} items have a specific category · ${other.length} sit in Other/Misc or uncategorised. A keyword only suggests; it is applied when you accept it.`}
        action={
          suggestions.length > 0 ? (
            <button
              type="button"
              className="pill"
              onClick={() => {
                for (const item of suggestions) if (item.suggestion) onSetCategory(item.key, item.suggestion.category);
                logInfo('Category suggestions applied', `${suggestions.length} items`);
              }}
            >
              <Tags size={12} />
              Apply all {suggestions.length}
            </button>
          ) : undefined
        }
      >
        <div className="flex flex-wrap gap-2">
          {GROCERY_CATEGORIES.map((name) => {
            const count = pricing.items.filter((item) => item.category === name).length;
            return (
              <span key={name} className="chip">
                <Dot color={groceryColor(name)} />
                {name}
                <span className="tnum text-white/40">{count}</span>
              </span>
            );
          })}
        </div>

        {suggestions.length === 0 ? (
          <p className="mt-3 text-[11.5px] text-white/35">
            No item needs a category — every other row already has one, and none of the remaining names matched a
            keyword.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {suggestions.map((item) => (
              <li key={item.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[12px]">
                <span className="min-w-0 flex-1 truncate text-white/75">{item.name}</span>
                <span className="chip shrink-0 text-[9.5px] text-white/35">“{item.suggestion?.matched}”</span>
                <span className="shrink-0 text-white/25">→</span>
                <button
                  type="button"
                  className="chip shrink-0 transition hover:border-white/25"
                  onClick={() => item.suggestion && onSetCategory(item.key, item.suggestion.category)}
                  title="Use this category on this device"
                >
                  <Dot color={groceryColor(item.suggestion?.category ?? 'Other/Misc')} />
                  {item.suggestion?.category}
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-3 text-[10.5px] leading-relaxed text-white/30">
          The sheet's own category is used whenever it has one; applying a suggestion stores it on this device only.
        </p>
      </Card>

      {watchlist.length > 0 && (
        <Card
          title={alerts > 0 ? `Watching · ${alerts} above your line` : 'Watching'}
          hint="Items you starred, with the last price paid. A watch price is your own line: it is not a guess about what the item should cost."
        >
          {watched.length === 0 ? (
            <Empty>Nothing watched yet — star an item in the list and it will appear here.</Empty>
          ) : (
            <ul className="divide-y divide-white/5">
              {watched.map(({ entry, item }) => {
                const latest = item?.latest?.price ?? null;
                const over = entry.max !== null && latest !== null && latest >= entry.max;
                const risen = entry.max === null && item?.dearer;
                return (
                  <li key={entry.key} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[12px]">
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left text-white/75 hover:text-white"
                      onClick={() => setSelectedKey(entry.key)}
                    >
                      {entry.name}
                    </button>
                    <span className="tnum shrink-0 text-white/50">
                      {latest === null ? 'no price yet' : money(latest, currency)}
                    </span>
                    <label className="flex shrink-0 items-center gap-1">
                      <span className="sr-only">{`${entry.name} watch price`}</span>
                      <input
                        type="number"
                        className="field tnum w-[84px] px-2 py-1 text-right text-[11.5px]"
                        min="0"
                        step="0.25"
                        placeholder="watch at"
                        value={entry.max ?? ''}
                        onChange={(event) => {
                          const amount = Number(event.target.value);
                          onSetWatchMax(
                            entry.key,
                            event.target.value.trim() === '' || !Number.isFinite(amount) ? null : amount,
                          );
                        }}
                        title="Tell me when the last price reaches this"
                      />
                    </label>
                    {(over || risen) && (
                      <span className="chip shrink-0 border-rose-400/25 bg-rose-400/10 text-[10px] text-rose-200">
                        {over ? 'at your line' : 'above its usual'}
                      </span>
                    )}
                    <button
                      type="button"
                      className="shrink-0 rounded-lg p-1.5 text-amber-200/80 hover:bg-white/5"
                      onClick={() => item ? onToggleWatch(item) : onSetWatchMax(entry.key, entry.max)}
                      aria-label={`Stop watching ${entry.name}`}
                    >
                      <Star size={13} fill="currentColor" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}

      {(comparisons.length > 0 || spreads.length > 0) && (
        <Card
          title="Cheap vs dear"
          hint={
            comparisons.length > 0
              ? 'The same item at its cheapest and dearest shop, ranked by how much the gap is worth. Both prices are ones you actually paid.'
              : 'No item in this log was bought at two different shops yet, so there is no shop-to-shop comparison to make — these are the widest swings between purchases of the same item.'
          }
        >
          {comparisons.length > 0 && (
          <ul className="divide-y divide-white/5">
            {comparisons.map((row) => (
              <li key={row.key} className="py-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedKey(row.key)}
                    className="min-w-0 flex-1 truncate text-left text-[12.5px] text-white/80 hover:text-white"
                  >
                    {row.name}
                  </button>
                  <span className="chip shrink-0 border-emerald-300/20 bg-emerald-300/[0.07] text-[10px] text-emerald-100">
                    {row.cheapest.store || 'unknown'} · {money(row.cheapest.price, currency)}
                  </span>
                  <span className="chip shrink-0 border-rose-400/25 bg-rose-400/10 text-[10px] text-rose-200">
                    {row.dearest.store || 'unknown'} · {money(row.dearest.price, currency)}
                  </span>
                </div>
                <p className="mt-0.5 text-[10.5px] text-white/35">
                  {money(row.spread, currency)} apart ({percent(row.spreadPct, 0)}) · usual {money(row.usual, currency)}
                </p>
              </li>
            ))}
          </ul>
          )}

          {spreads.length > 0 && (
            <>
              <p className="mt-3 text-[10px] uppercase tracking-[0.11em] text-white/30">
                {comparisons.length > 0 ? 'Across purchases of one item' : 'Widest swings across purchases'}
              </p>
              <ul className="mt-1 divide-y divide-white/5">
                {spreads.map((row) => (
                  <li key={row.key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-2 text-[12px]">
                    <button
                      type="button"
                      onClick={() => setSelectedKey(row.key)}
                      className="min-w-0 flex-1 truncate text-left text-white/80 hover:text-white"
                    >
                      {row.name}
                    </button>
                    <span className="tnum shrink-0 text-[11px] text-emerald-200/80">{money(row.min, currency)}</span>
                    <span className="shrink-0 text-white/25">→</span>
                    <span className="tnum shrink-0 text-[11px] text-rose-200/80">{money(row.max, currency)}</span>
                    <span className="tnum w-[128px] shrink-0 text-right text-[10.5px] text-white/35">
                      {money(row.spread, currency)} over {row.count} buys
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      )}

      {groups.length > 0 && (
        <Card
          title="Scanned receipts"
          hint="Each scan, what it came to, and whether a card statement row proves it."
          action={
            canPush ? (
              <button type="button" className="pill" onClick={onPushReceipts}>
                <Send size={12} />
                Send to sheet
              </button>
            ) : (
              <button type="button" className="pill" onClick={onOpenSettings}>
                Set up the endpoint
              </button>
            )
          }
        >
          <ul className="divide-y divide-white/5">
            {groups.map((group) => {
              const match = matchReceipt(group, transactions);
              const paidCash = group.lines.some((line) => line.scanId && cashScanIds.includes(line.scanId));
              return (
                <li key={group.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 text-[12px]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-white/80">{group.store || 'shop not read'}</span>
                    <span className="block text-[10.5px] text-white/35">
                      {group.day ? dayLabel(group.day) : 'date not read'} · {group.lines.length} line
                      {group.lines.length === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-white/70">{money(group.total, currency)}</span>
                  <button
                    type="button"
                    className="btn shrink-0 px-2 py-1 text-[11px]"
                    onClick={() => addGroupToBasket(group)}
                    title="Add these lines to the basket"
                  >
                    <Plus size={12} />
                    Basket
                  </button>
                  {paidCash && (
                    <span
                      className="chip shrink-0 border-cyan-300/25 bg-cyan-300/10 text-[10px] text-cyan-100"
                      title="Recorded as a cash spend on this device"
                    >
                      paid in cash
                    </span>
                  )}
                  {match ? (
                    <span
                      className={`chip shrink-0 text-[10px] ${
                        match.exact
                          ? 'border-emerald-300/25 bg-emerald-300/10 text-emerald-100'
                          : 'border-amber-300/25 bg-amber-300/10 text-amber-100'
                      }`}
                      title={`${match.txn.merchant} · ${dayLabel(match.txn.day)}`}
                    >
                      {match.exact ? 'matches the card row' : 'close to a card row'}
                    </span>
                  ) : (
                    <span className="chip shrink-0 text-[10px] text-white/35">no card row matches</span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[10.5px] leading-relaxed text-white/30">
            A match needs a purchase within three days of the receipt date whose amount equals the receipt total. No
            match means the receipt is not evidenced by a statement — it is still shown, not hidden.
          </p>
        </Card>
      )}

      <Card
        title="All items"
        hint={`${visible.length} of ${pricing.items.length} item${pricing.items.length === 1 ? '' : 's'} · tap a name for its history`}
        action={
          <div className="flex flex-wrap gap-2">
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} className="field w-auto px-2 py-1.5 text-[12px]" aria-label="Sort items">
              {(Object.keys(SORT_LABEL) as Sort[]).map((option) => (
                <option key={option} value={option}>
                  {SORT_LABEL[option]}
                </option>
              ))}
            </select>
            <button type="button" className="pill" onClick={exportCsv} disabled={visible.length === 0}>
              <Download size={12} />
              CSV
            </button>
          </div>
        }
      >
        <div className="grid gap-2.5 sm:grid-cols-[1.6fr_1fr]">
          <label className="relative block">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
            <input
              className="field field-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Item, shop or category…"
              type="search"
            />
          </label>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className="field" aria-label="Filter by category">
            <option value="all">All categories</option>
            {categories.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>

        {visible.length === 0 ? (
          <div className="mt-3">
            <Empty>
              {pricing.items.length === 0
                ? 'Nothing read from the price log yet — check the connection and press Refresh.'
                : 'No item matches those filters.'}
            </Empty>
          </div>
        ) : (
          <div className="-mx-1 mt-3 overflow-x-auto">
            {/* Phone shows the item, its usual price, how often it was bought
              * and the add button; range, cheapest shop and category appear
              * from tablet width up. Tapping a row still opens its history. */}
            <table className="w-full border-collapse text-[12px] sm:min-w-[700px]">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-[0.11em] text-white/35">
                  <th className="px-2 py-2 text-left font-medium">Item</th>
                  <th className="px-2 py-2 text-right font-medium">Usual price</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Range</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Purchases</th>
                  <th className="hidden px-2 py-2 text-left font-medium sm:table-cell">Cheapest</th>
                  <th className="hidden px-2 py-2 text-left font-medium sm:table-cell">Category</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const inBasket = lines.find((line) => line.key === item.key);
                  const active = item.key === selectedKey;
                  return (
                    <tr key={item.key} className={`border-t border-white/5 ${active ? 'bg-violet-400/[0.07]' : ''}`}>
                      <td className="max-w-[150px] px-2 py-2 sm:max-w-[220px]">
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleWatch(item)}
                            className={`shrink-0 rounded p-0.5 transition ${
                              watchKeys.has(item.key) ? 'text-amber-200' : 'text-white/20 hover:text-white/50'
                            }`}
                            aria-label={watchKeys.has(item.key) ? `Stop watching ${item.name}` : `Watch ${item.name}`}
                            title={watchKeys.has(item.key) ? 'Stop watching this item' : 'Keep an eye on this item'}
                          >
                            <Star size={12} fill={watchKeys.has(item.key) ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedKey(item.key)}
                            className="block min-w-0 flex-1 truncate text-left text-[12.5px] text-white/85 hover:text-white"
                            title="Show this item's price history"
                          >
                            {item.name}
                          </button>
                        </span>
                      </td>
                      <td className="tnum px-2 py-2 text-right text-[12.5px] font-medium text-white/90">
                        <span className="block whitespace-nowrap">{money(item.price, currency)}</span>
                        {item.unitPrice !== null && item.size && (
                          <span className="block text-[10px] font-normal leading-tight text-white/30">
                            {money(item.unitPrice, currency)} {unitSuffix(item.size.unit)} · {item.size.label}
                          </span>
                        )}
                      </td>
                      <td className="tnum hidden whitespace-nowrap px-2 py-2 text-right text-[11px] text-white/35 sm:table-cell">
                        {item.min === item.max ? '—' : `${item.min.toFixed(2)}–${item.max.toFixed(2)}`}
                      </td>
                      <td className="tnum hidden px-2 py-2 text-right text-[11.5px] text-white/45 sm:table-cell">
                        {item.count}
                        {item.changePct !== null && item.changePct !== 0 && (
                          <span className={item.dearer ? 'ml-1 text-rose-200/80' : 'ml-1 text-emerald-200/60'}>
                            {item.changePct > 0 ? '▲' : '▼'}
                          </span>
                        )}
                      </td>
                      <td className="hidden max-w-[150px] px-2 py-2 sm:table-cell">
                        <span className="block truncate text-[11px] text-white/45">
                          {item.cheapest ? `${item.cheapest.store || 'unknown'} · ${money(item.cheapest.price, currency)}` : '—'}
                        </span>
                      </td>
                      <td className="hidden max-w-[170px] px-2 py-2 sm:table-cell">
                        <span className="chip max-w-full" title={item.category}>
                          <Dot color={groceryColor(item.category)} />
                          <span className="truncate">{item.category}</span>
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          className={`btn shrink-0 px-2 py-1 ${inBasket ? 'border-violet-300/40 text-violet-100' : ''}`}
                          onClick={() => add(item)}
                          aria-label={`Add ${item.name} to the basket`}
                        >
                          <Plus size={13} />
                          {inBasket ? inBasket.qty : ''}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="flex items-center gap-1.5 px-1 text-[11px] text-white/25">
        Prices come from the “{pricing.tab}” tab and confirmed receipts.
        <InfoTip text="The app never types a price itself. An item's usual price is the median of its recorded purchases, with the lowest–highest and count beside it; a single purchase is shown as one observation. A price you overwrite in the basket is marked as yours." />
      </p>

      {receiptOpen && (
        <ReceiptSheet currency={currency} onAdd={onAddReceipt} onClose={() => setReceiptOpen(false)} />
      )}
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">{label}</p>
      <p className="tnum mt-1 text-[14px] font-semibold text-white/85">{value}</p>
      {note && <p className="mt-0.5 text-[10px] leading-snug text-white/30">{note}</p>}
    </div>
  );
}
