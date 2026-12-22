import { DEFAULT_SHEET } from './sheet-config';
import type { CapturedTxn, CashSpend, CategoryId, Settings } from './types';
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
  autoUpdate: true,
  pinnedWidgets: [],
  pinnedBreakdown: [],
  hiddenWidgets: [],
  hiddenBreakdown: [],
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
  cashSpends: 'spendlens:cash-spends',
  itemCategories: 'spendlens:item-categories',
  watch: 'spendlens:pricing-watch',
  lock: 'spendlens:lock',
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
    autoUpdate: merged.autoUpdate !== false,
    pinnedWidgets: Array.isArray(merged.pinnedWidgets)
      ? merged.pinnedWidgets.filter((id): id is string => typeof id === 'string')
      : [],
    pinnedBreakdown: Array.isArray(merged.pinnedBreakdown)
      ? merged.pinnedBreakdown.filter((id): id is string => typeof id === 'string')
      : [],
    hiddenWidgets: Array.isArray(merged.hiddenWidgets)
      ? merged.hiddenWidgets.filter((id): id is string => typeof id === 'string')
      : [],
    hiddenBreakdown: Array.isArray(merged.hiddenBreakdown)
      ? merged.hiddenBreakdown.filter((id): id is string => typeof id === 'string')
      : [],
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
  /** One id per Add, so two scans at the same shop on one day stay apart. */
  scanId?: string;
  item: string;
  price: number;
  qty: number;
  store: string;
  day: string | null;
  addedAt: number;
  /** When this line was last written to the sheet; absent = never sent. */
  pushedAt?: number;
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

/** Receipts the user said were paid in cash — one row per receipt, kept here. */
export function loadCashSpends(): CashSpend[] {
  const stored = readJson<CashSpend[]>(KEY.cashSpends);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (entry) =>
      entry &&
      typeof entry.id === 'string' &&
      typeof entry.day === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.day) &&
      Number.isFinite(entry.amount) &&
      entry.amount > 0,
  );
}

export function saveCashSpends(entries: CashSpend[]): void {
  writeJson(KEY.cashSpends, entries);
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

/**
 * An item the user asked to keep an eye on. `max` is the price they do not want
 * to pay more than; null means "watch it, no line to cross".
 */
export interface WatchEntry {
  key: string;
  name: string;
  max: number | null;
  addedAt: number;
}

export function loadWatch(): WatchEntry[] {
  const stored = readJson<WatchEntry[]>(KEY.watch);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (entry) => entry && typeof entry.key === 'string' && typeof entry.name === 'string' && (entry.max === null || Number.isFinite(entry.max)),
  );
}

export function saveWatch(entries: WatchEntry[]): void {
  writeJson(KEY.watch, entries);
}

/**
 * A PIN that keeps the app closed on a shared phone. It is a local SHA-256 of
 * the digits, not encryption: the data behind it is not encrypted, and removing
 * the lock (Settings, or the button on the lock screen) removes the prompt only.
 */
export interface LockConfig {
  hash: string;
  addedAt: number;
}

export function loadLock(): LockConfig | null {
  const stored = readJson<LockConfig>(KEY.lock);
  return stored && typeof stored.hash === 'string' && stored.hash ? stored : null;
}

export function saveLock(config: LockConfig | null): void {
  if (config === null) {
    try {
      localStorage.removeItem(KEY.lock);
    } catch {
      /* nothing to do */
    }
    return;
  }
  writeJson(KEY.lock, config);
}

