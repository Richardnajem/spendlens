import { useState } from 'react';
import { X } from 'lucide-react';
import { manualDraft, parseCaptures, type CaptureDraft } from '../lib/capture';
import { isoDay } from '../lib/parse';
import type { TxnKind } from '../lib/types';
import { dayLabel, money } from '../lib/format';

const KIND_LABEL: Record<TxnKind, string> = {
  purchase: 'Purchase',
  transfer: 'Transfer (not spending)',
  refund: 'Refund',
  payment: 'Card payment',
  fee: 'Bank fee',
};

type Mode = 'paste' | 'type';

export function CaptureSheet({
  currency,
  onAdd,
  onClose,
}: {
  currency: string;
  onAdd: (draft: CaptureDraft) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('paste');
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<CaptureDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

  // The hand-typed form: a debit-card transfer to a store or a bank transfer.
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState(() => isoDay(new Date()));
  const [kind, setKind] = useState<TxnKind>('purchase');
  const [added, setAdded] = useState<string | null>(null);

  function read() {
    const parsed = parseCaptures(text);
    if (parsed.length === 0) {
      setDrafts([]);
      setError('No amount found in that text. Paste the bank message as it arrived, including the AED figure.');
      return;
    }
    setError(null);
    setDrafts(parsed);
  }

  function update(index: number, patch: Partial<CaptureDraft>) {
    setDrafts((previous) => previous.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
  }

  function addAll() {
    const ready = drafts.filter((draft) => draft.amount > 0 && draft.merchant.trim());
    if (ready.length === 0) {
      setError('Give each row a merchant and an amount first.');
      return;
    }
    for (const draft of ready) onAdd(draft);
    onClose();
  }

  function addManual() {
    const value = Number(amount);
    if (!merchant.trim()) {
      setError('Type where the money went (for example Careem).');
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      setError('Type an amount above zero.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      setError('Pick a date.');
      return;
    }
    const draft = manualDraft({ merchant, amount: value, day, kind });
    onAdd(draft);
    setError(null);
    setAdded(`${draft.merchant} · ${money(draft.amount, currency)} · ${dayLabel(draft.day)}`);
    setMerchant('');
    setAmount('');
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="glass safe-bottom relative z-10 max-h-[90vh] w-full max-w-2xl overflow-auto rounded-t-3xl p-5 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Add a transaction</p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">
              {mode === 'paste' ? 'Paste a bank alert' : 'Type it in'}
            </h2>
            <p className="mt-1 text-[12.5px] leading-snug text-white/45">
              {mode === 'paste'
                ? 'One message or a whole screen of them. Each line with an amount becomes a row you can correct before adding — nothing is guessed into your totals.'
                : 'A payment from your debit card or a bank transfer (for example to Careem or a store). It is kept on this device, labelled “manual”, and counts as spending.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn px-2.5 py-2" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 flex gap-1.5">
          <button
            type="button"
            className={`pill ${mode === 'paste' ? 'pill-active' : ''}`}
            onClick={() => {
              setMode('paste');
              setError(null);
            }}
          >
            Paste an alert
          </button>
          <button
            type="button"
            className={`pill ${mode === 'type' ? 'pill-active' : ''}`}
            onClick={() => {
              setMode('type');
              setError(null);
            }}
          >
            Type it in
          </button>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-[12px] text-amber-100">
            {error}
          </p>
        )}

        {mode === 'paste' && (
          <>
            <textarea
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setDrafts([]);
              }}
              rows={5}
              placeholder={'AED 16.21 at HASBANI RESTURANT LLC ABU DHABI on 22/04/2026\nAED 695.82 at TABBY FZ LLC was declined…'}
              className="field mt-4 resize-y font-mono text-[12px] leading-relaxed"
            />

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-primary" onClick={read} disabled={!text.trim()}>
                Read the alerts
              </button>
              <span className="text-[11.5px] text-white/35">
                {drafts.length > 0 ? `${drafts.length} row${drafts.length === 1 ? '' : 's'} found` : 'Nothing read yet'}
              </span>
            </div>

            {drafts.length > 0 && (
              <div className="mt-4 space-y-2">
                {drafts.map((draft, index) => (
                  <div key={index} className="rounded-2xl border border-white/8 bg-white/[0.025] p-3">
                    <div className="grid gap-2 sm:grid-cols-[1fr_110px_120px]">
                      <input
                        className="field"
                        value={draft.merchant}
                        onChange={(event) => update(index, { merchant: event.target.value })}
                        placeholder="Merchant"
                        aria-label="Merchant"
                      />
                      <input
                        className="field tnum"
                        type="number"
                        step="0.01"
                        value={draft.amount}
                        onChange={(event) => update(index, { amount: Number(event.target.value) })}
                        aria-label="Amount"
                      />
                      <input
                        className="field tnum"
                        type="date"
                        value={draft.day}
                        onChange={(event) => update(index, { day: event.target.value })}
                        aria-label="Date"
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <select
                        className="field w-auto py-1.5 text-[12px]"
                        value={draft.kind}
                        onChange={(event) => update(index, { kind: event.target.value as TxnKind })}
                        aria-label="Kind"
                      >
                        {(Object.keys(KIND_LABEL) as TxnKind[]).map((option) => (
                          <option key={option} value={option}>
                            {KIND_LABEL[option]}
                          </option>
                        ))}
                      </select>
                      <label className="chip cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.declined}
                          onChange={(event) => update(index, { declined: event.target.checked })}
                        />
                        Declined (excluded from spend)
                      </label>
                      <span className="tnum ml-auto text-[11.5px] text-white/35">{money(draft.amount, currency)}</span>
                    </div>
                  </div>
                ))}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button type="button" className="btn" onClick={() => setDrafts([])}>
                    Clear
                  </button>
                  <button type="button" className="btn btn-primary" onClick={addAll}>
                    Add {drafts.length} to SpendLens
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {mode === 'type' && (
          <>
            <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_130px_150px]">
              <label className="block">
                <span className="field-label">Paid to (store or person)</span>
                <input
                  className="field"
                  value={merchant}
                  onChange={(event) => setMerchant(event.target.value)}
                  placeholder="Careem"
                  aria-label="Paid to"
                />
              </label>
              <label className="block">
                <span className="field-label">Amount ({currency})</span>
                <input
                  className="field tnum"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  placeholder="0.00"
                  aria-label="Amount"
                />
              </label>
              <label className="block">
                <span className="field-label">Date</span>
                <input
                  className="field tnum"
                  type="date"
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                  aria-label="Date"
                />
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                className="field w-auto py-1.5 text-[12px]"
                value={kind}
                onChange={(event) => setKind(event.target.value as TxnKind)}
                aria-label="Kind"
              >
                {(Object.keys(KIND_LABEL) as TxnKind[]).map((option) => (
                  <option key={option} value={option}>
                    {KIND_LABEL[option]}
                  </option>
                ))}
              </select>
              <span className="text-[11.5px] text-white/35">Money out for goods is a Purchase. A transfer to a person or Careem is a Transfer: kept, not counted as spending. A refund is money back.</span>
            </div>

            {added && (
              <p className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-300/10 px-3 py-2 text-[12px] text-emerald-100">
                Added: {added}. It is in Activity and Review ▸ Captures.
              </p>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11.5px] leading-snug text-white/35">
                Kept on this device. Send it to the sheet from Review or Settings if the private endpoint is set.
              </span>
              <div className="flex gap-2">
                <button type="button" className="btn" onClick={onClose}>
                  Done
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={addManual}
                  disabled={!merchant.trim() || !amount.trim()}
                >
                  Add transaction
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
