import { SheetError } from './sheet';
import type { CapturedTxn } from './types';
import type { CustomRule, Overrides } from './storage';

/**
 * Talks to the optional Apps Script endpoint (`integrations/apps-script/`).
 *
 * The POST body is sent as `text/plain` on purpose: that keeps the browser from
 * sending a CORS preflight, which Apps Script web apps cannot answer. The script
 * parses the JSON body itself.
 */
export interface ProxyCfg {
  url: string;
  token: string;
}

async function post<T>(cfg: ProxyCfg, payload: Record<string, unknown>): Promise<T> {
  const url = cfg.url.trim();
  if (!url) throw new SheetError('No private endpoint is set in Settings.');
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ token: cfg.token, ...payload }),
  });
  if (!response.ok) {
    throw new SheetError(`The private endpoint answered ${response.status}.`);
  }
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SheetError(
      'The private endpoint did not return JSON — check that the Apps Script deployment is the latest version.',
    );
  }
  const result = parsed as { ok?: boolean; error?: string };
  if (result.ok === false) throw new SheetError(result.error || 'The private endpoint refused the request.');
  return parsed as T;
}

export async function appendTransactions(cfg: ProxyCfg, rows: CapturedTxn[]): Promise<number> {
  const result = await post<{ appended?: number }>(cfg, {
    action: 'append',
    rows: rows.map((row) => ({
      date: `${row.day} ${row.time ?? '00:00'}`,
      source: row.merchant,
      amount: row.amount,
      note: row.declined ? 'declined' : row.kind,
    })),
  });
  return result.appended ?? rows.length;
}

/**
 * Writes confirmed receipt lines into the grocery price log, one row per line —
 * Date | Item | Store | Price | Category, the tab's own order and no header.
 */
export async function appendPrices(
  cfg: ProxyCfg,
  rows: Array<{ day: string | null; item: string; store: string; price: number; category: string }>,
): Promise<number> {
  const result = await post<{ appended?: number }>(cfg, {
    action: 'pricingAppend',
    rows: rows.map((row) => ({
      date: row.day ?? '',
      item: row.item,
      store: row.store,
      price: row.price,
      category: row.category,
    })),
  });
  return result.appended ?? rows.length;
}

export async function pushProfile(
  cfg: ProxyCfg,
  profile: Record<string, unknown> & { overrides: Overrides; aliases: Record<string, string>; rules: CustomRule[] },
): Promise<void> {
  await post(cfg, { action: 'profilePut', profile });
}

export async function pullProfile(
  cfg: ProxyCfg,
): Promise<{ overrides?: Overrides; aliases?: Record<string, string>; rules?: CustomRule[] }> {
  const result = await post<{
    profile?: { overrides?: Overrides; aliases?: Record<string, string>; rules?: CustomRule[] };
  }>(cfg, { action: 'profileGet' });
  return result.profile ?? {};
}
