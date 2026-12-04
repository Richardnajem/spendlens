#!/usr/bin/env node
/**
 * Vite (hot reload) + Electron pointed at it, in one command.
 * The window loads http://127.0.0.1:5183 so edits appear live; close the window
 * (or Ctrl+C here) and both processes stop.
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const url = 'http://127.0.0.1:5183';

const vite = spawn(
  process.execPath,
  [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', '5183', '--strictPort'],
  { cwd: root, stdio: 'inherit' },
);

async function waitForServer(timeoutMs = 30000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

let child = null;
function stop(code = 0) {
  if (child && !child.killed) child.kill();
  if (!vite.killed) vite.kill();
  process.exit(code);
}

if (!(await waitForServer())) {
  console.error('[electron:dev] Vite did not start on', url);
  stop(1);
}

const electronPath = require('electron');
child = spawn(electronPath, ['.'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, SPENDLENS_DEV_URL: url },
});
child.on('exit', (code) => stop(code ?? 0));
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
