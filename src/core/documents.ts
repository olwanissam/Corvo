import type { Paper } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of the documents kept whole: what the assistant has
 * written out for the user, and the résumé on file. The server owns them;
 * this mirrors the list and refreshes when it changes.
 */

let list: Paper[] = [];
const listeners = new Set<() => void>();

/**
 * The text a document had before it was changed from elsewhere (by the
 * assistant, or on another device), kept until the change has been shown on
 * the Documents screen, which lights what is different. A correction made
 * on this page is the reader's own and is not kept here.
 */
const earlier = new Map<string, { text: string; at: number }>();
const mine = new Set<string>();
/** A change that nobody opened the document to see is forgotten after this long. */
const CHANGE_KEPT_MS = 30 * 60_000;

function commit(next: Paper[]) {
  for (const paper of next) {
    const was = list.find((other) => other.id === paper.id);
    if (!was || was.text === paper.text || mine.has(paper.id)) continue;
    const kept = earlier.get(paper.id);
    /* Changed twice before it was looked at: what is lit is everything since it was last seen. Changed back: there is nothing to light. */
    if (!kept) earlier.set(paper.id, { text: was.text, at: Date.now() });
    else if (kept.text === paper.text) earlier.delete(paper.id);
    else kept.at = Date.now();
  }
  for (const id of earlier.keys()) if (!next.some((paper) => paper.id === id)) earlier.delete(id);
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

  /** The text this document had before it was changed from elsewhere, while that change is still to be shown; null otherwise. */
  before(id: string): string | null {
    const kept = earlier.get(id);
    return kept && Date.now() - kept.at < CHANGE_KEPT_MS ? kept.text : null;
  },

  /** The change has been shown: the document is as it is from here on. */
  settle(id: string) {
    if (!earlier.delete(id)) return;
    listeners.forEach((listener) => listener());
  },

  /** Keep a correction made on the screen. Resolves to what went wrong, or to nothing when it is kept. */
  async save(id: string, patch: { title: string; text: string }): Promise<string | null> {
    /* The reader's own correction is not a change to point out to them, and it is the newest state there is. */
    mine.add(id);
    earlier.delete(id);
    try {
      const response = await fetch(`/api/documents/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
      if (!response.ok) return ((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'It could not be saved.';
      await refresh();
      return null;
    } catch {
      return 'The server could not be reached, so it was not saved.';
    } finally {
      mine.delete(id);
    }
  },

  /** Keep a document written on the screen. Resolves to its id, or to what went wrong. */
  async create(paper: { title: string; text: string }): Promise<{ id: string } | { problem: string }> {
    try {
      const response = await fetch('/api/documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(paper) });
      const answer = (await response.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!response.ok || !answer?.id) return { problem: answer?.error ?? 'It could not be saved.' };
      await refresh();
      return { id: answer.id };
    } catch {
      return { problem: 'The server could not be reached, so it was not saved.' };
    }
  },

  remove(id: string) {
    commit(list.filter((paper) => paper.id !== id));
    fetch(`/api/documents/${id}`, { method: 'DELETE' }).then(refresh, refresh);
  },
};
