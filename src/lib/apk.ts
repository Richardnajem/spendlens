import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * The native half of the in-app update (`ApkUpdaterPlugin.java`). It downloads
 * the release APK over HTTPS and opens Android's installer on it, so an update
 * is: tap, wait, confirm — no cable, no file manager, no re-download by hand.
 *
 * Android still shows the installer screen; that confirmation is the platform's
 * rule for any APK that does not come from Play, and this app cannot skip it.
 */
export interface ApkProgress {
  received: number;
  total: number;
}

export interface ApkUpdaterPlugin {
  canInstall(): Promise<{ allowed: boolean; version: string; packageName: string }>;
  openInstallSettings(): Promise<void>;
  install(options: { url: string; fileName: string }): Promise<{
    launched: boolean;
    fileName: string;
    bytes: number;
  }>;
  addListener(
    eventName: 'progress',
    listener: (progress: ApkProgress) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

export const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

/** Only the Android build can install an APK; web and Electron update by release. */
export function canInstallApk(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Whether Android allows this app to open the installer (the "unknown apps" grant). */
export async function installPermission(): Promise<boolean> {
  if (!canInstallApk()) return false;
  try {
    const { allowed } = await ApkUpdater.canInstall();
    return allowed;
  } catch {
    return false;
  }
}
