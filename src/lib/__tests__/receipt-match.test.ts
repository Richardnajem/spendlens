import { describe, expect, it } from 'vitest';
import { groupReceipts, markReceiptsPushed, matchReceipt, unsentReceipts } from '../receipt-match';
import type { StoredReceiptEntry } from '../storage';
import type { Txn } from '../types';

const entry = (over: Partial<StoredReceiptEntry>): StoredReceiptEntry => ({
  id: 'a',
  item: 'BREAD',
  price: 10,
  qty: 1,
  store: 'THREE STAR MARKET',
  day: '2026-02-04',
  addedAt: 0,
  ...over,
});

const txn = (over: Partial<Txn>): Txn =>
  ({
    id: 't1',
    ts: 0,
    day: '2026-02-04',
    time: null,
    raw: '',
    merchant: 'THREE STAR MARKET',
    key: 'THREE STAR MARKET',
    amount: 31.25,
    declined: false,
    kind: 'purchase',
    origin: 'statement',
    ...over,
  }) as Txn;

describe('groupReceipts', () => {
  it('puts the lines of one scan back together', () => {
    const groups = groupReceipts([
      entry({ id: '1', item: 'BREAD', price: 14 }),
      entry({ id: '2', item: 'MILK', price: 7.25 }),
      entry({ id: '3', store: 'SPINNEYS', day: '2026-02-01', item: 'EGGS', price: 9 }),
    ]);
    expect(groups).toHaveLength(2);
    const threeStar = groups.find((group) => group.store === 'THREE STAR MARKET')!;
    expect(threeStar.total).toBeCloseTo(21.25, 5);
    expect(threeStar.lines).toHaveLength(2);
  });

  it('keeps two scans at one shop on one day as two receipts', () => {
    const groups = groupReceipts([
      entry({ id: '1', scanId: 'scan-a', price: 10 }),
      entry({ id: '2', scanId: 'scan-a', price: 12 }),
      entry({ id: '3', scanId: 'scan-b', price: 31.25 }),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.total).sort((a, b) => a - b)).toEqual([22, 31.25]);
  });
});

describe('sending to the sheet', () => {
  it('sends only the lines that have never gone, then marks them', () => {
    const entries = [entry({ id: '1' }), entry({ id: '2', pushedAt: 1000 }), entry({ id: '3' })];
    const pending = unsentReceipts(entries);
    expect(pending.map((row) => row.id)).toEqual(['1', '3']);
    const marked = markReceiptsPushed(entries, pending.map((row) => row.id), 2000);
    expect(unsentReceipts(marked)).toHaveLength(0);
    // A line sent earlier keeps its original timestamp.
    expect(marked.find((row) => row.id === '2')?.pushedAt).toBe(1000);
  });
});

describe('matchReceipt', () => {
  const group = groupReceipts([entry({ price: 31.25 })])[0];

  it('matches a purchase of the same total within three days', () => {
    const match = matchReceipt(group, [txn({ day: '2026-02-05' })]);
    expect(match?.exact).toBe(true);
    expect(match?.txn.amount).toBe(31.25);
  });

  it('does not match a payment, a declined attempt or a different amount', () => {
    expect(matchReceipt(group, [txn({ kind: 'payment' })])).toBeNull();
    expect(matchReceipt(group, [txn({ declined: true })])).toBeNull();
    expect(matchReceipt(group, [txn({ amount: 45 })])).toBeNull();
  });

  it('does not match a row far from the receipt date', () => {
    expect(matchReceipt(group, [txn({ day: '2026-02-20' })])).toBeNull();
  });

  it('marks a small difference as close rather than exact', () => {
    const match = matchReceipt(group, [txn({ amount: 31.5 })]);
    expect(match?.exact).toBe(false);
  });

  it('needs a date and a total before it can match anything', () => {
    const undated = groupReceipts([entry({ day: null })])[0];
    expect(matchReceipt(undated, [txn({})])).toBeNull();
  });
});
