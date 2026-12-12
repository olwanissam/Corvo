import IcalExpander from 'ical-expander';
import { dayKey, type CalendarEvent } from '../src/core/items.ts';

/**
 * The user's calendars, read-only, through each calendar's private iCal
 * address (in Google Calendar: Settings, the calendar, "Secret address in
 * iCal format"). CALENDAR_ICS_URLS holds one or more of them, separated by
 * spaces or commas. Anyone with such an address can read that calendar, so
 * it is treated as a secret and never sent to the browser or logged.
 */

const REFRESH_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

const feeds = () => (process.env.CALENDAR_ICS_URLS ?? '').split(/[\s,]+/).filter((url) => /^https?:\/\//.test(url));
export const calendarConnected = () => feeds().length > 0;

interface Loaded {
  at: number;
  expanders: IcalExpander[];
}

let loaded: Loaded | undefined;
let loading: Promise<Loaded> | undefined;

async function download(): Promise<Loaded> {
  const expanders: IcalExpander[] = [];
  for (const [index, url] of feeds().entries()) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      expanders.push(new IcalExpander({ ics: await response.text(), maxIterations: 5000 }));
    } catch (error) {
      /* Name the feed by its position: the address itself is a secret. */
      console.error(`[calendar] could not read calendar ${index + 1}:`, error instanceof Error ? error.message : error);
    }
  }
  if (expanders.length === 0 && loaded) return loaded;
  return { at: Date.now(), expanders };
}

/** The parsed feeds, downloaded again when they are more than a few minutes old. */
async function current(): Promise<Loaded> {
  if (loaded && Date.now() - loaded.at < REFRESH_MS) return loaded;
  loading ??= download().finally(() => (loading = undefined));
  /* Serve what we have while a refresh runs; only the very first read has to wait. */
  if (loaded) {
    void loading.then((next) => (loaded = next));
    return loaded;
  }
  return (loaded = await loading);
}

interface IcalTime {
  isDate: boolean;
  year: number;
  month: number;
  day: number;
  toJSDate(): Date;
}

interface IcalEvent {
  uid: string;
  summary: string;
  location: string;
}

function toEvent(item: IcalEvent, start: IcalTime, end: IcalTime): CalendarEvent {
  const day = (time: IcalTime) => `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`;
  const allDay = start.isDate;
  return {
    id: `${item.uid}|${allDay ? day(start) : start.toJSDate().toISOString()}`,
    title: item.summary?.trim() || '(no title)',
    allDay,
    /* An all-day event has no instant: it is the same date wherever you are. Its end date is exclusive. */
    start: allDay ? day(start) : start.toJSDate().toISOString(),
    end: allDay ? day(end) : end.toJSDate().toISOString(),
    ...(item.location?.trim() && { location: item.location.trim() }),
  };
}

/** When an event begins, as a moment in this machine's time zone. */
export const startsAt = (event: CalendarEvent) => new Date(event.allDay ? `${event.start}T00:00` : event.start).getTime();

/** Events that overlap the given span of local days, in the order they happen. Empty when no calendar is connected. */
export async function eventsBetween(from: Date, to: Date): Promise<CalendarEvent[]> {
  if (!calendarConnected()) return [];
  const { expanders } = await current();
  const events: CalendarEvent[] = [];
  for (const expander of expanders) {
    /* Ask a day wider on each side, then cut precisely: all-day events are compared as dates, not instants. */
    const found = expander.between(new Date(from.getTime() - DAY_MS), new Date(to.getTime() + DAY_MS));
    for (const event of found.events) events.push(toEvent(event, event.startDate, event.endDate));
    for (const occurrence of found.occurrences) events.push(toEvent(occurrence.item, occurrence.startDate, occurrence.endDate));
  }
  const endsAt = (event: CalendarEvent) => new Date(event.allDay ? `${event.end}T00:00` : event.end).getTime();
  return events
    .filter((event) => startsAt(event) < to.getTime() && (endsAt(event) > from.getTime() || startsAt(event) >= from.getTime()))
    .sort((a, b) => startsAt(a) - startsAt(b) || Number(b.allDay) - Number(a.allDay));
}

/** Events from the start of today through the next `days` days. */
export function upcoming(days: number): Promise<CalendarEvent[]> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  return eventsBetween(start, new Date(start.getTime() + days * DAY_MS));
}

/** The coming week as plain text for the language model. */
export async function describeCalendar(): Promise<string> {
  if (!calendarConnected()) return 'Calendar: not connected.';
  let events: CalendarEvent[];
  try {
    events = await upcoming(7);
  } catch (error) {
    console.error('[calendar]', error instanceof Error ? error.message : error);
    return 'Calendar: could not be read just now.';
  }
  if (events.length === 0) return 'Calendar, today and the next six days: nothing scheduled.';
  const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const lines = events.map((event) => {
    const day = dayKey(new Date(startsAt(event)));
    const when = event.allDay ? `${day} all day` : `${day} ${clock(event.start)}-${clock(event.end)}`;
    return `- ${when}: ${event.title}${event.location ? ` (at ${event.location})` : ''}`;
  });
  return `Calendar, today and the next six days (read-only, from the user's Google Calendar):\n${lines.join('\n')}`;
}
