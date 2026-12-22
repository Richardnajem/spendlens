import statementsFile from '../data/statements.json';
import type { CapturedTxn, CashSpend, StatementMeta, StatementTxn, Txn } from './types';
import { isoDay, isTransferText, merchantKey, merchantName } from './parse';

interface StatementsFile {
  generatedAt: string;
  statements: StatementMeta[];
  repeats: number;
  transactions: StatementTxn[];
}

const data = statementsFile as unknown as StatementsFile;

/** A card bill payment is not income and not spending. */
const PAYMENT_RE = /PAYMENT RECEIVED|TRANSFER PAYMENT|PAYMENT THANK|THANK YOU|DIRECT DEBIT|AUTOPAY|IB PAYMENT/i;
/** The bank's own charges — narrow, so a merchant called "Insurance" stays a purchase. */
const FEE_RE = /\bVAT ON (INSURANCE|FEE|CHARGE)|ANNUAL FEE|CARD FEE|LATE FEE|INTEREST CHARGE|CASH ADVANCE FEE|FOREIGN TRANSACTION FEE|MEMBERSHIP FEE\b/i;

export function classifyStatementRow(txn: StatementTxn): 'purchase' | 'fee' | 'refund' | 'payment' | 'transfer' {
  if (txn.direction === 'credit') {
    return PAYMENT_RE.test(txn.description) ? 'payment' : 'refund';
  }
  if (isTransferText(txn.description)) return 'transfer';
  return FEE_RE.test(txn.description) ? 'fee' : 'purchase';
}

function fromStatement(txn: StatementTxn, index: number): Txn {
  const [y, m, d] = txn.date.split('-').map(Number);
  return {
    id: `stmt-${index}`,
    ts: new Date(y, m - 1, d).getTime(),
    day: txn.date,
    time: null,
    raw: txn.description,
    merchant: merchantName(txn.description),
    key: merchantKey(txn.description),
    amount: txn.amount,
    declined: false,
    kind: classifyStatementRow(txn),
    origin: 'statement',
    statement: txn.file,
    posting: txn.posting,
    repeat: txn.repeat,
  };
}

export function fromCapture(capture: CapturedTxn): Txn {
  const [y, m, d] = capture.day.split('-').map(Number);
  return {
    id: `cap-${capture.id}`,
    ts: new Date(y, m - 1, d).getTime(),
    day: capture.day,
    time: capture.time,
    raw: capture.text || capture.merchant,
    merchant: capture.merchant,
    key: merchantKey(capture.merchant),
    amount: capture.amount,
    declined: capture.declined,
    kind: capture.kind,
    origin: 'capture',
    ...(capture.manual ? { manual: true } : {}),
  };
}

/**
 * A receipt the user said was paid in cash becomes one purchase row. It is
 * never matched against a statement, because cash does not go through the card;
 * every such row is labelled "receipt" wherever it is shown.
 */
export function fromCashSpend(spend: CashSpend): Txn {
  const [y, m, d] = spend.day.split('-').map(Number);
  const store = spend.store.trim();
  return {
    id: `cash-${spend.id}`,
    ts: new Date(y, m - 1, d).getTime(),
    day: spend.day,
    time: null,
    raw: `CASH${store ? ` · ${store}` : ''}${spend.dayGuessed ? ' · date not printed, dated when added' : ''}`,
    merchant: store || 'Cash purchase',
    key: merchantKey(store || 'CASH PURCHASE'),
    amount: spend.amount,
    declined: false,
    kind: 'purchase',
    origin: 'receipt',
  };
}

export interface Coverage {
  start: string;
  end: string;
  file: string;
}

export interface Reconciliation {
  /** Sheet rows that the statement shows too (same day and amount). */
  matched: number;
  /** Sheet rows inside a statement period that the statement does not show. */
  sheetOnly: Txn[];
  /** Sheet rows outside every statement period, so counted on their own. */
  outsideCoverage: number;
  statementCount: number;
}

export interface MergedLedger {
  transactions: Txn[];
  statements: StatementMeta[];
  coverage: Coverage[];
  reconciliation: Reconciliation;
  generatedAt: string;
  repeats: number;
}

