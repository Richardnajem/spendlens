export type CategoryId =
  | 'dining'
  | 'delivery'
  | 'groceries'
  | 'shopping'
  | 'online'
  | 'travel'
  | 'government'
  | 'health'
  | 'personal-care'
  | 'leisure'
  | 'transport'
  | 'bills'
  | 'fees'
  | 'cash'
  | 'uncategorized';

export interface Category {
  id: CategoryId;
  label: string;
  short: string;
  color: string;
  blurb: string;
}

/** What the row actually is. Only purchases and fees are spending. A transfer moves money to a person or a wallet; it is recorded but is not spending. */
export type TxnKind = 'purchase' | 'refund' | 'payment' | 'fee' | 'transfer';
/** Where the row came from: a parsed statement, the sheet, a capture, or a scanned receipt. */
export type TxnOrigin = 'statement' | 'sheet' | 'capture' | 'receipt';

export interface Txn {
  id: string;
  /** Local midnight of the transaction day, in ms — the grouping key. */
  ts: number;
  /** YYYY-MM-DD. */
  day: string;
  time: string | null;
  /** The description exactly as the source recorded it. */
  raw: string;
  merchant: string;
  /** Normalised key: grouping, rules, aliases and overrides all use it. */
  key: string;
  amount: number;
  /** The bank refused this attempt; it is not money spent. */
  declined: boolean;
  kind: TxnKind;
  origin: TxnOrigin;
  /** Statement file this row came from. */
  statement?: string;
  /** Posting date, when the source has one. */
  posting?: string;
  /** 2 = the identical row appears twice (shown in review, never dropped). */
  repeat?: number;
  /** A sheet row inside a statement period that the statement does not show. */
  unmatched?: boolean;
  /** Typed in by hand (debit card / bank transfer), not read from an alert. */
  manual?: boolean;
}

export interface ParseStats {
  rows: number;
  parsed: number;
  skipped: number;
  declined: number;
  unlabelled: number;
  /** Rows that repeated an earlier one exactly (same day, minute and amount) and were counted once. */
  repeats: number;
}

/** A sheet row that repeated an earlier one exactly, kept so Review can show it. */
export interface RepeatedRow {
  /** The tab it came from, as the sheet names it. */
  tab: string;
  txn: Txn;
}

export interface ParsedLedger {
  transactions: Txn[];
  stats: ParseStats;
  repeated: RepeatedRow[];
}

export interface SheetConfig {
  sheetId: string;
  gid: string;
}

export interface Settings extends SheetConfig {
  /** 0 = manual sync only. */
  autoSyncSeconds: number;
  currency: string;
  /** Monthly budget per category, in the display currency. */
  budgets: Partial<Record<CategoryId, number>>;
  /** Private Apps Script endpoint; when set it replaces the public CSV read. */
  proxyUrl: string;
  proxyToken: string;
  /** Optional read-only GitHub token, used only by the update check. */
  updateToken: string;
  /** Check GitHub for a newer release on launch/resume without being asked. */
  autoUpdate: boolean;
  /** Overview cards the user pinned with a long press, in pin order. */
  pinnedWidgets: string[];
  /** Breakdown cards pinned the same way (ids are prefixed `bd-`). */
  pinnedBreakdown: string[];
  /** Overview widget ids the user switched off. */
  hiddenWidgets: string[];
  /** Breakdown widget ids the user switched off. */
  hiddenBreakdown: string[];
  /** Optional monthly income the user types in; never derived from the data. 0 = not set. */
  monthlyIncome: number;
}

/** A row parsed from pasted bank alert text, before it is added. */
export interface CapturedTxn {
  id: string;
  createdAt: number;
  text: string;
  day: string;
  time: string | null;
  merchant: string;
  amount: number;
  kind: TxnKind;
  declined: boolean;
  /** Typed in by hand (debit card / bank transfer), not read from an alert. */
  manual?: boolean;
}

/**
 * A receipt the user said was paid in cash. It is one row for the whole
 * receipt (not one per line) and it is local to this device: no statement can
 * ever show it, because cash never reaches the card.
 */
export interface CashSpend {
  id: string;
  /** The scan the receipt lines were added under, when there was one. */
  scanId?: string;
  store: string;
  /** YYYY-MM-DD. `dayGuessed` says the receipt printed no date and this is the day it was added. */
  day: string;
  dayGuessed?: boolean;
  amount: number;
  createdAt: number;
}

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  at: number;
  level: LogLevel;
  message: string;
  detail?: string;
}

export interface StatementMeta {
  file: string;
  period: { start: string; end: string } | null;
  cardLast4: string | null;
  cardType: string | null;
  summary: {
    previousDue: number;
    purchases: number;
    charges: number;
    credits: number;
    totalDue: number;
    balance: number;
  } | null;
  totals: { debits: number; credits: number };
  count: number;
  warnings: string[];
}

export interface StatementTxn {
  date: string;
  posting: string;
  description: string;
  amount: number;
  direction: 'debit' | 'credit';
  raw: string;
  file: string;
  cardLast4: string | null;
  repeat: number;
}
