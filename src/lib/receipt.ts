/**
 * Receipt reading.
 *
 * The OCR engine (tesseract.js, English) turns a photo into text. The parser
 * below then proposes line items — but it proposes: every line is shown to the
 * user with its editable name and price, and nothing is added until they say so.
 * A receipt that adds up differently from its own printed total is flagged, not
 * silently corrected.
 */
export interface ReceiptLine {
  name: string;
  /** Unit price when the receipt prints "2 x 3.50", otherwise the line total. */
  price: number;
  qty: number;
  raw: string;
}

export interface ParsedReceipt {
  store: string | null;
  /** YYYY-MM-DD when a date could be read, else null. */
  day: string | null;
  lines: ReceiptLine[];
  total: number | null;
  warnings: string[];
}

/** Which copy of the engine actually read the photo. */
export type OcrEngine = 'local' | 'cdn';

export interface OcrResult {
  text: string;
  engine: OcrEngine;
}

const SKIP =
  /\bTOTAL\b|\bSUBTOTAL\b|\bSUB TOTAL\b|\bVAT\b|\bTAX\b|\bCHANGE\b|\bCASH\b|\bCARD\b|\bBALANCE\b|\bTHANK\b|\bINVOICE\b|\bRECEIPT\b|\bTEL\b|\bPHONE\b|\bTRN\b|\bDISCOUNT\b|\bSAVINGS?\b|\bPOINTS?\b|\bLOYALTY\b|\bAPPROVED\b|\bDEBIT\b|\bCREDIT\b|\bAUTH\b|\bTERMINAL\b|\bMERCHANT\b|\bCUSTOMER\b|\bCOPY\b|\bVISA\b|\bMASTERCARD\b/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Day-first (DD/MM/YYYY), plus ISO and "12 Jan 2026" — the log's own convention. */
export function parseReceiptDay(text: string): string | null {
  const value = text.trim();

  const isoMatch = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(value);
  if (isoMatch) return iso(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));

  const named = /\b(\d{1,2})[\s/.-]*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s/.,-]*(\d{2,4})\b/i.exec(value);
  if (named) {
    const year = Number(named[3]) < 100 ? 2000 + Number(named[3]) : Number(named[3]);
    return iso(year, MONTHS.indexOf(named[2].toLowerCase()) + 1, Number(named[1]));
  }

  const numeric = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/.exec(value);
  if (numeric) {
    const year = Number(numeric[3]) < 100 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
    return iso(year, Number(numeric[2]), Number(numeric[1]));
  }

  return null;
}

/** "BREAD 12.50", "2 x 3.50 BREAD 7.00", "MILK 1L ........ 7.25" */
function priceTail(line: string): { name: string; price: number; qty: number } | null {
  let cleaned = line.replace(/[*|_]+/g, ' ').replace(/\s+/g, ' ').trim();

  // Some tills print the quantity first: "2 x 3.50 BREAD 7.00".
  let leadingQty: number | null = null;
  let leadingPrice: number | null = null;
  const leading = /^(\d{1,2})\s*[xX@*]\s*(\d{1,5}[.,]\d{2})\s+/.exec(cleaned);
  if (leading) {
    leadingQty = Number(leading[1]);
    leadingPrice = Number(leading[2].replace(',', '.'));
    cleaned = cleaned.slice(leading[0].length);
  }

  const tail = /(\d{1,5}[.,]\d{2})\s*[A-Z]{0,3}\s*$/.exec(cleaned);
  if (!tail) return null;

  const total = Number(tail[1].replace(',', '.'));
  if (!Number.isFinite(total) || total <= 0 || total > 5000) return null;

  let name = cleaned.slice(0, tail.index).replace(/[.\s:_-]+$/, '').trim();
  let qty = leadingQty ?? 1;
  let price = leadingPrice ?? total;

  const multiplied = /(\d{1,2})\s*[xX*]\s*(\d{1,5}[.,]\d{2})\s*$/.exec(name);
  const at = /(\d{1,2})\s*@\s*(\d{1,5}[.,]\d{2})\s*$/.exec(name);
  const pair = leadingQty !== null ? null : (multiplied ?? at);
  if (pair) {
    qty = Number(pair[1]);
    price = Number(pair[2].replace(',', '.'));
    name = name.slice(0, pair.index).trim();
  }

  name = name.replace(/^[^A-Za-z]+/, '').trim();
  if (name.length < 3 || !/[A-Za-z]{2}/.test(name)) return null;
  if (SKIP.test(name)) return null;
  if (qty < 1 || qty > 99) qty = 1;

  return { name, price, qty };
}

