/// <reference types="vite/client" />

declare const __APP_VERSION__: string;
declare const __BUILD_TIME__: string;

interface SpendLensBridge {
  isDesktop: true;
  platform: string;
  /** Fetch performed in the Electron main process, so CORS never applies. */
  fetchSheet: (url: string) => Promise<string>;
}

interface Window {
  spendlens?: SpendLensBridge;
}
