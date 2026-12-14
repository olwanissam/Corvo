import type { Guitar, GuitarSession } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the guitar practice log. The server owns it; this
 * mirrors it and refreshes whenever it changes. The arithmetic over it is
 * in `guitar.ts`, and what fills it is in `src/guitar/desk.ts`.
 */

let state: Guitar | null = null;
const listeners = new Set<() => void>();

async function refresh() {
  try {
    const response = await fetch('/api/guitar');
    if (!response.ok) return;
    state = (await response.json()) as Guitar;
    listeners.forEach((listener) => listener());
  } catch (error) {
    console.error(error);
  }
}

/** Send a change and say whether it took; what the server would not accept comes back as its own words. */
async function send(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(path, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.ok) return null;
    return ((await response.json().catch(() => ({}))) as { error?: string }).error ?? 'That could not be saved.';
  } catch {
    return 'The server could not be reached.';
  } finally {
    void refresh();
  }
}

void refresh();
serverEvents.addEventListener('guitar', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const guitarLog = {
  /** Null until it has been loaded for the first time. */
  get: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  add: (session: Omit<GuitarSession, 'id' | 'at' | 'day'>) => send('/api/guitar/sessions', 'POST', session),
  remove: (id: string) => send(`/api/guitar/sessions/${id}`, 'DELETE'),
  setAim: (minutes: number) => send('/api/guitar/aim', 'PUT', { minutes }),
};