export function parseReceiptText(text: string): ParsedReceipt {
  const raw = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const lines: ReceiptLine[] = [];
  const warnings: string[] = [];
  let total: number | null = null;
  let day: string | null = null;
  let store: string | null = null;

  for (const line of raw) {
    if (!day) day = parseReceiptDay(line);

    if (/\bTOTAL\b/i.test(line) && !/\bSUBTOTAL\b|\bSUB TOTAL\b/i.test(line)) {
      const match = /(\d{1,5}[.,]\d{2})\s*$/.exec(line);
      if (match) total = Number(match[1].replace(',', '.')) || total;
      continue;
    }

    const parsed = priceTail(line);
    if (parsed) {
      lines.push({ ...parsed, raw: line });
      continue;
    }

    // A store name: letters, no long digit runs, not a receipt keyword.
    if (!store && /^[A-Za-z][A-Za-z &'.\-/]{2,40}$/.test(line) && !SKIP.test(line) && !/\d{3,}/.test(line)) {
      store = line;
    }
  }

  if (store && /RECEIPT|TAX|INVOICE/i.test(store)) store = null;
  if (lines.length === 0) {
    warnings.push('No priced line could be read. A sharper, straight-on photo of the printed lines works best.');
  }
  if (total !== null && lines.length > 0) {
    const sum = lines.reduce((value, line) => value + line.price * line.qty, 0);
    if (Math.abs(sum - total) > 1) {
      warnings.push(
        `The lines add up to ${sum.toFixed(2)} but the receipt prints a total of ${total.toFixed(2)} — check the lines before adding them.`,
      );
    }
  }

  return { store, day, lines, total, warnings };
}

/** Where the bundled engine lives: `public/ocr/` ships with the app. */
function localAssetBase(): string {
  return new URL(`${import.meta.env.BASE_URL}ocr/`, document.baseURI).href;
}

/**
 * Runs OCR. The engine (worker, wasm core, English model) is bundled in
 * `public/ocr/`, so this works with no connection — a photo can be read in a
 * shop basement. If those files are missing (an old build, a stripped publish)
 * it falls back to the tesseract.js CDN, and the result says which one ran so
 * the screen never claims to have been offline when it was not.
 */
export async function readReceiptImage(
  file: File,
  onProgress: (fraction: number, label: string) => void,
): Promise<OcrResult> {
  const { createWorker } = await import('tesseract.js');
  const base = localAssetBase();
  const logger = (message: { status?: string; progress?: number }) => {
    if (message.status) onProgress(Math.max(0, Math.min(1, message.progress ?? 0)), message.status);
  };

  const attempts: Array<{ engine: OcrEngine; options: Record<string, unknown> }> = [
    { engine: 'local', options: { workerPath: `${base}worker.min.js`, corePath: base, langPath: base, gzip: false } },
    { engine: 'cdn', options: {} },
  ];

  let lastMessage = '';
  for (const attempt of attempts) {
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      onProgress(0.02, attempt.engine === 'local' ? 'starting the bundled engine' : 'starting the engine');
      worker = await createWorker('eng', 1, { ...attempt.options, logger });
      const { data } = await worker.recognize(file);
      return { text: data.text ?? '', engine: attempt.engine };
    } catch (cause) {
      lastMessage = cause instanceof Error ? cause.message : String(cause);
    } finally {
      await worker?.terminate().catch(() => undefined);
    }
  }

  throw new Error(
    /fetch|network|Failed to load|importScripts/i.test(lastMessage)
      ? `The OCR engine could not start on this device, and the online copy of it could not be reached either. Check the connection and try again. (${lastMessage})`
      : `The receipt could not be read: ${lastMessage}`,
  );
}
