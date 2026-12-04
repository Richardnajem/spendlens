import { parseCsv } from './csv';

/**
 * The grocery price log (`Grocery_Items` tab): one row per purchase, with the
 * item, the shop, the price paid and a category — and no header row.
 *
 * An item's "usual price" is the median of the prices recorded for it: not an
 * average, which one bulk buy would drag, and not a guess when only one purchase
 * exists — that one price is shown as a single observation.
 */
export interface PriceItem {
  key: string;
  name: string;
  /** Usual price: the median of the recorded prices. */
  price: number;
  min: number;
  max: number;
  count: number;
  /** The shops this item was bought from, most frequent first. */
  stores: string[];
  /** The item's category, most frequent first. */
  category: string;
}

export interface PriceStats {
  rows: number;
  used: number;
  skipped: number;
  items: number;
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

export function parsePricing(text: string): { items: PriceItem[]; stats: PriceStats } {
  const rows = parseCsv(text);
  const grouped = new Map<
    string,
    { name: string; prices: number[]; stores: Map<string, number>; categories: Map<string, number> }
  >();
  let used = 0;
  let skipped = 0;

  for (const row of rows) {
    const cells = row.map((cell) => (cell ?? '').trim());
    if (cells.every((cell) => cell === '')) continue;

    // Date, Item, Store, Price, Category — the price column is the one that
    // parses as a number, so a shifted row is skipped rather than misread.
    const name = cells[1] ?? '';
    const store = cells[2] ?? '';
    const price = Number(cells[3]);
    const category = cells[4] ?? '';

    if (!name || HEADER.test(name) || HEADER.test(store) || HEADER.test(category) || !Number.isFinite(price) || price <= 0) {
      skipped += 1;
      continue;
    }

    const key = name.toUpperCase();
    const item = grouped.get(key) ?? { name, prices: [], stores: new Map<string, number>(), categories: new Map<string, number>() };
    item.prices.push(price);
    if (store) item.stores.set(store, (item.stores.get(store) ?? 0) + 1);
    if (category) item.categories.set(category, (item.categories.get(category) ?? 0) + 1);
    grouped.set(key, item);
    used += 1;
  }

  const items = [...grouped.entries()]
    .map(([key, item]) => ({
      key,
      name: item.name,
      price: median(item.prices),
      min: Math.min(...item.prices),
      max: Math.max(...item.prices),
      count: item.prices.length,
      stores: [...item.stores.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name),
      category: mostCommon(item.categories) || 'Uncategorised',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { items, stats: { rows: rows.length, used, skipped, items: items.length } };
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
  if (item.count === 1) return 'one purchase only';
  if (item.min === item.max) return `${item.count} purchases, always ${item.min.toFixed(2)}`;
  return `${item.count} purchases · ${item.min.toFixed(2)}–${item.max.toFixed(2)}`;
}