function dayInCoverage(day: string, coverage: Coverage[]): boolean {
  return coverage.some((c) => day >= c.start && day <= c.end);
}

/**
 * Statements are the bank's own record and each one has been verified against
 * its printed totals, so **a statement wins for the dates it covers**. Sheet
 * rows inside that coverage are used for reconciliation only (shown in Review
 * when a row is not on the statement) so nothing is counted twice. Sheet rows
 * outside all coverage are kept and counted.
 *
 * Captures are new rows the user added from an alert; they are matched against
 * the statements the same way and only dropped when a statement already has them.
 */
export function mergeLedger(aliases: Record<string, string> = {}): MergedLedger {
  const statementTxns: Txn[] = data.transactions.map((txn, index) => {
    const mapped = fromStatement(txn, index);
    const alias = aliases[mapped.key];
    return alias ? { ...mapped, key: alias } : mapped;
  });

  const coverage: Coverage[] = data.statements
    .filter((s) => s.period)
    .map((s) => ({ start: s.period!.start, end: s.period!.end, file: s.file }));

  return {
    transactions: statementTxns,
    statements: data.statements,
    coverage,
    reconciliation: {
      matched: 0,
      sheetOnly: [],
      outsideCoverage: 0,
      statementCount: statementTxns.length,
    },
    generatedAt: data.generatedAt,
    repeats: data.repeats,
  };
}

/**
 * Adds the ledger tab (and any captures) to the statement base. Called on every
 * parse so a sheet refresh is reflected without re-reading the statements.
 */
export function combine(
  base: MergedLedger,
  sheetTxns: Txn[],
  captures: CapturedTxn[],
  aliases: Record<string, string> = {},
  cashSpends: CashSpend[] = [],
): MergedLedger {
  const applyAlias = (txn: Txn): Txn => {
    const alias = aliases[txn.key];
    return alias ? { ...txn, key: alias } : txn;
  };

  const purchases = base.transactions.filter((t) => t.kind === 'purchase' || t.kind === 'fee');
  const byDay = new Map<string, Txn[]>();
  for (const txn of purchases) {
    const rows = byDay.get(txn.day) ?? [];
    rows.push(txn);
    byDay.set(txn.day, rows);
  }
  const matchesStatement = (txn: Txn) =>
    (byDay.get(txn.day) ?? []).some((row) => Math.abs(row.amount - txn.amount) < 0.005);

  let matched = 0;
  let outsideCoverage = 0;
  const sheetOnly: Txn[] = [];
  const extra: Txn[] = [];

  for (const raw of sheetTxns) {
    const txn = applyAlias(raw);
    if (txn.declined) {
      extra.push(txn); // kept for the review panel, never counted as spend
      continue;
    }
    if (!dayInCoverage(txn.day, base.coverage)) {
      outsideCoverage += 1;
      extra.push(txn);
      continue;
    }
    if (matchesStatement(txn)) {
      matched += 1;
    } else {
      sheetOnly.push(txn);
    }
  }

  for (const capture of captures) {
    const txn = applyAlias(fromCapture(capture));
    if (txn.declined) {
      extra.push(txn);
      continue;
    }
    if (dayInCoverage(txn.day, base.coverage) && matchesStatement(txn)) continue;
    extra.push(txn);
  }

  // Cash spends are added as they were confirmed. A cash purchase cannot be on
  // the card statement, so there is nothing to de-duplicate them against — and
  // a card receipt scanned by mistake is never turned into one of these.
  for (const spend of cashSpends) extra.push(applyAlias(fromCashSpend(spend)));

  const transactions = [...base.transactions, ...extra].sort((a, b) => {
    if (a.day !== b.day) return a.day.localeCompare(b.day);
    return (a.time ?? '').localeCompare(b.time ?? '');
  });

  return {
    ...base,
    transactions,
    reconciliation: {
      matched,
      sheetOnly: sheetOnly.sort((a, b) => a.day.localeCompare(b.day)),
      outsideCoverage,
      statementCount: base.transactions.length,
    },
  };
}

/** Today as YYYY-MM-DD in local time. */
export function today(): string {
  return isoDay(new Date());
}
