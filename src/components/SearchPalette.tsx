import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { PriceItem } from '../lib/pricing';
import type { Category } from '../lib/types';
import { money, monthLabel } from '../lib/format';

interface Hit {
  id: string;
  label: string;
  hint: string;
  group: string;
  onPick: () => void;
}

/**
 * One search box for the whole app: grocery items (from the saved price list),
 * merchants, months and categories. It only finds things that exist in your
 * data — it never suggests a merchant or a figure the app has not read.
 */
export function SearchPalette({
  open,
  onClose,
  items,
  merchants,
  months,
  categories,
  currency,
  onPickItem,
  onPickMerchant,
  onPickMonth,
  onPickCategory,
}: {
  open: boolean;
  onClose: () => void;
  items: PriceItem[];
  merchants: Array<{ key: string; name: string; count: number }>;
  months: Array<{ month: string; label: string; total: number }>;
  categories: Category[];
  currency: string;
  onPickItem: (key: string) => void;
  onPickMerchant: (key: string) => void;
  onPickMonth: (month: string) => void;
  onPickCategory: (id: Category['id']) => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const id = window.setTimeout(() => input.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open]);

  const hits = useMemo<Hit[]>(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 1) return [];
    const found: Hit[] = [];

    for (const item of items) {
      if (item.name.toLowerCase().includes(needle) || item.category.toLowerCase().includes(needle)) {
        found.push({
          id: `item-${item.key}`,
          label: item.name,
          hint: `${money(item.price, currency)} · ${item.category}`,
          group: 'Items',
          onPick: () => onPickItem(item.key),
        });
      }
      if (found.filter((hit) => hit.group === 'Items').length >= 6) break;
    }

    for (const merchant of merchants) {
      if (merchant.name.toLowerCase().includes(needle)) {
        found.push({
          id: `merchant-${merchant.key}`,
          label: merchant.name,
          hint: `${merchant.count} payment${merchant.count === 1 ? '' : 's'}`,
          group: 'Merchants',
          onPick: () => onPickMerchant(merchant.key),
        });
      }
      if (found.filter((hit) => hit.group === 'Merchants').length >= 5) break;
    }

    for (const month of months) {
      const label = month.label || monthLabel(month.month);
      if (label.toLowerCase().includes(needle) || month.month.includes(needle)) {
        found.push({
          id: `month-${month.month}`,
          label,
          hint: money(month.total, currency),
          group: 'Months',
          onPick: () => onPickMonth(month.month),
        });
      }
    }

    for (const category of categories) {
      if (category.label.toLowerCase().includes(needle)) {
        found.push({
          id: `category-${category.id}`,
          label: category.label,
          hint: category.blurb,
          group: 'Categories',
          onPick: () => onPickCategory(category.id),
        });
      }
    }

    return found;
  }, [query, items, merchants, months, categories, currency, onPickItem, onPickMerchant, onPickMonth, onPickCategory]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  if (!open) return null;

  function pick(hit: Hit | undefined) {
    if (!hit) return;
    hit.onPick();
    onClose();
  }

  const groups = [...new Set(hits.map((hit) => hit.group))];

  return (
    <div className="fixed inset-0 z-[55] flex items-start justify-center bg-black/60 px-4 pt-[12vh] backdrop-blur-sm">
      <button type="button" aria-label="Close search" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="glass relative z-10 w-full max-w-xl overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-white/8 px-4 py-3">
          <Search size={15} className="shrink-0 text-white/35" />
          <input
            ref={input}
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-white outline-none placeholder:text-white/30"
            placeholder="Search items, shops, merchants, months…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose();
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActive((index) => Math.min(hits.length - 1, index + 1));
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              }
              if (event.key === 'Enter') {
                event.preventDefault();
                pick(hits[active]);
              }
            }}
            aria-label="Search"
          />
          <button type="button" className="rounded-lg p-1 text-white/30 hover:bg-white/5 hover:text-white/70" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-auto p-2">
          {query.trim() === '' ? (
            <p className="px-2 py-4 text-[12px] text-white/35">
              Type to search. Items come from the saved price list, so the first search may only cover what has been
              read so far.
            </p>
          ) : hits.length === 0 ? (
            <p className="px-2 py-4 text-[12px] text-white/35">Nothing in your data matches “{query.trim()}”.</p>
          ) : (
            groups.map((group) => (
              <div key={group} className="mb-1.5">
                <p className="px-2 py-1 text-[9.5px] uppercase tracking-[0.12em] text-white/30">{group}</p>
                {hits
                  .filter((hit) => hit.group === group)
                  .map((hit) => {
                    const index = hits.indexOf(hit);
                    return (
                      <button
                        key={hit.id}
                        type="button"
                        onMouseEnter={() => setActive(index)}
                        onClick={() => pick(hit)}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left ${
                          index === active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate text-[12.5px] text-white/80">{hit.label}</span>
                        <span className="shrink-0 text-[10.5px] text-white/35">{hit.hint}</span>
                      </button>
                    );
                  })}
              </div>
            ))
          )}
        </div>

        <p className="border-t border-white/8 px-4 py-2 text-[10px] text-white/25">
          ↑↓ to move · Enter to open · Esc to close · Ctrl/⌘ K anywhere
        </p>
      </div>
    </div>
  );
}
