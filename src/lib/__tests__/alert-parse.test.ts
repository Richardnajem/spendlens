import { describe, expect, it } from 'vitest';
import { parseSpendsTab } from '../parse';

/** The header + rows the Gmail Apps Script appends to the New_Spends tab. */
const CSV = [
  'Date,Source / Message,Amount,Status / Notes',
  '"07/12/2026, 1:27 pm","CARREFOUR, ABU DHABI ARE. Avl balance AED 5,000.00",182.75,Approved Payment',
  '"07/12/2026, 2:05 pm","AMAZON.AE was declined. Insufficient funds",0,Rejected / Declined',
  '"07/12/2026, 2:06 pm","Your OTP is 123456",0,OTP / Verification',
  '"07/12/2026, 3:10 pm","Big sale this weekend at MALL OF EMIRATES",0,Other / Non-Payment',
  '"11/13/2026, 09:41:00","TALABAT.COM",58.5,Approved Payment',
  '"not a date","garbage row",10,Approved Payment',
].join('\n');

describe('the alerts tab (New_Spends)', () => {
  it('reads the script\'s date shapes as days', () => {
    const { transactions } = parseSpendsTab(CSV);
    // Sorted by day, so the November row comes first.
    const carrefour = transactions.find((txn) => txn.amount === 182.75)!;
    expect(carrefour.day).toBe('2026-12-07');
    expect(carrefour.time).toBe('13:27');
    // 11/13 can only be month-first.
    expect(transactions[0].day).toBe('2026-11-13');
  });

  it('counts a real amount, keeps a declined attempt, skips OTPs and ads', () => {
    const parsed = parseSpendsTab(CSV);
    // Sorted by day: the November row first, then the two December ones.
    expect(parsed.transactions.map((txn) => txn.amount)).toEqual([58.5, 182.75, 0]);
    const carrefour = parsed.transactions.find((txn) => txn.amount === 182.75)!;
    expect(carrefour.declined).toBe(false);
    expect(carrefour.merchant).toBe('Carrefour');
    expect(carrefour.origin).toBe('sheet');
    expect(parsed.transactions.find((txn) => txn.amount === 0)?.declined).toBe(true);
    // OTP, ad, unreadable date — and only those — are counted and skipped.
    expect(parsed.stats.skipped).toBe(3);
    expect(parsed.stats.declined).toBe(1);
  });

  it('has nothing to say about an empty tab', () => {
    expect(parseSpendsTab('').transactions).toEqual([]);
  });
});
