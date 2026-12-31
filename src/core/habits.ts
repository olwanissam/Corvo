import type { Habit, Habits } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the habits: what each is, and the days it was done
 * on. The server owns them; this mirrors them and refreshes whenever they
 * change. A habit read from the health log takes its days from there (see
 * `health.ts`), and the arithmetic over both is in `strength.ts`.
 */

let state: Habits | null = null;
const listeners = new Set<() => void>();

function commit(next: Habits) {
  state = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/habits');
    if (response.ok) commit((await response.json()) as Habits);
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
serverEvents.addEventListener('habits', () => void refresh());
/* A habit is put away with the feature it belongs to. */
serverEvents.addEventListener('features', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

/** `until` is its last day and `times` the days it is to be done on before it stops by itself; null takes either off. */
export type HabitPatch = Partial<Pick<Habit, 'name' | 'icon' | 'target'>> & { item?: string | null; practice?: boolean; until?: string | null; times?: number | null };

export const habits = {
  /** Null until they have been loaded for the first time. */
  get: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  add: (habit: Pick<Habit, 'name' | 'target'> & Partial<Pick<Habit, 'icon' | 'source'>>) => send('/api/habits', 'POST', habit),
  change: (id: string, patch: HabitPatch) => send(`/api/habits/${id}`, 'PUT', patch),
  remove: (id: string) => send(`/api/habits/${id}`, 'DELETE'),
  /** Mark it as done on a day, or as not done. */
  mark: (id: string, day: string, done: boolean) => send(`/api/habits/${id}/days/${day}`, 'PUT', { done }),
};
