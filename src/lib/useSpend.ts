import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CapturedTxn, CashSpend, ParsedLedger, ParseStats, RepeatedRow, Settings, Txn } from './types';
import { parseLedger, parseSpendsTab } from './parse';
import { combine, mergeLedger, type MergedLedger } from './merge';
import { captureFromDraft, type CaptureDraft } from './capture';
import { fetchSheetCsv, fetchTabCsv, SheetError } from './sheet';
import { SPENDS_TAB } from './sheet-config';
import {
  loadAliases,
  loadCache,
  loadCaptures,
  loadCashSpends,
  loadOverrides,
  loadRules,
  loadSettings,
  saveAliases,
  saveCache,
  saveCaptures,
  saveCashSpends,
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
  /** The alerts tab, when the snapshot was taken with it (older ones have none). */
  spendsCsv?: string;
}

const EMPTY_ALERTS: ParsedLedger = {
  transactions: [],
  repeated: [],
  stats: { rows: 0, parsed: 0, skipped: 0, declined: 0, unlabelled: 0, repeats: 0 },
};

/** Two tabs can hold the same alert; only the account, day, amount and merchant decide that. */
function txnSignature(txn: Txn): string {
  return `${txn.day}|${txn.amount.toFixed(2)}|${txn.key}`;
}

function addStats(a: ParseStats, b: ParseStats): ParseStats {
  return {
    rows: a.rows + b.rows,
    parsed: a.parsed + b.parsed,
    skipped: a.skipped + b.skipped,
    declined: a.declined + b.declined,
    unlabelled: a.unlabelled + b.unlabelled,
    repeats: a.repeats + b.repeats,
  };
}

const snapshotFile = snapshot as SnapshotFile;

export type SpendLedger = MergedLedger & { stats: ParseStats; repeated: RepeatedRow[] };

export interface SpendState {
  ledger: SpendLedger;
  settings: Settings;
  overrides: Overrides;
  captures: CapturedTxn[];
  /** Receipts the user said were paid in cash, one row per receipt. */
  cashSpends: CashSpend[];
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
  addCashSpend: (spend: CashSpend) => void;
  removeCashSpend: (id: string) => void;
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
  const [cashSpends, setCashSpends] = useState<CashSpend[]>(() => loadCashSpends());
  const [aliases, setAliases] = useState<Aliases>(() => loadAliases());
  const [rules, setRules] = useState<CustomRule[]>(() => loadRules());

