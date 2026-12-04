import type { CategoryId, ParsedLedger, Txn } from './types';
import { categoryFor, categoryForWithCustom, CATEGORY_BY_ID } from './catalog';
import { parseCsv } from './csv';

const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;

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
  return core
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(CITY_OR_CURRENCY, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'UNLABELLED';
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
 * Reads the ledger tab. Column order is Date · Source · Amount; the remaining
 * columns are labels and a running total, not data. The heading row and any row
 * that is not a dated amount is skipped and counted — never silently dropped.
 */
export function parseLedger(csv: string): ParsedLedger {
  const rows = parseCsv(csv).filter((cells) => cells.some((cell) => cell.trim() !== ''));

  const transactions: Txn[] = [];
  let skipped = 0;
  let declined = 0;
  let unlabelled = 0;

  rows.forEach((cells, index) => {
    const dateCell = (cells[0] ?? '').trim();
    const match = DATE_RE.exec(dateCell);
    if (!match) {
      if (index > 0) skipped += 1;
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

    if (!raw) unlabelled += 1;
    if (isDeclined) declined += 1;

    const day = `${year}-${pad(month)}-${pad(dayOfMonth)}`;

    transactions.push({
      id: `sheet-${index}`,
      ts: new Date(year, month - 1, dayOfMonth).getTime(),
      day,
      time: match[4] ? `${pad(hour)}:${pad(minute)}` : null,
      raw,
      merchant: merchantName(raw),
      key: merchantKey(raw),
      amount,
      declined: isDeclined,
      kind: 'purchase',
      origin: 'sheet',
    });
  });

  transactions.sort((a, b) =>
    a.day === b.day ? (a.time ?? '').localeCompare(b.time ?? '') : a.day.localeCompare(b.day),
  );

  return {
    transactions,
    stats: {
      rows: Math.max(0, rows.length - 1),
      parsed: transactions.length,
      skipped,
      declined,
      unlabelled,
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
