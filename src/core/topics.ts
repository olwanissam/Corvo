import type { Topic } from './items';
import { serverEvents } from './knowledge';

/**
 * The browser's view of what has been saved to dig into later. The server
 * owns the list; this mirrors it and refreshes whenever it changes.
 */

export type { Topic } from './items';

let list: Topic[] = [];
/* Whether every saved topic is listed, or only the few newest still to be read. Not kept: each visit starts with the few. */
let everything = false;
const listeners = new Set<() => void>();

function commit(next: Topic[]) {
  list = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/topics');
    if (response.ok) commit((await response.json()) as Topic[]);
  } catch (error) {
    console.error(error);
  }
}

/** Show an edit at once, send it, and fall back to the server's version if it didn't take. */
function edit(next: Topic[], path: string, method: string, body?: unknown) {
  commit(next);
  fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
    .then((response) => (response.ok ? undefined : refresh()))
    .catch(refresh);
}

const ready = refresh();
serverEvents.addEventListener('topics', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const topics = {
  /** Resolves once the list has been loaded for the first time. */
  ready,
  getAll: () => list,
  allShown: () => everything,

  /** List every saved topic, or go back to the few newest still to be read. */
  showAll(on: boolean) {
    if (everything === on) return;
    everything = on;
    listeners.forEach((listener) => listener());
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setDone(id: string, done: boolean) {
    const doneOn = done ? new Date().toISOString().slice(0, 10) : undefined;
    edit(list.map((topic) => (topic.id === id ? { ...topic, doneOn } : topic)), `/api/topics/${id}`, 'PATCH', { done });
  },

  remove(id: string) {
    edit(list.filter((topic) => topic.id !== id), `/api/topics/${id}`, 'DELETE');
  },
};
