import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { DEFAULT_SHEET } from './sheet-config';

export { DEFAULT_SHEET };

export interface SheetCfg {
  sheetId: string;
  gid: string;
  /** Optional private Apps Script endpoint (replaces the public CSV read). */
  proxyUrl?: string;
  proxyToken?: string;
}

/**
 * The `gviz` CSV endpoint. It needs no key and reflects the caller's Origin, so
 * a link-shared sheet can be read from the browser, the Electron renderer
 * (through IPC) and the Android WebView (through Capacitor's native HTTP).
 */
export function buildSheetUrl(cfg: SheetCfg): string {
  const gid = cfg.gid.trim() || DEFAULT_SHEET.gid;
  return `https://docs.google.com/spreadsheets/d/${cfg.sheetId.trim()}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`;
}

/** Another tab of the same spreadsheet, addressed by its name (e.g. Grocery_Items). */
export function buildTabUrl(sheetId: string, tab: string): string {
  return `https://docs.google.com/spreadsheets/d/${sheetId.trim()}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
}

/** The private endpoint, when one is configured. */
export function buildProxyUrl(cfg: SheetCfg): string | null {
  const base = (cfg.proxyUrl ?? '').trim();
  if (!base) return null;
  const url = new URL(base);
  url.searchParams.set('action', 'ledger');
  url.searchParams.set('format', 'csv');
  if (cfg.proxyToken) url.searchParams.set('token', cfg.proxyToken);
  return url.toString();
}

/**
 * Accepts a full Sheets URL, an "edit#gid=" link, or a bare id, and returns the
 * id + tab. Null when no id can be found, so the form can say so instead of
 * silently syncing the wrong sheet.
 */
export function parseSheetInput(input: string): { sheetId: string; gid: string } | null {
  const value = input.trim();
  if (!value) return null;

  const idFromUrl = /\/spreadsheets\/d\/([a-zA-Z0-9-_]{20,})/.exec(value);
  const bareId = /^[a-zA-Z0-9-_]{20,}$/.test(value) ? value : null;
  const sheetId = idFromUrl?.[1] ?? bareId;
  if (!sheetId) return null;

  const gid = /[#&?]gid=(\d+)/.exec(value)?.[1] ?? DEFAULT_SHEET.gid;
  return { sheetId, gid };
}

const TIMEOUT_MS = 25_000;

export class SheetError extends Error {}

/** True inside the Capacitor APK (Android/iOS), false in a browser or Electron. */
function isNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * The APK reads the sheet through Capacitor's native HTTP, which is not subject
 * to the WebView's CORS rules. Google's gviz endpoint sends **no**
 * `Access-Control-Allow-Origin`, so a plain `fetch` from the WebView fails even
 * though the sheet is link-shared — that is why this path is explicit rather
 * than relying on the patched `window.fetch`.
 */
async function nativeRequest(url: string): Promise<string> {
  const response = await CapacitorHttp.get({
    url,
    // Ask Google rather than an intermediate cache for the current rows.
    headers: { 'Cache-Control': 'no-cache', Pragma: 'no-cache', Accept: 'text/csv,*/*' },
    responseType: 'text',
    connectTimeout: 10_000,
    readTimeout: TIMEOUT_MS,
  });

  if (response.status === 404) throw new SheetError('That sheet or endpoint was not found (404).');
  if (response.status < 200 || response.status >= 300) {
    throw new SheetError(`The sheet answered ${response.status}.`);
  }
  const { data } = response;
  if (typeof data === 'string') return data;
  return data == null ? '' : JSON.stringify(data);
}

async function request(url: string): Promise<string> {
  // Desktop: the main process fetches, so CORS and the file:// origin are moot.
  if (typeof window !== 'undefined' && window.spendlens?.fetchSheet) {
    return window.spendlens.fetchSheet(url);
  }
  // Phone: native HTTP, no CORS, real timeouts.
  if (isNative()) {
    try {
      return await nativeRequest(url);
    } catch (error) {
      if (error instanceof SheetError) throw error;
      throw new SheetError(
        `Could not reach Google Sheets from the phone (${error instanceof Error ? error.message : String(error)}). Check the connection and that the sheet is shared as “Anyone with the link”.`,
      );
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) {
      throw new SheetError(
        response.status === 404
          ? 'That sheet or endpoint was not found (404).'
          : `The sheet answered ${response.status}.`,
      );
    }
    return await response.text();
  } catch (error) {
    if (error instanceof SheetError) throw error;
    throw new SheetError(
      error instanceof DOMException && error.name === 'AbortError'
        ? `The sheet did not answer within ${TIMEOUT_MS / 1000}s.`
        : 'Could not reach Google Sheets — check the connection and that the sheet is link-shared.',
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Reads the ledger: the private endpoint when one is configured (so the sheet
 * can stay unshared), otherwise the public CSV. Every transport has the same
 * contract — CSV text, or a SheetError in plain words.
 */
export async function fetchSheetCsv(cfg: SheetCfg): Promise<string> {
  const proxy = buildProxyUrl(cfg);
  const url = proxy ?? buildSheetUrl(cfg);
  try {
    const text = await request(url);
    assertCsv(text, Boolean(proxy));
    return text;
  } catch (error) {
    if (proxy) {
      throw new SheetError(
        `The private endpoint did not return the ledger (${error instanceof Error ? error.message : String(error)}). Check the URL, token and Apps Script deployment.`,
      );
    }
    throw error;
  }
}

/** A private sheet answers with its sign-in page instead of CSV. */
function assertNotHtml(text: string): void {
  const head = text.trimStart().slice(0, 400).toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html') || head.includes('<title>sign in')) {
    throw new SheetError(
      'Google returned a sign-in page, not the sheet. Share the sheet as “Anyone with the link — Viewer”, or use the private endpoint in Settings.',
    );
  }
}

/**
 * Reads a named tab (the grocery price log). It has its own columns, so the
 * ledger's Date/Amount check does not apply — only the sign-in guard.
 */
export async function fetchTabCsv(sheetId: string, tab: string): Promise<string> {
  const text = await request(buildTabUrl(sheetId, tab));
  assertNotHtml(text);
  if (!text.trim()) throw new SheetError(`The “${tab}” tab is empty.`);
  return text;
}

/** The ledger's own columns must be present, or the wrong tab is being read. */
function assertCsv(text: string, viaProxy: boolean): void {
  const head = text.trimStart().slice(0, 200).toLowerCase();
  assertNotHtml(text);
  if (!head.includes('date') || !head.includes('amount')) {
    throw new SheetError(
      viaProxy
        ? 'The private endpoint returned data without Date/Source/Amount columns.'
        : 'The sheet came back without Date/Source/Amount columns. Point Source at the tab that holds the transactions.',
    );
  }
}