  const [csv, setCsv] = useState<string>(() => loadCache()?.csv ?? snapshotFile.csv);
  const [spendsCsv, setSpendsCsv] = useState<string>(
    () => loadCache()?.spendsCsv ?? snapshotFile.spendsCsv ?? '',
  );
  const [source, setSource] = useState<DataSource>(() => (loadCache()?.csv ? 'cache' : 'snapshot'));
  const [fetchedAt, setFetchedAt] = useState<number>(() => loadCache()?.fetchedAt ?? new Date(snapshotFile.fetchedAt).getTime());
  const [phase, setPhase] = useState<SyncPhase>('syncing');
  const [syncing, setSyncing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [lastAttemptAt, setLastAttemptAt] = useState<number | null>(null);

  const syncingRef = useRef(false);
  /** When the last read started, so a resume does not re-read a fresh result. */
  const lastAttemptRef = useRef(0);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const spendsCsvRef = useRef(spendsCsv);
  spendsCsvRef.current = spendsCsv;

  const sheet = useMemo(() => parseLedger(csv), [csv]);
  /** The Gmail-alert tab (New_Spends), read in the same sync as the ledger. */
  const alerts = useMemo(() => (spendsCsv ? parseSpendsTab(spendsCsv) : EMPTY_ALERTS), [spendsCsv]);
  const alertsCountRef = useRef(0);
  alertsCountRef.current = alerts.transactions.length;

  const ledger = useMemo<SpendLedger>(() => {
    const base = mergeLedger(aliases);
    // An alert that the ledger tab already carries is one transaction, not two;
    // a row repeated inside one tab is still kept and shown in Review.
    const ledgerKeys = new Set(sheet.transactions.map(txnSignature));
    const alertRows = alerts.transactions.filter((txn) => !ledgerKeys.has(txnSignature(txn)));
    const merged = combine(base, [...sheet.transactions, ...alertRows], captures, aliases, cashSpends);
    return {
      ...merged,
      stats: addStats(sheet.stats, alerts.stats),
      repeated: [...sheet.repeated, ...alerts.repeated],
    };
  }, [aliases, sheet, alerts, captures, cashSpends]);

  const refresh = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    lastAttemptRef.current = Date.now();
    setSyncing(true);
    setPhase('syncing');
    setLastAttemptAt(Date.now());
    const current = settingsRef.current;

    try {
      // Both tabs in one sync: the ledger it was pointed at, and the alerts tab
      // the Gmail Apps Script writes to. The ledger decides whether the sync
      // worked; a missing alerts tab is reported and keeps the rows it had.
      const [ledgerResult, alertsResult] = await Promise.allSettled([
        fetchSheetCsv(current),
        fetchTabCsv(current.sheetId, SPENDS_TAB),
      ]);
      if (ledgerResult.status === 'rejected') throw ledgerResult.reason;
      const text = ledgerResult.value;
      const parsed = parseLedger(text);
      if (parsed.transactions.length === 0) {
        throw new SheetError('The sheet has no dated transactions on that tab.');
      }

      let nextSpends = spendsCsvRef.current;
      let alertsCount = alertsCountRef.current;
      if (alertsResult.status === 'fulfilled') {
        nextSpends = alertsResult.value;
        alertsCount = parseSpendsTab(nextSpends).transactions.length;
      } else {
        const reason = alertsResult.reason instanceof Error
          ? alertsResult.reason.message
          : String(alertsResult.reason);
        logWarn(
          `The “${SPENDS_TAB}” alerts tab could not be read`,
          `${reason} Keeping the ${alertsCountRef.current} alert rows already on this device.`,
        );
      }

      const at = Date.now();
      setCsv(text);
      setSpendsCsv(nextSpends);
      setSource('live');
      setFetchedAt(at);
      setFailure(null);
      setPhase('live');
      saveCache({
        csv: text,
        spendsCsv: nextSpends,
        fetchedAt: at,
        sheetId: current.sheetId,
        gid: current.gid,
      });
      logInfo(
        `Synced ${parsed.transactions.length} ledger rows + ${alertsCount} alert rows`,
        `${parsed.stats.declined} declined · ${parsed.stats.skipped} ledger rows skipped${parsed.stats.repeats ? ` · ${parsed.stats.repeats} repeated rows counted once` : ''}`,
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

  /**
   * Coming back to the app re-reads the sheet straight away. Android suspends the
   * WebView in the background, so the timer alone can leave a phone showing
   * yesterday's rows; 15s keeps a tab flick from firing a request each time.
   */
  useEffect(() => {
    const onWake = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAttemptRef.current < 15_000) return;
      void refresh();
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    window.addEventListener('pageshow', onWake);
    return () => {
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      window.removeEventListener('pageshow', onWake);
    };
  }, [refresh]);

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

  const addCashSpend = useCallback((spend: CashSpend) => {
    setCashSpends((previous) => {
      const next = [spend, ...previous.filter((row) => row.id !== spend.id)];
      saveCashSpends(next);
      return next;
    });
    logInfo('Cash spend recorded', `${spend.amount.toFixed(2)}${spend.store ? ` at ${spend.store}` : ''} · ${spend.day}`);
  }, []);

  const removeCashSpend = useCallback((id: string) => {
    setCashSpends((previous) => {
      const next = previous.filter((row) => row.id !== id);
      saveCashSpends(next);
      return next;
    });
    logInfo('Cash spend removed', id);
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
    cashSpends,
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
    addCashSpend,
    removeCashSpend,
    setAlias,
    removeAlias,
    addRule,
    removeRule,
    refresh,
  };
}
