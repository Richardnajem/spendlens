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

const out = { fetchedAt: new Date().toISOString(), sheetId, gid, csv };
const target = join(root, 'src', 'data', 'snapshot.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(`[snapshot] wrote ${target} (${rows - 1} rows, ${(csv.length / 1024).toFixed(1)} KB)`);
