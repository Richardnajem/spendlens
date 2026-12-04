#!/usr/bin/env node
/**
 * Dumps a statement PDF's text layer with lines reconstructed from glyph
 * positions, so the statement parser can be written against what is actually on
 * the page rather than a guess.
 *
 *   node scripts/pdf-text.mjs "<file.pdf>" [maxPages]
 */
import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const file = process.argv[2];
const maxPages = Number(process.argv[3] ?? 99);
if (!file) {
  console.error('usage: node scripts/pdf-text.mjs <file.pdf> [maxPages]');
  process.exit(1);
}

const doc = await getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: true }).promise;
console.log(`# ${file} — ${doc.numPages} pages`);

for (let p = 1; p <= Math.min(doc.numPages, maxPages); p += 1) {
  const page = await doc.getPage(p);
  const content = await page.getTextContent();
  const lines = new Map();
  for (const item of content.items) {
    if (!item.str || !item.transform) continue;
    const y = Math.round(item.transform[5] / 2) * 2;
    const x = item.transform[4];
    const row = lines.get(y) ?? [];
    row.push({ x, text: item.str });
    lines.set(y, row);
  }
  const ordered = [...lines.entries()].sort((a, b) => b[0] - a[0]);
  console.log(`\n===== PAGE ${p} =====`);
  for (const [, row] of ordered) {
    const text = row
      .sort((a, b) => a.x - b.x)
      .map((cell) => cell.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) console.log(text);
  }
}
