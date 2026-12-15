import { assistant } from './assistant';
import { board } from './board';
import type { Thought } from './consider';
import { serverEvents } from './knowledge';
import { session } from './session';

/**
 * The browser's view of the To consider board: the user's own ideas. The
 * server owns them; this mirrors the list and refreshes whenever it changes,
 * which is also how the page of an idea fills in while it is being discussed.
 */

export type { Thought } from './consider';

let list: Thought[] = [];
const listeners = new Set<() => void>();

function commit(next: Thought[]) {
  list = next;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/thoughts');
    if (response.ok) commit((await response.json()) as Thought[]);
  } catch (error) {
    console.error(error);
  }
}

/** Send a change and take the server's version of the list afterwards. Resolves to a sentence when it was refused. */
async function send(path: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const problem = response.ok ? null : (((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That could not be saved.');
    await refresh();
    return problem;
  } catch {
    return 'That could not be saved: the server did not answer.';
  }
}

const ready = refresh();
serverEvents.addEventListener('thoughts', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());

export const thoughts = {
  /** Resolves once the list has been loaded for the first time. */
  ready,
  getAll: () => list,
  get: (id: string | null) => (id ? (list.find((thought) => thought.id === id) ?? null) : null),

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  add: (title: string, note?: string) => send('/api/thoughts', 'POST', { title, ...(note && { note }) }),

  /** Change one; what can be given is listed with the route in server/api.ts. Shown at once where it is a plain field. */
  change(id: string, patch: Record<string, unknown>) {
    const plain = Object.fromEntries(Object.entries(patch).filter(([key]) => ['title', 'what', 'why', 'questions', 'decisions', 'notes', 'phases', 'stage'].includes(key)));
    if (Object.keys(plain).length > 0) commit(list.map((thought) => (thought.id === id ? ({ ...thought, ...plain } as Thought) : thought)));
    return send(`/api/thoughts/${id}`, 'PATCH', patch);
  },

  remove(id: string) {
    commit(list.filter((thought) => thought.id !== id));
    return send(`/api/thoughts/${id}`, 'DELETE');
  },

  addTask: (id: string, text: string, phase?: string) => send(`/api/thoughts/${id}/tasks`, 'POST', { text, ...(phase && { phase }) }),
  removeTask: (id: string, task: string) => send(`/api/thoughts/${id}/tasks/${task}`, 'DELETE'),
};

/** Load an idea for discussion: discussion mode comes on with its page beside the character, who asks where to begin. */
export function discussIdea(thought: Thought) {
  session.closeScreens();
  board.close();
  session.discuss(thought.id);
  void assistant.say(`${thought.title}. Where shall we start?`);
}
