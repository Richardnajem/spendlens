import { describe, expect, it } from 'vitest';
import { parseLedger, parseSpendsTab } from '../parse';
import { parseCapture } from '../capture';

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

  it('counts an alert the script appended twice once, and says how many', () => {
    const twice = [
      CSV,
      '"07/12/2026, 1:27 pm","CARREFOUR, ABU DHABI ARE. Avl balance AED 5,000.00",182.75,Approved Payment',
      '"11/13/2026, 09:41:00","TALABAT.COM",58.5,Approved Payment',
    ].join('\n');
    const parsed = parseSpendsTab(twice);
    expect(parsed.transactions.map((txn) => txn.amount)).toEqual([58.5, 182.75, 0]);
    expect(parsed.stats.repeats).toBe(2);
    // The dropped copies are kept for Review, named with the tab they came from.
    expect(parsed.repeated.map((row) => `${row.tab}:${row.txn.merchant}:${row.txn.time}`)).toEqual([
      'New_Spends:Carrefour:13:27',
      'New_Spends:Talabat:09:41',
    ]);
  });

  it('does not collapse two same-priced rows with no time into one', () => {
    const noTime = [
      'Date,Source / Message,Amount,Status / Notes',
      '"07/12/2026","MORNING STAR BAKERY, Abu Dhabi","1.25",Approved Payment',
      '"07/12/2026","MORNING STAR BAKERY, Abu Dhabi","1.25",Approved Payment',
    ].join('\n');
    const parsed = parseSpendsTab(noTime);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.stats.repeats).toBe(0);
  });
});

describe('transfers are recorded apart from spending', () => {
  it('marks a transfer to Careem or a person as kind transfer, not purchase', () => {
    const csv = [
      'Date,Source / Message,Amount,Status / Notes',
      '"07/12/2026, 10:00 am","You have transferred AED 100.00 to CAREEM",100,Approved Transfer',
      '"07/12/2026, 11:00 am","AED 250.00 sent to AHMED ALI",250,Approved Transfer',
      '"07/12/2026, 12:00 pm","CAREEM QUIK, ABU DHABI ARE",32.5,Approved Payment',
      '"07/12/2026, 1:00 pm","TRANSFER PAYMENT RECEIVED THANK YOU",500,Approved Payment',
    ].join('\n');
    const parsed = parseSpendsTab(csv);
    const byAmount = new Map(parsed.transactions.map((txn) => [txn.amount, txn]));
    expect(byAmount.get(100)?.kind).toBe('transfer');
    expect(byAmount.get(250)?.kind).toBe('transfer');
    expect(byAmount.get(32.5)?.kind).toBe('purchase');
    expect(byAmount.get(500)?.kind).toBe('payment');
  });
});

describe('the ledger tab', () => {
  const LEDGER = [
    'Date,Source,Amount',
    '"4/21/2026 17:30:11","HASBANI RESTURANT LL, ABU DHABI","24.21"',
    '"4/21/2026 17:30:11","HASBANI RESTURANT LL, ABU DHABI","24.21"',
    '"4/22/2026","amazon","500"',
  ].join('\n');

  it('counts a line the tab carries twice once', () => {
    const parsed = parseLedger(LEDGER);
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.stats.repeats).toBe(1);
    expect(parsed.repeated[0].tab).toBe('the ledger tab');
    expect(parsed.repeated[0].txn.time).toBe('17:30');
  });

  it('keeps two undated rows of the same amount', () => {
    const parsed = parseLedger(
      ['Date,Source,Amount', '"4/22/2026","amazon","500"', '"4/22/2026","amazon","500"'].join('\n'),
    );
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.stats.repeats).toBe(0);
  });

  it('counts every row of a tab that has no heading row', () => {
    const parsed = parseLedger(
      ['"4/22/2026","amazon","500"', '"4/23/2026","carrefour","80"'].join('\n'),
    );
    expect(parsed.transactions).toHaveLength(2);
    expect(parsed.stats.rows).toBe(2);
  });

  it('does not subtract a malformed first data row as if it were a heading', () => {
    const parsed = parseLedger(
      ['not a date,shop,10', '"4/22/2026","amazon","500"'].join('\n'),
    );
    expect(parsed.stats.rows).toBe(2);
    expect(parsed.stats.skipped).toBe(1);
  });
});

describe('ENBD Careem Pay and confirmation alerts', () => {
  it('reads CAREEM PAY TO RICHARD as a transfer, not spending', () => {
    const csv = [
      'Date,Source / Message,Amount,Status / Notes',
      '"14/12/2026, 9:01","CAREEM PAY TO RICHARD. Your current balance is AED 8,470.22.",2800,Approved Payment',
    ].join('\n');
    const [txn] = parseSpendsTab(csv).transactions;
    expect(txn.kind).toBe('transfer');
    expect(txn.merchant).toBe('Careem Pay');
    expect(txn.key).toBe('CAREEM PAY');
  });

  it('skips a card confirmation notice: money has not moved yet', () => {
    const csv = [
      'Date,Source / Message,Amount,Status / Notes',
      '"14/12/2026, 9:01","A payment on your card needs your confirmation. Please log in to your ENBD X app and navigate to the Activities section to authorize.",0,Other / Non-Payment',
      '"14/12/2026, 9:01","CAREEM PAY TO RICHARD. Your current balance is AED 8,470.22.",2800,Approved Payment',
    ].join('\n');
    const parsed = parseSpendsTab(csv);
    expect(parsed.transactions).toHaveLength(1);
    expect(parsed.stats.skipped).toBe(1);
    expect(parseCapture('A payment of AED 500.00 on your card needs your confirmation. Please log in to your ENBD X app to authorize.')).toBeNull();
  });
});
