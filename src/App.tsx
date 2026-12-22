import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import {
  CalendarRange,
  Camera,
  ClipboardList,
  Ellipsis,
  FileText,
  LayoutDashboard,
  PieChart,
  ReceiptText,
  RefreshCw,
  Search,
  SlidersHorizontal,
  ScrollText,
  Tags,
  Target,
  TriangleAlert,
} from 'lucide-react';
import { useSpend } from './lib/useSpend';
import { analyse, type MonthFilter } from './lib/analytics';
import { budgetSummary } from './lib/budgets';
import { findSubscriptions } from './lib/subscriptions';
import { categoryOf } from './lib/parse';
import { CATEGORIES } from './lib/catalog';
import { cachedPriceItems } from './lib/usePricing';
import { compact, monthLabel, relativeTime } from './lib/format';
import { error as logError, errorCount, info as logInfo, subscribeLogs } from './lib/logger';
import { appendPrices, appendTransactions } from './lib/proxy';
import { PRICING_TAB } from './lib/sheet-config';
import { markReceiptsPushed, unsentReceipts } from './lib/receipt-match';
import type { PriceItem } from './lib/pricing';
import type { CashSpend, CategoryId, Settings } from './lib/types';
import { Overview } from './components/Overview';
import { Breakdown } from './components/Breakdown';
import { Activity } from './components/Activity';
import {
  hashPin,
  loadItemCategories,
  loadLock,
  loadPricingBasket,
  loadReceipts,
  loadWatch,
  newPinSalt,
  saveItemCategories,
  saveLock,
  savePricingBasket,
  saveReceipts,
  saveWatch,
  type LockConfig,
  type StoredBasketLine,
  type StoredReceiptEntry,
  type WatchEntry,
} from './lib/storage';
import type { MerchantTarget } from './components/CategoryMenu';
import { Pill } from './components/ui';
import { PeriodMenu } from './components/PeriodMenu';
import { UpdateBanner } from './components/UpdateBanner';
import { useUpdates } from './lib/useUpdates';
import { tapFeedback } from './lib/haptics';

/** Screens and sheets open on demand: only Overview, Breakdown and Activity load at start. */
const MonthlySheet = lazy(() => import('./components/MonthlySheet').then((m) => ({ default: m.MonthlySheet })));
const Review = lazy(() => import('./components/Review').then((m) => ({ default: m.Review })));
const PricingView = lazy(() => import('./components/PricingView').then((m) => ({ default: m.PricingView })));
const PlanView = lazy(() => import('./components/PlanView').then((m) => ({ default: m.PlanView })));
const SettingsView = lazy(() => import('./components/SettingsView').then((m) => ({ default: m.SettingsView })));
const ReportView = lazy(() => import('./components/ReportView').then((m) => ({ default: m.ReportView })));
const CaptureSheet = lazy(() => import('./components/CaptureSheet').then((m) => ({ default: m.CaptureSheet })));
const LockScreen = lazy(() => import('./components/LockScreen').then((m) => ({ default: m.LockScreen })));
const SearchPalette = lazy(() => import('./components/SearchPalette').then((m) => ({ default: m.SearchPalette })));
const LogsDrawer = lazy(() => import('./components/LogsDrawer').then((m) => ({ default: m.LogsDrawer })));
const CategoryMenu = lazy(() => import('./components/CategoryMenu').then((m) => ({ default: m.CategoryMenu })));
const MobileMore = lazy(() => import('./components/MobileMore').then((m) => ({ default: m.MobileMore })));

const NAV = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'months', label: 'Months', icon: CalendarRange },
  { id: 'breakdown', label: 'Breakdown', icon: PieChart },
  { id: 'activity', label: 'Activity', icon: ReceiptText },
  { id: 'review', label: 'Review', icon: ClipboardList },
  { id: 'pricing', label: 'Pricing', icon: Tags },
  { id: 'plan', label: 'Plan', icon: Target },
  { id: 'settings', label: 'Settings', icon: SlidersHorizontal },
] as const;

type View = (typeof NAV)[number]['id'];

/** The four screens that earn a slot on the phone's bar; the rest live in More. */
const MOBILE_NAV: View[] = ['overview', 'months', 'activity', 'pricing'];

