#!/usr/bin/env node
/**
 * Writes `src/data/snapshot.json` from the live sheet.
 *
 * The snapshot is the app's offline floor: it is what the packaged APK shows on
 * a first launch with no network, and the app always labels it with the time it
 * was taken. It stores the raw CSV so the app parses it with exactly the same
 * parser as a live sync — one code path, no second interpretation of the data.
 *
 *   npm run snapshot
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sheet = JSON.parse(readFileSync(join(root, 'sheet.json'), 'utf8'));
const sheetId = process.env.SPENDLENS_SHEET_ID || sheet.id;
const gid = process.env.SPENDLENS_GID || sheet.gid;
const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${gid}`;

console.log('[snapshot] reading', url);
const response = await fetch(url);
if (!response.ok) {
  console.error(`[snapshot] Google Sheets answered ${response.status}`);
  process.exit(1);
}
const csv = await response.text();
const rows = csv.trim().split(/\r?\n/).length;
if (rows < 2) {
  console.error('[snapshot] the sheet returned no data rows — snapshot not written');
  process.exit(1);
}

// The alerts tab the Gmail Apps Script writes (Date | Source | Amount | Status)
// is part of the offline floor too, so a first launch with no network still has
// the SMS rows the ledger tab does not carry.
const spendsTab = sheet.spendsTab || 'New_Spends';
const spendsUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(spendsTab)}`;
let spendsCsv = '';
try {
  console.log('[snapshot] reading', spendsUrl);
  const spendsResponse = await fetch(spendsUrl);
  if (spendsResponse.ok) spendsCsv = await spendsResponse.text();
  else console.warn(`[snapshot] the “${spendsTab}” tab answered ${spendsResponse.status} — snapshot written without it`);
} catch (error) {
  console.warn(`[snapshot] the “${spendsTab}” tab could not be read (${error.message}) — snapshot written without it`);
}

const out = { fetchedAt: new Date().toISOString(), sheetId, gid, csv, spendsCsv };
const target = join(root, 'src', 'data', 'snapshot.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out, null, 2) + '\n', 'utf8');
const spendsRows = spendsCsv ? spendsCsv.trim().split(/\r?\n/).length - 1 : 0;
console.log(`[snapshot] wrote ${target} (${rows - 1} ledger rows, ${spendsRows} alert rows, ${((csv.length + spendsCsv.length) / 1024).toFixed(1)} KB)`);
