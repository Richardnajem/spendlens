import { parseCsv } from './csv';
import { parseReceiptDay } from './receipt';
import { suggestItemCategory, type GroceryCategory } from './item-catalog';

/**
 * The grocery price log (`Grocery_Items` tab): one row per purchase —
 * Date | Item | Store | Price | Category — with no header row.
 *
 * An item's "usual price" is the median of the prices recorded for it: not an
 * average, which one bulk buy would drag, and never a guess when only one
 * purchase exists — that one price is shown as a single observation.
 */
export interface PriceObservation {
  name: string;
  /** The row's category, or '' when a receipt supplied none. */
  category: string;
  /** YYYY-MM-DD when the row's date could be read, else null. */
  day: string | null;
  /** The date exactly as the source wrote it. */
  raw: string;
  price: number;
  store: string;
  /** Where this price came from: the sheet, or a receipt scanned in the app. */
  source: 'sheet' | 'receipt';
}

/** A pack size read from an item's own name, e.g. "1.5L", "700G", "5Pcs". */
export interface PackSize {
  /** Normalised to kg, L or pieces. */
  value: number;
  unit: 'kg' | 'L' | 'pc';
  /** The size as written on the name, for the screen. */
  label: string;
}

const SIZE_UNITS: Array<{ re: string; unit: 'kg' | 'L' | 'pc'; factor: number }> = [
  { re: 'kg|kgs|kilo|kilos|kilogram|kilograms', unit: 'kg', factor: 1 },
  { re: 'g|gm|gms|gr|gram|grams', unit: 'kg', factor: 0.001 },
  { re: 'l|ltr|ltrs|litre|litres|liter|liters', unit: 'L', factor: 1 },
  { re: 'ml|mls', unit: 'L', factor: 0.001 },
  { re: 'pcs|pc|piece|pieces', unit: 'pc', factor: 1 },
];

/**
 * Reads the size off the item name — the only place the price log records it.
 * "PEPSI 1.5L" is 1.5 L, "AL MARAI MILK 1L" is 1 L, "700G" is 0.7 kg. A name
 * with no size returns null and the screen shows no unit price rather than a
 * made-up one.
 */
