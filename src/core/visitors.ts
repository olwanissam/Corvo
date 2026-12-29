import type { VisitorLink, Visitors } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the public door: what visitors have left, the
 * links that open it, and its switches. The server keeps all of it; this
 * holds a copy while the Visitors screen is open, and the number of
 * requests still waiting, for the Menu.
 */

export interface VisitorsState {
  /** Null until it has been loaded. */
  view: Visitors | null;
  /** Requests not yet answered or read. */
  waiting: number;
  /** What the last change came to, in the server's words: where an invitation went, or why none did. */
  note: string;
}

let state: VisitorsState = { view: null, waiting: 0, note: '' };
let watching = false;
const listeners = new Set<() => void>();

function set(next: Partial<VisitorsState>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

async function load(): Promise<boolean> {
  try {
    const response = await fetch('/api/visitors');
    if (!response.ok) return false;
    const view = (await response.json()) as Visitors;
    const waiting = view.requests.filter((request) => request.status === 'new').length;
    set(watching ? { view, waiting } : { waiting });
    return true;
  } catch {
    return false;
  }
}

/** Ask the server for one change and show what came of it. Resolves with a sentence when it could not be made. */
async function ask(path: string, method: string, body?: unknown): Promise<string> {
  try {
    const response = await fetch(path, { method, ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
    const answer = (await response.json().catch(() => ({}))) as { error?: string; note?: string };
    void load();
    set({ note: response.ok ? (answer.note ?? '') : '' });
    return response.ok ? '' : (answer.error ?? 'That could not be done.');
  } catch {
    return 'I could not reach the server.';
  }
}

serverEvents.addEventListener('visitors', () => void load());
void load();

export const visitors = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  open() {
    watching = true;
    return load();
  },

  close() {
    watching = false;
    set({ view: null, note: '' });
  },

  set: (change: { paused?: boolean; owner?: string; brief?: string; front?: string; manner?: string; strength?: number }) => ask('/api/visitors', 'PATCH', change),
  accept: (id: string, time: number) => ask(`/api/visitors/requests/${id}`, 'POST', { do: 'accept', time }),
  decline: (id: string) => ask(`/api/visitors/requests/${id}`, 'POST', { do: 'decline' }),
  /** Send the invitation for a meeting accepted earlier. */
  invite: (id: string) => ask(`/api/visitors/requests/${id}`, 'POST', { do: 'invite' }),
  disconnectCalendar: () => ask('/api/google/calendar', 'DELETE'),
  seen: (id: string) => ask(`/api/visitors/requests/${id}`, 'POST', { do: 'seen' }),
  block: (id: string) => ask(`/api/visitors/requests/${id}`, 'POST', { do: 'block' }),
  remove: (id: string) => ask(`/api/visitors/requests/${id}`, 'DELETE'),
  unblock: (key: string) => ask(`/api/visitors/blocked/${key}`, 'DELETE'),
  /** Take an address off the demo page's waiting list. */
  unlist: (id: string) => ask(`/api/visitors/waitlist/${id}`, 'DELETE'),
  link: (label: string) => ask('/api/visitors/links', 'POST', { label }),
  unlink: (id: string) => ask(`/api/visitors/links/${id}`, 'DELETE'),

  /** The address a link opens, to hand to someone. */
  addressOf: (link: VisitorLink) => `${state.view?.address || 'https://the public address'}/v/${link.secret}`,
};
