import { useState } from 'react';
import { Delete, Lock } from 'lucide-react';
import { verifyPin } from '../lib/storage';

/**
 * The PIN gate. It stops a casual look at the app on a shared phone; it is not
 * encryption, and the lock screen says so. Four wrong tries switch to a slower
 * message, but nothing is deleted — clearing the lock is offered openly rather
 * than trapping the data behind a forgotten number.
 */
export function LockScreen({ onUnlock, onForgot }: { onUnlock: () => void; onForgot: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const [checking, setChecking] = useState(false);

  async function submit(value: string) {
    if (value.length < 4 || checking) return;
    setChecking(true);
    const ok = await verifyPin(value);
    setChecking(false);
    if (ok) {
      onUnlock();
      return;
    }
    setTries((count) => count + 1);
    setPin('');
    setError(tries >= 2 ? 'Still not it. The PIN is the one you set in Settings.' : 'That PIN is not right.');
  }

  function press(digit: string) {
    if (pin.length >= 8) return;
    const next = pin + digit;
    setPin(next);
    setError('');
  }

  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-[#06070e] px-6">
      <div className="w-full max-w-sm text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] text-violet-200">
          <Lock size={20} />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-white">SpendLens is locked</h1>
        <p className="mt-1 text-[12.5px] text-white/40">Enter the PIN you set in Settings.</p>

        <div className="mt-5 flex h-12 items-center justify-center gap-2" aria-live="polite">
          {Array.from({ length: Math.max(4, pin.length) }).map((_, index) => (
            <span
              key={index}
              className={`h-2.5 w-2.5 rounded-full ${index < pin.length ? 'bg-violet-300' : 'bg-white/15'}`}
            />
          ))}
        </div>

        {error && <p className="mt-2 text-[11.5px] text-rose-200">{error}</p>}

        <div className="mx-auto mt-4 grid max-w-[260px] grid-cols-3 gap-2">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => press(digit)}
              className="btn justify-center py-3 text-[15px] font-medium"
            >
              {digit}
            </button>
          ))}
          <span />
          <button type="button" onClick={() => press('0')} className="btn justify-center py-3 text-[15px] font-medium">
            0
          </button>
          <button
            type="button"
            onClick={() => setPin((value) => value.slice(0, -1))}
            className="btn justify-center py-3"
            aria-label="Delete a digit"
          >
            <Delete size={15} />
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary mt-4 w-full justify-center"
          onClick={() => void submit(pin)}
          disabled={pin.length < 4 || checking}
        >
          {checking ? 'Checking…' : 'Unlock'}
        </button>

        <p className="mt-5 text-[10.5px] leading-relaxed text-white/25">
          This is a PIN, not encryption — the data behind it is not encrypted, and it cannot stop someone who has the
          device and the tools. Forgotten it?
          <button type="button" onClick={onForgot} className="ml-1 underline underline-offset-2 hover:text-white/50">
            Remove the lock
          </button>
          .
        </p>
      </div>
    </div>
  );
}
