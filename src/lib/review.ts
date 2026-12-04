import type { Txn } from './types';

export interface DuplicatePair {
  id: string;
  a: Txn;
  b: Txn;
  reason: 'identical' | 'near' | 'reversal';
  days: number;
}

function dayGap(a: string, b: string): number {
  return Math.round(Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86_400_000);
}

/**
 * Finds rows that look like the same money twice, or a purchase and its
 * refund. It never removes anything: a repeat is real until a person says
 * otherwise, so the list is evidence to review, not an automatic correction.
 */
export function findDuplicates(txns: Txn[]): DuplicatePair[] {
  const live = txns.filter((txn) => !txn.declined);
  const pairs: DuplicatePair[] = [];
  const seen = new Set<string>();

  const push = (a: Txn, b: Txn, reason: DuplicatePair['reason']) => {
    const id = [a.id, b.id].sort().join('|') + reason;
    if (seen.has(id)) return;
    seen.add(id);
    pairs.push({ id, a, b, reason, days: dayGap(a.day, b.day) });
  };

  // Identical rows (same day, merchant, amount) — statement repeats land here.
  const identical = new Map<string, Txn[]>();
  for (const txn of live) {
    if (txn.kind !== 'purchase' && txn.kind !== 'fee') continue;
    const key = `${txn.day}|${txn.key}|${txn.amount.toFixed(2)}`;
    const rows = identical.get(key) ?? [];
    rows.push(txn);
    identical.set(key, rows);
  }
  for (const rows of identical.values()) {
    for (let i = 1; i < rows.length; i += 1) push(rows[0], rows[i], 'identical');
  }

  // Same merchant and amount a day or two apart — a capture plus a statement row
  // that did not line up, or a genuine repeat.
  const byAmount = new Map<string, Txn[]>();
  for (const txn of live) {
    if (txn.kind !== 'purchase' && txn.kind !== 'fee') continue;
    const key = `${txn.key}|${txn.amount.toFixed(2)}`;
    const rows = byAmount.get(key) ?? [];
    rows.push(txn);
    byAmount.set(key, rows);
  }
  for (const rows of byAmount.values()) {
    for (let i = 0; i < rows.length; i += 1) {
      for (let j = i + 1; j < rows.length; j += 1) {
        const gap = dayGap(rows[i].day, rows[j].day);
        if (gap >= 1 && gap <= 2) push(rows[i], rows[j], 'near');
      }
    }
  }

  // A refund that matches a purchase — worth seeing, not an error.
  const purchases = live.filter((txn) => txn.kind === 'purchase' || txn.kind === 'fee');
  for (const refund of live.filter((txn) => txn.kind === 'refund')) {
    const match = purchases.find(
      (txn) => txn.key === refund.key && Math.abs(txn.amount - refund.amount) < 0.02 && dayGap(txn.day, refund.day) <= 45,
    );
    if (match) push(match, refund, 'reversal');
  }

  return pairs
    .sort((a, b) => (a.a.day === b.a.day ? b.a.amount - a.a.amount : b.a.day.localeCompare(a.a.day)))
    .slice(0, 60);
}

/** Rows the statement itself repeated (kept, never dropped by the importer). */
export function statementRepeats(txns: Txn[]): Txn[] {
  return txns.filter((txn) => (txn.repeat ?? 1) > 1 && txn.origin === 'statement');
}
