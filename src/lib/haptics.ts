/**
 * The two vibrations the app uses. Both are silent on anything without the
 * API (desktop browsers, Electron) and on a mouse, so they never feel like a
 * stray buzz — they only confirm a touch that the eye may not notice.
 */
function buzz(ms: number): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (!window.matchMedia?.('(pointer: coarse)')?.matches) return;
    navigator.vibrate(ms);
  } catch {
    /* no haptics is not an error */
  }
}

/** A tab press: short enough to be felt as a click, not a buzz. */
export function tapFeedback(): void {
  buzz(8);
}

/** A long press that landed: two taps, so it is distinguishable from a click. */
export function longPressFeedback(): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    if (!window.matchMedia?.('(pointer: coarse)')?.matches) return;
    navigator.vibrate([10, 24, 14]);
  } catch {
    /* no haptics is not an error */
  }
}
