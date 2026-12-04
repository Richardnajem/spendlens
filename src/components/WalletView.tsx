import { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw, Search, Trash2, Wallet } from 'lucide-react';
import type { Txn } from '../lib/types';
import type { CustomRule, Overrides } from '../lib/storage';
import { CATEGORY_BY_ID } from '../lib/catalog';
import { money, moneyInt } from '../lib/format';
import { walletItems, priceConfidence, basketTotal, type WalletItem, type WalletLine } from '../lib/wallet';
import { Card, Dot, Empty } from './ui';

type Sort = 'used' | 'price' | 'name';

const SORT_LABEL: Record<Sort, string> = {
  used: 'Most paid',
  price: 'Highest price',
  name: 'A–Z',
};

export function WalletView({
  transactions,
  overrides,
  rules,
  currency,
  lines,
  setLines,
}: {
  transactions: Txn[];
  overrides: Overrides;
  rules: CustomRule[];
  currency: string;
  lines: WalletLine[];
  setLines: (lines: WalletLine[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('used');

  const items = useMemo(() => walletItems(transactions, overrides, rules), [transactions, overrides, rules]);
  const itemMap = useMemo(() => new Map(items.map((item) => [item.key, item])), [items]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const rows = items.filter(
      (item) => !needle || item.name.toLowerCase().includes(needle) || item.key.toLowerCase().includes(needle),
    );
    const copy = [...rows];
    if (sort === 'price') copy.sort((a, b) => b.price - a.price);
    else if (sort === 'name') copy.sort((a, b) => a.name.localeCompare(b.name));
    else copy.sort((a, b) => b.count - a.count || b.price - a.price);
    return copy.slice(0, 60);
  }, [items, query, sort]);

  const sure = useMemo(() => items.filter((item) => item.count >= 2).length, [items]);
  const total = basketTotal(lines, itemMap);
  const units = lines.reduce((sum, line) => sum + line.qty, 0);

  function add(item: WalletItem) {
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

  function resetPrices() {
    setLines(lines.map((line) => ({ ...line, price: null })));
  }

  const top = items.slice(0, 8);

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title="Basket"
        hint={`${lines.length} item${lines.length === 1 ? '' : 's'} · ${units} unit${units === 1 ? '' : 's'} · default prices are the median of what you actually paid`}
        action={
          <span className="chip">
            <Wallet size={12} />
            {moneyInt(total, currency)}
          </span>
        }
      >
        {lines.length === 0 ? (
          <Empty>Nothing in the wallet yet — add an item from the list below.</Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Figure label="Basket" value={moneyInt(total, currency)} />
              <Figure label="Items" value={String(lines.length)} />
              <Figure label="Units" value={String(units)} />
              <Figure
                label="Edited prices"
                value={String(lines.filter((line) => line.price !== null).length)}
              />
            </div>

            <ul className="mt-4 divide-y divide-white/5">
              {lines.map((line) => {
                const item = itemMap.get(line.key);
                const unit = line.price ?? item?.price ?? 0;
                return (
                  <li key={line.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <Dot color={CATEGORY_BY_ID[item?.category ?? 'uncategorized']?.color ?? '#64748b'} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] text-white/85">{line.name}</span>
                        <span className="block text-[10.5px] text-white/35">
                          {item ? priceConfidence(item) : 'no longer in the ledger'}
                          {line.price !== null && ' · price edited by you'}
                        </span>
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
                        step="0.5"
                        inputMode="decimal"
                        value={unit}
                        onChange={(event) => setPrice(line.key, event.target.value)}
                        title={line.price === null ? 'Default: median of what you paid' : 'Edited price'}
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
                at the observed prices{lines.some((line) => line.price !== null) ? ', with your edits' : ''}
              </p>
              <div className="ml-auto flex gap-2">
                <button
                  type="button"
                  className="btn"
                  onClick={resetPrices}
                  disabled={!lines.some((line) => line.price !== null)}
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

      {top.length > 0 && (
        <Card title="Quick add" hint="The merchants you pay most often, priced at their usual amount.">
          <div className="flex flex-wrap gap-2">
            {top.map((item) => (
              <button
                key={item.key}
                type="button"
                className="pill"
                onClick={() => add(item)}
                title={`Add ${item.name} · ${priceConfidence(item)}`}
              >
                <Dot color={CATEGORY_BY_ID[item.category]?.color ?? '#64748b'} />
                <span className="max-w-[160px] truncate">{item.name}</span>
                <span className="tnum text-[10.5px] opacity-60">{moneyInt(item.price, currency)}</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card
        title="Default prices"
        hint={`${items.length} merchants, each priced at the median of its recorded payments. ${sure} have more than one payment behind them.`}
        action={
          <div className="flex gap-2">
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
          </div>
        }
      >
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/30" />
          <input
            className="field pl-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Merchant…"
            type="search"
          />
        </label>

        {visible.length === 0 ? (
          <Empty>No merchant matches that.</Empty>
        ) : (
          <ul className="mt-3 divide-y divide-white/5">
            {visible.map((item) => {
              const inBasket = lines.find((line) => line.key === item.key);
              return (
                <li key={item.key} className="flex items-center gap-3 py-2">
                  <Dot color={CATEGORY_BY_ID[item.category]?.color ?? '#64748b'} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] text-white/80">{item.name}</span>
                    <span className="block text-[10.5px] text-white/30">
                      {CATEGORY_BY_ID[item.category]?.short ?? 'Unsorted'} · {priceConfidence(item)}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-right text-[12.5px] text-white/85">
                    {money(item.price, currency)}
                    <span className="block text-[9.5px] text-white/30">typical</span>
                  </span>
                  <button
                    type="button"
                    className={`btn shrink-0 px-2 py-1 ${inBasket ? 'border-violet-300/40 text-violet-100' : ''}`}
                    onClick={() => add(item)}
                    aria-label={`Add ${item.name} to the wallet`}
                  >
                    <Plus size={13} />
                    {inBasket ? inBasket.qty : ''}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {visible.length < items.length && (
          <p className="mt-2 text-[11px] text-white/30">
            Showing {visible.length} of {items.length} — search to narrow it.
          </p>
        )}
      </Card>

      <p className="px-1 text-[11px] leading-relaxed text-white/25">
        These are not catalogue prices: each default is the median of the amounts your statements and sheet record for
        that merchant, so a merchant with a single payment shows that one amount. Type over a price and the wallet marks
        it as yours — “Reset prices” puts the observed values back. The basket is saved on this device only.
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
