import type { CalendarEvent } from './items';
import { knowledge, serverEvents } from './knowledge';
import { timeOf, type Hours } from './hours';

/**
 * The browser's view of the user's calendar: today's and tomorrow's events,
 * fetched from this app's server, which reads the calendar feeds.
 */

export type { CalendarEvent } from './items';

export interface CalendarState {
  /** False until a calendar address has been configured on the server. */
  connected: boolean;
  events: CalendarEvent[];
}

const REFRESH_MS = 5 * 60_000;

let state: CalendarState = { connected: false, events: [] };
const listeners = new Set<() => void>();

async function refresh() {
  try {
    const response = await fetch('/api/calendar');
    if (!response.ok) return;
    state = (await response.json()) as CalendarState;
    listeners.forEach((listener) => listener());
  } catch (error) {
    console.error(error);
  }
}

/* Wait for the server to know the user's time zone, which decides what counts as today. */
const ready = knowledge.ready.then(refresh);
setInterval(() => void refresh(), REFRESH_MS);
/* An event the assistant has just added, moved or removed. */
serverEvents.addEventListener('calendar', () => void refresh());

const dayOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** When an event begins, in local time. */
export const startOf = (event: CalendarEvent) => new Date(event.allDay ? `${event.start}T00:00` : event.start);
const endOf = (event: CalendarEvent) => new Date(event.allDay ? `${event.end}T00:00` : event.end);

/** When an event starts, on the clock picked for showing times. */
export const clockOf = (event: CalendarEvent, hours: Hours = '24') => (event.allDay ? 'all day' : timeOf(startOf(event), hours));

/** Events happening on the given day (today by default), including ones that began earlier and are still running. */
export function eventsOn(events: CalendarEvent[], day = new Date()) {
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return events.filter((event) => startOf(event) < to && (endOf(event) > from || dayOf(startOf(event)) === dayOf(from)));
}

export const calendar = {
  /** Resolves once the calendar has been asked for the first time. */
  ready,
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
