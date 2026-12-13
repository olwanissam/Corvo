import type { Health, HealthProfile } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the health log: the profile, the workouts, cardio
 * and weights, and which medications were taken on which day. The server
 * owns it; this mirrors it and refreshes whenever it changes.
 */

let state: Health | null = null;
const listeners = new Set<() => void>();

function commit(next: Health) {
  state = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/health');
    if (response.ok) commit((await response.json()) as Health);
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
serverEvents.addEventListener('health', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const health = {
  /** Null until it has been loaded for the first time. */
  get: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  logWeight: (kg: number) => send('/api/health/entries', 'POST', { kind: 'weight', kg }),
  remove: (id: string) => send(`/api/health/entries/${id}`, 'DELETE'),
  /** null clears the height or the goal weight. */
  setProfile: (patch: { [Key in keyof HealthProfile]?: HealthProfile[Key] | null }) => send('/api/health/profile', 'PUT', patch),
};
