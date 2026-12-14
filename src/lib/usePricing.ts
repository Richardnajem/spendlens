import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchTabCsv } from './sheet';
import { buildPricingItems, parsePricing, type ExtraPrice, type PriceItem, type PriceObservation, type PriceStats } from './pricing';
import { PRICING_TAB } from './sheet-config';
import { error as logError, info as logInfo } from './logger';

/**
 * The grocery price log, read from its own tab and merged with the receipts the
 * user has confirmed in the app. It is cached like the ledger: a failed read
 * keeps the last good list and says how old it is, and with no cache at all the
 * screen says it has nothing rather than inventing prices.
 */
const KEY = 'spendlens:pricing';

export type PricingPhase = 'loading' | 'live' | 'cached' | 'empty' | 'error';

interface Cached {
  observations: PriceObservation[];
  stats: PriceStats;
  fetchedAt: number;
}

function readCache(): Cached | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached;
    if (!parsed || !Array.isArray(parsed.observations)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(value: Cached): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* a full quota must not break the screen */
  }
}

/**
 * The price list as it was last read, for the global search — no network call,
 * no spinner, and nothing invented when there is no cache yet.
 */
export function cachedPriceItems(
  extras: ExtraPrice[] = [],
  overrides: Record<string, string> = {},
): PriceItem[] {
  const cached = readCache();
  if (!cached) return [];
  return buildPricingItems(cached.observations, extras, overrides);
}

export interface PricingState {
  items: PriceItem[];
  stats: PriceStats | null;
  phase: PricingPhase;
  fetchedAt: number | null;
  error: string | null;
  tab: string;
  loading: boolean;
  refresh: () => Promise<void>;
  /** Receipt lines kept on this device, included in `items`. */
  receiptCount: number;
}

const EMPTY_STATS: PriceStats = { rows: 0, used: 0, skipped: 0, items: 0 };

export function usePricing(
  sheetId: string,
  extras: ExtraPrice[] = [],
  overrides: Record<string, string> = {},
): PricingState {
  const cached = useMemo(readCache, []);
  const [observations, setObservations] = useState<PriceObservation[]>(() => cached?.observations ?? []);
  const [stats, setStats] = useState<PriceStats | null>(() => cached?.stats ?? null);
  const [phase, setPhase] = useState<PricingPhase>(() => (cached?.observations.length ? 'cached' : 'loading'));
  const [fetchedAt, setFetchedAt] = useState<number | null>(() => cached?.fetchedAt ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const csv = await fetchTabCsv(sheetId, PRICING_TAB);
      const parsed = parsePricing(csv);
      if (parsed.observations.length === 0) {
        throw new Error(`The “${PRICING_TAB}” tab has rows but no readable item, price pairs.`);
      }
      const at = Date.now();
      setObservations(parsed.observations);
      setStats(parsed.stats);
      setFetchedAt(at);
      setPhase('live');
      setError(null);
      writeCache({ observations: parsed.observations, stats: parsed.stats, fetchedAt: at });
      logInfo(
        `Read ${parsed.stats.items} grocery prices`,
        `${parsed.stats.used} purchases · ${parsed.stats.skipped} rows skipped`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
      logError('The price log could not be read', message);
      setPhase(observations.length > 0 ? 'cached' : 'error');
    } finally {
      setLoading(false);
    }
  }, [observations.length, sheetId]);

  useEffect(() => {
    void refresh();
    // A new spreadsheet is the only reason to re-read it; the callback follows observations.length.
  }, [sheetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(
    () => buildPricingItems(observations, extras, overrides),
    [observations, extras, overrides],
  );

  const receiptCount = extras.length;

  return {
    items,
    stats: stats ? { ...stats, items: items.length } : items.length ? { ...EMPTY_STATS, items: items.length } : null,
    phase: items.length === 0 && phase === 'loading' && !loading ? 'empty' : phase,
    fetchedAt,
    error,
    tab: PRICING_TAB,
    loading,
    refresh,
    receiptCount,
  };
}
