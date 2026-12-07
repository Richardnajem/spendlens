import { useState } from 'react';
import { ScanLine, Trash2, X } from 'lucide-react';
import { parseReceiptText, readReceiptImage, type OcrEngine, type ParsedReceipt } from '../lib/receipt';
import { money } from '../lib/format';
import { error as logError, info as logInfo } from '../lib/logger';
import type { StoredReceiptEntry } from '../lib/storage';

interface Row {
  selected: boolean;
  name: string;
  price: number;
  qty: number;
}

export function ReceiptSheet({
  currency,
  onAdd,
  onClose,
}: {
  currency: string;
  onAdd: (entries: StoredReceiptEntry[]) => void;
  onClose: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [phase, setPhase] = useState<'idle' | 'reading' | 'ready'>('idle');
  const [progress, setProgress] = useState(0);
  const [step, setStep] = useState('');
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedReceipt | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [store, setStore] = useState('');
  const [day, setDay] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showText, setShowText] = useState(false);
  const [engine, setEngine] = useState<OcrEngine | null>(null);

  function pick(next: File | null) {
    setFile(next);
    setParsed(null);
    setRows([]);
    setRawText('');
    setError(null);
    setPhase('idle');
    setEngine(null);
    setPreview((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return next ? URL.createObjectURL(next) : null;
    });
  }

  async function read() {
    if (!file) return;
    setPhase('reading');
    setError(null);
    setProgress(0);
    try {
      const read = await readReceiptImage(file, (fraction, label) => {
        setProgress(fraction);
        setStep(label);
      });
      const text = read.text;
      setEngine(read.engine);
      const result = parseReceiptText(text);
      setRawText(text);
      setParsed(result);
      setRows(result.lines.map((line) => ({ selected: true, name: line.name, price: line.price, qty: line.qty })));
      setStore(result.store ?? '');
      setDay(result.day ?? '');
      setPhase('ready');
      logInfo(
        'Receipt read',
        `${result.lines.length} priced lines found · ${read.engine === 'local' ? 'bundled engine, no connection used' : 'online engine'}`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      setPhase('idle');
      logError('OCR failed', message);
    }
  }

  function update(index: number, patch: Partial<Row>) {
    setRows((previous) => previous.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function add() {
    const ready = rows.filter((row) => row.selected && row.name.trim() && row.price > 0);
    if (ready.length === 0) {
      setError('Tick at least one line with a name and a price.');
      return;
    }
    // One id for this Add: two receipts from the same shop on the same day must
    // stay two receipts, not one merged total.
    const scanId = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const entries: StoredReceiptEntry[] = ready.map((row, index) => ({
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      scanId,
      item: row.name.trim(),
      price: row.price,
      qty: Math.max(1, Math.round(row.qty)),
      store: store.trim(),
      day: day || null,
      addedAt: Date.now(),
    }));
    logInfo('Receipt items added', `${entries.length} lines · ${store || 'no shop'}${day ? ` · ${day}` : ''}`);
    onAdd(entries);
    onClose();
  }

  const selectedTotal = rows.filter((row) => row.selected).reduce((sum, row) => sum + row.price * Math.max(1, row.qty), 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <div className="glass safe-bottom relative z-10 max-h-[92vh] w-full max-w-3xl overflow-auto rounded-t-3xl p-5 sm:rounded-3xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Receipt</p>
            <h2 className="mt-1.5 text-lg font-semibold text-white">Read a receipt</h2>
            <p className="mt-1 text-[12.5px] leading-snug text-white/45">
              The photo is read on this device. Every line it finds is listed for you to check before it is added — a
              wrong read is corrected, never saved quietly.
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn px-2.5 py-2" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_200px]">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 px-4 py-6 text-center transition hover:border-white/30">
            <ScanLine size={20} className="text-white/50" />
            <span className="text-[12.5px] text-white/70">{file ? file.name : 'Choose a photo of the receipt'}</span>
            <span className="text-[10.5px] text-white/30">JPG or PNG · straight-on, good light</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                pick(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
            />
          </label>

          <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-2">
            {preview ? (
              <img src={preview} alt="Receipt being read" className="h-[150px] w-full rounded-xl object-cover" />
            ) : (
              <div className="grid h-[150px] place-items-center text-[11px] text-white/25">No photo yet</div>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => void read()} disabled={!file || phase === 'reading'}>
            <ScanLine size={14} />
            {phase === 'reading' ? 'Reading…' : 'Read the receipt'}
          </button>
          {phase === 'reading' && (
            <span className="text-[11.5px] text-white/45">
              {progress > 0 ? `${Math.round(progress * 100)}% · ` : ''}
              {step || 'starting the OCR engine'}
            </span>
          )}
          <button type="button" className="btn" onClick={() => setRows((previous) => [...previous, { selected: true, name: '', price: 0, qty: 1 }])}>
            Add a line by hand
          </button>
        </div>

        <p className="mt-2 text-[10.5px] leading-relaxed text-white/30">
          The reader ships with the app, so it works with no connection.{' '}
          {engine === 'local'
            ? 'This one was read by the bundled engine.'
            : engine === 'cdn'
              ? 'The bundled engine could not start here, so the online one was used.'
              : 'If its files are missing, it falls back to an online copy and says so here.'}
        </p>

        {error && (
          <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-[12px] text-amber-100">{error}</p>
        )}

        {parsed && parsed.warnings.length > 0 && (
          <ul className="mt-3 space-y-1.5">
            {parsed.warnings.map((warning) => (
              <li key={warning} className="rounded-xl border border-amber-300/20 bg-amber-300/[0.06] px-3 py-2 text-[11.5px] leading-snug text-amber-100/90">
                {warning}
              </li>
            ))}
          </ul>
        )}

        {rows.length > 0 && (
          <div className="mt-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="field-label">Shop</span>
                <input className="field" value={store} onChange={(event) => setStore(event.target.value)} placeholder="From the receipt" />
              </label>
              <label className="block">
                <span className="field-label">Date</span>
                <input className="field" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
              </label>
            </div>

            <ul className="mt-2 divide-y divide-white/5">
              {rows.map((row, index) => (
                <li key={index} className="flex items-center gap-2 py-2">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(event) => update(index, { selected: event.target.checked })}
                    aria-label={`Include ${row.name || 'this line'}`}
                  />
                  <input
                    className="field flex-1"
                    value={row.name}
                    onChange={(event) => update(index, { name: event.target.value })}
                    placeholder="Item"
                    aria-label="Item name"
                  />
                  <input
                    className="field tnum w-[72px] px-2 text-right"
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.qty}
                    onChange={(event) => update(index, { qty: Number(event.target.value) || 1 })}
                    aria-label="Quantity"
                  />
                  <input
                    className="field tnum w-[92px] px-2 text-right"
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.price}
                    onChange={(event) => update(index, { price: Number(event.target.value) })}
                    aria-label="Unit price"
                  />
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-white/30 hover:bg-white/5 hover:text-rose-200"
                    onClick={() => setRows((previous) => previous.filter((_, i) => i !== index))}
                    aria-label="Remove line"
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" className="text-[11px] text-white/40 underline-offset-2 hover:text-white/70 hover:underline" onClick={() => setShowText((value) => !value)}>
                {showText ? 'Hide' : 'Show'} the text the OCR read
              </button>
              <span className="tnum ml-auto text-[11.5px] text-white/40">
                {rows.filter((row) => row.selected).length} of {rows.length} lines · {money(selectedTotal, currency)}
              </span>
            </div>

            {showText && (
              <pre className="mt-2 max-h-48 overflow-auto rounded-xl border border-white/8 bg-black/30 p-3 font-mono text-[10.5px] leading-relaxed text-white/50">
                {rawText || 'Nothing read yet.'}
              </pre>
            )}

            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-[10.5px] leading-relaxed text-white/30">
                Added to this device's price log · Pricing can send them to the sheet.
              </p>
              <button type="button" className="btn btn-primary" onClick={add}>
                Add {rows.filter((row) => row.selected).length} to Pricing
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
