#!/usr/bin/env node
/**
 * Emirates NBD credit-card e-statement parser.
 *
 * The PDFs carry a real text layer, so no OCR is needed. Lines are rebuilt from
 * glyph positions (x, y) because the amount column is a separate text run and
 * sometimes wraps onto its own line ("… DUBAI ARE" then "8.00CR").
 *
 * Deliberate rules:
 *  - A `CR` amount is a credit (refund or payment received), never a purchase.
 *  - Nothing is inferred from a line that does not start with two dates; the
 *    IMPORTANT INFORMATION pages and the Arabic column headers are skipped.
 *  - Every statement's own summary (purchases / payments & credits) is returned
 *    so the caller can prove the parse adds up before using it.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const TXN_START = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2})\/(\d{2})\/(\d{4})\s+(.+)$/;
const AMOUNT_AT_END = /^(.*?)\s+([\d,]+\.\d{2})(CR)?$/;
const AMOUNT_ONLY = /^([\d,]+\.\d{2})(CR)?$/;
const PERIOD = /(\d{2}-[A-Z][a-z]{2}-\d{2})\s+to\s+(\d{2}-[A-Z][a-z]{2}-\d{2})/;

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

function isoFromDdMmYyyy(dd, mm, yyyy) {
  return `${yyyy}-${mm}-${dd}`;
}

function isoFromDash(text) {
  const m = /^(\d{2})-([A-Z][a-z]{2})-(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const year = 2000 + Number(m[3]);
  return `${year}-${String(MONTHS[m[2]]).padStart(2, '0')}-${m[1]}`;
}

function num(text) {
  return Number(text.replace(/,/g, ''));
}

/** Page text with lines rebuilt by y, cells ordered by x. */
async function pageLines(page) {
  const content = await page.getTextContent();
  const rows = new Map();
  for (const item of content.items) {
    if (!item.str || !item.transform) continue;
    const y = Math.round(item.transform[5] / 2) * 2;
    const bucket = rows.get(y) ?? [];
    bucket.push({ x: item.transform[4], text: item.str });
    rows.set(y, bucket);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, cells]) =>
      cells
        .sort((a, b) => a.x - b.x)
        .map((cell) => cell.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

export function fileHash(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

/**
 * @returns {Promise<{
 *   file: string, hash: string, pages: number,
 *   period: {start: string, end: string} | null,
 *   cardLast4: string | null, cardType: string | null,
 *   transactions: Array<{date: string, posting: string, description: string, amount: number, direction: 'debit'|'credit', raw: string}>,
 *   summary: {previousDue: number, purchases: number, charges: number, credits: number, totalDue: number, balance: number} | null,
 *   totals: {debits: number, credits: number},
 *   warnings: string[]
 * }>}
 */
export async function parseStatementFile(filePath) {
  const buffer = readFileSync(filePath);
  const doc = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const warnings = [];
  const transactions = [];
  let period = null;
  let cardLast4 = null;
  let cardType = null;
  let summary = null;

  let pending = null; // { date, posting, description } waiting for its amount

  const flushPending = () => {
    if (pending) {
      warnings.push(`No amount found for "${pending.description}" on ${pending.date}`);
      pending = null;
    }
  };

  for (let p = 1; p <= doc.numPages; p += 1) {
    const page = await doc.getPage(p);
    const lines = await pageLines(page);

    for (const line of lines) {
      if (!period) {
        const m = PERIOD.exec(line);
        if (m) {
          const start = isoFromDash(m[1]);
          const end = isoFromDash(m[2]);
          if (start && end) period = { start, end };
        }
      }
      if (!cardLast4) {
        const m = /(\d{4})\s+XXXX\s+XXXX\s+(\d{4})/.exec(line);
        if (m) cardLast4 = m[2];
        if (/MASTERCARD|VISA/i.test(line) && line.length < 20) cardType = line.trim();
      }

      // Statement summary numbers, on the line after the English header.
      if (!summary && /Previous Statement\b.*Current Balance/i.test(line)) continue;
      if (!summary && /^-?\d[\d,]*\.\d{2}(\s+-?\d[\d,]*\.\d{2}){5}$/.test(line)) {
        const [previousDue, purchases, charges, credits, totalDue, balance] = line.split(/\s+/).map(num);
        summary = { previousDue, purchases, charges, credits, totalDue, balance };
        continue;
      }

      if (/STATEMENT SUMMARY|PLUS POINTS|IMPORTANT INFORMATION/i.test(line)) {
        flushPending();
        continue;
      }

      const start = TXN_START.exec(line);
      if (!start) {
        // A wrapping amount on its own line belongs to the pending transaction.
        if (pending) {
          const only = AMOUNT_ONLY.exec(line);
          if (only) {
            pushTransaction(pending, only[1], Boolean(only[2]));
            pending = null;
          } else if (!/^[\d,.\s]+$/.test(line) && line.length < 80) {
            pending.description = `${pending.description} ${line}`.replace(/\s+/g, ' ').trim();
          } else {
            flushPending();
          }
        }
        continue;
      }

      flushPending();
      const [, dd, mm, yyyy, pdd, pmm, pyyyy, rest] = start;
      const candidate = {
        date: isoFromDdMmYyyy(dd, mm, yyyy),
        posting: isoFromDdMmYyyy(pdd, pmm, pyyyy),
        description: rest.trim(),
      };

      const atEnd = AMOUNT_AT_END.exec(candidate.description);
      if (atEnd && atEnd[1].trim()) {
        candidate.description = atEnd[1].trim();
        pushTransaction(candidate, atEnd[2], Boolean(atEnd[3]));
      } else {
        pending = candidate;
      }
    }
    flushPending();
  }

  const totals = transactions.reduce(
    (acc, txn) => {
      if (txn.direction === 'credit') acc.credits += txn.amount;
      else acc.debits += txn.amount;
      return acc;
    },
    { debits: 0, credits: 0 },
  );

  return {
    file: filePath,
    hash: fileHash(buffer),
    pages: doc.numPages,
    period,
    cardLast4,
    cardType,
    transactions,
    summary,
    totals,
    warnings,
  };

  function pushTransaction(base, amountText, isCredit) {
    const amount = num(amountText);
    if (!Number.isFinite(amount) || amount <= 0) {
      warnings.push(`Unreadable amount "${amountText}" for "${base.description}"`);
      return;
    }
    transactions.push({
      date: base.date,
      posting: base.posting,
      description: base.description.replace(/\s+/g, ' ').trim(),
      amount,
      direction: isCredit ? 'credit' : 'debit',
      raw: `${base.date} ${base.posting} ${base.description} ${amountText}${isCredit ? 'CR' : ''}`,
    });
  }
}