async function digest(text: string): Promise<string> {
  // SubtleCrypto needs a secure context; a file:// build may not have one.
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const bytes = new TextEncoder().encode(text);
    const hashed = await subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(hashed)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv-${(hash >>> 0).toString(16)}`;
}

export async function hashPin(pin: string): Promise<string> {
  const salt = typeof localStorage !== 'undefined' ? localStorage.getItem('spendlens:pin-salt') ?? '' : '';
  return digest(`spendlens|${salt}|${pin}`);
}

export async function verifyPin(pin: string): Promise<boolean> {
  const lock = loadLock();
  if (!lock) return true;
  const candidate = await digest(`spendlens|${localStorage.getItem('spendlens:pin-salt') ?? ''}|${pin}`);
  return candidate === lock.hash;
}

export function newPinSalt(): void {
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  const salt = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('') || String(Date.now());
  try {
    localStorage.setItem('spendlens:pin-salt', salt);
  } catch {
    /* the salt is only there to stop two devices matching; losing it is harmless */
  }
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
  /** The alerts tab (New_Spends), read in the same sync. Empty when it failed. */
  spendsCsv?: string;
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

/**
 * Everything the user has taught the app, for moving between devices: the
 * categories, merges, rules and budgets, plus the things that used to live only
 * here — scanned receipt lines, grocery categories, the basket and the watch
 * list. Version 1 files still import; their missing pieces stay as they are.
 */
export interface PortableProfile {
  version: 3;
  exportedAt: string;
  overrides: Overrides;
  aliases: Aliases;
  rules: CustomRule[];
  budgets: Settings['budgets'];
  monthlyIncome: number;
  itemCategories: ItemCategories;
  receipts: StoredReceiptEntry[];
  cashSpends: CashSpend[];
  basket: StoredBasketLine[];
  watchlist: WatchEntry[];
}

export function exportProfile(): PortableProfile {
  const settings = loadSettings();
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    overrides: loadOverrides(),
    aliases: loadAliases(),
    rules: loadRules(),
    budgets: settings.budgets ?? {},
    monthlyIncome: settings.monthlyIncome ?? 0,
    itemCategories: loadItemCategories(),
    receipts: loadReceipts(),
    cashSpends: loadCashSpends(),
    basket: loadPricingBasket(),
    watchlist: loadWatch(),
  };
}

export function importProfile(json: unknown): { ok: boolean; detail: string } {
  const profile = json as Partial<PortableProfile> | null;
  const version = (profile as { version?: number } | null)?.version;
  if (!profile || (version !== 1 && version !== 2 && version !== 3)) {
    return { ok: false, detail: 'That file is not a SpendLens profile (version 1, 2 or 3 expected).' };
  }
  if (profile.overrides) saveOverrides(profile.overrides as Overrides);
  if (profile.aliases) saveAliases(profile.aliases as Aliases);
  if (profile.rules) saveRules(profile.rules as CustomRule[]);
  const settings = loadSettings();
  saveSettings({
    ...settings,
    budgets: profile.budgets ?? settings.budgets,
    monthlyIncome: Number.isFinite(profile.monthlyIncome) ? Number(profile.monthlyIncome) : settings.monthlyIncome,
  });
  if (profile.itemCategories) saveItemCategories(profile.itemCategories as ItemCategories);
  if (profile.receipts) saveReceipts(profile.receipts as StoredReceiptEntry[]);
  if (profile.cashSpends) saveCashSpends(profile.cashSpends as CashSpend[]);
  if (profile.basket) savePricingBasket(profile.basket as StoredBasketLine[]);
  if (profile.watchlist) saveWatch(profile.watchlist as WatchEntry[]);

  const counts = [
    `${Object.keys(profile.overrides ?? {}).length} categories`,
    `${Object.keys(profile.aliases ?? {}).length} merges`,
    `${(profile.rules ?? []).length} rules`,
    `${Object.keys(profile.budgets ?? {}).length} budgets`,
    `${Object.keys(profile.itemCategories ?? {}).length} grocery categories`,
    `${(profile.receipts ?? []).length} receipt lines`,
    `${(profile.cashSpends ?? []).length} cash spends`,
    `${(profile.watchlist ?? []).length} watched items`,
  ];
  return { ok: true, detail: `Imported ${counts.join(', ')}.` };
}
