import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { MonthFilter } from '../lib/analytics';
import { compact } from '../lib/format';

/**
 * The phone's month chooser. The horizontal strip of month pills needed a
 * sideways swipe and only fit five of them before cutting the next one off, so
 * on a phone the period is a single button that opens a list — it sits in the
 * header instead of taking a permanent row of its own.
 */
export function PeriodMenu({
  month,
  current,
  months,
  onSelect,
}: {
  month: MonthFilter;
  current: string;
  months: Array<{ month: string; label: string; total: number }>;
  onSelect: (month: MonthFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // A month can disappear from the list after a resync; the button still shows
  // whatever the app is currently filtered to.
  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="btn max-w-[190px] px-3 py-1.5 text-[12.5px]"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Period: ${current}. Choose another month`}
        title="Choose the period"
      >
        <span className="truncate">{current}</span>
        <ChevronDown size={13} className={`shrink-0 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label="Close period list"
            className="fixed inset-0 z-40 cursor-default bg-black/40"
            onClick={() => setOpen(false)}
          />
          <div
            role="listbox"
            aria-label="Period"
            className="absolute left-0 top-full z-50 mt-2 max-h-[min(58vh,420px)] w-[248px] overflow-y-auto rounded-2xl border border-white/10 bg-[#0b0d18] p-1.5 shadow-2xl"
          >
            <button
              type="button"
              role="option"
              aria-selected={month === 'all'}
              onClick={() => {
                onSelect('all');
                setOpen(false);
              }}
              className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] ${
                month === 'all' ? 'bg-violet-400/15 text-white' : 'text-white/70 hover:bg-white/5'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">All time</span>
              {month === 'all' && <Check size={14} className="shrink-0 text-violet-200" />}
            </button>
            {months.map((row) => (
              <button
                key={row.month}
                type="button"
                role="option"
                aria-selected={month === row.month}
                onClick={() => {
                  onSelect(row.month);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] ${
                  month === row.month ? 'bg-violet-400/15 text-white' : 'text-white/70 hover:bg-white/5'
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="tnum shrink-0 text-[11px] text-white/35">{compact(row.total)}</span>
                {month === row.month && <Check size={14} className="shrink-0 text-violet-200" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
