import type { CategoryId, ParsedLedger, RepeatedRow, Txn } from './types';
import { categoryFor, categoryForWithCustom, CATEGORY_BY_ID } from './catalog';
import { parseCsv } from './csv';
import { SPENDS_TAB } from './sheet-config';

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

/**
 * A transfer moves money out to a person or a wallet (Careem wallet top-up,
 * a bank transfer to someone) instead of buying something. It is kept as its
 * own kind so it is recorded and shown without being counted as spending.
 * A card bill payment ("TRANSFER PAYMENT RECEIVED") is not matched here.
 */
const TRANSFER_RE =
  /\b(?:TRANSFER(?:RED)?\b.{0,60}?\bTO\b|TRANSFER\s+FROM\b|BANK TRANSFER|IB TRANSFER|MOBILE TRANSFER|FUND TRANSFER|MONEY TRANSFER|WALLET TOP ?UP|WALLET\s+(?:TRANSFER|RELOAD)|TOP ?UP (?:TO|CAREEM|WALLET)|CAREEM\s+(?:PAY|WALLET|TOP ?UP)|BOTIM|PAYBY|STC\s*PAY|E&\s*MONEY|CASH BY ?OUT|BALANCE TRANSFER|SENT\s+(?:MONEY\s+)?.{0,40}?\bTO\b|PAYMENT SENT TO)\b/i;

/** A bank notice that asks for authorisation: money has not moved yet. */
const CONFIRM_NOTICE_RE = /needs your confirmation|to authorize\.?$|to authorise\.?$|awaiting (?:your )?authori[sz]ation/i;

const PAYMENT_TEXT_RE = /PAYMENT RECEIVED|THANK YOU FOR YOUR PAYMENT|PAYMENT THANK/i;

export function isTransferText(text: string): boolean {
  return TRANSFER_RE.test(String(text || ''));
}

export function isConfirmNotice(text: string): boolean {
  return CONFIRM_NOTICE_RE.test(String(text || ''));
}

/** Words that stay uppercase in a merchant name. */
const ACRONYMS = new Set(['LLC', 'LL', 'FZ', 'FZE', 'FZCO', 'PJSC', 'PSC', 'LLP', 'MKT', 'AUH', 'POS', 'BBC', 'UAE', 'AD', 'K', 'M', 'P', 'B', 'C', 'G', 'VOX']);
const SMALL_WORDS = new Set(['AND', 'OF', 'THE', 'FOR', 'AT', 'BY']);

/** Trailing trading names that identify the same merchant as one without them. */
const LEGAL_SUFFIX =
  /[\s,-]+(LLC|L\.L\.C|LL|LTD|LIMITED|FZCO|FZ-LLC|FZ|FZE|PJSC|PSC|LLP|EST|ESTABLISHMENT|SOLE PROPRIETORSHIP|SOLE P|CO|COMPANY|TRADING|TRAD|GENERAL TRADING|GENER)$/i;

const CITY_OR_CURRENCY =
  /\b(ARE|AED|USD|EUR|GBP|SAR|NLD|LUX|IRL|GBR|USA|ABU DHABI|ABUDHABI|AUH|DUBAI|DXB|SHARJAH|AJMAN|AL AIN|FUJAIRAH|RAS AL KHAIMAH|UMM AL QUWAIN|UAE)\b/g;

const BRANDS: Record<string, string> = {
  'AMAZON.AE': 'Amazon.ae',
  'AMAZON PRIME SUBSCRIPT': 'Amazon Prime',
  'TALABAT.COM': 'Talabat',
  'ALIEXPRESS.COM': 'AliExpress',
  'WWW.INSTASHOP.COM': 'Instashop',
  'BOOKING.COM': 'Booking.com',
  'IHERB.COM': 'iHerb',
  'KEETA': 'Keeta',
  'CAREEM': 'Careem',
  'NOWNOW': 'NowNow',
  'LULU': 'LuLu',
};

function stripTrailingSuffixes(value: string): string {
  let out = value.trim();
  for (let i = 0; i < 4; i += 1) {
    const next = out.replace(LEGAL_SUFFIX, '').trim();
    if (next === out || !next) break;
    out = next;
  }
  return out;
}

