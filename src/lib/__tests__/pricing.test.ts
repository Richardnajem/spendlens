import { describe, expect, it } from 'vitest';
import { buildPricingItems, parsePackSize, parsePricing, unitSuffix } from '../pricing';

const CSV = [
  '04/02/2026,BREAD BUN,THREE STAR,14.00,Bakery',
  '17/01/2026,BREAD BUN,CARREFOUR,10.00,Bakery',
  '20/01/2026,MILK 1L,SPINNEYS,7.25,Other/Misc',
  'Item,Price,Store,Price,Category',
].join('\r\n');

describe('parsePricing', () => {
  it('reads the five columns and skips a header row', () => {
    const { observations, stats } = parsePricing(CSV);
    expect(observations).toHaveLength(3);
    expect(stats.skipped).toBe(1);
    expect(observations[0]).toMatchObject({ name: 'BREAD BUN', price: 14, store: 'THREE STAR', day: '2026-02-04' });
  });
});

describe('buildPricingItems', () => {
  const items = buildPricingItems(parsePricing(CSV).observations);
  const bread = items.find((item) => item.name === 'BREAD BUN')!;
  const milk = items.find((item) => item.name === 'MILK 1L')!;

  it('uses the median, never the average', () => {
    expect(bread.price).toBe(12);
    expect(bread.count).toBe(2);
    expect(bread.min).toBe(10);
    expect(bread.max).toBe(14);
  });

  it('marks a rise of 10% or more as dearer', () => {
    expect(bread.changePct).toBeCloseTo(0.4, 5);
    expect(bread.dearer).toBe(true);
  });

  it('names the cheapest shop it actually bought at', () => {
    expect(bread.cheapest).toEqual({ store: 'CARREFOUR', price: 10 });
  });

  it('only suggests a category while the item sits in Other/Misc', () => {
    expect(milk.suggestion?.category).toBe('Dairy & Eggs');
    expect(bread.suggestion).toBeNull();
  });

  it('turns a size in the name into a per-unit price', () => {
    expect(milk.size).toEqual({ value: 1, unit: 'L', label: '1L' });
    expect(milk.unitPrice).toBeCloseTo(7.25, 5);
    expect(milk.cheapestUnit).toEqual({ store: 'SPINNEYS', price: 7.25 });
  });

  it('leaves the unit price empty when the name does not say', () => {
    expect(bread.size).toBeNull();
    expect(bread.unitPrice).toBeNull();
    expect(bread.cheapestUnit).toBeNull();
  });
});

describe('parsePackSize', () => {
  it.each([
    ['PEPSI 1.5L', 1.5, 'L'],
    ['AL MARAI MILK 1L', 1, 'L'],
    ['RICE 5 Kgs', 5, 'kg'],
    ['CHEESE 700G', 0.7, 'kg'],
    ['EGGS 30Pcs', 30, 'pc'],
    ['WATER 500ml', 0.5, 'L'],
  ])('reads %s', (name, value, unit) => {
    const size = parsePackSize(name);
    expect(size?.value).toBeCloseTo(value, 5);
    expect(size?.unit).toBe(unit);
  });

  it('returns null for a name with no size', () => {
    expect(parsePackSize('BREAD BUN')).toBeNull();
  });

  it('writes the unit in words', () => {
    expect(unitSuffix('kg')).toBe('per kg');
    expect(unitSuffix('pc')).toBe('each');
  });
});
