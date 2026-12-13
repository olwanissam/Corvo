import type { Memory } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the abilities the assistant thinks are worth
 * building. They are entries of kind `feature` in its long-term memory,
 * which the server owns; this mirrors them and refreshes when the memory
 * changes.
 */

let list: Memory[] = [];
const listeners = new Set<() => void>();

function commit(next: Memory[]) {
  list = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/memories');
    if (!response.ok) return;
    const all = (await response.json()) as Memory[];
    commit(all.filter((entry) => entry.kind === 'feature').reverse());
  } catch (error) {
    console.error(error);
  }
}

void refresh();
serverEvents.addEventListener('memories', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const ideas = {
  /** Newest first. */
  getAll: () => list,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async add(text: string) {
    await fetch('/api/memories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'feature', text }) });
    await refresh();
  },

  remove(id: string) {
    commit(list.filter((entry) => entry.id !== id));
    fetch(`/api/memories/${id}`, { method: 'DELETE' }).then(refresh, refresh);
  },
};
