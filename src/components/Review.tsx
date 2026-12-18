import { useMemo, useState } from 'react';
import { Camera, CheckCircle2, FileText, TriangleAlert, Trash2 } from 'lucide-react';
import type { Analysis } from '../lib/analytics';
import type { SpendLedger } from '../lib/useSpend';
import type { CapturedTxn } from '../lib/types';
import { findDuplicates, statementRepeats } from '../lib/review';
import { CATEGORIES } from '../lib/catalog';
import type { CategoryId } from '../lib/types';
import { dayLabel, money, relativeTime } from '../lib/format';
import { Card, Dot, Empty } from './ui';

export function Review({
  ledger,
  analysis,
  currency,
  captures,
  onCategorise,
  onCapture,
  onRemoveCapture,
  onPushCaptures,
  canPush,
  onCategoriseMany,
}: {
  ledger: SpendLedger;
  analysis: Analysis;
  currency: string;
  captures: CapturedTxn[];
  onCategorise: (key: string) => void;
  onCapture: () => void;
  onRemoveCapture: (id: string) => void;
  onPushCaptures: () => void;
  canPush: boolean;
  onCategoriseMany: (keys: string[], category: CategoryId) => void;
}) {
  const [showAllSheetOnly, setShowAllSheetOnly] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulkCategory, setBulkCategory] = useState<CategoryId>('dining');
  const duplicates = useMemo(() => findDuplicates(ledger.transactions), [ledger.transactions]);
  const repeats = useMemo(() => statementRepeats(ledger.transactions), [ledger.transactions]);
  const sheetOnly = ledger.reconciliation.sheetOnly;
  const shownSheetOnly = showAllSheetOnly ? sheetOnly : sheetOnly.slice(0, 6);

  const byOrigin = useMemo(() => {
    const counts = { statement: 0, sheet: 0, capture: 0, receipt: 0 };
    for (const txn of ledger.transactions) counts[txn.origin] += 1;
    return counts;
  }, [ledger.transactions]);

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card
        title="Where the numbers come from"
        hint="Statements are the bank's record; the sheet and your captures are checked against them."
        action={
          <button type="button" className="pill" onClick={onCapture}>
            <Camera size={12} />
            Capture
          </button>
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Statement rows" value={String(byOrigin.statement)} />
          <Fact label="Sheet rows" value={String(byOrigin.sheet)} />
          <Fact label="Captures" value={String(byOrigin.capture)} />
          <Fact label="Verified statements" value={String(ledger.statements.length)} />
        </div>
        <p className="mt-4 text-[11.5px] leading-relaxed text-white/40">
          Every statement was parsed from its PDF and matched against the summary printed in it (purchases + charges,
          and payments/credits) before a single row was used. Statements were imported {relativeTime(new Date(ledger.generatedAt).getTime())}.
        </p>
      </Card>

      <Card
        title="Statements"
        hint="Each PDF covers a card statement period. Duplicate copies are detected and skipped."
      >
        {ledger.statements.length === 0 ? (
          <Empty>No statements imported. Put PDFs in `statements/` and run `npm run statements`.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {ledger.statements.map((statement) => (
              <li key={statement.file} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <FileText size={14} className="shrink-0 text-white/30" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-white/80">
                    {statement.period ? `${dayLabel(statement.period.start)} → ${dayLabel(statement.period.end)}` : statement.file}
                  </span>
                  <span className="block truncate text-[10.5px] text-white/30">
                    card ·{statement.cardLast4 ?? '—'} · {statement.count} rows · {statement.file.slice(0, 54)}…
                  </span>
                </span>
                <span className="tnum text-[12px] text-white/60">{money(statement.totals.debits, currency)}</span>
                <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-300/80">
                  <CheckCircle2 size={12} />
                  verified
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Reconciliation"
        hint="Sheet rows that fall inside a statement period are evidenced by the statement, not counted twice."
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Fact label="Sheet rows matched" value={String(ledger.reconciliation.matched)} />
          <Fact label="Not on the statement" value={String(sheetOnly.length)} />
          <Fact label="Outside coverage" value={String(ledger.reconciliation.outsideCoverage)} />
        </div>

        {sheetOnly.length > 0 ? (
          <>
            <p className="mt-3 text-[11.5px] leading-relaxed text-white/40">
              These sheet rows sit inside a covered period but the statement does not show them. They are held out of
              the totals — the bank's record wins — and listed here so nothing disappears silently.
            </p>
            <ul className="mt-2 divide-y divide-white/5">
              {shownSheetOnly.map((txn) => (
                <li key={txn.id} className="flex items-center justify-between gap-2 py-1.5 text-[12px]">
                  <span className="truncate text-white/65">
                    {dayLabel(txn.day)} · {txn.merchant}
                  </span>
                  <span className="tnum shrink-0 text-white/45">{money(txn.amount, currency)}</span>
                </li>
              ))}
            </ul>
            {sheetOnly.length > 6 && (
              <button type="button" className="pill mt-2" onClick={() => setShowAllSheetOnly((value) => !value)}>
                {showAllSheetOnly ? 'Show fewer' : `Show all ${sheetOnly.length}`}
              </button>
            )}
          </>
        ) : (
          <p className="mt-3 text-[12px] text-emerald-200/70">
            Every sheet row inside a statement period appears on the statement.
          </p>
        )}
      </Card>

      <Card
        title="Possible duplicates"
        hint="Same merchant and amount twice, or a purchase with its refund. Nothing is removed automatically."
      >
        {duplicates.length === 0 && repeats.length === 0 && ledger.repeated.length === 0 ? (
          <p className="text-[12.5px] text-white/40">Nothing looks doubled.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {duplicates.map((pair) => (
              <li key={pair.id} className="py-2">
                <div className="flex items-center gap-2">
                  <span className="chip border-amber-300/25 bg-amber-300/10 text-[10px] text-amber-100">
                    {pair.reason === 'reversal' ? 'reversal' : pair.reason === 'near' ? 'same amount, close' : 'identical'}
                  </span>
                  <span className="truncate text-[12.5px] text-white/75">{pair.a.merchant}</span>
                  <span className="tnum ml-auto text-[12px] text-white/55">{money(pair.a.amount, currency)}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-white/35">
                  {dayLabel(pair.a.day)} {pair.a.origin} · {dayLabel(pair.b.day)} {pair.b.origin}
                  {pair.reason === 'reversal' ? ' · a refund, not an error' : ''}
                </p>
              </li>
            ))}
            {repeats.map((txn) => (
              <li key={`repeat-${txn.id}`} className="flex items-center gap-2 py-2">
                <span className="chip border-white/10 text-[10px]">{txn.repeat}× on the statement</span>
                <span className="truncate text-[12.5px] text-white/75">{txn.merchant}</span>
                <span className="tnum ml-auto text-[12px] text-white/55">{money(txn.amount, currency)}</span>
              </li>
            ))}
            {ledger.repeated.map((row) => (
              <li key={`sheet-repeat-${row.txn.id}`} className="flex items-center gap-2 py-2">
                <span className="chip border-white/10 text-[10px] whitespace-nowrap">repeated row</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-white/75">{row.txn.merchant}</span>
                  <span className="block truncate text-[10.5px] text-white/35">
                    {dayLabel(row.txn.day)} {row.txn.time} · {row.tab} · counted once
                  </span>
                </span>
                <span className="tnum shrink-0 text-[12px] text-white/55">{money(row.txn.amount, currency)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-2">
        <Card
          title="Needs a category"
          hint="Assign one and every row from that merchant follows. Tick several to give them the same category at once."
          action={
            analysis.uncategorised.length > 0 ? (
              <button
                type="button"
                className="pill"
                onClick={() =>
                  setPicked((previous) =>
                    previous.length === analysis.uncategorised.length
                      ? []
                      : analysis.uncategorised.map((merchant) => merchant.key),
                  )
                }
              >
                {picked.length === analysis.uncategorised.length ? 'Clear' : 'Select all'}
              </button>
            ) : undefined
          }
        >
          {analysis.uncategorised.length === 0 ? (
            <p className="text-[12.5px] text-white/40">Everything is sorted.</p>
          ) : (
            <>
              <ul className="divide-y divide-white/5">
                {analysis.uncategorised.map((merchant) => (
                  <li key={merchant.key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="shrink-0"
                      checked={picked.includes(merchant.key)}
                      onChange={(event) =>
                        setPicked((previous) =>
                          event.target.checked
                            ? [...previous, merchant.key]
                            : previous.filter((key) => key !== merchant.key),
                        )
                      }
                      aria-label={`Select ${merchant.name}`}
                    />
                    <button
                      type="button"
                      onClick={() => onCategorise(merchant.key)}
                      className="row-hover flex min-w-0 flex-1 items-center justify-between gap-2 rounded-lg px-1.5 py-2 text-left"
                    >
                      <span className="truncate text-[12.5px] text-white/75">{merchant.name}</span>
                      <span className="tnum shrink-0 text-[11.5px] text-white/40">{money(merchant.total, currency)}</span>
                    </button>
                  </li>
                ))}
              </ul>

              {picked.length > 0 && (
                <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-white/8 pt-3">
                  <label className="min-w-0 flex-1">
                    <span className="field-label">{picked.length} merchant{picked.length === 1 ? '' : 's'} → one category</span>
                    <select
                      className="field"
                      value={bulkCategory}
                      onChange={(event) => setBulkCategory(event.target.value as CategoryId)}
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      onCategoriseMany(picked, bulkCategory);
                      setPicked([]);
                    }}
                  >
                    Apply to {picked.length}
                  </button>
                </div>
              )}
            </>
          )}
        </Card>

        <Card title="Declined attempts" hint="Refused by the bank — never counted as spending.">
          {analysis.declined.length === 0 ? (
            <p className="text-[12.5px] text-white/40">None in this period.</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {analysis.declined.map((txn) => (
                <li key={txn.id} className="flex items-center justify-between gap-2 py-2 text-[12.5px]">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <TriangleAlert size={12} className="shrink-0 text-rose-300/70" />
                    <span className="truncate text-white/70">{txn.merchant}</span>
                  </span>
                  <span className="tnum shrink-0 text-white/45">{money(txn.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card
        title={`Captures (${captures.length})`}
        hint="Rows you added by hand or from an alert. They count as spending until a statement proves otherwise."
        action={
          <div className="flex gap-2">
            {canPush && captures.length > 0 && (
              <button type="button" className="pill" onClick={onPushCaptures}>
                Send to sheet
              </button>
            )}
            <button type="button" className="pill" onClick={onCapture}>
              <Camera size={12} />
              Add
            </button>
          </div>
        }
      >
        {captures.length === 0 ? (
          <Empty>Nothing added yet. Type a transaction in or paste a bank SMS with “Add”.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {captures.map((capture) => (
              <li key={capture.id} className="flex items-center gap-2 py-2">
                <Dot color={capture.declined ? '#fb7185' : capture.kind === 'refund' ? '#34d399' : '#a78bfa'} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-white/80">{capture.merchant}</span>
                  <span className="block text-[10.5px] text-white/30">
                    {dayLabel(capture.day)} · {capture.kind}
                    {capture.manual ? ' · manual' : ''}
                    {capture.declined ? ' · declined' : ''} · saved {relativeTime(capture.createdAt)}
                  </span>
                </span>
                <span className="tnum shrink-0 text-[12px] text-white/60">{money(capture.amount, currency)}</span>
                <button
                  type="button"
                  onClick={() => onRemoveCapture(capture.id)}
                  className="shrink-0 rounded-lg p-1.5 text-white/30 hover:bg-white/5 hover:text-rose-200"
                  aria-label="Remove capture"
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.12em] text-white/30">{label}</p>
      <p className="tnum mt-1 text-[16px] font-semibold text-white/85">{value}</p>
    </div>
  );
}
