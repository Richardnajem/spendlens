// Rasterise the app icon from `assets/*.svg` into the Android mipmaps and the
// web icon, using headless Chrome as the renderer (no native image dependency).
//
//   npm run icon
//
// Densities follow Android's launcher grid: legacy icons at 48/72/96/144/192 px,
// adaptive foregrounds at 108/162/216/324/432 px (108 dp). The SVG is the source
// of truth — edit `assets/icon.svg`, not the PNGs.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9334;

const LEGACY = [
  ['mipmap-mdpi', 48],
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192],
];
const ADAPTIVE = [
  ['mipmap-mdpi', 108],
  ['mipmap-hdpi', 162],
  ['mipmap-xhdpi', 216],
  ['mipmap-xxhdpi', 324],
  ['mipmap-xxxhdpi', 432],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${process.cwd().replace(/\\/g, '/')}/tmp/chrome-icon-profile`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

async function pageTarget() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      /* not ready */
    }
    await sleep(250);
  }
  throw new Error('Chrome did not expose a page target');
}

const target = await pageTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let id = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  const entry = pending.get(msg.id);
  if (!entry) return;
  pending.delete(msg.id);
  if (msg.error) entry.reject(new Error(JSON.stringify(msg.error)));
  else entry.resolve(msg.result);
};
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const msgId = ++id;
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });

await send('Page.enable');
await send('Runtime.enable');
await send('Page.navigate', { url: 'about:blank' });
await sleep(400);

/**
 * Draw an SVG at an exact pixel size and return PNG bytes.
 * `contain` letterboxes it on a solid background (used for the splash).
 */
async function render(svg, size, background = null, fit = 1) {
  const width = Array.isArray(size) ? size[0] : size;
  const height = Array.isArray(size) ? size[1] : size;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const { result } = await send('Runtime.evaluate', {
    expression: `(async () => {
      const img = new Image();
      img.src = ${JSON.stringify(dataUrl)};
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = ${width};
      canvas.height = ${height};
      const ctx = canvas.getContext('2d');
      ${background ? `ctx.fillStyle = '${background}'; ctx.fillRect(0, 0, ${width}, ${height});` : ''}
      const side = ${Array.isArray(size) ? `Math.min(${width}, ${height}) * 0.6 * ${fit}` : String(size)};
      ctx.drawImage(img, (${width} - side) / 2, (${height} - side) / 2, side, side);
      return canvas.toDataURL('image/png');
    })()`,
    awaitPromise: true,
  });
  const base64 = result.value.split(',')[1];
  return Buffer.from(base64, 'base64');
}

function writePng(path, bytes) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, bytes);
  console.log(`  ${path} (${bytes.length} bytes)`);
}

const icon = readFileSync('assets/icon.svg', 'utf8');
const iconRound = readFileSync('assets/icon-round.svg', 'utf8');
const foreground = readFileSync('assets/icon-foreground.svg', 'utf8');
const res = 'android/app/src/main/res';

for (const [folder, size] of LEGACY) {
  writePng(`${res}/${folder}/ic_launcher.png`, await render(icon, size));
  writePng(`${res}/${folder}/ic_launcher_round.png`, await render(iconRound, size));
}

for (const [folder, size] of ADAPTIVE) {
  writePng(`${res}/${folder}/ic_launcher_foreground.png`, await render(foreground, size));
}

// The web/PWA icon is the same artwork at 512 px; electron-builder reads
// `public/icon.png` (buildResources) and turns it into the Windows .ico, so the
// desktop shortcut and the taskbar get the same mark.
writePng('public/icon-512.png', await render(icon, 512));
writePng('public/icon.png', await render(icon, 1024));
copyFileSync('assets/icon.svg', 'public/icon.svg');

// Splash screens: the mark on the app's own background, at the sizes Capacitor
// already ships. A white default splash in front of a dark app is the first
// thing a phone shows, so it is worth matching.
const SPLASHES = [
  ['drawable', 480, 320],
  ['drawable-land-mdpi', 480, 320],
  ['drawable-land-hdpi', 800, 480],
  ['drawable-land-xhdpi', 1280, 720],
  ['drawable-land-xxhdpi', 1600, 960],
  ['drawable-land-xxxhdpi', 1920, 1280],
  ['drawable-port-mdpi', 320, 480],
  ['drawable-port-hdpi', 480, 800],
  ['drawable-port-xhdpi', 720, 1280],
  ['drawable-port-xxhdpi', 960, 1600],
  ['drawable-port-xxxhdpi', 1280, 1920],
];

for (const [folder, width, height] of SPLASHES) {
  writePng(`${res}/${folder}/splash.png`, await render(foreground, [width, height], '#06070e', 1.35));
}

ws.close();
chrome.kill();
console.log('icon written');
process.exit(0);
