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

  it('says so when nothing priced could be read', () => {
    const parsed = parseReceiptText('SHOP\nTHANK YOU');
    expect(parsed.lines).toHaveLength(0);
    expect(parsed.warnings[0]).toContain('No priced line');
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
