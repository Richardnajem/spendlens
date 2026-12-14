import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App as NativeApp } from '@capacitor/app';
import { ApkUpdater, canInstallApk, installPermission } from './apk';
import { checkForUpdates, compareVersions, type UpdateResult } from './updates';
import { error as logError, info as logInfo } from './logger';

/**
 * One update check, shared by the Settings card and the banner, and repeated
 * on its own so a phone that is never opened on the Settings screen still
 * learns about a new release.
 *
 * It never installs anything silently. "Automatic" here means the *check* is
 * automatic (at launch, when the app comes back to the foreground, and every
 * six hours); the download starts when the button is pressed, and Android
 * still shows its own installer confirmation.
 */

/** The version whose banner was dismissed, so it is not asked about again. */
const DISMISS_KEY = 'spendlens:update-dismissed';
const LAST_KEY = 'spendlens:update-last';
/** Checking on every foreground switch would be noise; an hour is enough. */
const RECHECK_AFTER = 60 * 60 * 1000;
const REPEAT_EVERY = 6 * 60 * 60 * 1000;

export interface UpdatesController {
  update: UpdateResult | null;
  checking: boolean;
  installing: boolean;
  installPct: number | null;
  /** Android granted this app the "install unknown apps" permission. */
  installAllowed: boolean;
  /** This shell is the APK, so it can install the release itself. */
  androidInstaller: boolean;
  /** A newer release exists and its banner was not dismissed. */
  bannerVisible: boolean;
  check: (silent?: boolean) => Promise<UpdateResult | null>;
  /** Download and hand the APK to Android. Returns the note to show the user. */
  install: () => Promise<string | null>;
  dismiss: () => void;
}

function readDismissed(): string | null {
  try {
    return localStorage.getItem(DISMISS_KEY);
  } catch {
    return null;
  }
}

/** The last result, so the banner can be right on the first frame after a restart. */
function readLast(): UpdateResult | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    return raw ? (JSON.parse(raw) as UpdateResult) : null;
  } catch {
    return null;
  }
}

function writeLast(result: UpdateResult): void {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(result));
  } catch {
    /* a banner is not worth a quota error */
  }
}

export function useUpdates(options: { enabled: boolean; token: string; current: string }): UpdatesController {
  const { enabled, token, current } = options;

  // A stored answer about the build that is already installed is history, not
  // news: right after an update the banner must not say that the version you
  // just installed "is out" during the seconds before the first check answers.
  const [update, setUpdate] = useState<UpdateResult | null>(() => {
    const last = readLast();
    if (!last) return null;
    if (last.latest && compareVersions(last.latest, current) <= 0) {
      return { ...last, status: 'current', message: `This build (${current}) is the newest published release.` };
    }
    return last;
  });
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installPct, setInstallPct] = useState<number | null>(null);
  const [installAllowed, setInstallAllowed] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(() => readDismissed());
  const [androidInstaller] = useState(() => canInstallApk());

  const lastChecked = useRef(update?.checkedAt ?? 0);
  const tokenRef = useRef(token);
  const enabledRef = useRef(enabled);
  tokenRef.current = token;
  enabledRef.current = enabled;

  useEffect(() => {
    if (androidInstaller) void installPermission().then(setInstallAllowed);
  }, [androidInstaller]);

  // A ref, not `checking` state: the interval and listeners depend on `check`, and
  // restarting them every time a check started would reset the six-hour timer.
  const inFlight = useRef(false);

  const check = useCallback(
    async (silent = false) => {
      if (inFlight.current) return null;
      inFlight.current = true;
      if (!silent) setChecking(true);
      try {
        const result = await checkForUpdates(current, tokenRef.current);
        lastChecked.current = result.checkedAt;
        setUpdate(result);
        writeLast(result);
        return result;
      } finally {
        inFlight.current = false;
        setChecking(false);
      }
    },
    [current],
  );

  const enabledNow = enabled;

  // One check shortly after launch (after the sheet's first read, so the two
  // network calls do not race), then every six hours, then whenever the app
  // comes back to the front after an hour.
  useEffect(() => {
    if (!enabledNow) return;
    const startup = window.setTimeout(() => {
      if (Date.now() - lastChecked.current > RECHECK_AFTER) void check(true);
    }, 6000);
    const repeat = window.setInterval(() => {
      void check(true);
    }, REPEAT_EVERY);
    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastChecked.current < RECHECK_AFTER) return;
      void check(true);
    }
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearTimeout(startup);
      window.clearInterval(repeat);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [enabledNow, check]);

  // The native resume event fires on Android where a WebView may stay
  // "visible" in the background; without it a phone left open for days keeps
  // showing the release it knew about when it was last used.
  useEffect(() => {
    if (!androidInstaller || !Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void NativeApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive || !enabledRef.current) return;
      if (Date.now() - lastChecked.current < RECHECK_AFTER) return;
      void check(true);
    }).then((handle) => {
      remove = () => void handle.remove();
    });
    return () => remove?.();
  }, [androidInstaller, check]);

  const dismiss = useCallback(() => {
    const version = update?.latest ?? '';
    setDismissed(version);
    try {
      localStorage.setItem(DISMISS_KEY, version);
    } catch {
      /* dismissing is best-effort; the banner returns on the next launch */
    }
  }, [update]);

  /**
   * Download the release APK and hand it to Android's installer. The first
   * time, Android needs the "install unknown apps" grant — we open that exact
   * screen instead of failing without saying why.
   */
  const install = useCallback(async (): Promise<string | null> => {
    if (!update?.apkUrl) return 'This release has no APK attached, so the phone cannot install it — open the release instead.';

    const allowed = await installPermission();
    setInstallAllowed(allowed);
    if (!allowed) {
      try {
        await ApkUpdater.openInstallSettings();
      } catch (cause) {
        return `Could not open the Android setting: ${cause instanceof Error ? cause.message : String(cause)}`;
      }
      return 'Allow “Install unknown apps” for SpendLens, then press Update again.';
    }

    setInstalling(true);
    setInstallPct(0);
    let listener: { remove: () => Promise<void> } | null = null;
    try {
      listener = await ApkUpdater.addListener('progress', ({ received, total }) => {
        setInstallPct(total > 0 ? Math.min(1, received / total) : null);
      });
      const result = await ApkUpdater.install({
        url: update.apkUrl,
        fileName: update.apkName ?? `SpendLens-${update.latest}-debug.apk`,
      });
      logInfo('Update downloaded', `${result.fileName} · ${(result.bytes / 1_000_000).toFixed(1)} MB`);
      // Android can replace the app without stopping this process, so waiting out
      // the hour before the next foreground check would leave the banner on the
      // build that is already gone. Ask again as soon as the app is back.
      lastChecked.current = 0;
      window.setTimeout(() => {
        if (enabledRef.current) void check(true);
      }, 30_000);
      return 'Downloaded — confirm the install in the Android dialog that just opened.';
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      logError('Update download failed', message);
      return `Update failed: ${message}`;
    } finally {
      if (listener) await listener.remove().catch(() => undefined);
      setInstalling(false);
      setInstallPct(null);
    }
  }, [update, check]);

  const bannerVisible = Boolean(
    update && update.status === 'available' && update.latest && dismissed !== update.latest,
  );

  return {
    update,
    checking,
    installing,
    installPct,
    installAllowed,
    androidInstaller,
    bannerVisible,
    check,
    install,
    dismiss,
  };
}
