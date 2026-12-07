import { info, warn, error as logError } from './logger';

/**
 * Update check against the project's GitHub releases.
 *
 * It never installs anything by itself: it compares the version in this build
 * with the newest release tag and says what it found. A private repository
 * answers 404 to an anonymous request (GitHub hides it), so that answer is
 * reported as "no release reachable — a token is needed", never as "up to date".
 */
export const UPDATE_REPO = 'Richardnajem/spendlens';

export type UpdateStatus = 'current' | 'available' | 'no-release' | 'error';

export interface UpdateResult {
  status: UpdateStatus;
  /** Version in this build. */
  current: string;
  /** Newest published release, when one was found. */
  latest: string | null;
  url: string | null;
  /** Direct download of the release's APK, when the release carries one. */
  apkUrl: string | null;
  apkName: string | null;
  apkBytes: number | null;
  message: string;
  checkedAt: number;
}

function parts(version: string): number[] {
  return version
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .map((part) => Number.parseInt(part, 10) || 0);
}

/** > 0 when a is newer than b. */
export function compareVersions(a: string, b: string): number {
  const left = parts(a);
  const right = parts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export async function checkForUpdates(current: string, token = ''): Promise<UpdateResult> {
  const checkedAt = Date.now();
  const cleanToken = token.trim();
  const headers: Record<string, string> = { accept: 'application/vnd.github+json' };

  try {
    const response = await fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: cleanToken ? { ...headers, authorization: `Bearer ${cleanToken}` } : headers,
    });

    if (response.status === 404) {
      const message = cleanToken
        ? 'No release has been published for this repository yet.'
        : 'No release is reachable without a token — the repository is private or has no releases yet.';
      warn('Update check found no release', message);
      return { status: 'no-release', current, latest: null, url: null, apkUrl: null, apkName: null, apkBytes: null, message, checkedAt };
    }

    if (response.status === 401 || response.status === 403) {
      const message = 'GitHub refused the check. The repository is private — add a read-only token below.';
      warn('Update check was refused', `HTTP ${response.status}`);
      return { status: 'no-release', current, latest: null, url: null, apkUrl: null, apkName: null, apkBytes: null, message, checkedAt };
    }

    if (!response.ok) {
      throw new Error(`GitHub answered ${response.status} ${response.statusText}`.trim());
    }

    const data = (await response.json()) as {
      tag_name?: string;
      html_url?: string;
      name?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const latest = (data.tag_name ?? '').replace(/^v/i, '') || null;
    if (!latest) throw new Error('The newest release has no version tag.');

    // The release carries the debug APK; that is what the phone installs.
    const apk = (data.assets ?? []).find((asset) => (asset.name ?? '').toLowerCase().endsWith('.apk'));

    const newer = compareVersions(latest, current) > 0;
    const message = newer
      ? `Version ${latest} is available — this build is ${current}.`
      : `This build (${current}) is the newest published release.`;
    info('Update check finished', message);
    return {
      status: newer ? 'available' : 'current',
      current,
      latest,
      url: data.html_url ?? null,
      apkUrl: apk?.browser_download_url ?? null,
      apkName: apk?.name ?? null,
      apkBytes: typeof apk?.size === 'number' ? apk.size : null,
      message,
      checkedAt,
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    logError('Update check failed', message);
    return {
      status: 'error',
      current,
      latest: null,
      url: null,
      apkUrl: null,
      apkName: null,
      apkBytes: null,
      message: `Could not reach GitHub: ${message}`,
      checkedAt,
    };
  }
}
