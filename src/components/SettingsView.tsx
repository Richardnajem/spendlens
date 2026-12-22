import { useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Pin,
  PinOff,
  RefreshCw,
  ScrollText,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SpendState } from '../lib/useSpend';
import { parseSheetInput } from '../lib/sheet';
import { clearCache, exportProfile, importProfile, type LockConfig } from '../lib/storage';
import { getLogs, error as logError, info as logInfo } from '../lib/logger';
import { DEFAULT_SHEET } from '../lib/sheet-config';
import { appendTransactions, pullProfile, pushProfile } from '../lib/proxy';
import { CATEGORIES } from '../lib/catalog';
import type { CategoryId } from '../lib/types';
import { money, relativeTime } from '../lib/format';
import { UPDATE_REPO } from '../lib/updates';
import type { UpdatesController } from '../lib/useUpdates';
import { Card, Empty } from './ui';
import { BREAKDOWN_WIDGETS, OVERVIEW_WIDGETS } from '../lib/widgets';

const SYNC_OPTIONS = [
  { value: 0, label: 'Manual only' },
  { value: 30, label: 'Every 30 seconds' },
  { value: 60, label: 'Every minute' },
  { value: 300, label: 'Every 5 minutes' },
  { value: 900, label: 'Every 15 minutes' },
];

