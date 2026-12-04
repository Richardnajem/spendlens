import { DEFAULT_SHEET } from './sheet-config';
import type { CapturedTxn, CategoryId, Settings } from './types';
import { error } from './logger';

export const DEFAULT_SETTINGS: Settings = {
  sheetId: DEFAULT_SHEET.id,
  gid: DEFAULT_SHEET.gid,
  autoSyncSeconds: 60,
  currency: 'AED',
  budgets: {},
  proxyUrl: '',
  proxyToken: '',
  updateToken: '',
  monthlyIncome: 0,
};

const KEY = {
  settings: 'spendlens:settings',
  overrides: 'spendlens:overrides',
  cache: 'spendlens:cache',
  captures: 'spendlens:captures',
  aliases: 'spendlens:aliases',
  rules: 'spendlens:rules',
  basket: 'spendlens:pricing-basket',
  receipts: 'spendlens:receipts',
  itemCategories: 'spendlens:item-categories',
} as const;

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (cause) {
    error('Stored data could not be read', `${key}: ${(cause as Error).message}`);
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (cause) {
    error('Could not save to this device', `${key}: ${(cause as Error).message}`);
  }
}

export function loadSettings(): Settings {
  const stored = readJson<Partial<Settings>>(KEY.settings);
  const merged = { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
  if (!merged.sheetId || !merged.gid) return DEFAULT_SETTINGS;
  return {
    ...merged,
    budgets: merged.budgets ?? {},
    updateToken: merged.updateToken ?? '',
    monthlyIncome: Number.isFinite(merged.monthlyIncome) ? Number(merged.monthlyIncome) : 0,
  };
}

export function saveSettings(settings: Settings): void {
  writeJson(KEY.settings, settings);
}

export type Overrides = Record<string, string>;

export function loadOverrides(): Overrides {
  const stored = readJson<Overrides>(KEY.overrides);
  return stored && typeof stored === 'object' ? stored : {};
}

export function saveOverrides(overrides: Overrides): void {
  writeJson(KEY.overrides, overrides);
}

export interface CustomRule {
  id: string;
  pattern: string;
  category: CategoryId;
}

export function loadRules(): CustomRule[] {
  const stored = readJson<CustomRule[]>(KEY.rules);
  return Array.isArray(stored) ? stored.filter((rule) => rule && rule.pattern && rule.category) : [];
}

export function saveRules(rules: CustomRule[]): void {
  writeJson(KEY.rules, rules);
}

export interface StoredBasketLine {
  key: string;
  name: string;
  qty: number;
  price: number | null;
}

export function loadPricingBasket(): StoredBasketLine[] {
  const stored = readJson<StoredBasketLine[]>(KEY.basket);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (line) =>
      line &&
      typeof line.key === 'string' &&
      typeof line.name === 'string' &&
      Number.isFinite(line.qty) &&
      line.qty > 0 &&
      (line.price === null || Number.isFinite(line.price)),
  );
}

export function savePricingBasket(lines: StoredBasketLine[]): void {
  writeJson(KEY.basket, lines);
}

/** A receipt line the user confirmed, kept beside the sheet's rows (not in it). */
export interface StoredReceiptEntry {
  id: string;
  item: string;
  price: number;
  qty: number;
  store: string;
  day: string | null;
  addedAt: number;
}

export function loadReceipts(): StoredReceiptEntry[] {
  const stored = readJson<StoredReceiptEntry[]>(KEY.receipts);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (entry) => entry && typeof entry.item === 'string' && entry.item.trim() !== '' && Number.isFinite(entry.price) && entry.price > 0,
  );
}

export function saveReceipts(entries: StoredReceiptEntry[]): void {
  writeJson(KEY.receipts, entries);
}

/** Item-name overrides from the Pricing screen, keyed by the upper-case name. */
export type ItemCategories = Record<string, string>;

export function loadItemCategories(): ItemCategories {
  const stored = readJson<ItemCategories>(KEY.itemCategories);
  return stored && typeof stored === 'object' ? stored : {};
}

export function saveItemCategories(value: ItemCategories): void {
  writeJson(KEY.itemCategories, value);
}

export type Aliases = Record<string, string>;

export function loadAliases(): Aliases {
  const stored = readJson<Aliases>(KEY.aliases);
  return stored && typeof stored === 'object' ? stored : {};
}

export function saveAliases(aliases: Aliases): void {
  writeJson(KEY.aliases, aliases);
}

export function loadCaptures(): CapturedTxn[] {
  const stored = readJson<CapturedTxn[]>(KEY.captures);
  return Array.isArray(stored) ? stored.filter((row) => row && row.amount > 0 && row.day) : [];
}

export function saveCaptures(captures: CapturedTxn[]): void {
  writeJson(KEY.captures, captures);
}

export interface Cache {
  csv: string;
  fetchedAt: number;
  sheetId: string;
  gid: string;
}

export function loadCache(): Cache | null {
  const stored = readJson<Cache>(KEY.cache);
  if (!stored || typeof stored.csv !== 'string' || !stored.csv) return null;
  return stored;
}

export function saveCache(cache: Cache): void {
  writeJson(KEY.cache, cache);
}

export function clearCache(): void {
  try {
    localStorage.removeItem(KEY.cache);
  } catch {
    /* nothing to do */
  }
}

/** Everything the user has taught the app, for moving between devices. */
export interface PortableProfile {
  version: 1;
  exportedAt: string;
  overrides: Overrides;
  aliases: Aliases;
  rules: CustomRule[];
  budgets: Settings['budgets'];
}

export function exportProfile(): PortableProfile {
  const settings = loadSettings();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    overrides: loadOverrides(),
    aliases: loadAliases(),
    rules: loadRules(),
    budgets: settings.budgets ?? {},
  };
}

export function importProfile(json: unknown): { ok: boolean; detail: string } {
  const profile = json as Partial<PortableProfile> | null;
  if (!profile || profile.version !== 1) {
    return { ok: false, detail: 'That file is not a SpendLens profile (version 1 expected).' };
  }
  if (profile.overrides) saveOverrides(profile.overrides as Overrides);
  if (profile.aliases) saveAliases(profile.aliases as Aliases);
  if (profile.rules) saveRules(profile.rules as CustomRule[]);
  if (profile.budgets) saveSettings({ ...loadSettings(), budgets: profile.budgets });
  const counts = [
    `${Object.keys(profile.overrides ?? {}).length} categories`,
    `${Object.keys(profile.aliases ?? {}).length} merges`,
    `${(profile.rules ?? []).length} rules`,
    `${Object.keys(profile.budgets ?? {}).length} budgets`,
  ];
  return { ok: true, detail: `Imported ${counts.join(', ')}.` };
}