const MORE_HINTS: Record<View, string> = {
  overview: 'Totals, budget pacing, where it went',
  months: 'Month by month, CSV, month detail',
  breakdown: 'Categories, merchants, subscriptions',
  activity: 'Every payment, searchable',
  review: 'Reconcile the sheet, declined, captures',
  pricing: 'Usual prices, basket, receipts',
  plan: 'Income, budgets, what-if',
  settings: 'Sheet, sync, categories, lock, updates',
};

const TITLES: Record<View, string> = {
  overview: 'Where the money goes',
  months: 'Month by month',
  breakdown: 'The breakdown',
  activity: 'Every payment',
  review: 'Reconcile & review',
  pricing: 'What things cost',
  plan: 'The plan',
  settings: 'Settings',
};

function currentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

const UI_KEY = 'spendlens:ui';

/** The tab and month the app was left on, so a reload does not throw you back to the start. */
function loadUi(): { view: View; month: MonthFilter } {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return { view: 'overview', month: 'all' };
    const parsed = JSON.parse(raw) as { view?: string; month?: string };
    const view = NAV.some((item) => item.id === parsed.view) ? (parsed.view as View) : 'overview';
    const month: MonthFilter =
      parsed.month === 'all' || /^\d{4}-\d{2}$/.test(parsed.month ?? '') ? (parsed.month as MonthFilter) : 'all';
    return { view, month };
  } catch {
    return { view: 'overview', month: 'all' };
  }
}

