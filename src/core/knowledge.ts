import { clockTimes, dayKey, ending, isDone, settled, sortItems, withDoseTimes, type Change, type Ending, type Item, type Kind } from './items';

/**
 * The browser's view of what the assistant keeps track of. The server owns
 * the data; this mirrors it, applies the user's own edits immediately, and
 * refreshes whenever the server reports a change from anywhere else.
 */

export { TASK_GROUPS, clockKey, dayKey, isDone, isLater, repeatLabel, taskGroup, tasksByName } from './items';
export type { Item, Kind } from './items';

/** Items saved by the earlier, browser-only version; moved to the server once. */
const LEGACY_KEY = 'companion.knowledge';

let items: Item[] = [];
/** The item removed a moment ago, while it can still be put back. */
let removed: Item | null = null;
let forgetRemoved: ReturnType<typeof setTimeout> | undefined;
/** How long a removal can be undone for. */
const UNDO_MS = 8000;
const listeners = new Set<() => void>();
const changeListeners = new Set<(change: Change) => void>();

function commit(next: Item[]) {
  items = next;
  listeners.forEach((listener) => listener());
}

async function request(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${path} failed with ${response.status}`);
  return response.json();
}

async function refresh() {
  try {
    commit((await request('/api/items')) as Item[]);
  } catch (error) {
    console.error(error);
  }
}

/** Show an edit at once, send it, and fall back to the server's version if it didn't take. */
function edit(next: Item[], path: string, method: string, body?: unknown) {
  commit(next);
  request(path, method, body).catch(refresh);
}

async function moveLegacyItems() {
  const stored = localStorage.getItem(LEGACY_KEY);
  if (!stored) return;
  try {
    for (const { kind, text, time, important } of JSON.parse(stored) as Item[]) {
      await request('/api/items', 'POST', { kind, text, time, important });
    }
    localStorage.removeItem(LEGACY_KEY);
  } catch (error) {
    console.error(error);
  }
}

/* The server may sit in another time zone; tell it the user's, so "today" means the same on both sides. */
const zoned = request('/api/zone', 'POST', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(console.error);

const ready = zoned.then(refresh).then(moveLegacyItems).then(refresh);

/** The server's live channel; other mirrors of server data listen on it too. */
export const serverEvents = new EventSource('/api/events');
const events = serverEvents;
events.onmessage = (event) => {
  const change = JSON.parse(event.data as string) as Change;
  void refresh().then(() => changeListeners.forEach((listener) => listener(change)));
};
/* After a dropped connection the browser reconnects by itself; catch up on what was missed. */
events.onopen = () => void refresh();

/** Items of one kind in the order they should be dealt with. */
export const listOf = (kind: Kind, from: Item[] = items) => sortItems(kind, from);

export const knowledge = {
  /** Resolves once the items have been loaded for the first time. */
  ready,

  getItems: () => items,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Called after any change the server reports, including ones made by the assistant. */
  onChange(listener: (change: Change) => void) {
    changeListeners.add(listener);
    return () => {
      changeListeners.delete(listener);
    };
  },

  add(kind: Kind, text: string, time?: string, daily = false) {
    request('/api/items', 'POST', { kind, text, time: time || undefined, repeat: daily ? 'daily' : undefined }).catch(console.error);
  },

  /** Switch a task or reminder between coming back every day and being a one-off. */
  toggleRepeat(id: string) {
    const repeats = Boolean(items.find((item) => item.id === id)?.repeat);
    edit(
      items.map((item) =>
        item.id === id ? { ...item, repeat: repeats ? undefined : ('daily' as const), weekday: undefined, date: repeats ? item.date : undefined } : item,
      ),
      `/api/items/${id}`,
      'PATCH',
      { repeat: repeats ? null : 'daily' },
    );
  },

  remove(id: string) {
    removed = items.find((item) => item.id === id) ?? null;
    clearTimeout(forgetRemoved);
    forgetRemoved = setTimeout(() => {
      removed = null;
      listeners.forEach((listener) => listener());
    }, UNDO_MS);
    edit(items.filter((item) => item.id !== id), `/api/items/${id}`, 'DELETE');
  },

  /** The item removed a moment ago, or null once the chance to put it back has passed. */
  getRemoved: () => removed,

  /** Put back the item that was just removed, exactly as it was. */
  undoRemove() {
    const item = removed;
    if (!item) return;
    clearTimeout(forgetRemoved);
    removed = null;
    edit([...items, item], '/api/items/restore', 'POST', item);
  },

  toggleDone(id: string) {
    const doneOn = items.some((item) => item.id === id && isDone(item)) ? null : dayKey();
    edit(
      /* A medication with several doses is ticked, or unticked, dose and all. */
      items.map((item) => (item.id === id ? settled({ ...item, doneOn: doneOn ?? undefined, ...(item.doses && { doses: item.doses.map((dose) => ({ ...dose, doneOn: doneOn ?? undefined })) }) }) : item)),
      `/api/items/${id}`,
      'PATCH',
      { doneOn },
    );
  },

  /** Make an item stop by itself after a last day, a number of times, or both; null for never. What it has counted so far stays. */
  setEnds(id: string, ends: Pick<Ending, 'on' | 'after'> | null) {
    edit(
      items.map((item) => {
        if (item.id !== id) return item;
        const { ends: before, ...rest } = item;
        const next = ends && ending({ ...ends, done: before?.done });
        return next ? { ...rest, ends: next } : rest;
      }),
      `/api/items/${id}`,
      'PATCH',
      { ends },
    );
  },

  toggleImportant(id: string) {
    const important = !items.find((item) => item.id === id)?.important;
    edit(
      items.map((item) => (item.id === id ? { ...item, important } : item)),
      `/api/items/${id}`,
      'PATCH',
      { important },
    );
  },

  /** Note that it has been spoken of today; with `dose`, that one dose of a medication taken several times a day. */
  markAnnounced(id: string, dose?: string) {
    const announcedOn = dayKey();
    if (dose) {
      return edit(
        items.map((item) => (item.id === id ? settled({ ...item, doses: item.doses?.map((entry) => (entry.time === dose ? { ...entry, announcedOn } : entry)) }) : item)),
        `/api/items/${id}`,
        'PATCH',
        { dose, announced: true },
      );
    }
    edit(
      items.map((item) => (item.id === id ? { ...item, announcedOn } : item)),
      `/api/items/${id}`,
      'PATCH',
      { announcedOn },
    );
  },

  /** Tick or untick one dose of a medication taken several times a day. */
  toggleDose(id: string, dose: string) {
    const done = !items.find((item) => item.id === id)?.doses?.some((entry) => entry.time === dose && entry.doneOn === dayKey());
    edit(
      items.map((item) => (item.id === id ? settled({ ...item, doses: item.doses?.map((entry) => (entry.time === dose ? { ...entry, doneOn: done ? dayKey() : undefined } : entry)) }) : item)),
      `/api/items/${id}`,
      'PATCH',
      { dose, done },
    );
  },

  /** Set the times a medication is taken at: one makes it once a day, two or more give it a dose at each. A time it already had keeps its tick. */
  setDoseTimes(id: string, times: string[]) {
    if (clockTimes(times).length === 0) return;
    edit(
      items.map((item) => (item.id === id ? withDoseTimes(item, times) : item)),
      `/api/items/${id}`,
      'PATCH',
      { doses: clockTimes(times) },
    );
  },
};

/* A feature switched on or off puts reminders and tasks away or brings them back. */
serverEvents.addEventListener('features', () => void refresh());
