import type { Language, LanguageSession, Level } from './language';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the language coach's record. The server owns it;
 * this mirrors it and refreshes whenever it changes. The arithmetic over
 * it is in `language.ts`, and what fills it is the Language screen.
 */

let state: Language | null = null;
const listeners = new Set<() => void>();
let loading = false;
let again = false;

/** Fetch the record. A request made while one is on its way is folded into one more after it. */
async function refresh() {
  if (loading) {
    again = true;
    return;
  }
  loading = true;
  try {
    const response = await fetch('/api/language');
    if (response.ok) {
      state = (await response.json()) as Language;
      listeners.forEach((listener) => listener());
    }
  } catch (error) {
    console.error(error);
  } finally {
    loading = false;
    if (again) {
      again = false;
      void refresh();
    }
  }
}

/** Send a change and say whether it took; what the server would not accept comes back as its own words. */
async function send(path: string, method: string, body: unknown): Promise<string | null> {
  try {
    const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
    if (response.ok) return null;
    return ((await response.json().catch(() => ({}))) as { error?: string }).error ?? 'That could not be saved.';
  } catch {
    return 'The server could not be reached.';
  } finally {
    void refresh();
  }
}

void refresh();
serverEvents.addEventListener('language', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const languageLog = {
  /** Null until it has been loaded for the first time. */
  get: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  recall: (word: string, right: boolean) => send('/api/language/recall', 'POST', { word, right }),
  add: (session: Omit<LanguageSession, 'id' | 'at' | 'day'>) => send('/api/language/sessions', 'POST', session),
  set: (change: { level?: Level; fresh?: number }) => send('/api/language/settings', 'PUT', change),
};
