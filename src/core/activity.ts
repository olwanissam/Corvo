import { ASSISTANT_NAME } from '../config';
import { worthToast, type Activity, type Actor } from './items';
import { serverEvents } from './knowledge';
import { comesInFront, flash } from './sight';

/**
 * The browser's view of the activity log, and the toasts raised from it.
 *
 * The server sends every change as it is recorded, and every one that is
 * not the user's own is shown. What the assistant changes in a reply is lit
 * up where it stands when it is in front of the user (see `sight.ts`).
 * Everything else, and whatever arrives from Telegram, the job search or
 * the nightly review, is shown as a toast: one per reply, search or review,
 * however many changes it made, with a Show that goes to where the change
 * is and an Undo for the ones that can be taken back. Everything, toast or
 * not, is on the Activity screen.
 */

export type { Activity, Actor } from './items';

export const ACTOR_NAMES: Record<Actor, string> = {
  assistant: ASSISTANT_NAME,
  telegram: 'Telegram',
  screen: 'You',
  search: 'Job search',
  review: 'Nightly review',
};

export interface Toast {
  /** The batch its changes share, or the id of its one change. */
  key: string;
  by: Actor;
  entries: Activity[];
  /** Set once Undo has been pressed: how that went. */
  outcome?: 'undoing' | 'undone' | 'failed';
  /** Why an undo failed. */
  why?: string;
}

export interface ActivityState {
  /** The log, newest first; null until it has been loaded. */
  entries: Activity[] | null;
  /** There may be older entries than those loaded. */
  more: boolean;
  toasts: Toast[];
  /** Out-of-sight changes made while this page was not open to show them. */
  unseen: number;
}

/** How many of a toast's changes are spelled out; the rest are counted. */
export const SHOWN = 3;
/**
 * How long a toast stays once it has stopped changing: long enough to read
 * and no longer. Six seconds for one line and a second and a half for each
 * further line, never under five seconds or over ten.
 */
const SHORTEST_MS = 5000;
const LONGEST_MS = 10_000;
export function stayFor(toast: Pick<Toast, 'entries' | 'outcome'>) {
  const lines = Math.min(toast.entries.length, SHOWN) + (toast.entries.length > SHOWN ? 1 : 0) + (toast.outcome === 'failed' ? 1 : 0);
  return Math.min(LONGEST_MS, Math.max(SHORTEST_MS, 4500 + 1500 * lines));
}
/** How long the word "Undone" stays. */
const DONE_MS = 2500;
const MOST_TOASTS = 4;
const PAGE = 100;
/** The time of the newest out-of-sight change this browser has shown. */
const SEEN_KEY = 'companion.activity.seen';

let state: ActivityState = { entries: null, more: false, toasts: [], unseen: 0 };
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Toasts the pointer is over, which stay for as long as it is. */
const held = new Set<string>();

function set(patch: Partial<ActivityState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function saw(at: string) {
  if (at > (localStorage.getItem(SEEN_KEY) ?? '')) localStorage.setItem(SEEN_KEY, at);
}

function dismiss(key: string) {
  clearTimeout(timers.get(key));
  timers.delete(key);
  held.delete(key);
  if (state.toasts.some((toast) => toast.key === key)) set({ toasts: state.toasts.filter((toast) => toast.key !== key) });
}

/** Start, or start again, the time a toast has left. It does not run while the page is hidden or the pointer is on the toast. */
function expire(key: string) {
  clearTimeout(timers.get(key));
  timers.delete(key);
  const toast = state.toasts.find((candidate) => candidate.key === key);
  if (!toast || document.visibilityState !== 'visible' || held.has(key)) return;
  timers.set(key, setTimeout(() => dismiss(key), toast.outcome === 'undone' ? DONE_MS : stayFor(toast)));
}

/* A toast raised while the page was in the background waits for the user to come back to it. */
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  for (const toast of state.toasts) if (!timers.has(toast.key) && toast.outcome !== 'undoing') expire(toast.key);
});

function raise(entry: Activity) {
  const key = entry.batch ?? entry.id;
  const current = state.toasts.find((toast) => toast.key === key);
  const toast: Toast = current && !current.outcome ? { ...current, entries: [...current.entries, entry] } : { key, by: entry.by, entries: [entry] };
  const others = state.toasts.filter((other) => other.key !== key);
  /* The oldest make way when there are too many. */
  for (const dropped of others.slice(0, Math.max(0, others.length + 1 - MOST_TOASTS))) dismiss(dropped.key);
  set({ toasts: [...state.toasts.filter((other) => other.key !== key), toast] });
  expire(key);
  saw(entry.at);
}

/** Replies whose first change has been lit: only that one moves the page and the character's eyes. */
const led: string[] = [];

