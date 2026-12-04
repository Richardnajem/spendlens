/**
 * SpendLens desktop shell.
 *
 * The renderer is the same bundle the browser and the APK run. The one thing it
 * needs from the main process is the sheet fetch: `net.fetch` here has no CORS
 * restriction, so a private-by-default Google Sheet keeps working inside the
 * packaged app even where a WebView would refuse the request.
 *
 * Run: `npm run electron` (builds first) or `npm run electron:dev` (Vite + this).
 */
const { app, BrowserWindow, ipcMain, net, shell } = require('electron');
const path = require('node:path');

const DEV_URL = process.env.SPENDLENS_DEV_URL || '';
const SHEET_TIMEOUT_MS = 25000;

let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#06070e',
    title: 'SpendLens',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // Links open in the user's browser; nothing opens a second Electron window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL();
    if (url === current) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) void shell.openExternal(url);
  });

  if (DEV_URL) {
    void mainWindow.loadURL(DEV_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

ipcMain.handle('sheet:fetch', async (_event, url) => {
  if (typeof url !== 'string' || !/^https:\/\/docs\.google\.com\//.test(url)) {
    throw new Error('Only Google Sheets URLs can be fetched.');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHEET_TIMEOUT_MS);
  try {
    const response = await net.fetch(url, {
      signal: controller.signal,
      headers: { accept: 'text/csv,text/plain,*/*' },
    });
    if (!response.ok) {
      throw new Error(`Google Sheets answered ${response.status} ${response.statusText}`.trim());
    }
    return await response.text();
  } catch (error) {
    const message = error && error.name === 'AbortError'
      ? `Google Sheets did not answer within ${SHEET_TIMEOUT_MS / 1000}s`
      : String((error && error.message) || error);
    console.error('[spendlens] sheet fetch failed:', message);
    throw new Error(message);
  } finally {
    clearTimeout(timer);
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
