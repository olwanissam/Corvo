import type { Paper } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the documents kept whole: what the assistant has
 * written out for the user, and the résumé on file. The server owns them;
 * this mirrors the list and refreshes when it changes.
 */

let list: Paper[] = [];
const listeners = new Set<() => void>();

function commit(next: Paper[]) {
  list = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/documents');
    if (response.ok) commit((await response.json()) as Paper[]);
  } catch (error) {
    console.error(error);
  }
}

void refresh();
serverEvents.addEventListener('documents', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

/** How long a text is, as the forms it is pasted into count it: every character, spaces and line ends included. */
export const sizeOf = (text: string) => ({ characters: text.length, words: text.split(/\s+/).filter(Boolean).length });

export const documents = {
  /** The latest changed first, the résumé on file last. */
  getAll: () => list,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Keep a correction made on the screen. Resolves to what went wrong, or to nothing when it is kept. */
  async save(id: string, patch: { title: string; text: string }): Promise<string | null> {
    try {
      const response = await fetch(`/api/documents/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      if (!response.ok) return ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'It could not be saved.';
      await refresh();
      return null;
    } catch {
      return 'The server could not be reached, so it was not saved.';
    }
  },

  remove(id: string) {
    commit(list.filter((paper) => paper.id !== id));
    fetch(`/api/documents/${id}`, { method: 'DELETE' }).then(refresh, refresh);
  },
};
