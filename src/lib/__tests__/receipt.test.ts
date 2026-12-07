import { describe, expect, it } from 'vitest';
import { parseReceiptDay, parseReceiptText } from '../receipt';

const RECEIPT = `THREE STAR MARKET
ABU DHABI
DATE 04/02/2026
BREAD BUN 14.00
PEPSI 1.5L 10.00
MILK 1L 7.25
TOTAL 31.25`;

describe('parseReceiptText', () => {
  it('reads the shop, the day and every priced line', () => {
    const parsed = parseReceiptText(RECEIPT);
    expect(parsed.store).toBe('THREE STAR MARKET');
    expect(parsed.day).toBe('2026-02-04');
    expect(parsed.lines.map((line) => line.name)).toEqual(['BREAD BUN', 'PEPSI 1.5L', 'MILK 1L']);
    expect(parsed.lines.map((line) => line.price)).toEqual([14, 10, 7.25]);
    expect(parsed.total).toBe(31.25);
    expect(parsed.warnings).toEqual([]);
  });

  it('reads "2 x 3.50" as a quantity and a unit price', () => {
    const parsed = parseReceiptText('MARKET\n2 x 3.50 BREAD 7.00\nTOTAL 7.00');
    expect(parsed.lines[0]).toMatchObject({ name: 'BREAD', price: 3.5, qty: 2 });
    expect(parsed.warnings).toEqual([]);
  });

  it('flags a receipt whose lines do not add up to its printed total', () => {
    const parsed = parseReceiptText('MARKET\nBREAD 10.00\nMILK 5.00\nTOTAL 20.00');
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0]).toContain('15.00');
    expect(parsed.warnings[0]).toContain('20.00');
  });

  it('never invents a line from a total, a tax row or a card line', () => {
    const parsed = parseReceiptText('SHOP\nSUBTOTAL 10.00\nVAT 0.50\nTOTAL 10.50\nCARD 10.50\nTHANK YOU');
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.total).toBe(10.5);
  });

  it('reads a till column layout: item, quantity, unit price, line total', () => {
    const parsed = parseReceiptText('SHOP\nBREAD BUN 2 14.00 28.00\nTOTAL 28.00');
    expect(parsed.lines[0]).toMatchObject({ name: 'BREAD BUN', qty: 2, price: 14 });
    expect(parsed.warnings).toEqual([]);
  });

  it('reads a unit price and line total with the quantity left out', () => {
    const parsed = parseReceiptText('SHOP\nMILK 1L 7.25 14.50\nTOTAL 14.50');
    expect(parsed.lines[0]).toMatchObject({ name: 'MILK 1L', qty: 2, price: 7.25 });
  });

  it('reads a price printed on the line under the name', () => {
    const parsed = parseReceiptText('SHOP\nBREAD BUN\n14.00\nMILK 1L\n7.25\nTOTAL 21.25');
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.lines[0]).toMatchObject({ name: 'BREAD BUN', price: 14 });
    expect(parsed.lines[1]).toMatchObject({ name: 'MILK 1L', price: 7.25 });
  });

  it('reads Arabic-Indic digits, currency words and decimal commas', () => {
    const parsed = parseReceiptText('SHOP\nBREAD ١٤.٠٠ AED\nMILK 1L 7,25 Dhs\nTOTAL 21,25');
    expect(parsed.lines[0]).toMatchObject({ name: 'BREAD', price: 14 });
    expect(parsed.lines[1]).toMatchObject({ name: 'MILK 1L', price: 7.25 });
    expect(parsed.total).toBe(21.25);
  });

  it('reads a receipt printed without decimal points, and says so', () => {
    const parsed = parseReceiptText('SHOP\nBREAD BUN 14\nMILK 1L 7\nTOTAL 21');
    expect(parsed.lines.map((line) => line.price)).toEqual([14, 7]);
    expect(parsed.warnings.some((warning) => warning.includes('no decimal point'))).toBe(true);
  });

  it('accounts for a discount instead of calling the receipt wrong', () => {
    const parsed = parseReceiptText('SHOP\nBREAD 20.00\nMILK 5.00\nDISCOUNT -2.50\nTOTAL 22.50');
    expect(parsed.discounts).toBe(2.5);
    expect(parsed.lines).toHaveLength(2);
    expect(parsed.warnings.some((warning) => warning.includes('discounts'))).toBe(true);
    expect(parsed.warnings.some((warning) => warning.includes('check the lines'))).toBe(false);
  });

  it('keeps a grocery name that starts with a quantity', () => {
    const parsed = parseReceiptText('SHOP\n7 DAYS CROISSANT 2.50\nTOTAL 2.50');
    expect(parsed.lines[0]).toMatchObject({ name: '7 DAYS CROISSANT', qty: 1, price: 2.5 });
  });

  it('says so when nothing priced could be read', () => {
    const parsed = parseReceiptText('SHOP\nTHANK YOU');
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.warnings[0]).toContain('No priced line');
  });
});

describe('parseReceiptText · the shop is not a stolen item', () => {
  it('keeps a first item whose price is on the line below', () => {
    const parsed = parseReceiptText('BREAD BUN\n14.00\nMILK 1L\n7.25');
    expect(parsed.store).toBeNull();
    expect(parsed.lines.map((line) => line.name)).toEqual(['BREAD BUN', 'MILK 1L']);
    expect(parsed.lines.map((line) => line.price)).toEqual([14, 7.25]);
  });

  it('still reads a shop name printed above the first item', () => {
    const parsed = parseReceiptText('THREE STAR MARKET\nMILK 1L\n7.25');
    expect(parsed.store).toBe('THREE STAR MARKET');
    expect(parsed.lines.map((line) => line.name)).toEqual(['MILK 1L']);
  });
});

describe('parseReceiptDay', () => {
  it('reads the log convention day-first', () => {
    expect(parseReceiptDay('13/02/2026')).toBe('2026-02-13');
    expect(parseReceiptDay('04/02/2026')).toBe('2026-02-04');
  });

  it('keeps ISO and named months', () => {
    expect(parseReceiptDay('2026-02-04')).toBe('2026-02-04');
    expect(parseReceiptDay('6/Jan/2026')).toBe('2026-01-06');
  });

  it('returns null rather than a guessed date', () => {
    expect(parseReceiptDay('no date here')).toBeNull();
    expect(parseReceiptDay('45/13/2026')).toBeNull();
  });
});
