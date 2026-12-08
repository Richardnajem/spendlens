/**
 * Receipt reading.
 *
 * The OCR engine (tesseract.js, English — bundled on the device) turns a photo
 * into text. The photo is first copied in memory and enhanced (enlarged when
 * small, grey, full contrast) and read in a receipt-shaped layout; a poor read is
 * tried once more on the untouched photo, never blended. The parser below then
 * proposes line items — but it proposes: every line is shown to the user with its
 * editable name and price, and nothing is added until they say so.
 *
 * Receipts are not one shape. This reads the common ones: price on the right,
 * quantity-first ("2 x 3.50"), till columns ("NAME 2 14.00 28.00"), two-number
 * lines ("NAME 2.00 28.00"), the price on the line under the name, Arabic-Indic
 * digits, currency words, decimal commas and thousand separators, discounts, and
 * receipts printed without decimal points. A receipt that still adds up
 * differently from its own printed total is flagged, never silently corrected.
 */
export interface ReceiptLine {
  name: string;
  /** Unit price when the receipt prints a quantity, otherwise the line total. */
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
  /** Money the receipt took off (a discount line), never added to an item. */
  discounts: number;
  warnings: string[];
}

/** Which copy of the engine actually read the photo. */
export type OcrEngine = 'local' | 'cdn';

export interface OcrResult {
  text: string;
  engine: OcrEngine;
  /** How many times the photo was read; a second pass is only spent when the first read was poor. */
  passes: number;
  /** What was done to the photo before reading it, when anything was. */
  prepared: string | null;
}

const SKIP =
  /\b(TOTAL|SUBTOTAL|SUB TOTAL|VAT|TAX|CHANGE|CASH|CARD|BALANCE|THANK|INVOICE|RECEIPT|TEL|PHONE|TRN|DISCOUNT|SAVINGS?|POINTS?|LOYALTY|APPROVED|DEBIT|CREDIT|AUTH|TERMINAL|MERCHANT|CUSTOMER|COPY|VISA|MASTERCARD|WWW|ROUNDING|DELIVERY|SERVICE CHARGE|PREVIOUS|CASHIER|ORDER|TABLE|WELCOME)\b/i;

const TOTAL_LINE = /\b(TOTAL|AMOUNT DUE|NET AMOUNT|GRAND TOTAL|BALANCE DUE|TO PAY)\b/i;
const SUBTOTAL_LINE = /\b(SUBTOTAL|SUB TOTAL|SUB-TOTAL)\b/i;
const DISCOUNT_LINE = /\b(DISCOUNT|SAVINGS?|VOUCHER|COUPON|PROMO|OFF)\b/i;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const CURRENCY = /\b(AED|DHS?|DIRHAMS?|USD|SAR|OMR|QAR|KWD|BHD|EGP)\b/gi;

/** Arabic-Indic and Eastern-Arabic digits → ASCII, so ١٤.٠٠ reads as 14.00. */
function normalizeDigits(text: string): string {
  return text.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}

