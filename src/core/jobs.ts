import type { JobSearch } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the morning job search: its settings, whether one
 * is running, and how many found jobs are waiting. The server owns all of
 * it; this mirrors it and refreshes whenever the job hunt changes.
 */

let state: JobSearch = { on: false, brief: '', hour: 8, weekdays: false, running: false, waiting: 0 };
const listeners = new Set<() => void>();

function commit(next: JobSearch) {
  state = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/job-search');
    if (response.ok) commit((await response.json()) as JobSearch);
  } catch (error) {
    console.error(error);
  }
}

const json = (method: string, body?: unknown) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

void refresh();
serverEvents.addEventListener('jobs', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const jobs = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async set(patch: { on?: boolean; brief?: string; hour?: number; weekdays?: boolean }) {
    const response = await fetch('/api/job-search', json('PUT', patch));
    if (response.ok) commit((await response.json()) as JobSearch);
  },

  /** Start a search now. Resolves with a sentence to show if it could not start. */
  async searchNow(): Promise<string> {
    const response = await fetch('/api/job-search/run', json('POST'));
    if (response.ok) return commit((await response.json()) as JobSearch), '';
    return ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The search could not be started.';
  },
};