export function parsePackSize(name: string): PackSize | null {
  const text = name.replace(/,/g, '.');
  for (const { re, unit, factor } of SIZE_UNITS) {
    const match = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${re})\\b`, 'i').exec(text);
    if (!match) continue;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const value = amount * factor;
    return { value, unit, label: match[0].trim() };
  }
  // "Kgs" on its own is one kilogram; "5Pcs" is already covered above.
  if (/\bkgs?\b/i.test(text)) return { value: 1, unit: 'kg', label: '1 kg' };
  return null;
}

export function unitSuffix(unit: 'kg' | 'L' | 'pc'): string {
  if (unit === 'pc') return 'each';
  return `per ${unit}`;
}

export interface PriceItem {
  key: string;
  name: string;
  /** Usual price: the median of every observation. */
  price: number;
  min: number;
  max: number;
  count: number;
  /** Shops this item was bought from, most frequent first. */
  stores: string[];
  category: string;
  observations: PriceObservation[];
  latest: PriceObservation | null;
  previousMedian: number | null;
  /** Latest price against the median of the earlier ones. */
  changePct: number | null;
  /** Latest price at least 10% above the earlier median. */
  dearer: boolean;
  cheapest: { store: string; price: number } | null;
  /** The size parsed from the name, or null when it does not say. */
  size: PackSize | null;
  /** Usual price per kg / L / piece; null when the size is unknown. */
  unitPrice: number | null;
  /** Cheapest shop measured per unit rather than per pack. */
  cheapestUnit: { store: string; price: number } | null;
  /** A keyword opinion while the item sits in Other/Misc. */
  suggestion: { category: GroceryCategory; matched: string } | null;
}

export interface PriceStats {
  rows: number;
  used: number;
  skipped: number;
  items: number;
}

export interface ExtraPrice {
  item: string;
  price: number;
  qty: number;
  store: string;
  day: string | null;
}

const HEADER = /^(item|items|price|store|shop|category|date|amount)$/i;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function mostCommon(counts: Map<string, number>): string {
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export function parsePricing(text: string): { observations: PriceObservation[]; stats: PriceStats } {
  const rows = parseCsv(text);
  const observations: PriceObservation[] = [];
  let used = 0;
  let skipped = 0;

  for (const row of rows) {
    const cells = row.map((cell) => (cell ?? '').trim());
    if (cells.every((cell) => cell === '')) continue;

    const rawDate = cells[0] ?? '';
    const name = cells[1] ?? '';
    const store = cells[2] ?? '';
    const price = Number(cells[3]);
    const category = cells[4] ?? '';

    if (
      !name ||
      HEADER.test(name) ||
      HEADER.test(store) ||
      HEADER.test(category) ||
      HEADER.test(rawDate) ||
      !Number.isFinite(price) ||
      price <= 0
    ) {
      skipped += 1;
      continue;
    }

    observations.push({
      name,
      category,
      day: parseReceiptDay(rawDate),
      raw: rawDate,
      price,
      store,
      source: 'sheet',
    });
    used += 1;
  }

  return {
    observations,
    stats: { rows: rows.length, used, skipped, items: new Set(observations.map((o) => o.name.toUpperCase())).size },
  };
}

export function buildPricingItems(
  observations: PriceObservation[],
  extras: ExtraPrice[] = [],
  overrides: Record<string, string> = {},
): PriceItem[] {
  const all: PriceObservation[] = [...observations];

  for (const extra of extras) {
    all.push({
      name: extra.item,
      category: '',
      day: extra.day,
      raw: extra.day ?? 'receipt',
      price: extra.price,
      store: extra.store,
      source: 'receipt',
    });
    // A receipt that prints "2 x 3.50" is two observations at that price, so the
    // history reflects what was actually paid per unit.
    for (let index = 1; index < extra.qty; index += 1) {
      all.push({ ...all[all.length - 1] });
    }
  }

  interface Group {
    name: string;
    prices: number[];
    stores: Map<string, number>;
    categories: Map<string, number>;
    observations: PriceObservation[];
  }

  const grouped = new Map<string, Group>();

  for (const row of all) {
    if (!row.name) continue;
    const key = row.name.toUpperCase();
    const item: Group = grouped.get(key) ?? {
      name: row.name,
      prices: [],
      stores: new Map<string, number>(),
      categories: new Map<string, number>(),
      observations: [],
    };
    item.prices.push(row.price);
    if (row.store) item.stores.set(row.store, (item.stores.get(row.store) ?? 0) + 1);
    if (row.category) item.categories.set(row.category, (item.categories.get(row.category) ?? 0) + 1);
    item.observations.push(row);
    grouped.set(key, item);
  }

  return [...grouped.entries()]
    .map(([key, item]) => {
      const ordered = [...item.observations].sort((a, b) => {
        if (a.day && b.day && a.day !== b.day) return a.day.localeCompare(b.day);
        if (a.day && !b.day) return -1;
        if (!a.day && b.day) return 1;
        return 0;
      });
      const latest = ordered[ordered.length - 1] ?? null;
      const earlier = ordered.slice(0, -1).map((observation) => observation.price);
      const previousMedian = earlier.length ? median(earlier) : null;
      const changePct =
        latest && previousMedian && previousMedian > 0 ? (latest.price - previousMedian) / previousMedian : null;
      const cheapest = ordered.reduce<PriceObservation | null>(
        (best, observation) => (!best || observation.price < best.price ? observation : best),
        null,
      );
      const category = overrides[key] || mostCommon(item.categories) || 'Uncategorised';
      const size = parsePackSize(item.name);
      const usual = median(item.prices);
      return {
        key,
        name: item.name,
        price: usual,
        min: Math.min(...item.prices),
        max: Math.max(...item.prices),
        count: item.prices.length,
        stores: [...item.stores.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
        category,
        observations: ordered,
        latest,
        previousMedian,
        changePct,
        dearer: changePct !== null && changePct >= 0.1,
        cheapest: cheapest?.store ? { store: cheapest.store, price: cheapest.price } : null,
        size,
        unitPrice: size ? usual / size.value : null,
        cheapestUnit: size && cheapest?.store ? { store: cheapest.store, price: cheapest.price / size.value } : null,
        suggestion: category === 'Other/Misc' || category === 'Uncategorised' ? suggestItemCategory(item.name) : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How far apart the cheapest and dearest price for one item are, with the shops
 * that charged them. Only observations with a shop count: a row that does not
 * say where it was bought cannot prove a shop is cheap.
 */
export interface ShopComparison {
  key: string;
  name: string;
  category: string;
  cheapest: { store: string; price: number };
  dearest: { store: string; price: number };
  /** Dearest minus cheapest, in money. */
  spread: number;
  /** Spread against the cheapest price, 0–1+. */
  spreadPct: number;
  usual: number;
}

/**
 * The same shop is written several ways in a real price log ("THREE STAR" and
 * "THREE STAR MARKET", "K M HYPERMARKET - SP L.L.C" and "KM HYPERMARKET").
 * This is the identity used for comparisons; the display keeps the original.
 */
export function storeKey(store: string): string {
  const base = store.toUpperCase().replace(/[^A-Z0-9]+/g, '');
  // A trading name can end in several of these at once ("… - SP L.L.C"), so
  // strip them one at a time, and never strip so much that the identity is lost
  // ("KM HYPERMARKET" must not become "KM").
  let key = base;
  for (;;) {
    const next = key.replace(/(SUPERMARKET|HYPERMARKET|MARKET|LLC|LLP|LTD|COMPANY|TRADING|TRADERS|EST|CO|SP)$/, '');
    if (next === key || next.length < 4) break;
    key = next;
  }
  return key;
}

export function priceComparisons(items: PriceItem[], limit = 12): ShopComparison[] {
  const rows: ShopComparison[] = [];
  for (const item of items) {
    // Compare shops, not days: the cheapest price seen at each shop, then the
    // widest gap between two different shops. A single shop gets no row.
    const perStore = new Map<string, { name: string; price: number }>();
    for (const observation of item.observations) {
      const raw = observation.store.trim();
      if (!raw || observation.price <= 0) continue;
      const key = storeKey(raw);
      const seen = perStore.get(key);
      if (!seen || observation.price < seen.price) perStore.set(key, { name: raw, price: observation.price });
    }
    if (perStore.size < 2) continue;
    const shops = [...perStore.values()].sort((a, b) => a.price - b.price);
    const cheapStore = shops[0].name;
    const cheapPrice = shops[0].price;
    const dearStore = shops[shops.length - 1].name;
    const dearPrice = shops[shops.length - 1].price;
    if (dearPrice - cheapPrice <= 0) continue;
    const cheapest = { store: cheapStore, price: cheapPrice };
    const dearest = { store: dearStore, price: dearPrice };
    rows.push({
      key: item.key,
      name: item.name,
      category: item.category,
      cheapest,
      dearest,
      spread: dearest.price - cheapest.price,
      spreadPct: (dearest.price - cheapest.price) / cheapest.price,
      usual: item.price,
    });
  }
  return rows.sort((a, b) => b.spreadPct - a.spreadPct).slice(0, limit);
}

/**
 * The widest price swings for one item across its own purchases — useful when a
 * log has no item bought at two shops to compare. Not a shop claim: it is the
 * same item at the same shops on different days.
 */
export interface PriceSpread {
  key: string;
  name: string;
  category: string;
  min: number;
  max: number;
  spread: number;
  spreadPct: number;
  count: number;
}

export function priceSpreads(items: PriceItem[], limit = 10): PriceSpread[] {
  return items
    .filter((item) => item.count > 1 && item.max - item.min > 0.005)
    .map((item) => ({
      key: item.key,
      name: item.name,
      category: item.category,
      min: item.min,
      max: item.max,
      spread: item.max - item.min,
      spreadPct: (item.max - item.min) / item.min,
      count: item.count,
    }))
    .sort((a, b) => b.spreadPct - a.spreadPct)
    .slice(0, limit);
}

/**
 * What the basket would cost at each item's cheapest known shop, against the
 * usual prices. A line whose price the user typed over keeps their number;
 * an item with no recorded shop is left at its usual price and named.
 */
export function basketCheapest(
  lines: BasketLine[],
  items: Map<string, PriceItem>,
): { usual: number; cheapest: number; saving: number; withoutShop: string[] } {
  let usual = 0;
  let cheapest = 0;
  const withoutShop: string[] = [];
  for (const line of lines) {
    const item = items.get(line.key);
    const unit = line.price ?? item?.price ?? 0;
    usual += unit * line.qty;
    if (line.price === null && item?.cheapest) {
      cheapest += item.cheapest.price * line.qty;
      if (!item.cheapest.store) withoutShop.push(line.name);
    } else {
      cheapest += unit * line.qty;
      if (!item) withoutShop.push(line.name);
    }
  }
  return { usual, cheapest, saving: usual - cheapest, withoutShop };
}

export interface BasketLine {
  key: string;
  name: string;
  qty: number;
  /** null = use the sheet's usual price for the item. */
  price: number | null;
}

export function unitPrice(line: BasketLine, items: Map<string, PriceItem>): number {
  return line.price ?? items.get(line.key)?.price ?? 0;
}

export function basketTotal(lines: BasketLine[], items: Map<string, PriceItem>): number {
  return lines.reduce((sum, line) => sum + unitPrice(line, items) * line.qty, 0);
}

/** How solid the usual price is, in words. */
export function priceEvidence(item: PriceItem): string {
  const receipts = item.observations.filter((observation) => observation.source === 'receipt').length;
  const fromReceipts = receipts > 0 ? ` · ${receipts} from receipt${receipts === 1 ? '' : 's'}` : '';
  if (item.count === 1) return `one purchase only${fromReceipts}`;
  if (item.min === item.max) return `${item.count} purchases, always ${item.min.toFixed(2)}${fromReceipts}`;
  return `${item.count} purchases · ${item.min.toFixed(2)}–${item.max.toFixed(2)}${fromReceipts}`;
}

export type { GroceryCategory };
