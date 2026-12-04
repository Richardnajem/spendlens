import sheet from '../../sheet.json';

/**
 * The sheet this app reads, in one place for the app and the Node scripts.
 * `sheet.json` at the project root is the single source of truth: the snapshot
 * script reads the same file, so the two can never point at different tabs.
 */
export const DEFAULT_SHEET = {
  id: String(sheet.id),
  gid: String(sheet.gid),
};

/** The tab that logs what each grocery item cost (a price list, not the ledger). */
export const PRICING_TAB = String((sheet as { pricingTab?: string }).pricingTab || 'Grocery_Items');