/** Show one change the assistant made in a reply: lit where it stands when that is in sight, as a toast when it is not. */
async function show(entry: Activity) {
  const element = entry.where?.id ? await comesInFront(entry.where.id) : null;
  if (!element) return raise(entry);
  const key = entry.batch ?? entry.id;
  flash(element, !led.includes(key));
  if (!led.includes(key)) led.push(key);
  if (led.length > 20) led.shift();
  saw(entry.at);
}

async function fetchPage(before?: string): Promise<Activity[] | null> {
  try {
    const response = await fetch(`/api/activity${before ? `?before=${encodeURIComponent(before)}` : ''}`);
    return response.ok ? ((await response.json()) as Activity[]) : null;
  } catch {
    return null;
  }
}

/** Count what happened out of sight since this browser last showed any of it. */
async function catchUp() {
  const seen = localStorage.getItem(SEEN_KEY);
  /* A browser that has never been shown any starts counting from now. */
  if (seen === null) return void localStorage.setItem(SEEN_KEY, new Date().toISOString());
  const recent = await fetchPage();
  if (recent) set({ unseen: recent.filter((entry) => entry.at > seen && worthToast(entry) && !entry.undoneAt).length });
}
void catchUp();

serverEvents.addEventListener('activity', (event) => {
  const news = JSON.parse((event as MessageEvent<string>).data) as { entry?: Activity; undone?: string[] };
  if (news.entry) {
    const entry = news.entry;
    if (state.entries) set({ entries: [entry, ...state.entries] });
    if (entry.by === 'assistant') void show(entry);
    else if (entry.by !== 'screen') raise(entry);
  }
  if (news.undone) {
    const undone = news.undone;
    const at = new Date().toISOString();
    const mark = (entry: Activity): Activity => (undone.includes(entry.id) ? { ...entry, undoable: false, undoneAt: at } : entry);
    set({
      ...(state.entries && { entries: state.entries.map(mark) }),
      toasts: state.toasts.map((toast) => ({ ...toast, entries: toast.entries.map(mark) })),
    });
  }
});

async function sendUndo(ids: string[]): Promise<{ undone: string[]; why?: string }> {
  try {
    const response = await fetch('/api/activity/undo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) });
    const body = (await response.json()) as { undone?: string[]; failed?: { why: string }[]; error?: string };
    return { undone: body.undone ?? [], why: body.failed?.[0]?.why ?? body.error };
  } catch {
    return { undone: [], why: 'I could not reach the server.' };
  }
}

export const activityLog = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Load the newest entries, for the Activity screen. Opening it counts as having seen what was waiting. */
  async open() {
    localStorage.setItem(SEEN_KEY, new Date().toISOString());
    set({ unseen: 0 });
    const page = await fetchPage();
    if (page) set({ entries: page, more: page.length === PAGE });
    return page !== null;
  },

  async older() {
    const last = state.entries?.at(-1);
    if (!last) return;
    const page = await fetchPage(last.at);
    if (page && state.entries) set({ entries: [...state.entries, ...page.filter((entry) => !state.entries!.some((have) => have.id === entry.id))], more: page.length === PAGE });
  },

  /** The Activity screen has closed; the log is loaded afresh the next time. */
  close() {
    set({ entries: null, more: false });
  },

  /** Take one change back, from the Activity screen. Resolves with a sentence when it could not be. */
  async undo(id: string): Promise<string> {
    const { undone, why } = await sendUndo([id]);
    return undone.length > 0 ? '' : (why ?? 'That could not be undone.');
  },

  /** Take back everything in a toast that can be. */
  async undoToast(key: string) {
    const toast = state.toasts.find((candidate) => candidate.key === key);
    const ids = toast?.entries.filter((entry) => entry.undoable).map((entry) => entry.id) ?? [];
    if (!toast || ids.length === 0 || toast.outcome === 'undoing') return;
    const update = (patch: Partial<Toast>) => set({ toasts: state.toasts.map((candidate) => (candidate.key === key ? { ...candidate, ...patch } : candidate)) });
    clearTimeout(timers.get(key));
    timers.delete(key);
    update({ outcome: 'undoing' });
    const { undone, why } = await sendUndo(ids);
    held.delete(key);
    if (undone.length === ids.length) {
      update({ outcome: 'undone' });
      expire(key);
    } else {
      update({ outcome: 'failed', why: why ?? 'That could not be undone.' });
      expire(key);
    }
  },

  dismiss,

  /** Clear every toast at once, for when they have piled up. */
  dismissAll() {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
    held.clear();
    if (state.toasts.length > 0) set({ toasts: [] });
  },

  /** The pointer is on a toast, or has left it. */
  hold(key: string, on: boolean) {
    if (on) {
      held.add(key);
      clearTimeout(timers.get(key));
      timers.delete(key);
    } else {
      held.delete(key);
      const toast = state.toasts.find((candidate) => candidate.key === key);
      if (toast && toast.outcome !== 'undoing') expire(key);
    }
  },
};
