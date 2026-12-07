import { describe, expect, it } from 'vitest';
import {
  basketCheapest,
  buildPricingItems,
  parsePackSize,
  parsePricing,
  priceComparisons,
  priceSpreads,
  storeKey,
  unitSuffix,
} from '../pricing';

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

describe('priceComparisons', () => {
  it('compares different shops, never the same shop twice', () => {
    const { observations } = parsePricing(
      [
        '01/01/2026,PEPSI 1.5L,KM HYPERMARKET,1.40,Drinks',
        '05/01/2026,PEPSI 1.5L,KM HYPERMARKET,9.00,Drinks',
        '07/01/2026,PEPSI 1.5L,CARREFOUR,3.00,Drinks',
      ].join('\r\n'),
    );
    const [row] = priceComparisons(buildPricingItems(observations));
    // Each shop contributes its cheapest price once; the 9.00 at KM is not
    // compared with the 1.40 at KM.
    expect(row.cheapest).toEqual({ store: 'KM HYPERMARKET', price: 1.4 });
    expect(row.dearest).toEqual({ store: 'CARREFOUR', price: 3 });
    expect(row.cheapest.store).not.toBe(row.dearest.store);
  });

  it('treats two spellings of one shop as one shop', () => {
    const { observations } = parsePricing(
      [
        '01/01/2026,BREAD BUN,THREE STAR MARKET,14.00,Bakery',
        '05/01/2026,BREAD BUN,THREE STAR,4.00,Bakery',
        '06/01/2026,BREAD BUN,THREE STAR MARKET,4.00,Bakery',
      ].join('\r\n'),
    );
    expect(priceComparisons(buildPricingItems(observations))).toHaveLength(0);
  });

  it('leaves out an item that was only ever bought at one shop', () => {
    const { observations } = parsePricing(
      ['01/01/2026,PEPSI 1.5L,KM HYPERMARKET,1.40,Drinks', '05/01/2026,PEPSI 1.5L,KM HYPERMARKET,9.00,Drinks'].join('\r\n'),
    );
    expect(priceComparisons(buildPricingItems(observations))).toHaveLength(0);
  });
});

describe('storeKey', () => {
  it('strips a whole trailing suffix chain, not just the last word', () => {
    expect(storeKey('K M HYPERMARKET - SP L.L.C')).toBe(storeKey('KM HYPERMARKET'));
    expect(storeKey('THREE STAR MARKET')).toBe(storeKey('THREE STAR'));
  });

  it('never strips so much that the shop loses its identity', () => {
    expect(storeKey('KM HYPERMARKET')).toBe('KMHYPERMARKET');
    expect(storeKey('MARKET')).toBe('MARKET');
  });
});

describe('priceSpreads', () => {
  it('reports the widest swings for one item, largest share first', () => {
    const { observations } = parsePricing(
      [
        '01/01/2026,BREAD BUN,THREE STAR,4.00,Bakery',
        '05/01/2026,BREAD BUN,THREE STAR,14.00,Bakery',
        '06/01/2026,MILK 1L,THREE STAR,7.00,Misc',
        '07/01/2026,MILK 1L,THREE STAR,7.20,Misc',
        '08/01/2026,SALT,THREE STAR,2.00,Misc',
      ].join('\r\n'),
    );
    const rows = priceSpreads(buildPricingItems(observations));
    expect(rows[0]).toMatchObject({ name: 'BREAD BUN', min: 4, max: 14, count: 2 });
    expect(rows[0].spreadPct).toBeCloseTo(2.5, 5);
    // One purchase has no swing to report.
    expect(rows.map((row) => row.name)).not.toContain('SALT');
  });
});

describe('basketCheapest', () => {
  it('prices the basket at each item\u2019s cheapest shop and reports the saving', () => {
    const { observations } = parsePricing(
      [
        '01/01/2026,PEPSI 1.5L,KM HYPERMARKET,6.00,Drinks',
        '03/01/2026,PEPSI 1.5L,CARREFOUR,4.00,Drinks',
      ].join('\r\n'),
    );
    const items = new Map(buildPricingItems(observations).map((item) => [item.key, item]));
    const lines = [{ key: 'PEPSI 1.5L', name: 'PEPSI 1.5L', qty: 2, price: null }];
    const gap = basketCheapest(lines, items);
    expect(gap.usual).toBe(10);
    expect(gap.cheapest).toBe(8);
    expect(gap.saving).toBe(2);
  });

  it('keeps a price the user typed over', () => {
    const items = new Map<string, ReturnType<typeof buildPricingItems>[number]>();
    const gap = basketCheapest([{ key: 'X', name: 'X', qty: 3, price: 2 }], items);
    expect(gap.usual).toBe(6);
    expect(gap.cheapest).toBe(6);
    expect(gap.withoutShop).toEqual(['X']);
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