function titleCaseWord(word: string): string {
  const upper = word.toUpperCase();
  if (ACRONYMS.has(upper)) return upper;
  if (SMALL_WORDS.has(upper)) return upper.toLowerCase();
  if (/^\d+[A-Z]?$/i.test(word)) return word.toUpperCase();
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

/** Cuts a raw source cell down to the merchant part (no city, no legal suffix). */
function merchantCore(raw: string): string {
  const clean = raw
    .replace(/\s+was declined[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  const beforeComma = (clean.split(',')[0] || clean).trim();
  let core = beforeComma
    .replace(/^(POS|TAP|MYF)\*/i, '')
    .replace(/^\*+/, '')
    .trim();
  core = core.replace(/\s+(ARE|AED|USD|EUR|GBP|SAR|NLD|LUX|IRL|GBR|USA)$/i, '').trim();
  core = core.replace(/\s+(ABU DHABI|ABUDHABI|AUH|DUBAI|DXB|SHARJAH|AJMAN|AL AIN|FUJAIRAH|RAS AL KHAIMAH|UMM AL QUWAIN)$/i, '').trim();
  return stripTrailingSuffixes(core);
}

/** "HASBANI RESTURANT LLC ABU DHABI ARE" → "Hasbani Resturant" */
export function merchantName(raw: string): string {
  const core = merchantCore(raw);
  if (!core) return 'Unlabelled';
  if (/^CAREEM\s+PAY\b/i.test(core)) return 'Careem Pay';
  const brand = BRANDS[core.toUpperCase()];
  if (brand) return brand;
  return core
    .split(' ')
    .map((word) => word.split('-').map(titleCaseWord).join('-'))
    .join(' ')
    .replace(/^Lulu\b/, 'LuLu');
}

/**
 * The grouping key. Uppercase, city/currency tokens and legal suffixes removed,
 * punctuation flattened — so the sheet's "HASBANI RESTURANT LL, ABU DHABI" and
 * the statement's "HASBANI RESTURANT LLC ABU DHABI ARE" are one merchant.
 */
export function merchantKey(raw: string): string {
  const core = merchantCore(raw);
  if (!core) return 'UNLABELLED';
  if (/^CAREEM\s+PAY\b/i.test(core)) return 'CAREEM PAY';
  return core
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(CITY_OR_CURRENCY, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'UNLABELLED';
}

/**
 * Two sheet rows are the same payment when every identifying detail matches,
 * including the time to the minute. A row that carries no time is never
 * treated as a repeat — two coffees on the same day at the same price are a
 * repeat a person has to judge, not one the parser may collapse.
 */
function paymentSignature(txn: Pick<Txn, 'day' | 'time' | 'amount' | 'key' | 'declined'>): string {
  return `${txn.day}|${txn.time}|${txn.amount.toFixed(2)}|${txn.key}|${txn.declined ? 'declined' : 'ok'}`;
}

function parseAmount(cell: string): number | null {
  const cleaned = cell.replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * The tab may or may not carry a heading row. Only a first row whose first cell
 * is the word "Date" is a heading; a headerless tab keeps every row in the
 * count, and a malformed first data row is still a row (and is counted as
 * skipped), never subtracted as if it were a heading.
 */
function dataRowCount(rows: string[][], hasHeading: boolean): number {
  return Math.max(0, rows.length - (hasHeading ? 1 : 0));
}

function startsWithDateHeading(row: string[] | undefined): boolean {
  return /^date\b/i.test((row?.[0] ?? '').trim());
}

/**
 * Reads the ledger tab. Column order is Date · Source · Amount; the remaining
 * columns are labels and a running total, not data. The heading row and any row
 * that is not a dated amount is skipped and counted — never silently dropped.
 */
export function parseLedger(csv: string): ParsedLedger {
  const rows = parseCsv(csv).filter((cells) => cells.some((cell) => cell.trim() !== ''));

  const transactions: Txn[] = [];
  const repeated: RepeatedRow[] = [];
  const seen = new Set<string>();
  const hasHeading = startsWithDateHeading(rows[0]);
  let skipped = 0;
  let declined = 0;
  let unlabelled = 0;

  rows.forEach((cells, index) => {
    const dateCell = (cells[0] ?? '').trim();
    const match = DATE_RE.exec(dateCell);
    if (!match) {
      // The heading is not a row. A malformed first row in a headerless tab is
      // a row, and it is counted as skipped rather than silently dropped.
      if (!(hasHeading && index === 0)) skipped += 1;
      return;
    }

    const amount = parseAmount(cells[2] ?? '');
    if (amount === null) {
      skipped += 1;
      return;
    }

    const month = Number(match[1]);
    const dayOfMonth = Number(match[2]);
    const year = Number(match[3]);
    const hour = match[4] ? Number(match[4]) : 0;
    const minute = match[5] ? Number(match[5]) : 0;
    const raw = (cells[1] ?? '').trim();
    const isDeclined = /was declined/i.test(raw);
    if (isConfirmNotice(raw) && !isDeclined) {
      skipped += 1;
      return;
    }

    if (!raw) unlabelled += 1;
    if (isDeclined) declined += 1;

    const day = `${year}-${pad(month)}-${pad(dayOfMonth)}`;
    const txn: Txn = {
      id: `sheet-${index}`,
      ts: new Date(year, month - 1, dayOfMonth).getTime(),
      day,
      time: match[4] ? `${pad(hour)}:${pad(minute)}` : null,
      raw,
      merchant: merchantName(raw),
      key: merchantKey(raw),
      amount,
      declined: isDeclined,
      kind: PAYMENT_TEXT_RE.test(raw) ? 'payment' : isTransferText(raw) ? 'transfer' : 'purchase',
      origin: 'sheet',
    };
    // The tab can carry the same line twice; it is one payment, and the count is
    // reported rather than hidden.
    if (txn.time) {
      const signature = paymentSignature(txn);
      if (seen.has(signature)) {
        repeated.push({ tab: 'the ledger tab', txn });
        return;
      }
      seen.add(signature);
    }
    transactions.push(txn);
  });

  transactions.sort((a, b) =>
    a.day === b.day ? (a.time ?? '').localeCompare(b.time ?? '') : a.day.localeCompare(b.day),
  );

    return {
    transactions,
    repeated,
    stats: {
      rows: dataRowCount(rows, hasHeading),
      parsed: transactions.length,
      skipped,
      declined,
      unlabelled,
      repeats: repeated.length,
    },
  };
}



/**
 * A date as the alerts tab holds it: "07/12/2026, 1:27 pm" (the SMS text),
 * "12/7/2026 13:27:00" (the script's fallback) or an ISO day. The time is kept
 * when there is one.
 */
const SPENDS_DATE_RE = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?)?$/i;

function parseAlertDay(dateCell: string): { day: string; time: string | null } | null {
  const match = SPENDS_DATE_RE.exec(dateCell.trim());
  if (!match) return null;
  let year: number;
  let month: number;
  let dayOfMonth: number;
  if (match[1].length === 4) {
    year = Number(match[1]);
    month = Number(match[2]);
    dayOfMonth = Number(match[3]);
  } else {
    const first = Number(match[1]);
    const second = Number(match[2]);
    year = Number(match[3]) + (match[3].length === 2 ? 2000 : 0);
    // 13/11 can only be day-first and 11/13 only month-first; with both parts
    // 12 or under the sheet is the UAE one and its alerts read day-first
    // ("Received At: 07/12/2026, 1:27 pm" is 7 December). An ambiguous cell is
    // still read, never dropped.
    const dayFirst = first > 12 || (second <= 12 && !/^\d{1,4}-/.test(dateCell));
    dayOfMonth = dayFirst ? first : second;
    month = dayFirst ? second : first;
  }
  if (!month || month > 12 || !dayOfMonth || dayOfMonth > 31 || !year) return null;

  let hour = match[4] ? Number(match[4]) : 0;
  const minute = match[5] ? Number(match[5]) : 0;
  const meridiem = (match[7] ?? '').toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;

  return {
    day: `${year}-${pad(month)}-${pad(dayOfMonth)}`,
    time: match[4] ? `${pad(hour)}:${pad(minute)}` : null,
  };
}

/**
 * Reads the alerts tab: Date | Source / Message | Amount | Status / Notes.
 *
 * The tab is written by a Gmail Apps Script that already labels every alert, so
 * the status decides what the row is: a rejected/declined alert is kept and
 * marked declined (never counted as spending), an OTP or a non-payment notice is
 * counted and skipped, and a row with a real amount is a purchase. A row that
 * carries no amount at all is skipped and counted — never invented into a spend.
 */
export function parseSpendsTab(csv: string): ParsedLedger {
  const rows = parseCsv(csv).filter((cells) => cells.some((cell) => cell.trim() !== ''));

  const transactions: Txn[] = [];
  const repeated: RepeatedRow[] = [];
  const seen = new Set<string>();
  const hasHeading = startsWithDateHeading(rows[0]);
  let skipped = 0;
  let declined = 0;
  let unlabelled = 0;

  rows.forEach((cells, index) => {
    const dateCell = (cells[0] ?? '').trim();
    const parsedDate = parseAlertDay(dateCell);
    if (!parsedDate) {
      if (!(hasHeading && index === 0)) skipped += 1;
      return;
    }

    const status = (cells[3] ?? '').trim();
    const amount = parseAmount(cells[2] ?? '') ?? 0;
    const isDeclined = /reject|declin|fail|insufficient|exceed/i.test(status);
    const isNotAPayment = /otp|verification|one time password|non-payment/i.test(status) || isConfirmNotice(cells[1] ?? '');

    // An OTP or a notice moved no money: counted, not a row.
    if (isNotAPayment) {
      skipped += 1;
      return;
    }
    // A declined attempt is kept (shown in Review, never in the totals) even
    // when the alert printed no amount; anything else with no amount is not a
    // transaction at all.
    if (!amount && !isDeclined) {
      skipped += 1;
      return;
    }

    const raw = (cells[1] ?? '').trim();
    if (!raw) unlabelled += 1;
    if (isDeclined) declined += 1;

    const txn: Txn = {
      id: `spends-${index}`,
      ts: new Date(parsedDate.day).getTime(),
      day: parsedDate.day,
      time: parsedDate.time,
      raw,
      merchant: merchantName(raw),
      key: merchantKey(raw),
      amount,
      declined: isDeclined,
      kind: PAYMENT_TEXT_RE.test(raw) ? 'payment' : isTransferText(raw) ? 'transfer' : 'purchase',
      origin: 'sheet',
    };
    // The Apps Script can append the same alert twice (a restart re-reads the
    // same page of mail). Same day, same minute, same amount and merchant is one
    // card event, not two; a row with no time is never collapsed.
    if (txn.time) {
      const signature = paymentSignature(txn);
      if (seen.has(signature)) {
        repeated.push({ tab: SPENDS_TAB, txn });
        return;
      }
      seen.add(signature);
    }
    transactions.push(txn);
  });

  transactions.sort((a, b) =>
    a.day === b.day ? (a.time ?? '').localeCompare(b.time ?? '') : a.day.localeCompare(b.day),
  );

  return {
    transactions,
    repeated,
    stats: {
      rows: dataRowCount(rows, hasHeading),
      parsed: transactions.length,
      skipped,
      declined,
      unlabelled,
      repeats: repeated.length,
    },
  };
}

/**
 * The category a merchant resolves to: your override, then your own keyword
 * rules, then the built-in list.
 */
export function categoryOf(
  txn: Pick<Txn, 'key'>,
  overrides: Record<string, string>,
  customRules: Array<{ pattern: string; category: CategoryId }> = [],
): CategoryId {
  const override = overrides[txn.key];
  if (override && override in CATEGORY_BY_ID) return override as CategoryId;
  return categoryForWithCustom(txn.key, customRules) ?? (txn.key === 'UNLABELLED' ? 'cash' : 'uncategorized');
}

/** Category for a raw key, used by the statement importer and the rules UI. */
export function ruleCategory(key: string): CategoryId | null {
  return categoryFor(key);
}

/** Build a YYYY-MM-DD string from a local Date. */
export function isoDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
