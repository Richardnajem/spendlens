import { useEffect } from 'react';
import { X } from 'lucide-react';
import { CATEGORIES } from '../lib/catalog';
import type { CategoryId } from '../lib/types';
import { money } from '../lib/format';

export interface MerchantTarget {
  key: string;
  name: string;
  total: number;
  count: number;
  category: CategoryId;
}

export function CategoryMenu({
  target,
  currency,
  onPick,
  onReset,
  onClose,
}: {
  target: MerchantTarget;
  currency: string;
  onPick: (category: CategoryId) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="glass safe-bottom relative z-10 max-h-[85vh] w-full max-w-md overflow-auto rounded-b-none rounded-t-3xl p-5 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Categorise merchant</p>
            <h2 className="mt-1.5 truncate text-lg font-semibold text-white">{target.name}</h2>
            <p className="mt-1 text-[12.5px] text-white/45">
              {target.count} payment{target.count === 1 ? '' : 's'} · {money(target.total, currency)} — the choice
              applies to all of them, past and future.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn px-2.5 py-2" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 space-y-1.5">
          {CATEGORIES.map((category) => {
            const selected = category.id === target.category;
            return (
              <button
                key={category.id}
                type="button"
                onClick={() => onPick(category.id)}
                className={`row-hover flex w-full items-start gap-3 rounded-2xl border px-3 py-2.5 text-left ${
                  selected ? 'border-violet-400/40 bg-violet-400/10' : 'border-white/5'
                }`}
              >
                <span
                  className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: category.color, boxShadow: `0 0 10px ${category.color}77` }}
                />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-white/90">{category.label}</span>
                  <span className="block text-[11.5px] leading-snug text-white/35">{category.blurb}</span>
                </span>
                {selected && <span className="ml-auto shrink-0 text-[11px] text-violet-200">current</span>}
              </button>
            );
          })}
        </div>

        <button type="button" onClick={onReset} className="btn mt-3 w-full justify-center">
          Use the built-in rule again
        </button>
      </div>
    </div>
  );
}
