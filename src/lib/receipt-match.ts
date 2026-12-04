import type { StoredReceiptEntry } from './storage';
import type { Txn } from './types';

/** One scanned receipt: what the shop printed, on the day it printed it. */
export interface ReceiptGroup {
  id: string;
  store: string;
  day: string | null;
  total: number;
  lines: StoredReceiptEntry[];
}

/** Receipts are stored line by line; this puts each scan back together. */
export function groupReceipts(entries: StoredReceiptEntry[]): ReceiptGroup[] {
  const groups = new Map<string, ReceiptGroup>();
  for (const entry of entries) {
    const key = `${entry.store.trim().toUpperCase()}|${entry.day ?? 'no-day'}`;
    const group = groups.get(key) ?? {
      id: key,
      store: entry.store.trim(),
      day: entry.day,
      total: 0,
      lines: [],
    };
    group.total += entry.price * Math.max(1, entry.qty);
    group.lines.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => (b.day ?? '').localeCompare(a.day ?? ''));
}

function dayDistance(a: string, b: string): number {
  const left = Date.parse(`${a}T00:00:00`);
  const right = Date.parse(`${b}T00:00:00`);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return Number.NaN;
  return Math.abs(Math.round((left - right) / 86_400_000));
}

/**
 * The card row a scanned receipt most likely paid for: a purchase within three
 * days whose amount equals the receipt total to the cent. A near match is
 * possible (the shop may round); anything else returns null and the screen says
 * the receipt is not evidenced by a statement row, which is the truth.
 */
export function matchReceipt(group: ReceiptGroup, transactions: Txn[]): { txn: Txn; exact: boolean } | null {
  if (!group.day || group.total <= 0) return null;
  let best: { txn: Txn; exact: boolean; distance: number; difference: number } | null = null;

  for (const txn of transactions) {
    if (txn.declined || txn.kind !== 'purchase') continue;
    const distance = dayDistance(group.day, txn.day);
    if (!Number.isFinite(distance) || distance > 3) continue;
    const difference = Math.abs(txn.amount - group.total);
    if (difference > 0.5) continue;
    const candidate = { txn, exact: difference < 0.01, distance, difference };
    if (
      !best ||
      Number(candidate.exact) > Number(best.exact) ||
      (candidate.exact === best.exact && candidate.distance < best.distance)
    ) {
      best = candidate;
    }
  }

  return best ? { txn: best.txn, exact: best.exact } : null;
}
