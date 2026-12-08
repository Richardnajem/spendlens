import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pin } from 'lucide-react';

import { longPressFeedback } from '../lib/haptics';

/** The two lines above a pinned stack, shared by Overview and Breakdown. */
export function PinHeader({ count }: { count: number }) {
  return (
    <header className="flex items-start justify-between gap-3 px-1">
      <div className="min-w-0">
        <p className="eyebrow flex items-center gap-1.5">
          <Pin size={11} className="text-violet-200/80" />
          Pinned
        </p>
        <p className="mt-1 text-[12px] leading-snug text-white/35">Hold a card to pin or unpin it.</p>
      </div>
      <span className="chip shrink-0">{count}</span>
    </header>
  );
}

/** The confirmation pill a pin/unpin leaves behind for two seconds. */
export function PinNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="pin-notice" role="status">
      {message}
    </div>
  );
}

/**
 * One notice state per screen: setting a message clears it on a timer, and a
 * second pin replaces the first rather than queueing. 
 */
export function usePinNotice(): [string | null, (message: string) => void] {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return [notice, setNotice];
}

/** How long a finger has to rest before the card pins. */
const HOLD_MS = 520;
/** A finger that travels further than this was scrolling, not holding. */
const SLOP_PX = 12;

/**
 * Wraps one Overview card and turns a long press into pin/unpin. The press is
 * ignored when it starts on a control inside the card (a merchant row, the Edit
 * pill), so tapping a chart never pins it by accident. On a mouse the same
 * action is the right-click, since nobody holds a mouse button for 520 ms.
 *
 * The hold is animated entirely in CSS: the only React state is "holding", so a
 * finger resting on a card never re-renders this screen frame by frame.
 */
export function Pinnable({
  id,
  label,
  pinned,
  onToggle,
  onNotice,
  className = '',
  children,
}: {
  id: string;
  label: string;
  pinned: boolean;
  onToggle: (id: string, pinned: boolean) => void;
  onNotice: (message: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const [holding, setHolding] = useState(false);

  function stop() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    origin.current = null;
    setHolding(false);
  }

  useEffect(() => stop, []);

  function begin(event: React.PointerEvent<HTMLDivElement>) {
    // Left button only, and never while the press starts on a control.
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button, a, input, textarea, select, summary, [role="switch"]')) return;
    stop();
    origin.current = { x: event.clientX, y: event.clientY };
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      origin.current = null;
      setHolding(false);
      longPressFeedback();
      onToggle(id, !pinned);
      onNotice(`${label} ${pinned ? 'unpinned' : 'pinned to the top'}`);
    }, HOLD_MS);
  }

  function move(event: React.PointerEvent<HTMLDivElement>) {
    if (!origin.current) return;
    const dx = event.clientX - origin.current.x;
    const dy = event.clientY - origin.current.y;
    if (Math.hypot(dx, dy) > SLOP_PX) stop();
  }

  return (
    <div
      data-pinned={pinned || undefined}
      className={`pinnable ${pinned ? 'is-pinned' : ''} ${className}`}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(event) => {
        // Right-click pins on a desktop; a phone's own context menu stays put.
        if (!window.matchMedia?.('(pointer: coarse)')?.matches) {
          event.preventDefault();
          onToggle(id, !pinned);
          onNotice(`${label} ${pinned ? 'unpinned' : 'pinned to the top'}`);
        }
      }}
    >
      {children}
      {pinned && (
        <span className="pin-badge" title="Pinned — long-press to unpin">
          <Pin size={10} strokeWidth={2.4} />
          Pinned
        </span>
      )}
      {holding && (
        <span className="pin-hold" aria-hidden>
          <span className="pin-hold-label">
            <Pin size={13} />
            Keep holding…
          </span>
          <span className="pin-hold-bar" style={{ animationDuration: `${HOLD_MS}ms` }} />
        </span>
      )}
    </div>
  );
}
