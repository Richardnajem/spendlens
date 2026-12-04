import type { CategoryId, Txn } from './types';
import type { CustomRule } from './storage';
import { categoryOf } from './parse';

/**
 * A wallet item is a merchant in your own ledger with a default price taken from
 * what you have actually paid it. The default is the median of the recorded
 * amounts — not an average, which one large bill would drag — and the range and
 * the number of observations are kept so the screen can say how solid it is.
 */
export interface WalletItem {
  key: string;
  name: string;
  category: CategoryId;
  /** Median of the recorded amounts: the default price. */
  price: number;
  min: number;
  max: number;
  count: number;
  lastDay: string;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function walletItems(
  txns: Txn[],
  overrides: Record<string, string>,
  rules: CustomRule[] = [],
): WalletItem[] {
  const groups = new Map<string, { name: string; category: CategoryId; amounts: number[]; lastDay: string }>();

  for (const txn of txns) {
    if (txn.declined || (txn.kind !== 'purchase' && txn.kind !== 'fee')) continue;
    const row = groups.get(txn.key) ?? {
      name: txn.merchant,
      category: categoryOf(txn, overrides, rules),
      amounts: [],
      lastDay: txn.day,
    };
    row.amounts.push(txn.amount);
    if (txn.day > row.lastDay) row.lastDay = txn.day;
    groups.set(txn.key, row);
  }

  return [...groups.entries()]
    .map(([key, row]) => ({
      key,
      name: row.name,
      category: row.category,
      price: median(row.amounts),
      min: Math.min(...row.amounts),
      max: Math.max(...row.amounts),
      count: row.amounts.length,
      lastDay: row.lastDay,
    }))
    .sort((a, b) => b.count - a.count || b.price - a.price);
}

/** One line in the basket. `price: null` means "use the observed default". */
export interface WalletLine {
  key: string;
  name: string;
  qty: number;
  price: number | null;
}

export function lineTotal(line: WalletLine, items: Map<string, WalletItem>): number {
  const unit = line.price ?? items.get(line.key)?.price ?? 0;
  return unit * line.qty;
}

export function basketTotal(lines: WalletLine[], items: Map<string, WalletItem>): number {
  return lines.reduce((sum, line) => sum + lineTotal(line, items), 0);
}

/** How sure the default price is, in words — never a claim of precision. */
export function priceConfidence(item: WalletItem): string {
  if (item.count === 1) return 'one payment only';
  if (item.min === item.max) return `${item.count} identical payments`;
  return `${item.count} payments · ${item.min.toFixed(2)}–${item.max.toFixed(2)}`;
}
