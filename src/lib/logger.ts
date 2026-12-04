import type { LogEntry, LogLevel } from './types';

/**
 * Workspace rule: an error is never console-only. Everything that goes wrong —
 * a failed sync, a bad settings value, a rejected fetch — lands here and is
 * visible in the header badge and the Logs drawer. Newest 200, in localStorage.
 */
const KEY = 'spendlens:logs';
const MAX = 200;

let entries: LogEntry[] = read();
const listeners = new Set<() => void>();

function read(): LogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LogEntry[];
    return Array.isArray(parsed) ? parsed.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries));
  } catch {
    /* a full quota must not break the page */
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function record(level: LogLevel, message: string, detail?: string): void {
  const entry: LogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    level,
    message,
    detail,
  };
  entries = [entry, ...entries].slice(0, MAX);
  persist();
  emit();

  const line = `[spendlens] ${level}: ${message}${detail ? ` — ${detail}` : ''}`;
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.info(line);
}

export function info(message: string, detail?: string): void {
  record('info', message, detail);
}

export function warn(message: string, detail?: string): void {
  record('warn', message, detail);
}

export function error(message: string, detail?: string): void {
  record('error', message, detail);
}

export function getLogs(): LogEntry[] {
  return entries;
}

export function errorCount(): number {
  return entries.filter((entry) => entry.level === 'error').length;
}

export function subscribeLogs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearLogs(): void {
  entries = [];
  persist();
  emit();
}
