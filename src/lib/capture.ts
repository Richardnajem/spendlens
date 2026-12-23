import { isConfirmNotice, isTransferText } from './parse';
import type { CapturedTxn, TxnKind } from './types';

export interface CaptureDraft {
  day: string;
  time: string | null;
  merchant: string;
  amount: number;
  kind: TxnKind;
  declined: boolean;
  text: string;
  /** Typed in by hand (debit card / bank transfer), not read from an alert. */
  manual?: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function isoDay(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function findDate(text: string, now: Date): string {
  const numeric = /(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})/.exec(text);
  if (numeric) {
    const day = Number(numeric[1]);
    const month = Number(numeric[2]);
    let year = Number(numeric[3]);
    if (year < 100) year += 2000;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return isoDay(year, month, day);
  }

  const named = /(\d{1,2})\s+([A-Za-z]{3,9})\s*(\d{4})?/.exec(text);
  if (named) {
    const month = MONTHS[named[2].slice(0, 3).toLowerCase()];
    if (month) return isoDay(Number(named[3] ?? now.getFullYear()), month, Number(named[1]));
  }

  return isoDay(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function findTime(text: string): string | null {
  const match = /(\d{1,2}):(\d{2})(?::\d{2})?/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return `${pad(hour)}:${pad(minute)}`;
}

function findAmount(text: string): number | null {
  const withCurrency = /(?:AED|Dhs?\.?|DHS|د\.إ)\s*([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  const afterCurrency = /([\d,]+\.\d{2})\s*(?:AED|Dhs?\.?|DHS)/i.exec(text);
  const generic = /([\d,]+\.\d{2})/.exec(text);
  const raw = withCurrency?.[1] ?? afterCurrency?.[1] ?? generic?.[1];
  if (!raw) return null;
  const value = Number(raw.replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function findMerchant(text: string): string {
  const match =
    /(?:\bat\b|\bwith\b|\bfrom\b|\bto\b)\s+([A-Z0-9][A-Za-z0-9 .&'*#/-]{2,60}?)(?=\s+(?:on|dated?|was|has|is|for|at|AED)\b|[,.]\s|$)/i.exec(
      text,
    );
  if (match) {
    return match[1]
      .replace(/\s+/g, ' ')
      .replace(/\s+(AED|Dhs?)\.?.*$/i, '')
      .trim();
  }
  return '';
}

/**
 * Reads one bank alert. Handles the shapes these banks actually send —
 * "AED 16.21 at HASBANI RESTAURANT LLC on 22/04/2026", "Purchase of AED 868.00
 * with AMAZON.AE", "AED 695.82 at TABBY was declined as you have exceeded…" —
 * and returns *nothing* when it cannot find an amount, rather than a zero row.
 */
export function parseCapture(text: string, now = new Date()): CaptureDraft | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  /* A confirmation request is not a payment yet: the bank asks you to
   * authorize it, so no money has moved. */
  if (isConfirmNotice(clean) && !/declined|failed|rejected|insufficient/i.test(clean)) return null;
  const amount = findAmount(clean);
  if (amount === null) return null;

  const declined = /declined|insufficient|not authoris|not authoriz|failed|rejected/i.test(clean);
  const kind: TxnKind = /refund|reversal|reversed|credited back|returned/i.test(clean)
    ? 'refund'
    : /payment received|thank you for your payment/i.test(clean)
      ? 'payment'
      : isTransferText(clean)
        ? 'transfer'
        : 'purchase';

  return {
    day: findDate(clean, now),
    time: findTime(clean),
    merchant: findMerchant(clean),
    amount,
    kind,
    declined,
    text: clean,
  };
}

/** Multi-line paste: one draft per line that contains an amount. */
export function parseCaptures(text: string, now = new Date()): CaptureDraft[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const source = lines.length > 1 ? lines : [text];
  return source.map((line) => parseCapture(line, now)).filter((draft): draft is CaptureDraft => draft !== null);
}

export function captureFromDraft(draft: CaptureDraft): CapturedTxn {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    text: draft.text,
    day: draft.day,
    time: draft.time,
    merchant: draft.merchant.trim() || 'Unlabelled',
    amount: draft.amount,
    kind: draft.kind,
    declined: draft.declined,
    ...(draft.manual ? { manual: true } : {}),
  };
}

/** A hand-typed row (for example a debit-card transfer to a store). */
export function manualDraft(input: {
  merchant: string;
  amount: number;
  day: string;
  kind: TxnKind;
}): CaptureDraft {
  return {
    day: input.day,
    time: null,
    merchant: input.merchant.trim(),
    amount: input.amount,
    kind: input.kind,
    declined: false,
    text: 'Manual entry',
    manual: true,
  };
}
