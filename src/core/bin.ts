import type { Binned } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the recycle bin: what was removed in the last week
 * and can still be put back. The server keeps it as part of the activity
 * log, where putting a thing back is undoing its removal.
 */

export interface BinState {
  /** Newest first; null until it has been loaded. */
  entries: Binned[] | null;
}

let state: BinState = { entries: null };
let watching = false;
const listeners = new Set<() => void>();

function set(next: BinState) {
  state = next;
  listeners.forEach((listener) => listener());
}

async function load(): Promise<boolean> {
  try {
    const response = await fetch('/api/bin');
    if (!response.ok) return false;
    const entries = (await response.json()) as Binned[];
    if (watching) set({ entries });
    return true;
  } catch {
    return false;
  }
}

/* While it is open, a removal or a putting back anywhere shows in it at once. */
serverEvents.addEventListener('activity', () => {
  if (watching) void load();
});

export const bin = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Load what the bin holds, for its screen. Resolves with whether that worked. */
  open() {
    watching = true;
    return load();
  },

  /** The screen has closed; the bin is loaded afresh the next time. */
  close() {
    watching = false;
    set({ entries: null });
  },

  /** Put one thing back. Resolves with a sentence when it could not be. */
  async restore(id: string): Promise<string> {
    try {
      const response = await fetch('/api/activity/undo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [id] }) });
      const body = (await response.json()) as { undone?: string[]; failed?: { why: string }[]; error?: string };
      void load();
      return body.undone?.length ? '' : (body.failed?.[0]?.why ?? body.error ?? 'That could not be put back.');
    } catch {
      return 'I could not reach the server.';
    }
  },
};
