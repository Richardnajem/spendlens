import { useMemo, useState } from 'react';
import { Download, Minus, Plus, RefreshCw, RotateCcw, Search, Trash2 } from 'lucide-react';
import { basketTotal, priceEvidence, unitPrice, type BasketLine, type PriceItem } from '../lib/pricing';
import { usePricing } from '../lib/usePricing';
import { money, moneyInt, relativeTime } from '../lib/format';
import { info as logInfo } from '../lib/logger';
import { Card, Empty } from './ui';

type Sort = 'name' | 'price' | 'bought';

const SORT_LABEL: Record<Sort, string> = {
  name: 'A–Z',
  price: 'Highest price',
  bought: 'Most bought',
};

export function PricingView({
  sheetId,
  currency,
  lines,
  setLines,
}: {
  sheetId: string;
  currency: string;
  lines: BasketLine[];
  setLines: (lines: BasketLine[]) => void;
}) {
  const pricing = usePricing(sheetId);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('name');
  const [category, setCategory] = useState<string>('all');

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
    else copy.sort((a, b) => a.name.localeCompare(b.name));
    return copy;
  }, [category, pricing.items, query, sort]);

  const total = basketTotal(lines, itemMap);
  const units = lines.reduce((sum, line) => sum + line.qty, 0);
  const edited = lines.filter((line) => line.price !== null).length;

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

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title="What things cost"
        hint={`Every item in the “${pricing.tab}” tab with its usual price — the median of what you actually paid for it.`}
        action={
          <button type="button" className="pill" onClick={() => void pricing.refresh()} disabled={pricing.loading}>
            <RefreshCw size={12} className={pricing.loading ? 'spin' : ''} />
            {status}
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Figure label="Items" value={pricing.stats ? String(pricing.stats.items) : '—'} />
          <Figure label="Purchases read" value={pricing.stats ? String(pricing.stats.used) : '—'} />
          <Figure label="Categories" value={String(categories.length)} />
          <Figure label="Rows skipped" value={pricing.stats ? String(pricing.stats.skipped) : '—'} />
        </div>

        {pricing.error && (
          <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/[0.07] px-3 py-2 text-[12px] leading-snug text-amber-100/90">
            {pricing.error}
            {pricing.items.length > 0
              ? ` Showing the saved list, ${relativeTime(pricing.fetchedAt)} old — nothing was replaced by a guess.`
              : ' Nothing is shown rather than a made-up price.'}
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
                      <button
                        type="button"
                        className="btn px-2 py-1"
                        onClick={() => changeQty(line.key, -1)}
                        aria-label={`One fewer ${line.name}`}
                      >
                        <Minus size={12} />
                      </button>
                      <span className="tnum w-6 text-center text-[12.5px] text-white/80">{line.qty}</span>
                      <button
                        type="button"
                        className="btn px-2 py-1"
                        onClick={() => changeQty(line.key, 1)}
                        aria-label={`One more ${line.name}`}
                      >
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
              <div className="ml-auto flex gap-2">
                <button type="button" className="btn" onClick={() => setLines(lines.map((line) => ({ ...line, price: null })))} disabled={edited === 0}>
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
        title="All items"
        hint={`${visible.length} of ${pricing.items.length} item${pricing.items.length === 1 ? '' : 's'} · usual price is the median of the recorded purchases`}
        action={
          <div className="flex flex-wrap gap-2">
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as Sort)}
              className="field w-auto px-2 py-1.5 text-[12px]"
              aria-label="Sort items"
            >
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
              className="field pl-9"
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
            <table className="w-full min-w-[660px] border-collapse text-[12px]">
              <thead>
                <tr className="text-[9.5px] uppercase tracking-[0.11em] text-white/35">
                  <th className="px-2 py-2 text-left font-medium">Item</th>
                  <th className="px-2 py-2 text-right font-medium">Usual price</th>
                  <th className="px-2 py-2 text-right font-medium">Range</th>
                  <th className="px-2 py-2 text-right font-medium">Purchases</th>
                  <th className="px-2 py-2 text-left font-medium">Shop</th>
                  <th className="px-2 py-2 text-left font-medium">Category</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => {
                  const inBasket = lines.find((line) => line.key === item.key);
                  return (
                    <tr key={item.key} className="border-t border-white/5">
                      <td className="max-w-[220px] px-2 py-2">
                        <span className="block truncate text-[12.5px] text-white/85">{item.name}</span>
                      </td>
                      <td className="tnum whitespace-nowrap px-2 py-2 text-right text-[12.5px] font-medium text-white/90">
                        {money(item.price, currency)}
                      </td>
                      <td className="tnum whitespace-nowrap px-2 py-2 text-right text-[11px] text-white/35">
                        {item.min === item.max ? '—' : `${item.min.toFixed(2)}–${item.max.toFixed(2)}`}
                      </td>
                      <td className="tnum px-2 py-2 text-right text-[11.5px] text-white/45">{item.count}</td>
                      <td className="max-w-[160px] px-2 py-2">
                        <span className="block truncate text-[11.5px] text-white/50">{item.stores[0] ?? '—'}</span>
                      </td>
                      <td className="max-w-[170px] px-2 py-2">
                        <span className="block truncate text-[11.5px] text-white/40">{item.category}</span>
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

      <p className="px-1 text-[11px] leading-relaxed text-white/25">
        Prices are read from the “{pricing.tab}” tab and never typed in by the app: an item's usual price is the median
        of its recorded purchases, with the lowest–highest and the count kept beside it, and a single purchase is shown
        as one observation. A price you overwrite in the basket is marked as yours.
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
