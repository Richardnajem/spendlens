import { Component, type ErrorInfo, type ReactNode } from 'react';
import { error as logError } from '../lib/logger';

interface State {
  message: string | null;
}

/** A render crash gets a readable screen, not a blank page, and is logged. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    logError('The app hit a rendering error', `${String(error)} · ${info.componentStack ?? ''}`.slice(0, 600));
  }

  render(): ReactNode {
    if (this.state.message) {
      return (
        <div className="grid min-h-screen place-items-center p-6">
          <div className="glass max-w-lg p-7">
            <p className="eyebrow text-rose-300/80">Something broke</p>
            <h1 className="mt-3 text-xl font-semibold text-white">SpendLens could not draw this screen</h1>
            <p className="mt-2 text-sm leading-relaxed text-white/50">
              Your data is untouched — it lives in the sheet and the cached copy on this device. The error is in
              the log.
            </p>
            <pre className="mt-4 overflow-auto rounded-xl border border-white/10 bg-black/30 p-3 text-[11px] text-rose-200/80">
              {this.state.message}
            </pre>
            <button type="button" className="btn btn-primary mt-5" onClick={() => window.location.reload()}>
              Reload the app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
