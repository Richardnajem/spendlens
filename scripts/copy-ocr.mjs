/**
 * Puts the OCR engine inside the app so receipts can be read with no connection.
 *
 * The pieces are taken from the installed packages (so they always match the
 * tesseract.js version in package.json) plus the English model. `public/ocr/` is
 * generated and git-ignored: it is ~25 MB of binaries, and the repo only carries
 * source.
 *
 * Missing pieces are a warning, not a failure: the app then falls back to the
 * CDN and says so on screen.
 */
import { copyFile, mkdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = join(root, 'public', 'ocr');

const CORE_VARIANTS = ['lstm', 'simd-lstm', 'relaxedsimd-lstm'];

async function main() {
  await mkdir(out, { recursive: true });
  const copied = [];
  const missing = [];

  const worker = join(root, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
  if (existsSync(worker)) {
    await copyFile(worker, join(out, 'worker.min.js'));
    copied.push('worker.min.js');
  } else {
    missing.push('tesseract.js worker (is tesseract.js installed?)');
  }

  for (const variant of CORE_VARIANTS) {
    for (const file of [`tesseract-core-${variant}.wasm.js`, `tesseract-core-${variant}.wasm`]) {
      const from = join(root, 'node_modules', 'tesseract.js-core', file);
      if (existsSync(from)) {
        await copyFile(from, join(out, file));
        copied.push(file);
      } else {
        missing.push(file);
      }
    }
  }

  // The model lives beside the project (the same file the other tools use).
  const modelCandidates = [join(root, 'eng.traineddata'), join(root, '..', 'eng.traineddata')];
  const model = modelCandidates.find((path) => existsSync(path));
  if (model) {
    await copyFile(model, join(out, 'eng.traineddata'));
    copied.push('eng.traineddata');
  } else {
    missing.push('eng.traineddata (the English model)');
  }

  const total = copied.length
    ? (await Promise.all(copied.map(async (name) => (await stat(join(out, name))).size))).reduce((a, b) => a + b, 0)
    : 0;
  console.log(
    `[ocr] ${copied.length} file(s), ${(total / 1024 / 1024).toFixed(1)} MB in public/ocr — receipts read offline`,
  );
  if (missing.length) {
    console.warn(`[ocr] missing: ${missing.join(', ')} — the app will fall back to the online engine and say so`);
  }
}

main().catch((cause) => {
  console.warn(`[ocr] assets were not copied (${cause.message}) — receipts will fall back to the online engine`);
});