export function SettingsView({
  spend,
  onOpenLogs,
  logsVersion,
  merchants,
  lock,
  onSetPin,
  onRemovePin,
  updates,
}: {
  spend: SpendState;
  onOpenLogs: () => void;
  logsVersion: number;
  merchants: Array<{ key: string; name: string; count: number }>;
  lock: LockConfig | null;
  onSetPin: (pin: string) => Promise<void>;
  onRemovePin: () => void;
  /** The shared update check, so Settings and the launch banner never disagree. */
  updates: UpdatesController;
}) {
  const { settings, updateSettings, ledger, source, fetchedAt, phase, syncing, refresh, overrides, clearOverrides } =
    spend;

  const [sourceInput, setSourceInput] = useState(
    `https://docs.google.com/spreadsheets/d/${settings.sheetId}/edit#gid=${settings.gid}`,
  );
  const [gidInput, setGidInput] = useState(settings.gid);
  const [currencyInput, setCurrencyInput] = useState(settings.currency);
  const [proxyInput, setProxyInput] = useState(settings.proxyUrl);
  const [tokenInput, setTokenInput] = useState(settings.proxyToken);
  const [rulePattern, setRulePattern] = useState('');
  const [ruleCategory, setRuleCategory] = useState<CategoryId>('dining');
  const [aliasFrom, setAliasFrom] = useState('');
  const [aliasTo, setAliasTo] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [updateTokenInput, setUpdateTokenInput] = useState(settings.updateToken ?? '');
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinNote, setPinNote] = useState<string | null>(null);
  const { update, checking, androidInstaller, installAllowed, installing, installPct } = updates;

  // Only ids this build knows: a pin left by a newer build is ignored here
  // rather than written back as an unlabelled row.
  const pinnedIds = (settings.pinnedWidgets ?? []).filter((id) => OVERVIEW_WIDGETS.some((widget) => widget.id === id));
  const unpinnedWidgets = OVERVIEW_WIDGETS.filter((widget) => !pinnedIds.includes(widget.id));
  const widgetLabel = (id: string) => OVERVIEW_WIDGETS.find((widget) => widget.id === id)?.label ?? id;

  function setPinnedWidgets(next: string[]) {
    updateSettings({ pinnedWidgets: next });
  }

  function movePinned(id: string, by: -1 | 1) {
    const index = pinnedIds.indexOf(id);
    const target = index + by;
    if (index < 0 || target < 0 || target >= pinnedIds.length) return;
    const next = [...pinnedIds];
    [next[index], next[target]] = [next[target], next[index]];
    setPinnedWidgets(next);
    setNote(`“${widgetLabel(id)}” is now number ${target + 1} on Overview.`);
  }

  const hiddenOverview = new Set(settings.hiddenWidgets ?? []);
  const hiddenBreakdown = new Set(settings.hiddenBreakdown ?? []);

  function toggleHidden(list: 'hiddenWidgets' | 'hiddenBreakdown', id: string, hide: boolean) {
    const current = settings[list] ?? [];
    const next = hide ? [...new Set([...current, id])] : current.filter((entry) => entry !== id);
    updateSettings({ [list]: next } as Partial<typeof settings>);
  }

  const recent = logsVersion >= 0 ? getLogs().slice(0, 4) : [];
  const overrideCount = Object.keys(overrides).length;
  const budgetTotal = Object.values(settings.budgets ?? {}).reduce((sum, value) => sum + Number(value ?? 0), 0);

  function saveSource(event: FormEvent) {
    event.preventDefault();
    const parsed = parseSheetInput(sourceInput);
    if (!parsed) {
      setFormError('That is not a Google Sheet link. Paste the full URL, or the id on its own.');
      return;
    }
    const gid = gidInput.trim();
    if (gid && !/^\d+$/.test(gid)) {
      setFormError('The tab id (gid) is the number after "gid=" in the link.');
      return;
    }
    setFormError(null);
    updateSettings({ sheetId: parsed.sheetId, gid: gid || parsed.gid });
    setSourceInput(`https://docs.google.com/spreadsheets/d/${parsed.sheetId}/edit#gid=${gid || parsed.gid}`);
    setNote('Saved — syncing from the new tab now.');
  }

  function setBudget(id: CategoryId, value: string) {
    const budgets = { ...(settings.budgets ?? {}) };
    const amount = Number(value);
    if (!value.trim() || !Number.isFinite(amount) || amount <= 0) delete budgets[id];
    else budgets[id] = amount;
    updateSettings({ budgets });
  }

  function downloadProfile() {
    const blob = new Blob([JSON.stringify(exportProfile(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `spendlens-profile-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    logInfo('Exported the profile', 'Categories, merges, rules, budgets, income, receipt lines, grocery categories, basket and watch list.');
  }

  async function uploadProfile(file: File) {
    try {
      const text = await file.text();
      const result = importProfile(JSON.parse(text));
      if (!result.ok) {
        setNote(result.detail);
        logError('Profile import refused', result.detail);
        return;
      }
      logInfo('Profile imported', result.detail);
      setNote(`${result.detail} Reloading to apply it.`);
      window.setTimeout(() => window.location.reload(), 900);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logError('Profile import failed', message);
      setNote(`Could not read that file: ${message}`);
    }
  }

  async function syncProfile(direction: 'push' | 'pull') {
    const cfg = { url: settings.proxyUrl, token: settings.proxyToken };
    try {
      if (direction === 'push') {
        await pushProfile(cfg, { overrides, aliases: spend.aliases, rules: spend.rules });
        setNote('Pushed your categories, merges and rules to the sheet.');
        logInfo('Profile pushed', 'Stored in the private endpoint.');
      } else {
        const profile = await pullProfile(cfg);
        const merged = importProfile({ version: 1, exportedAt: new Date().toISOString(), ...profile });
        setNote(merged.detail);
        logInfo('Profile pulled', merged.detail);
        if (merged.ok) window.setTimeout(() => window.location.reload(), 900);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logError(`Profile ${direction} failed`, message);
      setNote(message);
    }
  }

  async function sendCaptures() {
    try {
      const count = await appendTransactions(
        { url: settings.proxyUrl, token: settings.proxyToken },
        spend.captures,
      );
      setNote(`Sent ${count} capture${count === 1 ? '' : 's'} to the sheet.`);
      logInfo('Captures appended to the sheet', `${count} rows`);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logError('Sending captures failed', message);
      setNote(message);
    }
  }

  async function runUpdateCheck() {
    setNote(null);
    const result = await updates.check();
    if (result && result.status === 'available') setNote(`${result.latest} is available — the button below installs it.`);
  }

  /**
   * The phone's update: download the release APK and hand it to Android's
   * installer. The first time, Android needs the "install unknown apps" grant —
   * the controller sends the user straight to that screen rather than failing
   * silently.
   */
  async function installUpdate() {
    const message = await updates.install();
    if (message) setNote(message);
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Card title="Data source" hint="The tab SpendLens reads, and the currency label on every figure.">
        <form onSubmit={saveSource} className="space-y-3">
          <div>
            <label className="field-label" htmlFor="sheet-url">
              Sheet link or id
            </label>
            <input
              id="sheet-url"
              className="field"
              value={sourceInput}
              onChange={(event) => {
                setSourceInput(event.target.value);
                setNote(null);
              }}
              spellCheck={false}
              placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="sheet-gid">
                Tab id (gid)
              </label>
              <input
                id="sheet-gid"
                className="field"
                value={gidInput}
                onChange={(event) => setGidInput(event.target.value.replace(/[^0-9]/g, ''))}
                inputMode="numeric"
                placeholder={DEFAULT_SHEET.gid}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="currency">
                Currency label
              </label>
              <input
                id="currency"
                className="field"
                value={currencyInput}
                onChange={(event) => {
                  const clean = event.target.value.trim().toUpperCase().slice(0, 4);
                  setCurrencyInput(clean);
                  if (clean) updateSettings({ currency: clean });
                }}
                maxLength={4}
              />
            </div>
          </div>

          {formError && (
            <p className="rounded-xl border border-rose-400/25 bg-rose-400/10 px-3 py-2 text-[12px] text-rose-100">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary">
              Save and sync
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => {
                updateSettings({ sheetId: DEFAULT_SHEET.id, gid: DEFAULT_SHEET.gid });
                setSourceInput(`https://docs.google.com/spreadsheets/d/${DEFAULT_SHEET.id}/edit#gid=${DEFAULT_SHEET.gid}`);
                setGidInput(DEFAULT_SHEET.gid);
                setNote('Back to the sheet this app was built for.');
              }}
            >
              Reset to the original sheet
            </button>
          </div>
        </form>
      </Card>

      <Card
        title="Private endpoint (optional)"
        hint="Deploy integrations/apps-script so the sheet can stay unshared, captures can append, and your categories follow you between devices."
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="proxy-url">
              Apps Script web app URL
            </label>
            <input
              id="proxy-url"
              className="field"
              value={proxyInput}
              onChange={(event) => setProxyInput(event.target.value)}
              placeholder="https://script.google.com/macros/s/…/exec"
              spellCheck={false}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="proxy-token">
              Token (same as the script's TOKEN)
            </label>
            <input
              id="proxy-token"
              className="field"
              type="password"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="a long random string"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              updateSettings({ proxyUrl: proxyInput.trim(), proxyToken: tokenInput.trim() });
              setNote(proxyInput.trim() ? 'Saved. The next sync reads through the private endpoint.' : 'Cleared — reading the public CSV again.');
            }}
          >
            Save endpoint
          </button>
          <button type="button" className="btn" onClick={() => void syncProfile('push')} disabled={!settings.proxyUrl}>
            Push categories
          </button>
          <button type="button" className="btn" onClick={() => void syncProfile('pull')} disabled={!settings.proxyUrl}>
            Pull categories
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void sendCaptures()}
            disabled={!settings.proxyUrl || spend.captures.length === 0}
          >
            Send {spend.captures.length || ''} captures to the sheet
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-white/35">
          Without an endpoint the app reads the public CSV, captures stay on this device and categories live in this
          browser. Setup steps are in <code className="text-white/50">integrations/apps-script/README.md</code>.
        </p>
      </Card>

      <Card title="Budgets" hint={`Monthly figures per category${budgetTotal > 0 ? ` · ${money(budgetTotal, settings.currency)} planned` : ''}. Leave blank for no budget.`}>
        <div className="grid gap-2 sm:grid-cols-2">
          {CATEGORIES.map((category) => (
            <label key={category.id} className="flex items-center gap-2.5 rounded-xl border border-white/6 px-2.5 py-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: category.color }} />
              <span className="min-w-0 flex-1 truncate text-[12px] text-white/65">{category.label}</span>
              <input
                className="field w-[92px] px-2 py-1 text-right text-[12px]"
                type="number"
                min="0"
                step="50"
                inputMode="numeric"
                value={settings.budgets?.[category.id] ?? ''}
                onChange={(event) => setBudget(category.id, event.target.value)}
                aria-label={`${category.label} monthly budget`}
                placeholder="—"
              />
            </label>
          ))}
        </div>
      </Card>

      <Card
        title="Income (optional)"
        hint="A figure you type in, used only to show what is left after net spend. It is never read from the bank and never changes a total."
      >
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label className="field-label" htmlFor="monthly-income">
              Monthly income ({settings.currency})
            </label>
            <input
              id="monthly-income"
              className="field"
              type="number"
              min="0"
              step="100"
              inputMode="numeric"
              value={settings.monthlyIncome > 0 ? settings.monthlyIncome : ''}
              onChange={(event) => {
                const amount = Number(event.target.value);
                updateSettings({ monthlyIncome: Number.isFinite(amount) && amount > 0 ? amount : 0 });
              }}
              placeholder="leave blank if you would rather not"
            />
          </div>
          <p className="max-w-[320px] text-[11px] leading-relaxed text-white/35">
            Shown on the Overview for a single month only; “All time” has no meaningful income figure.
          </p>
        </div>
      </Card>

      <Card title="Keyword rules" hint="Your rules are checked before the built-in list. A rule matches any merchant key containing the text.">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <label className="field-label" htmlFor="rule-pattern">
              Contains
            </label>
            <input
              id="rule-pattern"
              className="field"
              value={rulePattern}
              onChange={(event) => setRulePattern(event.target.value.toUpperCase())}
              placeholder="e.g. CAREEM QUIK"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="rule-category">
              Category
            </label>
            <select
              id="rule-category"
              className="field"
              value={ruleCategory}
              onChange={(event) => setRuleCategory(event.target.value as CategoryId)}
            >
              {CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              spend.addRule(rulePattern, ruleCategory);
              setRulePattern('');
            }}
            disabled={!rulePattern.trim()}
          >
            Add rule
          </button>
        </div>

        {spend.rules.length > 0 && (
          <ul className="mt-3 divide-y divide-white/5">
            {spend.rules.map((rule) => (
              <li key={rule.id} className="flex items-center gap-2 py-1.5 text-[12px]">
                <span className="text-white/70">{rule.pattern}</span>
                <span className="text-white/25">→</span>
                <span className="text-white/50">{rule.category}</span>
                <button
                  type="button"
                  onClick={() => spend.removeRule(rule.id)}
                  className="ml-auto rounded-lg p-1.5 text-white/30 hover:bg-white/5 hover:text-rose-200"
                  aria-label="Remove rule"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Merge merchants" hint="The same shop sometimes appears under two names. Merge the shorter one into the longer and every row becomes one merchant.">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
          <select className="field" value={aliasFrom} onChange={(event) => setAliasFrom(event.target.value)} aria-label="Merchant to merge">
            <option value="">Merge this…</option>
            {merchants.map((merchant) => (
              <option key={merchant.key} value={merchant.key}>
                {merchant.name} ({merchant.count})
              </option>
            ))}
          </select>
          <select className="field" value={aliasTo} onChange={(event) => setAliasTo(event.target.value)} aria-label="Into this merchant">
            <option value="">…into this</option>
            {merchants.map((merchant) => (
              <option key={merchant.key} value={merchant.key}>
                {merchant.name} ({merchant.count})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!aliasFrom || !aliasTo || aliasFrom === aliasTo}
            onClick={() => {
              spend.setAlias(aliasFrom, aliasTo);
              setNote('Merged. The review lists and totals use the merged merchant now.');
              setAliasFrom('');
              setAliasTo('');
            }}
          >
            Merge
          </button>
        </div>

        {Object.keys(spend.aliases).length > 0 && (
          <ul className="mt-3 divide-y divide-white/5">
            {Object.entries(spend.aliases).map(([from, to]) => (
              <li key={from} className="flex items-center gap-2 py-1.5 text-[11.5px]">
                <span className="truncate text-white/60">{from}</span>
                <span className="text-white/25">→</span>
                <span className="truncate text-white/50">{to}</span>
                <button
                  type="button"
                  onClick={() => spend.removeAlias(from)}
                  className="ml-auto rounded-lg p-1.5 text-white/30 hover:bg-white/5 hover:text-rose-200"
                  aria-label="Remove merge"
                >
                  <Trash2 size={12} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Sync" hint="Live reads happen while the app is open and on screen.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="sync-interval">
              Refresh
            </label>
            <select
              id="sync-interval"
              className="field"
              value={settings.autoSyncSeconds}
              onChange={(event) => updateSettings({ autoSyncSeconds: Number(event.target.value) })}
            >
              {SYNC_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="field-label">Last state</p>
            <div className="rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2.5 text-[12.5px]">
              <p className="text-white/75">
                {phase === 'error'
                  ? 'The last read failed — showing the previous rows'
                  : source === 'live'
                    ? 'Live from the sheet'
                    : source === 'cache'
                      ? 'Saved copy on this device'
                      : 'Bundled snapshot'}
              </p>
              <p className="mt-0.5 text-[11px] text-white/35">
                {ledger.stats.parsed} sheet rows · {ledger.transactions.length} ledger rows · {relativeTime(fetchedAt)}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => void refresh()} disabled={syncing}>
            <RefreshCw size={14} className={syncing ? 'spin' : ''} />
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              clearCache();
              setNote('Cached copy cleared — the next sync writes a fresh one.');
            }}
          >
            <Trash2 size={14} />
            Clear cached copy
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-white/6 pt-3 text-[11.5px] sm:grid-cols-4">
          <Fact label="Sheet rows" value={String(ledger.stats.rows)} />
          <Fact label="Parsed" value={String(ledger.stats.parsed)} />
          <Fact label="Declined" value={String(ledger.stats.declined)} />
          <Fact label="No merchant" value={String(ledger.stats.unlabelled)} />
          <Fact label="Repeated rows" value={String(ledger.stats.repeats)} />
        </dl>
      </Card>

      <Card title="Statements" hint="Imported from PDFs and verified against each statement's own summary.">
        <dl className="grid grid-cols-2 gap-3 text-[11.5px] sm:grid-cols-3">
          <Fact label="Statements" value={String(ledger.statements.length)} />
          <Fact label="Rows" value={String(ledger.reconciliation.statementCount)} />
          <Fact label="Imported" value={relativeTime(new Date(ledger.generatedAt).getTime())} />
        </dl>
        <p className="mt-3 text-[11px] leading-relaxed text-white/35">
          Drop new monthly PDFs into <code className="text-white/50">statements/</code> and run{' '}
          <code className="text-white/50">npm run statements</code>; duplicates are skipped and a statement that does
          not match its printed totals is refused.
        </p>
      </Card>

      <Card
        title="App lock"
        hint="A PIN asks for four to eight digits each time the app opens on this device. It keeps a casual look out — it is not encryption."
        action={lock ? <span className="chip border-emerald-300/25 bg-emerald-300/10 text-emerald-100">on</span> : <span className="chip">off</span>}
      >
        {lock ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 text-[12px] leading-snug text-white/50">
              Set {relativeTime(lock.addedAt)}. The rows behind the PIN stay in plain storage on this device — the PIN
              only keeps the app closed.
            </p>
            <button type="button" className="btn" onClick={onRemovePin}>
              <Trash2 size={13} />
              Remove the lock
            </button>
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <label className="block">
              <span className="field-label">PIN (4–8 digits)</span>
              <input
                className="field tnum"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={pinDraft}
                onChange={(event) => setPinDraft(event.target.value.replace(/\D/g, ''))}
              />
            </label>
            <label className="block">
              <span className="field-label">Again</span>
              <input
                className="field tnum"
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={pinConfirm}
                onChange={(event) => setPinConfirm(event.target.value.replace(/\D/g, ''))}
              />
            </label>
            <button
              type="button"
              className="btn btn-primary self-end"
              disabled={pinDraft.length < 4 || pinDraft !== pinConfirm}
              onClick={() => {
                void (async () => {
                  await onSetPin(pinDraft);
                  setPinDraft('');
                  setPinConfirm('');
                  setPinNote('The lock is on. It will ask for this PIN when the app opens.');
                  logInfo('App lock turned on', 'A PIN is now asked when the app opens');
                })();
              }}
            >
              Set PIN
            </button>
          </div>
        )}
        {pinDraft.length > 0 && pinDraft.length < 4 && (
          <p className="mt-2 text-[11px] text-amber-100/80">A PIN needs at least four digits.</p>
        )}
        {pinNote && <p className="mt-2 text-[11.5px] text-emerald-200/80">{pinNote}</p>}
      </Card>

      <Card
        title="Move your setup"
        hint="Everything you have taught the app as one file — categories, merges, rules, budgets, income, scanned receipt lines, grocery categories, the basket and the watch list."
      >
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={downloadProfile}>
            <Download size={14} />
            Export profile
          </button>
          <label className="btn cursor-pointer">
            <Upload size={14} />
            Import profile
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadProfile(file);
                event.target.value = '';
              }}
            />
          </label>
        </div>
        {overrideCount > 0 && (
          <button type="button" className="btn mt-2" onClick={clearOverrides}>
            Reset all manual categories ({overrideCount})
          </button>
        )}
        {note && (
          <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[12px] text-white/60">
            {note}
          </p>
        )}
      </Card>

      <Card
        title="Logs"
        hint="Every sync attempt and every failure is recorded here — nothing is console-only."
        action={
          <button type="button" className="pill" onClick={onOpenLogs}>
            <ScrollText size={12} />
            Open the log
          </button>
        }
      >
        {recent.length === 0 ? (
          <Empty>Nothing logged yet.</Empty>
        ) : (
          <ul className="space-y-2">
            {recent.map((entry) => (
              <li key={entry.id} className="flex gap-2.5 text-[12px]">
                <span
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    entry.level === 'error' ? 'bg-rose-400' : entry.level === 'warn' ? 'bg-amber-400' : 'bg-sky-400'
                  }`}
                />
                <span className="min-w-0">
                  <span className="text-white/75">{entry.message}</span>
                  {entry.detail && <span className="text-white/35"> — {entry.detail}</span>}
                  <span className="ml-1.5 text-white/25">({relativeTime(entry.at)})</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card
        title="Updates"
        hint={`Compares this build with the newest release on github.com/${UPDATE_REPO}. With automatic checks on, it does that quietly at launch, when the app comes back to the front, and every six hours. On Android it downloads the release APK and opens the installer, so an update needs no re-install by hand; the web and desktop builds report and link to the release.`}
        action={
          <button type="button" className="pill" onClick={() => void runUpdateCheck()} disabled={checking}>
            <RefreshCw size={12} className={checking ? 'spin' : ''} />
            {checking ? 'Checking…' : 'Check'}
          </button>
        }
      >
        <div className="grid gap-3 sm:grid-cols-[auto_1fr]">
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/30">This build</p>
            <p className="tnum mt-1 text-[15px] font-semibold text-white/85">v{__APP_VERSION__}</p>
            <p className="mt-0.5 text-[11px] text-white/35">{new Date(__BUILD_TIME__).toLocaleDateString('en-GB')}</p>
          </div>
          <div className="min-w-0">
            <label className="field-label" htmlFor="update-token">
              GitHub token (optional — only needed if the releases repository is private)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="update-token"
                className="field min-w-[180px] flex-1"
                type="password"
                value={updateTokenInput}
                onChange={(event) => setUpdateTokenInput(event.target.value)}
                placeholder="read-only token for the update check"
                spellCheck={false}
              />
              <button
                type="button"
                className="btn"
                onClick={() => {
                  updateSettings({ updateToken: updateTokenInput.trim() });
                  setNote(updateTokenInput.trim() ? 'Update token saved on this device.' : 'Update token cleared.');
                }}
              >
                Save token
              </button>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-white/30">
              Stored only in this device's localStorage. Without it GitHub answers 404 for a private repository and the
              check says so instead of guessing.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={settings.autoUpdate !== false}
          onClick={() => {
            const next = settings.autoUpdate === false;
            updateSettings({ autoUpdate: next });
            setNote(next ? 'Automatic update checks are on.' : 'Automatic update checks are off — use Check.');
          }}
          className="mt-3 flex w-full items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left active:bg-white/[0.06]"
        >
          <span
            aria-hidden
            className={`relative h-6 w-10 shrink-0 rounded-full transition ${
              settings.autoUpdate !== false ? 'bg-violet-400/80' : 'bg-white/15'
            }`}
          >
            <span
              className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                settings.autoUpdate !== false ? 'left-[18px]' : 'left-0.5'
              }`}
            />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-white/85">Check automatically</span>
            <span className="block text-[11px] leading-snug text-white/40">
              At launch and when the app returns after an hour away. It only downloads when you press the button.
            </span>
          </span>
        </button>

        {update && (
          <div
            className={`mt-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-[12px] ${
              update.status === 'available'
                ? 'border-amber-300/25 bg-amber-300/[0.07] text-amber-100/90'
                : update.status === 'current'
                  ? 'border-emerald-300/25 bg-emerald-300/[0.06] text-emerald-100/90'
                  : 'border-white/10 bg-white/[0.03] text-white/60'
            }`}
          >
            {update.status === 'current' && <CheckCircle2 size={14} className="shrink-0" />}
            {/* Full width on a phone: the message, the button and the age in one
                row pushed "just now" off the right edge at 412 px. */}
            <span className="w-full min-w-0 basis-full sm:w-auto sm:basis-auto sm:flex-1">{update.message}</span>
            {update.status === 'available' && androidInstaller && update.apkUrl && (
              <button
                type="button"
                className="btn btn-primary shrink-0 px-3 py-1.5 text-[12px]"
                onClick={() => void installUpdate()}
                disabled={installing}
              >
                <Download size={13} className={installing ? 'spin' : ''} />
                {installing
                  ? installPct === null
                    ? 'Downloading…'
                    : `${Math.round(installPct * 100)}%`
                  : installAllowed
                    ? `Update to ${update.latest}`
                    : 'Allow installs'}
              </button>
            )}
            {/* Not on the APK: there the update button installs it, and a link
                would navigate the WebView away from the app. */}
            {update.url && !androidInstaller && (
              <a href={update.url} target="_blank" rel="noreferrer" className="btn shrink-0 px-2.5 py-1 text-[11.5px]">
                <Download size={12} />
                Open release
              </a>
            )}
            <span className="text-[10.5px] text-white/30">{relativeTime(update.checkedAt)}</span>
          </div>
        )}

        {installing && installPct !== null && (
          <div className="meter mt-2" aria-label="Download progress">
            <span style={{ width: `${Math.round(installPct * 100)}%`, background: 'linear-gradient(90deg,#8b5cf6,#22d3ee)' }} />
          </div>
        )}

        {update?.status === 'available' && androidInstaller && !installAllowed && (
          <p className="mt-2 text-[11px] leading-relaxed text-white/40">
            Android asks for “Install unknown apps” the first time. SpendLens opens that screen for you; turn it on
            for SpendLens only, then press the update button again.
          </p>
        )}
      </Card>

      <Card
        title="Widgets on each screen"
        hint="Switch any widget on or off. A hidden widget is not drawn on Overview or Breakdown; turn it back on here at any time."
        action={<span className="chip">Show / hide</span>}
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/30">Overview widgets</p>
            <ul className="mt-2 space-y-1.5">
              {OVERVIEW_WIDGETS.map((widget) => {
                const hidden = hiddenOverview.has(widget.id);
                return (
                  <li key={widget.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
                    <span className={`min-w-0 flex-1 truncate text-[12.5px] ${hidden ? 'text-white/35 line-through' : 'text-white/80'}`}>
                      {widget.label}
                    </span>
                    <button
                      type="button"
                      className={`pill shrink-0 ${hidden ? '' : 'pill-active'}`}
                      onClick={() => toggleHidden('hiddenWidgets', widget.id, !hidden)}
                      aria-pressed={!hidden}
                    >
                      {hidden ? 'Off' : 'On'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/30">Breakdown widgets</p>
            <ul className="mt-2 space-y-1.5">
              {BREAKDOWN_WIDGETS.map((widget) => {
                const hidden = hiddenBreakdown.has(widget.id);
                return (
                  <li key={widget.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/8 bg-white/[0.02] px-3 py-2">
                    <span className={`min-w-0 flex-1 truncate text-[12.5px] ${hidden ? 'text-white/35 line-through' : 'text-white/80'}`}>
                      {widget.label}
                    </span>
                    <button
                      type="button"
                      className={`pill shrink-0 ${hidden ? '' : 'pill-active'}`}
                      onClick={() => toggleHidden('hiddenBreakdown', widget.id, !hidden)}
                      aria-pressed={!hidden}
                    >
                      {hidden ? 'Off' : 'On'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </Card>

      <Card
        title="Pinned widgets"
        hint="The same list the Overview uses. Hold a card there (or right-click it) to pin it; reorder the pinned ones here, or unpin one. Breakdown keeps its own pins — hold a card on that screen."
        action={<span className="chip">{pinnedIds.length} pinned</span>}
      >
        {pinnedIds.length === 0 ? (
          <Empty>Nothing pinned yet — hold any card on the Overview.</Empty>
        ) : (
          <ol className="space-y-2">
            {pinnedIds.map((id, index) => (
              <li
                key={id}
                className="flex items-center gap-1.5 rounded-xl border border-white/8 bg-white/[0.03] px-2.5 py-1.5"
              >
                <span className="tnum w-5 shrink-0 text-center text-[11px] text-white/30">{index + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-white/80">{widgetLabel(id)}</span>
                <button
                  type="button"
                  className="pin-step"
                  onClick={() => movePinned(id, -1)}
                  disabled={index === 0}
                  aria-label={`Move ${widgetLabel(id)} up`}
                  title="Move up"
                >
                  <ChevronUp size={15} />
                </button>
                <button
                  type="button"
                  className="pin-step"
                  onClick={() => movePinned(id, 1)}
                  disabled={index === pinnedIds.length - 1}
                  aria-label={`Move ${widgetLabel(id)} down`}
                  title="Move down"
                >
                  <ChevronDown size={15} />
                </button>
                <button
                  type="button"
                  className="pin-step text-rose-200/70 hover:text-rose-200"
                  onClick={() => {
                    setPinnedWidgets(pinnedIds.filter((entry) => entry !== id));
                    setNote(`“${widgetLabel(id)}” unpinned. It is back in its usual place.`);
                  }}
                  aria-label={`Unpin ${widgetLabel(id)}`}
                  title="Unpin"
                >
                  <PinOff size={15} />
                </button>
              </li>
            ))}
          </ol>
        )}

        {unpinnedWidgets.length > 0 && (
          <div className="mt-3">
            <p className="text-[10px] uppercase tracking-[0.12em] text-white/30">Pin another</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {unpinnedWidgets.map((widget) => (
                <button
                  key={widget.id}
                  type="button"
                  className="pill"
                  onClick={() => {
                    setPinnedWidgets([...pinnedIds, widget.id]);
                    setNote(`“${widget.label}” pinned to the top of Overview.`);
                  }}
                >
                  <Pin size={11} />
                  {widget.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title="About" hint="What this build is, and what it will not do.">
        <dl className="grid grid-cols-2 gap-3 text-[11.5px] sm:grid-cols-3">
          <Fact label="Version" value={__APP_VERSION__} />
          <Fact label="Built" value={new Date(__BUILD_TIME__).toLocaleString('en-GB')} />
          <Fact label="Shell" value={shellName()} />
        </dl>
        <p className="mt-4 text-[12px] leading-relaxed text-white/45">
          SpendLens reads the statements and the sheet and does the arithmetic. It never invents a figure: a declined
          attempt is excluded and stated, a merchant no rule matches waits in “Needs a category”, a refund is money
          back and a card payment is settlement — not income. Subscription dates are the observed cadence, not a
          forecast.
        </p>
      </Card>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-[0.12em] text-white/30">{label}</dt>
      <dd className="tnum mt-1 text-[12px] text-white/75">{value}</dd>
    </div>
  );
}

function shellName(): string {
  if (typeof window !== 'undefined' && window.spendlens?.isDesktop) return 'Electron desktop';
  if (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)) return 'Android app';
  return 'Web';
}

