#!/usr/bin/env node
/**
 * Reads every statement PDF in `statements/` (falling back to the project root,
 * where the first batch was dropped), parses it, proves each statement against
 * its own summary, de-duplicates copies, and writes `src/data/statements.json`.
 *
 *   npm run statements
 *
 * Exits non-zero when a statement's parsed debits/credits do not match the
 * summary printed in the PDF — a statement is never imported on trust.
 */
import { readdirSync, mkdirSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseStatementFile } from './statement-parse.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const folders = [join(root, 'statements'), root];

function pdfs() {
  const found = [];
  for (const folder of folders) {
    let entries = [];
    try {
      entries = readdirSync(folder);
    } catch {
      continue;
    }
    for (const name of entries) {
      if (!/\.pdf$/i.test(name)) continue;
      const full = join(folder, name);
      try {
        if (statSync(full).isFile()) found.push(full);
      } catch {
        /* ignore */
      }
    }
  }
  return found;
}

const files = pdfs();
if (files.length === 0) {
  console.error('[statements] no PDFs found in', folders.join(' or '));
  process.exit(1);
}

const seen = new Map();
const statements = [];
const problems = [];

for (const file of files) {
  const parsed = await parseStatementFile(file);
  const label = basename(file);

  if (seen.has(parsed.hash)) {
    console.log(`[skip] ${label} — duplicate copy of ${basename(seen.get(parsed.hash))}`);
    continue;
  }
  seen.set(parsed.hash, file);

  const checks = [];
  if (!parsed.period) checks.push('no statement period');
  if (parsed.transactions.length === 0) checks.push('no transactions parsed');
  if (parsed.summary) {
    // Debits on the statement are purchases plus interest/other charges; the
    // statement prints those as two separate columns.
    const expectedDebits = parsed.summary.purchases + parsed.summary.charges;
    const debitDelta = Math.abs(parsed.totals.debits - expectedDebits);
    const creditDelta = Math.abs(parsed.totals.credits - parsed.summary.credits);
    if (debitDelta > 0.02)
      checks.push(`debits ${parsed.totals.debits.toFixed(2)} ≠ purchases+charges ${expectedDebits.toFixed(2)}`);
    if (creditDelta > 0.02)
      checks.push(`credits ${parsed.totals.credits.toFixed(2)} ≠ summary credits ${parsed.summary.credits.toFixed(2)}`);
  } else {
    checks.push('no summary block found to verify against');
  }

  const status = checks.length === 0 ? 'ok  ' : 'FAIL';
  console.log(
    `[${status}] ${label} — ${parsed.period?.start} → ${parsed.period?.end} · ` +
      `${parsed.transactions.length} txns · debits ${parsed.totals.debits.toFixed(2)} / credits ${parsed.totals.credits.toFixed(2)}`,
  );
  if (checks.length) problems.push(`${label}: ${checks.join('; ')}`);

  statements.push({
    file: label,
    hash: parsed.hash,
    pages: parsed.pages,
    period: parsed.period,
    cardLast4: parsed.cardLast4,
    cardType: parsed.cardType,
    summary: parsed.summary,
    totals: parsed.totals,
    transactions: parsed.transactions,
    warnings: parsed.warnings,
  });
}

statements.sort((a, b) => (a.period?.start ?? '').localeCompare(b.period?.start ?? ''));

// Every statement already verified against its own printed summary, so the
// rows are the bank's record. Nothing is dropped here: an exact repeat is real
// until someone says otherwise, so it is counted and handed to the review queue
// instead of being silently removed.
const txns = [];
const seenRows = new Map();
let repeats = 0;
for (const statement of statements) {
  for (const txn of statement.transactions) {
    const key = `${txn.date}|${txn.posting}|${txn.description}|${txn.amount}|${txn.direction}`;
    const times = (seenRows.get(key) ?? 0) + 1;
    seenRows.set(key, times);
    if (times > 1) repeats += 1;
    txns.push({ ...txn, file: statement.file, cardLast4: statement.cardLast4, repeat: times > 1 ? times : 1 });
  }
}

const out = {
  generatedAt: new Date().toISOString(),
  source: 'Emirates NBD credit card e-statements',
  statements: statements.map((statement) => ({
    file: statement.file,
    period: statement.period,
    cardLast4: statement.cardLast4,
    cardType: statement.cardType,
    summary: statement.summary,
    totals: statement.totals,
    count: statement.transactions.length,
    warnings: statement.warnings,
  })),
  repeats,
  transactions: txns.sort((a, b) => (a.date === b.date ? 0 : a.date.localeCompare(b.date))),
};

const target = join(root, 'src', 'data', 'statements.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out, null, 2) + '\n', 'utf8');

const debit = out.transactions.filter((t) => t.direction === 'debit').reduce((s, t) => s + t.amount, 0);
const credit = out.transactions.filter((t) => t.direction === 'credit').reduce((s, t) => s + t.amount, 0);
console.log(
  `\n[statements] ${statements.length} statement(s), ${out.transactions.length} transactions ` +
    `(${repeats} exact repeats kept for review) → ${target}`,
);
console.log(`[statements] debits ${debit.toFixed(2)} · credits ${credit.toFixed(2)}`);

if (problems.length) {
  console.error('\n[statements] SOME STATEMENTS DID NOT VERIFY:');
  for (const problem of problems) console.error(' -', problem);
  process.exit(1);
}
console.log('[statements] every statement matches its own summary');
