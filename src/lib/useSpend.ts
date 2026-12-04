import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CapturedTxn, ParseStats, Settings } from './types';
import { parseLedger } from './parse';
import { combine, mergeLedger, type MergedLedger } from './merge';
import { captureFromDraft, type CaptureDraft } from './capture';
import { fetchSheetCsv, SheetError } from './sheet';
import {
  loadAliases,
  loadCache,
  loadCaptures,
  loadOverrides,
  loadRules,
  loadSettings,
  saveAliases,
  saveCache,
  saveCaptures,
  saveOverrides,
  saveRules,
  saveSettings,
  type Aliases,
  type CustomRule,
  type Overrides,
} from './storage';
import { error as logError, info as logInfo, warn as logWarn } from './logger';
import snapshot from '../data/snapshot.json';

export type DataSource = 'live' | 'cache' | 'snapshot';
export type SyncPhase = 'syncing' | 'live' | 'cached' | 'error';

interface SnapshotFile {
  fetchedAt: string;
  sheetId: string;
  gid: string;
  csv: string;
}

const snapshotFile = snapshot as SnapshotFile;

export type SpendLedger = MergedLedger & { stats: ParseStats };

export interface SpendState {
  ledger: SpendLedger;
  settings: Settings;
  overrides: Overrides;
  captures: CapturedTxn[];
  aliases: Aliases;
  rules: CustomRule[];
  source: DataSource;
  fetchedAt: number;
  phase: SyncPhase;
  syncing: boolean;
  error: string | null;
  lastAttemptAt: number | null;
  updateSettings: (patch: Partial<Settings>) => void;
  setOverride: (merchantKey: string, category: string) => void;
  clearOverrides: () => void;
  addCapture: (draft: CaptureDraft) => CapturedTxn;
  removeCapture: (id: string) => void;
  setAlias: (from: string, to: string) => void;
  removeAlias: (from: string) => void;
  addRule: (pattern: string, category: CustomRule['category']) => void;
  removeRule: (id: string) => void;
  refresh: () => Promise<void>;
}

/**
 * One place owns the data: statements (verified), the sheet (live) and captures
 * (pasted alerts). A sync never replaces good rows with an error — on failure the
 * previous rows stay, labelled with their real age, and the reason is logged.
 */
export function useSpend(): SpendState {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [overrides, setOverrides] = useState<Overrides>(() => loadOverrides());
  const [captures, setCaptures] = useState<CapturedTxn[]>(() => loadCaptures());
  const [aliases, setAliases] = useState<Aliases>(() => loadAliases());
  const [rules, setRules] = useState<CustomRule[]>(() => loadRules());

  const [csv, setCsv] = useState<string>(() => loadCache()?.csv ?? snapshotFile.csv);
  const [source, setSource] = useState<DataSource>(() => (loadCache()?.csv ? 'cache' : 'snapshot'));
  const [fetchedAt, setFetchedAt] = useState<number>(() => loadCache()?.fetchedAt ?? new Date(snapshotFile.fetchedAt).getTime());
  const [phase, setPhase] = useState<SyncPhase>('syncing');
  const [syncing, setSyncing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<number | null>(null);

  const syncingRef = useRef(false);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const sheet = useMemo(() => parseLedger(csv), [csv]);

  const ledger = useMemo<SpendLedger>(() => {
    const base = mergeLedger(aliases);
    const merged = combine(base, sheet.transactions, captures, aliases);
    return { ...merged, stats: sheet.stats };
  }, [aliases, sheet, captures]);

  const refresh = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setPhase('syncing');
    setLastAttemptAt(Date.now());
    const current = settingsRef.current;

    try {
      const text = await fetchSheetCsv(current);
      const parsed = parseLedger(text);
      if (parsed.transactions.length === 0) {
        throw new SheetError('The sheet has no dated transactions on that tab.');
      }
      const at = Date.now();
      setCsv(text);
      setSource('live');
      setFetchedAt(at);
      setFailure(null);
      setPhase('live');
      saveCache({ csv: text, fetchedAt: at, sheetId: current.sheetId, gid: current.gid });
      logInfo(
        `Synced ${parsed.transactions.length} sheet rows`,
        `${parsed.stats.declined} declined · ${parsed.stats.skipped} rows skipped`,
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setFailure(message);
      setPhase('error');
      logError('Live sync failed', message);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, settings.sheetId, settings.gid, settings.proxyUrl, settings.proxyToken]);

  useEffect(() => {
    if (settings.autoSyncSeconds <= 0) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, settings.autoSyncSeconds * 1000);
    return () => window.clearInterval(id);
  }, [settings.autoSyncSeconds, refresh]);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((previous) => {
      const next = { ...previous, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const setOverride = useCallback((key: string, category: string) => {
    setOverrides((previous) => {
      const next = { ...previous };
      if (!category) delete next[key];
      else next[key] = category;
      saveOverrides(next);
      return next;
    });
  }, []);

  const clearOverrides = useCallback(() => {
    setOverrides({});
    saveOverrides({});
    logWarn('Category overrides reset', 'Every merchant falls back to the rules.');
  }, []);

  const addCapture = useCallback((draft: CaptureDraft): CapturedTxn => {
    const capture = captureFromDraft(draft);
    setCaptures((previous) => {
      const next = [capture, ...previous];
      saveCaptures(next);
      return next;
    });
    logInfo('Captured a transaction', `${capture.merchant} · ${capture.amount}`);
    return capture;
  }, []);

  const removeCapture = useCallback((id: string) => {
    setCaptures((previous) => {
      const next = previous.filter((capture) => capture.id !== id);
      saveCaptures(next);
      return next;
    });
  }, []);

  const setAlias = useCallback((from: string, to: string) => {
    setAliases((previous) => {
      const next = { ...previous };
      if (to && to !== from) next[from] = to;
      else delete next[from];
      saveAliases(next);
      return next;
    });
    if (to && to !== from) {
      setOverrides((previous) => {
        if (!previous[from] || previous[to]) return previous;
        const next = { ...previous, [to]: previous[from] };
        delete next[from];
        saveOverrides(next);
        return next;
      });
    }
  }, []);

  const removeAlias = useCallback((from: string) => {
    setAliases((previous) => {
      const next = { ...previous };
      delete next[from];
      saveAliases(next);
      return next;
    });
  }, []);

  const addRule = useCallback((pattern: string, category: CustomRule['category']) => {
    const clean = pattern.trim().toUpperCase();
    if (!clean) return;
    setRules((previous) => {
      const next = [
        ...previous.filter((rule) => rule.pattern.toUpperCase() !== clean),
        { id: `${Date.now()}`, pattern: clean, category },
      ];
      saveRules(next);
      return next;
    });
    logInfo('Keyword rule added', `${clean} → ${category}`);
  }, []);

  const removeRule = useCallback((id: string) => {
    setRules((previous) => {
      const next = previous.filter((rule) => rule.id !== id);
      saveRules(next);
      return next;
    });
  }, []);

  return {
    ledger,
    settings,
    overrides,
    captures,
    aliases,
    rules,
    source,
    fetchedAt,
    phase,
    syncing,
    error: failure,
    lastAttemptAt,
    updateSettings,
    setOverride,
    clearOverrides,
    addCapture,
    removeCapture,
    setAlias,
    removeAlias,
    addRule,
    removeRule,
    refresh,
  };
}
