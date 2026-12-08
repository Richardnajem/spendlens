import { useState } from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import type { UpdatesController } from '../lib/useUpdates';

/**
 * The "a newer build exists" strip. It sits under the header and only appears
 * when the automatic check found something newer than this build and that
 * version has not been dismissed.
 *
 * On the APK the button downloads the release and opens Android's installer; on
 * web and desktop it opens the release page. Nothing is installed without a tap,
 * and the app never claims an install that it cannot see finish.
 */
export function UpdateBanner({ updates, onDetails }: { updates: UpdatesController; onDetails: () => void }) {
  const { update, installing, installPct, androidInstaller, installAllowed } = updates;
  const [note, setNote] = useState<string | null>(null);
  if (!updates.bannerVisible || !update) return null;

  const canInstall = androidInstaller && Boolean(update.apkUrl);
  const label = installing
    ? installPct === null
      ? 'Downloading…'
      : `${Math.round(installPct * 100)}%`
          : canInstall
      ? installAllowed
        ? `Update ${update.latest}`
        : 'Allow installs'
      : 'Details';

  function start() {
    if (!update) return;
    if (!canInstall) {
      onDetails();
      return;
    }
    setNote(null);
    void updates.install().then((message) => {
      if (message) setNote(message);
    });
  }

  return (
    <div className="mb-4 overflow-hidden rounded-2xl border border-violet-300/25 bg-[linear-gradient(100deg,rgba(139,92,246,0.16),rgba(34,211,238,0.08))]">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-violet-100">
          <Sparkles size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-white/90">SpendLens {update.latest} is out</p>
          <p className="truncate text-[11px] text-white/45">
            {installing && installPct !== null ? 'Downloading the release…' : `This build is ${update.current}.`}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary shrink-0 px-3 py-2 text-[12px]"
          onClick={start}
          disabled={installing}
        >
          <Download size={13} className={installing ? 'spin' : undefined} />
          {label}
        </button>
        <button
          type="button"
          onClick={updates.dismiss}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/40 active:bg-white/10"
          aria-label={`Not now — hide SpendLens ${update.latest}`}
        >
          <X size={15} />
        </button>
      </div>
      {installing && installPct !== null && (
        <div className="meter rounded-none" aria-hidden>
          <span
            style={{ width: `${Math.round(installPct * 100)}%`, background: 'linear-gradient(90deg,#8b5cf6,#22d3ee)' }}
          />
        </div>
      )}
      {note && <p className="px-3 pb-2.5 pt-1 text-[11px] leading-relaxed text-white/55">{note}</p>}
    </div>
  );
}
