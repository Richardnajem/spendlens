# SpendLens

A personal **spending analyser** built on seven verified bank statements plus one
Google Sheet ledger. It reconciles the two, categorises every merchant, and explains
the pattern: totals, budgets and pacing, refunds vs card payments, subscriptions,
daily rhythm, category shares, repeat habits, outliers, declined attempts, and the
merchants that still need a category. A Pricing screen reads the sheet's grocery
price log (usual price = median actually paid, with count range), per-item history,
"what got dearer" flags and a basket priced at each item's cheapest shop. A receipt
reader runs tesseract OCR offline and writes only when you confirm.

One React codebase ships **web**, **Android APK** (Capacitor) and **Electron desktop**.

## Quick start

```bat
dev.bat        :: Windows launcher: checks node, frees 5183, opens the browser
```

```bash
npm run dev              # web on http://127.0.0.1:5183
npm run statements       # statements/*.pdf → src/data/statements.json (verifies each PDF)
npm run snapshot         # refresh src/data/snapshot.json from the sheet
```

## Verify

```bash
npm run build      # tsc -b && vite build   ← the verify command
npm test           # vitest: receipt parsing, medians/price history, pacing, matching
```

## Release

```bat
release.bat --check       :: preflight only
release.bat --no-publish  :: build the installers, skip the GitHub release
release.bat               :: bump → build → Electron EXE → APK → push → release with the installers attached
```

## Data is personal — read this before publishing anything

`statements/`, `src/data/statements.json`, `src/data/snapshot.json`, screenshots and
any `dist/`/`release/`/APK build contain **real spending**. All are git-ignored or
build output.

The **source** is on `github.com/Richardnajem/spendlens` (public). Statements, the
generated `statements.json` and the snapshot are never committed.

**The installers are published with the release** — `SpendLens-Setup-<version>.exe`,
`SpendLens-Portable-<version>.exe` and `SpendLens-<version>-debug.apk`. They compile
`statements.json` into the bundle, so **a download contains the real statement
rows**; that is the owner's explicit decision (2026-12-07). Use `release.bat
--no-publish` to keep a build local. Settings ▸ Updates checks the newest release.

## Layout

| Path | What it is |
|---|---|
| `src/App.tsx` | Shell, tabs and app state |
| `src/components/` | Activity, Breakdown, MonthlySheet, CaptureSheet, Pricing, Review, Plan, Settings |
| `src/lib/` | Money maths: merge, categorise, budgets, prices, receipt parse, proxy |
| `src/data/` | `statements.json` + `snapshot.json` (generated, git-ignored) |
| `electron/main.cjs` | Electron main process (the `sheet:fetch` IPC) |
| `scripts/` | `import-statements.mjs`, `snapshot.mjs`, `copy-ocr.mjs`, `build-android.cjs` |

## Editing with an AI

[`AGENTS.md`](./AGENTS.md) starts with **Which file to edit**, then explains where
the data comes from and which source wins (a statement beats a sheet row inside its
coverage; nothing is counted twice), plus the honesty rules — an unrecognised
merchant waits in "Needs a category" rather than being guessed.
