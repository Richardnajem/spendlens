import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { clearLogs, getLogs, subscribeLogs } from '../lib/logger';
import { relativeTime } from '../lib/format';
import type { LogEntry } from '../lib/types';

const TONE: Record<LogEntry['level'], string> = {
  info: 'bg-sky-400',
  warn: 'bg-amber-400',
  error: 'bg-rose-400',
};

export function LogsDrawer({ onClose }: { onClose: () => void }) {
  const [entries, setEntries] = useState<LogEntry[]>(() => getLogs());

  useEffect(() => subscribeLogs(() => setEntries([...getLogs()])), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-default" onClick={onClose} />
      <aside className="safe-top safe-bottom relative z-10 flex h-full w-full max-w-sm flex-col border-l border-white/10 bg-[#080a12]/95">
        <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div>
            <p className="eyebrow">Activity log</p>
            <p className="mt-1 text-[12px] text-white/40">
              Sync attempts, warnings and failures — newest first.
            </p>
          </div>
          <button type="button" className="btn px-2.5 py-2" onClick={onClose} aria-label="Close logs">
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-auto px-4 py-3">
          {entries.length === 0 ? (
            <p className="mt-8 text-center text-[13px] text-white/35">Nothing logged yet.</p>
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => (
                <li key={entry.id} className="rounded-2xl border border-white/6 bg-white/[0.025] px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`h-1.5 w-1.5 rounded-full ${TONE[entry.level]}`} />
                    <span className="text-[10.5px] uppercase tracking-wider text-white/35">{entry.level}</span>
                    <span className="ml-auto text-[10.5px] text-white/30">{relativeTime(entry.at)}</span>
                  </div>
                  <p className="mt-1 text-[13px] leading-snug text-white/85">{entry.message}</p>
                  {entry.detail && (
                    <p className="mt-0.5 break-words text-[11.5px] leading-snug text-white/40">{entry.detail}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <footer className="border-t border-white/8 px-4 py-3">
          <button
            type="button"
            className="btn w-full justify-center"
            onClick={() => {
              clearLogs();
              setEntries([]);
            }}
            disabled={entries.length === 0}
          >
            Clear the log
          </button>
        </footer>
      </aside>
    </div>
  );
}
