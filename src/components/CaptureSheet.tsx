import { useState } from 'react';
import { X } from 'lucide-react';
import { parseCaptures, type CaptureDraft } from '../lib/capture';
import type { TxnKind } from '../lib/types';
import { money } from '../lib/format';

const KIND_LABEL: Record<TxnKind, string> = {
  purchase: 'Purchase',
  refund: 'Refund',
  payment: 'Card payment',
  fee: 'Bank fee',
};

export function CaptureSheet({
  currency,
  onAdd,
  onClose,
}: {
  currency: string;
  onAdd: (draft: CaptureDraft) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<CaptureDraft[]>([]);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="glass safe-bottom relative z-10 max-h-[90vh] w-full max-w-2xl overflow-auto rounded-t-3xl p-5 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Capture</p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">Paste a bank alert</h2>
            <p className="mt-1 text-[12.5px] leading-snug text-white/45">
              One message or a whole screen of them. Each line with an amount becomes a row you can correct before
              adding — nothing is guessed into your totals.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn px-2.5 py-2" aria-label="Close">
            <X size={16} />
          </button>
        </div>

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

        {error && (
          <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-[12px] text-amber-100">
            {error}
          </p>
        )}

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
                    {(Object.keys(KIND_LABEL) as TxnKind[]).map((kind) => (
                      <option key={kind} value={kind}>
                        {KIND_LABEL[kind]}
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
      </div>
    </div>
  );
}