export default function App() {
  const spend = useSpend();
  const { ledger, settings, overrides, rules, source, fetchedAt, phase, syncing } = spend;

  // The update check lives here, once, and both the banner under the header and
  // Settings ▸ Updates read the same result.
  const updates = useUpdates({
    enabled: settings.autoUpdate !== false,
    token: settings.updateToken,
    current: __APP_VERSION__,
  });
  const [view, setView] = useState<View>(() => loadUi().view);
  const [month, setMonth] = useState<MonthFilter>(() => loadUi().month);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | 'all'>('all');
  const [merchantFilter, setMerchantFilter] = useState<string | null>(null);
  const [catTarget, setCatTarget] = useState<MerchantTarget | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [logsVersion, setLogsVersion] = useState(0);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [pricingLines, setPricingLines] = useState<StoredBasketLine[]>(() => loadPricingBasket());
  const [receipts, setReceipts] = useState<StoredReceiptEntry[]>(() => loadReceipts());
  const [itemCategories, setItemCategories] = useState<Record<string, string>>(() => loadItemCategories());
  const [watchlist, setWatchlist] = useState<WatchEntry[]>(() => loadWatch());
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pricingFocus, setPricingFocus] = useState<string | null>(null);
  // A counter, not a boolean: tapping the receipt widget twice must open the
  // reader twice, even while Pricing is already the visible screen.
  const [receiptPrompt, setReceiptPrompt] = useState(0);
  const [lock, setLock] = useState<LockConfig | null>(() => loadLock());
  const [unlocked, setUnlocked] = useState(() => {
    try {
      return sessionStorage.getItem('spendlens:unlocked') === '1';
    } catch {
      return false;
    }
  });
  const [, setTick] = useState(0);

  function updateBasket(next: StoredBasketLine[]) {
    setPricingLines(next);
    savePricingBasket(next);
  }

  function addReceipts(entries: StoredReceiptEntry[], cash: CashSpend | null) {
    setReceipts((previous) => {
      const next = [...entries, ...previous];
      saveReceipts(next);
      return next;
    });
    // A receipt paid in cash also becomes one spending row; a card receipt does
    // not, because the statement already carries that payment.
    if (cash) spend.addCashSpend(cash);
  }

  // Functional update: "Apply all" calls this once per item in one tick, and a
  // spread of the captured state would drop every change but the last.
  function setItemCategory(key: string, category: string) {
    setItemCategories((previous) => {
      const next = { ...previous, [key]: category };
      saveItemCategories(next);
      return next;
    });
  }

  function toggleWatch(item: PriceItem) {
    setWatchlist((previous) => {
      const exists = previous.some((entry) => entry.key === item.key);
      const next = exists
        ? previous.filter((entry) => entry.key !== item.key)
        : [{ key: item.key, name: item.name, max: null, addedAt: Date.now() }, ...previous];
      saveWatch(next);
      logInfo(exists ? 'Stopped watching an item' : 'Watching an item', item.name);
      return next;
    });
  }

  function setWatchMax(key: string, max: number | null) {
    setWatchlist((previous) => {
      const next = previous.map((entry) => (entry.key === key ? { ...entry, max } : entry));
      saveWatch(next);
      return next;
    });
  }

  function categoriseMany(keys: string[], category: CategoryId) {
    for (const key of keys) spend.setOverride(key, category);
    logInfo('Categories applied', `${keys.length} merchant${keys.length === 1 ? '' : 's'} → ${category}`);
  }

  async function setPin(pin: string) {
    newPinSalt();
    const config: LockConfig = { hash: await hashPin(pin), addedAt: Date.now() };
    saveLock(config);
    setLock(config);
    try {
      sessionStorage.setItem('spendlens:unlocked', '1');
    } catch {
      /* the lock still works; it will just ask again after a reload */
    }
    setUnlocked(true);
  }

  function removePin() {
    saveLock(null);
    setLock(null);
    setUnlocked(true);
    logInfo('App lock removed', 'The PIN is no longer asked for');
  }

  async function pushReceipts() {
    if (!settings.proxyUrl) {
      setView('settings');
      return;
    }
    const pending = unsentReceipts(receipts);
    if (pending.length === 0) {
      logInfo(`Receipt lines sent to “${PRICING_TAB}”`, `Nothing new to send — all ${receipts.length} lines already went`);
      return;
    }
    try {
      const count = await appendPrices(
        { url: settings.proxyUrl, token: settings.proxyToken },
        pending.map((entry) => ({
          day: entry.day,
          item: entry.item,
          store: entry.store,
          price: entry.price,
          category: itemCategories[entry.item.toUpperCase()] ?? '',
        })),
      );
      // Only the lines that actually went are marked, so a failed send can be retried.
      setReceipts((previous) => {
        const next = markReceiptsPushed(previous, pending.map((entry) => entry.id));
        saveReceipts(next);
        return next;
      });
      logInfo(
        `Receipt lines sent to “${PRICING_TAB}”`,
        `${pending.length} new · ${receipts.length - pending.length} already sent · ${count} rows appended`,
      );
    } catch (cause) {
      logError('Sending the receipt lines failed', cause instanceof Error ? cause.message : String(cause));
      setLogsOpen(true);
    }
  }

  useEffect(() => subscribeLogs(() => setLogsVersion((value) => value + 1)), []);

  // Keeps "12s ago" honest without re-rendering the analytics.
  useEffect(() => {
    const id = window.setInterval(() => setTick((value) => value + 1), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [view]);

  useEffect(() => {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({ view, month }));
    } catch {
      /* a full quota must not break navigation */
    }
  }, [view, month]);

  // 1–8 switch tabs, / jumps to the search box. Nothing fires while you are typing.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      // Ctrl/⌘ K opens the search from anywhere, including inside a field.
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === '/') {
        event.preventDefault();
        setView('activity');
        window.setTimeout(() => document.getElementById('activity-search')?.focus(), 60);
        return;
      }
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < NAV.length) {
        event.preventDefault();
        setView(NAV[index].id);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /**
   * Android's back gesture is the detail that decides whether an app feels
   * native: it closes whatever is open (search, More, logs, a sheet), then goes
   * back to the first screen, and only leaves the app when nothing is left.
   * The handler is kept in a ref so the listener is registered once.
   */
  const closeTopLayer = useRef<() => boolean>(() => false);
  useEffect(() => {
    closeTopLayer.current = () => {
      if (searchOpen) {
        setSearchOpen(false);
        return true;
      }
      if (moreOpen) {
        setMoreOpen(false);
        return true;
      }
      if (logsOpen) {
        setLogsOpen(false);
        return true;
      }
      if (captureOpen) {
        setCaptureOpen(false);
        return true;
      }
      if (reportOpen) {
        setReportOpen(false);
        return true;
      }
      if (catTarget) {
        setCatTarget(null);
        return true;
      }
      if (pricingFocus) {
        setPricingFocus(null);
        return true;
      }
      if (view !== 'overview') {
        setView('overview');
        return true;
      }
      return false;
    };
  }, [searchOpen, moreOpen, logsOpen, captureOpen, reportOpen, catTarget, pricingFocus, view]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void NativeApp.addListener('backButton', () => {
      if (closeTopLayer.current()) return;
      void NativeApp.exitApp();
    }).then((handle) => {
      remove = () => void handle.remove();
    });
    return () => remove?.();
  }, []);

  // A native shell can come back without a visibility change; re-read the sheet
  // so the app is not showing yesterday's rows. useSpend skips a read younger
  // than 15 s, so a duplicate event costs nothing.
  const refreshRef = useRef(spend.refresh);
  useEffect(() => {
    refreshRef.current = spend.refresh;
  });
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void NativeApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refreshRef.current();
    }).then((handle) => {
      remove = () => void handle.remove();
    });
    return () => remove?.();
  }, []);

  const analysis = useMemo(
    () => analyse(ledger.transactions, overrides, month, settings.currency, rules),
    [ledger.transactions, overrides, month, settings.currency, rules],
  );

  // A remembered month that no longer has rows would show an empty screen; fall back to All time.
  useEffect(() => {
    if (month !== 'all' && !analysis.months.some((row) => row.month === month)) setMonth('all');
  }, [analysis.months, month]);

  const budgetMonth = month === 'all' ? currentMonth() : month;
  const budgetView = useMemo(
    () => analyse(ledger.transactions, overrides, budgetMonth, settings.currency, rules),
    [ledger.transactions, overrides, budgetMonth, settings.currency, rules],
  );
  const budget = useMemo(
    () => budgetSummary(budgetMonth, budgetView.categories, settings.budgets),
    [budgetMonth, budgetView.categories, settings.budgets],
  );

  const subscriptions = useMemo(
    () => findSubscriptions(ledger.transactions, overrides, rules),
    [ledger.transactions, overrides, rules],
  );

  const searchItems = useMemo(
    () =>
      cachedPriceItems(
        receipts.map((entry) => ({
          item: entry.item,
          price: entry.price,
          qty: entry.qty,
          store: entry.store,
          day: entry.day,
        })),
        itemCategories,
      ),
    [receipts, itemCategories],
  );

  const merchants = useMemo(() => {
    const map = new Map<string, { key: string; name: string; count: number }>();
    for (const txn of ledger.transactions) {
      if (txn.declined) continue;
      const row = map.get(txn.key) ?? { key: txn.key, name: txn.merchant, count: 0 };
      row.count += 1;
      map.set(txn.key, row);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [ledger.transactions]);

  const statementSummary = useMemo(() => {
    if (ledger.coverage.length === 0) return null;
    const starts = ledger.coverage.map((entry) => entry.start).sort();
    const ends = ledger.coverage.map((entry) => entry.end).sort();
    return { count: ledger.coverage.length, first: starts[0], last: ends[ends.length - 1] };
  }, [ledger.coverage]);

  /** A merchant target built from the whole ledger, not just the visible month. */
  function categoriseMerchant(key: string) {
    const rows = ledger.transactions.filter((txn) => txn.key === key && !txn.declined);
    if (rows.length === 0) return;
    setCatTarget({
      key,
      name: rows[0].merchant,
      count: rows.length,
      total: rows.reduce((sum, txn) => sum + txn.amount, 0),
      category: categoryOf(rows[0], overrides, rules),
    });
  }

  function openMerchant(key: string) {
    setMerchantFilter(key);
    setCategoryFilter('all');
    setQuery('');
    setView('activity');
  }

  function openCategory(id: CategoryId) {
    setCategoryFilter(id);
    setMerchantFilter(null);
    setQuery('');
    setView('activity');
  }

  /**
   * Pinned cards live in the settings record, so they survive a reload. Overview
   * and Breakdown keep separate lists: the same store, one array each.
   */
  function togglePinned(list: 'pinnedWidgets' | 'pinnedBreakdown', id: string) {
    const current = settings[list] ?? [];
    const next = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
    spend.updateSettings({ [list]: next } as Partial<Settings>);
  }


  function openReceiptReader() {
    setReceiptPrompt((previous) => previous + 1);
    setView('pricing');
  }

  async function pushCaptures() {
    if (!settings.proxyUrl) {
      setView('settings');
      return;
    }
    try {
      const count = await appendTransactions(
        { url: settings.proxyUrl, token: settings.proxyToken },
        spend.captures,
      );
      logInfo('Captures sent to the sheet', `${count} rows appended`);
    } catch (cause) {
      logError('Sending captures failed', cause instanceof Error ? cause.message : String(cause));
      setLogsOpen(true);
    }
  }

  const status = (() => {
    if (syncing) return { dot: 'bg-sky-400', text: 'Syncing…' };
    if (phase === 'error') return { dot: 'bg-rose-400', text: `Sync failed · ${relativeTime(fetchedAt)} old` };
    if (source === 'live') return { dot: 'bg-emerald-400', text: `Live · ${relativeTime(fetchedAt)}` };
    if (source === 'cache') return { dot: 'bg-amber-400', text: `Saved copy · ${relativeTime(fetchedAt)}` };
    return { dot: 'bg-violet-400', text: `Snapshot · ${relativeTime(fetchedAt)}` };
  })();

  const errors = errorCount();
  const monthText = month === 'all' ? 'All time' : monthLabel(month);

  if (lock && !unlocked) {
    return (
      <Suspense fallback={null}>
        <LockScreen
          onUnlock={() => {
            try {
              sessionStorage.setItem('spendlens:unlocked', '1');
            } catch {
              /* the PIN was right; the session flag is only a convenience */
            }
            setUnlocked(true);
          }}
          onForgot={removePin}
        />
      </Suspense>
    );
  }

  return (
    <div className="app-shell">
      <div className="flex">
        <aside className="rail">
          <div className="flex items-center gap-3 px-1">
            <span className="brand-mark">
              <Mark />
            </span>
            <div>
              <p className="text-[15px] font-semibold leading-tight text-white">SpendLens</p>
              <p className="text-[11px] text-white/35">spending, explained</p>
            </div>
          </div>

          <nav className="flex flex-col gap-1">
            {NAV.map((item, index) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`rail-item ${view === item.id ? 'rail-item-active' : ''}`}
                  aria-current={view === item.id ? 'page' : undefined}
                  title={`${item.label} (${index + 1})`}
                >
                  <Icon size={17} strokeWidth={1.8} />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="mt-auto space-y-3">
            <div className="rounded-2xl border border-white/7 bg-white/[0.025] p-3">
              <div className="flex items-center gap-2">
                <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                <span className="text-[11.5px] text-white/65">{status.text}</span>
              </div>
              <p className="mt-1.5 text-[10.5px] leading-snug text-white/30">
                {ledger.transactions.length} rows · {ledger.statements.length} statements · {settings.currency}
              </p>
              <button
                type="button"
                onClick={() => void spend.refresh()}
                disabled={syncing}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/10 py-1.5 text-[11.5px] text-white/70 transition hover:bg-white/5 disabled:opacity-50"
              >
                <RefreshCw size={12} className={syncing ? 'spin' : ''} />
                Sync now
              </button>
            </div>

            <button type="button" onClick={() => setLogsOpen(true)} className="rail-item">
              <ScrollText size={17} strokeWidth={1.8} />
              Logs
              {errors > 0 && (
                <span className="ml-auto rounded-full bg-rose-400/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200">
                  {errors}
                </span>
              )}
            </button>
            <p className="px-1 text-[10px] text-white/20">
              v{__APP_VERSION__} · {window.spendlens?.isDesktop ? 'desktop' : 'app'}
            </p>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="app-header sticky top-0 z-20 border-b border-white/6 bg-[#06070e]/80 backdrop-blur-2xl">
            <div className="page-shell px-4 py-3.5 lg:px-8 lg:py-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="brand-mark h-8 w-8 rounded-xl lg:hidden">
                    <Mark />
                  </span>
                  <div className="min-w-0">
                    <h1 className="truncate text-[16px] font-semibold tracking-tight text-white lg:text-[17px]">
                      {TITLES[view]}
                    </h1>
                    {/* The sync state used to be a pill hidden below 640px, so a
                        phone never showed whether it was live. */}
                    <p className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-white/40">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dot}`} />
                      <span className="truncate">
                        <span className="sm:hidden">{status.text} · </span>
                        {/* On a phone the period is the dropdown on the next line;
                            naming it here too printed "All time" twice. */}
                        <span className="hidden lg:inline">{monthText} · </span>
                        {analysis.count} payments
                        {phase === 'error' ? ' · showing the last good read' : ''}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span
                    className="hidden items-center gap-2 rounded-full border border-white/8 bg-white/[0.03] px-3 py-1.5 text-[11.5px] text-white/65 sm:inline-flex"
                    title={spend.error ?? `Last read ${new Date(fetchedAt).toLocaleString('en-GB')}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${status.dot}`} />
                    {status.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    className="btn px-2.5 py-2"
                    aria-label="Search everything"
                    title="Search items, shops, merchants, months (Ctrl/⌘ K)"
                  >
                    <Search size={15} />
                  </button>
                  {/* Wrapper, not `hidden` on the buttons themselves: .btn sets
                      display:inline-flex after the utilities and would win. */}
                  <div className="hidden items-center gap-1.5 sm:flex">
                    <button
                      type="button"
                      onClick={() => setCaptureOpen(true)}
                      className="btn px-2.5 py-2"
                      aria-label="Add a transaction"
                      title="Add a transaction (type it in or paste a bank alert)"
                    >
                      <Camera size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportOpen(true)}
                      className="btn px-2.5 py-2"
                      aria-label="Monthly report"
                      title="Monthly report (print or save as PDF)"
                    >
                      <FileText size={15} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void spend.refresh()}
                    disabled={syncing}
                    className="btn px-2.5 py-2"
                    aria-label="Sync now"
                    title="Sync now"
                  >
                    <RefreshCw size={15} className={syncing ? 'spin' : ''} />
                  </button>
                  <div className="hidden items-center gap-1.5 sm:flex">
                    <button
                      type="button"
                      onClick={() => setLogsOpen(true)}
                      className="btn relative px-2.5 py-2"
                      aria-label="Open logs"
                      title="Open logs"
                    >
                      <ScrollText size={15} />
                      {errors > 0 && (
                        <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                          {errors}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Phone/tablet: the period is a dropdown on its own line — the
                  old strip of month pills needed a sideways swipe that cut the
                  next month off, and it never showed the year. Desktop keeps
                  the strip; it uses the header's width well. */}
              <div className="mt-2.5 lg:hidden">
                <PeriodMenu month={month} current={monthText} months={analysis.months} onSelect={setMonth} />
              </div>
              <div className="no-scrollbar mt-3 hidden items-center gap-1.5 overflow-x-auto pb-0.5 lg:flex">
                <Pill active={month === 'all'} onClick={() => setMonth('all')}>
                  All time
                </Pill>
                {analysis.months.map((row) => (
                  <Pill
                    key={row.month}
                    active={month === row.month}
                    onClick={() => setMonth(row.month)}
                    title={row.label}
                  >
                    {row.shortLabel}
                    <span className="tnum text-[10px] opacity-50">{compact(row.total)}</span>
                  </Pill>
                ))}
              </div>
            </div>
          </header>

          <main className="page-shell px-4 pb-28 pt-4 lg:px-8 lg:pb-10 lg:pt-6">
            <UpdateBanner updates={updates} onDetails={() => setView('settings')} />

            {phase === 'error' && (
              <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-4 py-3">
                <TriangleAlert size={16} className="shrink-0 text-amber-200" />
                <p className="min-w-0 flex-1 text-[12.5px] leading-snug text-amber-100/90">
                  {spend.error ?? 'The live read failed.'} The statements and the saved copy are still on screen,{' '}
                  {relativeTime(fetchedAt)} old — nothing was replaced by an estimate.
                </p>
                <button type="button" className="btn shrink-0" onClick={() => void spend.refresh()} disabled={syncing}>
                  <RefreshCw size={13} className={syncing ? 'spin' : ''} />
                  Retry
                </button>
              </div>
            )}

            {view === 'overview' && (
              <Overview
                analysis={analysis}
                budget={budget}
                currency={settings.currency}
                monthlyIncome={settings.monthlyIncome}
                monthLabelText={monthText}
                budgetMonthLabel={monthLabel(budgetMonth)}
                statementSummary={statementSummary}
                receiptStats={{ lines: receipts.length, unsent: unsentReceipts(receipts).length }}
                pinned={settings.pinnedWidgets ?? []}
                hidden={settings.hiddenWidgets ?? []}
                onTogglePin={(id) => togglePinned('pinnedWidgets', id)}
                onMerchant={openMerchant}
                onCategory={openCategory}
                onCategorise={categoriseMerchant}
                onEditBudgets={() => setView('settings')}
                onOpenReview={() => setView('review')}
                onOpenReceipt={openReceiptReader}
              />
            )}
            {view === 'months' && (
              <Suspense fallback={null}><MonthlySheet
                transactions={ledger.transactions}
                overrides={overrides}
                rules={rules}
                currency={settings.currency}
                activeMonth={month}
                subscriptions={subscriptions}
                onOpenMonth={(picked) => {
                  setMonth(picked);
                  setView('overview');
                }}
              /></Suspense>
            )}
            {view === 'breakdown' && (
              <Breakdown
                analysis={analysis}
                subscriptions={subscriptions}
                currency={settings.currency}
                pinned={settings.pinnedBreakdown ?? []}
                hidden={settings.hiddenBreakdown ?? []}
                onTogglePin={(id) => togglePinned('pinnedBreakdown', id)}
                onMerchant={openMerchant}
                onCategory={openCategory}
                onCategorise={categoriseMerchant}
              />
            )}
            {view === 'activity' && (
              <Activity
                analysis={analysis}
                currency={settings.currency}
                overrides={overrides}
                rules={rules}
                query={query}
                setQuery={setQuery}
                category={categoryFilter}
                setCategory={setCategoryFilter}
                merchant={merchantFilter}
                clearMerchant={() => setMerchantFilter(null)}
                onCategorise={categoriseMerchant}
                onRemoveCashSpend={spend.removeCashSpend}
              />
            )}
            {view === 'review' && (
              <Suspense fallback={null}><Review
                ledger={ledger}
                analysis={analysis}
                currency={settings.currency}
                captures={spend.captures}
                onCategorise={categoriseMerchant}
                onCapture={() => setCaptureOpen(true)}
                onRemoveCapture={spend.removeCapture}
                onPushCaptures={() => void pushCaptures()}
                canPush={Boolean(settings.proxyUrl)}
                onCategoriseMany={categoriseMany}
              /></Suspense>
            )}
            {view === 'pricing' && (
              <Suspense fallback={null}><PricingView
                sheetId={settings.sheetId}
                currency={settings.currency}
                lines={pricingLines}
                setLines={updateBasket}
                receipts={receipts}
                onAddReceipt={addReceipts}
                cashScanIds={spend.cashSpends.map((entry) => entry.scanId ?? '').filter(Boolean)}
                itemCategories={itemCategories}
                onSetCategory={setItemCategory}
                transactions={ledger.transactions}
                watchlist={watchlist}
                onToggleWatch={toggleWatch}
                onSetWatchMax={setWatchMax}
                canPush={Boolean(settings.proxyUrl)}
                onPushReceipts={() => void pushReceipts()}
                onOpenSettings={() => setView('settings')}
                openReceipt={receiptPrompt}
                focusKey={pricingFocus}
                onFocusHandled={() => setPricingFocus(null)}
              /></Suspense>
            )}
            {view === 'plan' && (
              <Suspense fallback={null}><PlanView
                ledger={ledger}
                overrides={overrides}
                rules={rules}
                settings={settings}
                currency={settings.currency}
                month={month}
                onUpdate={spend.updateSettings}
              /></Suspense>
            )}
            {view === 'settings' && (
              <Suspense fallback={null}><SettingsView
                spend={spend}
                onOpenLogs={() => setLogsOpen(true)}
                logsVersion={logsVersion}
                merchants={merchants}
                lock={lock}
                onSetPin={setPin}
                onRemovePin={removePin}
                updates={updates}
              /></Suspense>
            )}
          </main>

          <footer className="page-shell px-4 pb-28 text-[10.5px] leading-relaxed text-white/25 lg:px-8 lg:pb-8">
            SpendLens v{__APP_VERSION__} · built {new Date(__BUILD_TIME__).toLocaleDateString('en-GB')} ·{' '}
            {source === 'live' ? 'live from Google Sheets' : source === 'cache' ? 'saved copy on this device' : 'bundled snapshot'}{' '}
            · {ledger.statements.length} statements verified · {ledger.reconciliation.statementCount} statement rows
            {ledger.stats.declined > 0 && ` · ${ledger.stats.declined} declined attempt(s) excluded`}
          </footer>
        </div>
      </div>

      <nav className="bottom-bar" aria-label="Sections">
        {MOBILE_NAV.map((id) => {
          const item = NAV.find((entry) => entry.id === id)!;
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                tapFeedback();
                setView(item.id);
              }}
              className={`bottom-item ${view === item.id ? 'bottom-item-active' : ''}`}
              aria-current={view === item.id ? 'page' : undefined}
            >
              <Icon size={20} strokeWidth={1.8} />
              {item.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => {
            tapFeedback();
            setMoreOpen(true);
          }}
          className={`bottom-item ${MOBILE_NAV.includes(view) ? '' : 'bottom-item-active'}`}
          aria-expanded={moreOpen}
        >
          <Ellipsis size={20} strokeWidth={1.8} />
          More
        </button>
      </nav>

      <Suspense fallback={null}><MobileMore
        open={moreOpen}
        onPick={(id) => setView(id as View)}
        onClose={() => setMoreOpen(false)}
        destinations={NAV.filter((item) => !MOBILE_NAV.includes(item.id)).map((item) => ({
          id: item.id,
          label: item.label,
          hint: MORE_HINTS[item.id],
          icon: item.icon,
          active: view === item.id,
        }))}
        actions={[
          {
            label: 'Add a transaction',
            hint: 'Type it in (debit transfer) or paste the bank alert',
            icon: Camera,
            onSelect: () => setCaptureOpen(true),
          },
          {
            label: 'Monthly report',
            hint: 'Print or save the month as PDF',
            icon: FileText,
            onSelect: () => setReportOpen(true),
          },
          {
            label: 'Logs',
            hint: 'Every sync attempt and failure',
            icon: ScrollText,
            onSelect: () => setLogsOpen(true),
            badge: errors || undefined,
          },
        ]}
      /></Suspense>

      {catTarget && (
        <Suspense fallback={null}><CategoryMenu
          target={catTarget}
          currency={settings.currency}
          onPick={(category) => {
            spend.setOverride(catTarget.key, category);
            setCatTarget(null);
          }}
          onReset={() => {
            spend.setOverride(catTarget.key, '');
            setCatTarget(null);
          }}
          onClose={() => setCatTarget(null)}
        /></Suspense>
      )}

      <Suspense fallback={null}><SearchPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        items={searchItems}
        merchants={merchants}
        months={analysis.months}
        categories={CATEGORIES}
        currency={settings.currency}
        onPickItem={(key) => {
          setView('pricing');
          setPricingFocus(key);
        }}
        onPickMerchant={openMerchant}
        onPickMonth={(picked) => {
          setMonth(picked as MonthFilter);
          setView('overview');
        }}
        onPickCategory={openCategory}
      /></Suspense>

      {logsOpen && <Suspense fallback={null}><LogsDrawer onClose={() => setLogsOpen(false)} /></Suspense>}

      {captureOpen && (
        <Suspense fallback={null}><CaptureSheet
          currency={settings.currency}
          onAdd={(draft) => {
            spend.addCapture(draft);
          }}
          onClose={() => setCaptureOpen(false)}
        /></Suspense>
      )}

      {reportOpen && (
        <Suspense fallback={null}><ReportView
          analysis={analysis}
          budget={budget}
          subscriptions={subscriptions}
          currency={settings.currency}
          statementCount={ledger.statements.length}
          onClose={() => setReportOpen(false)}
        /></Suspense>
      )}
    </div>
  );
}

/** The mark: a lens over three descending bars. */
function Mark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="10.5" cy="10.5" r="6.2" stroke="currentColor" strokeWidth="1.9" />
      <path d="M15.2 15.2 20 20" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path d="M8 12.2v-2.4M10.5 12.2V7.6M13 12.2V9.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