function clean(line: string): string {
  return normalizeDigits(line)
    .replace(/\u00a0/g, ' ')
    .replace(/[|*_]+/g, ' ')
    .replace(CURRENCY, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "12,50" is 12.50; "1,234.50" is 1234.50. */
function toNumber(raw: string): number {
  const cleaned = raw.replace(/,(\d{3})\b/g, '$1').replace(/,/g, '.');
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : Number.NaN;
}

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Day-first (DD/MM/YYYY), plus ISO and "12 Jan 2026" — the log's own convention. */
export function parseReceiptDay(text: string): string | null {
  const value = normalizeDigits(text).trim();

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

function isName(text: string): boolean {
  const name = text.replace(/[^A-Za-z ]/g, '').trim();
  return name.length >= 3 && /[A-Za-z]{2}/.test(name) && !SKIP.test(text);
}

function finish(name: string, price: number, qty: number, raw: string): ReceiptLine | null {
  const trimmed = name
    .replace(/[.\s:_-]+$/, '')
    // A leading bullet or stray symbol goes; a leading digit stays ("7 DAYS …").
    .replace(/^[^A-Za-z0-9]+/, '')
    .trim();
  if (!isName(trimmed)) return null;
  if (!Number.isFinite(price) || price <= 0 || price > 5000) return null;
  if (!Number.isFinite(qty) || qty < 1 || qty > 99) return null;
  return { name: trimmed, price, qty: Math.round(qty), raw };
}

const MONEY = String.raw`\d{1,5}[.,]\d{2}`;

/** "2 x 3.50 BREAD 7.00" — quantity printed first. */
function leadingQuantity(line: string): ReceiptLine | null {
  const match = new RegExp(String.raw`^(\d{1,2})\s*[xX@*]\s*(${MONEY})\s+(.+)$`).exec(line);
  if (!match) return null;
  const name = match[3].replace(new RegExp(String.raw`\s+${MONEY}\s*[A-Z]?$`), '').trim();
  return finish(name, toNumber(match[2]), Number(match[1]), line);
}

/** "MILK 1L 7.25" — the everyday shape: name then one price at the end. */
function priceTail(line: string): ReceiptLine | null {
  const tail = new RegExp(String.raw`(${MONEY})\s*[A-Z]{0,2}\s*$`).exec(line);
  if (!tail) return null;

  let name = line.slice(0, tail.index).trim();
  let qty = 1;
  let price = toNumber(tail[1]);

  const pair =
    new RegExp(String.raw`(\d{1,2})\s*[xX@*]\s*(${MONEY})\s*$`).exec(name) ??
    new RegExp(String.raw`(\d{1,2})\s+(${MONEY})\s*$`).exec(name);
  if (pair) {
    const candidateQty = Number(pair[1]);
    const candidatePrice = toNumber(pair[2]);
    // Only when it reads as a quantity, not as part of the name ("7 DAYS 2.50").
    if (candidateQty >= 2 && candidateQty <= 99) {
      qty = candidateQty;
      price = candidatePrice;
      name = name.slice(0, pair.index).trim();
    }
  }

  return finish(name, price, qty, line);
}

/** "BREAD BUN 2 14.00 28.00" — a till's item / qty / unit / total columns. */
function tillColumns(line: string): ReceiptLine | null {
  const match = new RegExp(String.raw`^(.{2,60}?)\s+(\d{1,2})\s+(${MONEY})\s+(${MONEY})$`).exec(line);
  if (!match) return null;
  const qty = Number(match[2]);
  const unit = toNumber(match[3]);
  const total = toNumber(match[4]);
  if (Math.abs(qty * unit - total) > 0.06) return null;
  return finish(match[1], unit, qty, line);
}

/** "BREAD 14.00 14.00" — unit and line total with the quantity left out. */
function unitAndTotal(line: string): ReceiptLine | null {
  const match = new RegExp(String.raw`^(.{2,60}?)\s+(${MONEY})\s+(${MONEY})$`).exec(line);
  if (!match) return null;
  const unit = toNumber(match[2]);
  const total = toNumber(match[3]);
  const ratio = unit > 0 ? total / unit : 0;
  if (!Number.isFinite(ratio) || ratio < 0.98 || ratio > 99.5) return null;
  const qty = Math.round(ratio);
  if (Math.abs(qty * unit - total) > 0.06) return null;
  return finish(match[1], unit, qty, line);
}

function lastMoney(line: string): number | null {
  const match = /(\d{1,5}[.,]\d{2})\s*$/.exec(line);
  return match ? toNumber(match[1]) : null;
}

/** A till that prints no decimal points at all ("BREAD 14"). */
function integerLine(line: string): ReceiptLine | null {
  const match = /^(.{3,60}?)\s+(\d{1,4})\s*[A-Z]{0,2}$/.exec(line);
  if (!match) return null;
  return finish(match[1], Number(match[2]), 1, line);
}

export function parseReceiptText(text: string): ParsedReceipt {
  const raw = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const lines: ReceiptLine[] = [];
  const warnings: string[] = [];
  let total: number | null = null;
  let discounts = 0;
  let day: string | null = null;
  let store: string | null = null;
  let pendingName: string | null = null;

  // Cleaned once, so a name can look at the line below it before it is claimed
  // as the shop's name.
  const cleaned = raw.map(clean).filter(Boolean);

  for (let index = 0; index < cleaned.length; index += 1) {
    const line = cleaned[index];
    if (!day) day = parseReceiptDay(line);

    if (TOTAL_LINE.test(line) && !SUBTOTAL_LINE.test(line)) {
      const value = lastMoney(line) ?? null;
      if (value !== null) total = value;
      pendingName = null;
      continue;
    }

    if (SUBTOTAL_LINE.test(line)) {
      pendingName = null;
      continue;
    }

    if (DISCOUNT_LINE.test(line)) {
      const value = lastMoney(line);
      if (value !== null) discounts += Math.abs(value);
      pendingName = null;
      continue;
    }

    // A price on its own line belongs to the name printed above it.
    if (pendingName) {
      const value = lastMoney(line);
      const onlyPrice = new RegExp(String.raw`^${MONEY}\s*[A-Z]?$`).test(line);
      if (value !== null && onlyPrice) {
        const line2 = finish(pendingName, value, 1, `${pendingName} ${line}`);
        if (line2) lines.push(line2);
        pendingName = null;
        continue;
      }
      pendingName = null;
    }

    const parsed =
      tillColumns(line) ?? leadingQuantity(line) ?? unitAndTotal(line) ?? priceTail(line);
    if (parsed) {
      lines.push(parsed);
      continue;
    }

    // A name with nothing priced after it, waiting for the line below.
    if (isName(line) && !/\d{1,5}[.,]\d{2}/.test(line)) {
      const next = cleaned[index + 1] ?? '';
      const pricedBelow = new RegExp(String.raw`^${MONEY}\s*[A-Z]?$`).test(next);
      // Only an unpriced name across the top can be the shop. A name with its
      // price on the line below is an item — claiming it as the shop would lose
      // a real purchase ("BREAD BUN" / "14.00").
      const isShop =
        !store &&
        lines.length === 0 &&
        !pendingName &&
        index <= 2 &&
        !pricedBelow &&
        !/\d{3,}/.test(line) &&
        /^[A-Za-z][A-Za-z &'.\-/]{2,40}$/.test(line);
      if (isShop) store = line;
      else pendingName = line;
      continue;
    }
  }

  // Some tills never print a decimal point. Only used when nothing at all was
  // read the normal way, and always said out loud.
  if (lines.length === 0) {
    for (const original of raw) {
      const line = clean(original);
      if (!line || TOTAL_LINE.test(line) || SKIP.test(line)) continue;
      const parsed = integerLine(line);
      if (parsed) lines.push(parsed);
    }
    if (lines.length > 0) {
      warnings.push(
        'These prices carry no decimal point on the receipt — check the amounts before adding them.',
      );
    }
  }

  if (store && /RECEIPT|TAX|INVOICE/i.test(store)) store = null;

  if (lines.length === 0) {
    warnings.push('No priced line could be read. A sharper, straight-on photo of the printed lines works best.');
  }

  if (discounts > 0) {
    warnings.push(
      `The receipt shows ${discounts.toFixed(2)} in discounts or vouchers; those lines are not itemised, so the item prices are what they were before the discount.`,
    );
  }

  if (total !== null && lines.length > 0) {
    const sum = lines.reduce((value, line) => value + line.price * line.qty, 0);
    const expected = total + discounts;
    if (Math.abs(sum - expected) > 1) {
      warnings.push(
        `The lines add up to ${sum.toFixed(2)} but the receipt prints a total of ${total.toFixed(2)}${
          discounts > 0 ? ` after ${discounts.toFixed(2)} in discounts` : ''
        } — check the lines before adding them.`,
      );
    }
  }

  return { store, day, lines, total, discounts, warnings };
}

/** Where the bundled engine lives: `public/ocr/` ships with the app. */
function localAssetBase(): string {
  return new URL(`${import.meta.env.BASE_URL}ocr/`, document.baseURI).href;
}

/** Over this the reader is slower without reading more; under it small print stays small. */
const MAX_SIDE = 2400;
const MIN_WIDTH = 1000;

/**
 * Prepares the photo for the reader: enlarged when it is small, converted to
 * grey and stretched to full contrast. A phone photo of a till roll is usually
 * low-contrast grey-on-grey, and tesseract reads that far worse than a plain
 * black-on-white page. The enhanced copy is only used for reading — the photo
 * itself is never altered or stored.
 */
export async function prepareForOcr(
  file: File,
): Promise<{ image: File | HTMLCanvasElement; note: string | null }> {
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return { image: file, note: null };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    let scale = longest > MAX_SIDE ? MAX_SIDE / longest : 1;
    if (bitmap.width * scale < MIN_WIDTH) scale = Math.min(2, MIN_WIDTH / bitmap.width);
    scale = Math.min(scale, MAX_SIDE / longest);

    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return { image: file, note: null };

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    const frame = context.getImageData(0, 0, width, height);
    const pixels = frame.data;
    const histogram = new Uint32Array(256);
    for (let index = 0; index < pixels.length; index += 4) {
      const grey = Math.round(pixels[index] * 0.299 + pixels[index + 1] * 0.587 + pixels[index + 2] * 0.114);
      pixels[index] = grey;
      histogram[grey] += 1;
    }

    // Stretch the 2nd…98th percentile to 0…255: the receipt's ink becomes black
    // and its paper white without clipping a highlight or a shadow.
    const total = (pixels.length / 4) | 0;
    const lowCut = total * 0.02;
    const highCut = total * 0.98;
    let low = 0;
    let high = 255;
    let seen = 0;
    for (let value = 0; value < 256; value += 1) {
      seen += histogram[value];
      if (seen >= lowCut) {
        low = value;
        break;
      }
    }
    seen = 0;
    for (let value = 0; value < 256; value += 1) {
      seen += histogram[value];
      if (seen >= highCut) {
        high = value;
        break;
      }
    }
    const span = Math.max(1, high - low);
    for (let index = 0; index < pixels.length; index += 4) {
      const grey = Math.max(0, Math.min(255, Math.round(((pixels[index] - low) / span) * 255)));
      pixels[index] = grey;
      pixels[index + 1] = grey;
      pixels[index + 2] = grey;
    }
    context.putImageData(frame, 0, 0);

    const notes: string[] = [];
    if (scale > 1.05) notes.push(`enlarged from ${bitmap.width}px wide`);
    notes.push('grey with full contrast');
    return { image: canvas, note: notes.join(', ') };
  } catch {
    return { image: file, note: null };
  } finally {
    bitmap?.close?.();
  }
}

/** Which read is better: more priced lines, then the one that adds up to the printed total. */
function readScore(text: string): number {
  const parsed = parseReceiptText(text);
  let score = parsed.lines.length * 10;
  const sum = parsed.lines.reduce((value, line) => value + line.price * line.qty, 0);
  if (parsed.total !== null && parsed.lines.length > 0 && Math.abs(sum - (parsed.total + parsed.discounts)) <= 1) {
    score += 5;
  }
  if (parsed.store) score += 2;
  if (parsed.day) score += 1;
  return score;
}

/**
 * Runs OCR. The engine (worker, wasm core, English model) is bundled in
 * `public/ocr/`, so this works with no connection — a photo can be read in a
 * shop basement. If those files are missing (an old build, a stripped publish)
 * it falls back to the tesseract.js CDN, and the result says which one ran so
 * the screen never claims to have been offline when it was not.
 *
 * A till roll is a single column of lines, so the reader is told to lay the page
 * out that way (PSM 4) instead of guessing at columns, and spacing between words
 * is kept. When that read finds nothing priced, or its lines do not add up to
 * the printed total, the untouched photo is read once more in the other layout
 * and the better of the two is returned — never a blend.
 */
export async function readReceiptImage(
  file: File,
  onProgress: (fraction: number, label: string) => void,
): Promise<OcrResult> {
  const { createWorker, PSM } = await import('tesseract.js');
  const base = localAssetBase();
  const logger = (message: { status?: string; progress?: number }) => {
    if (message.status) onProgress(Math.max(0, Math.min(1, message.progress ?? 0)), message.status);
  };

  const prepared = await prepareForOcr(file);
  const passes = [
    { image: prepared.image, psm: PSM.SINGLE_COLUMN, label: 'reading the lines' },
    { image: file, psm: PSM.SINGLE_BLOCK, label: 'reading it a second way' },
  ];

  const attempts: Array<{ engine: OcrEngine; options: Record<string, unknown>; passes: typeof passes }> = [
    {
      engine: 'local',
      options: { workerPath: `${base}worker.min.js`, corePath: base, langPath: base, gzip: false },
      passes,
    },
    // The online copy is a fallback with one pass; it is already the slower path.
    {
      engine: 'cdn',
      options: {},
      passes: [{ image: file, psm: PSM.SINGLE_COLUMN, label: 'reading the lines' }],
    },
  ];

  let lastMessage = '';
  for (const attempt of attempts) {
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      onProgress(0.02, attempt.engine === 'local' ? 'starting the bundled engine' : 'starting the engine');
      worker = await createWorker('eng', 1, { ...attempt.options, logger });

      let best: { text: string; score: number; passes: number } | null = null;
      let completed = 0;
      for (const pass of attempt.passes) {
        onProgress(0.2, pass.label);
        await worker.setParameters({
          tessedit_pageseg_mode: pass.psm,
          preserve_interword_spaces: '1',
        });
        const { data } = await worker.recognize(pass.image);
        const text = data.text ?? '';
        completed += 1;
        const score = readScore(text);
        if (!best || score > best.score) best = { text, score, passes: completed };
        // A read that found priced lines which add up is good enough; the second
        // pass would only spend time to say the same thing.
        if (score >= 15 && !parseReceiptText(text).warnings.some((warning) => warning.includes('add up'))) break;
      }

      return {
        text: best?.text ?? '',
        engine: attempt.engine,
        passes: best?.passes ?? completed,
        prepared: attempt.engine === 'local' ? prepared.note : null,
      };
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
