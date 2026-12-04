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

/** What the row actually is. Only purchases and fees are spending. */
export type TxnKind = 'purchase' | 'refund' | 'payment' | 'fee';
/** Where the row came from: a parsed statement, the sheet, or a capture. */
export type TxnOrigin = 'statement' | 'sheet' | 'capture';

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
}

export interface ParseStats {
  rows: number;
  parsed: number;
  skipped: number;
  declined: number;
  unlabelled: number;
}

export interface ParsedLedger {
  transactions: Txn[];
  stats: ParseStats;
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
