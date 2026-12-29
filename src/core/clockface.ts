import { useSyncExternalStore } from 'react';
import { inHours, isHours, timeOf, timesIn, type Hours } from './hours';
import { serverEvents } from './knowledge';

/**
 * The clock the page shows times on, 24-hour or 12-hour, as the server keeps
 * it (see hours.ts). Every screen that shows a time reads it here, so that a
 * change on the Settings screen, here or on another device, shows at once.
 * The browser remembers the last one, so that the page does not open on the
 * other clock while the server is being asked.
 */

const STORAGE_KEY = 'companion.hours';

let state: Hours = '24';
try {
  const kept = localStorage.getItem(STORAGE_KEY);
  if (isHours(kept)) state = kept;
} catch {
  /* Nothing kept. */
}
const listeners = new Set<() => void>();

function take(next: unknown) {
  if (!isHours(next) || next === state) return;
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* It holds until the page is closed. */
  }
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/settings');
    if (response.ok) take(((await response.json()) as { hours?: unknown }).hours);
  } catch {
    /* The server could not be asked: the page keeps what it knows. */
  }
}

export const clockface = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** What the Settings screen was just told by the server. */
  take,
  refresh,
};

/** For a screen that shows times: the clock picked, and drawn again when another is. */
export const useHours = (): Hours => useSyncExternalStore(clockface.subscribe, clockface.getState);

/** A stored time, "16:30", as the page shows it. */
export const shown = (time: string) => inHours(time, state);
/** The time of day of a moment, as the page shows it. */
export const shownAt = (moment: Date | string) => timeOf(typeof moment === 'string' ? new Date(moment) : moment, state);
/** A sentence with times in it, as the page shows it. */
export const shownIn = (text: string) => timesIn(text, state);

void refresh();
serverEvents.addEventListener('hours', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());
