import IcalExpander from 'ical-expander';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  /** When the download began: only a change made before that can be in it. */
  began: number;
  expanders: IcalExpander[];
}

let loaded: Loaded | undefined;
let loading: Promise<Loaded> | undefined;

/*
 * What the assistant has just written to the calendar (agenda.ts). The feed
 * is Google's own copy and is brought up to date some time after a change,
 * so until a download agrees with a change, the change is laid over what the
 * feed says: an event that was removed or moved is left out, and the one
 * that was added or changed is put in. It is kept in a file so that a
 * restart in between does not bring the old calendar back.
 */
interface Written {
  at: number;
  event: CalendarEvent;
}

const WRITTEN_FILE = fileURLToPath(new URL('../data/calendar-written.json', import.meta.url));
/** A change the feed never comes to agree with, such as one to a calendar the feed does not cover, stops being shown after this long. */
const WRITTEN_MS = 24 * 60 * 60_000;
/** For this long after a change, the feed is read again this often, to see it catch up. */
const WATCH_MS = 15 * 60_000;
const QUICK_MS = 60_000;

/* The net of the changes: events to leave out of what the feed says, and events to put in. */
let hidden: Written[] = [];
let extra: Written[] = [];
const young = (change: Written) => typeof change?.at === 'number' && typeof change.event?.title === 'string' && Date.now() - change.at < WRITTEN_MS;
try {
  const read = JSON.parse(readFileSync(WRITTEN_FILE, 'utf8')) as { hidden?: Written[]; extra?: Written[] };
  hidden = (Array.isArray(read.hidden) ? read.hidden : []).filter(young);
  extra = (Array.isArray(read.extra) ? read.extra : []).filter(young);
} catch {
  /* Nothing written yet. */
}

const listeners = new Set<() => void>();
/** Told when the calendar has been written to, so that a page can read it again. */
export function onCalendarChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function keepWritten() {
  try {
    mkdirSync(dirname(WRITTEN_FILE), { recursive: true });
    writeFileSync(WRITTEN_FILE, JSON.stringify({ hidden, extra }));
  } catch (error) {
    console.error('[calendar]', error instanceof Error ? error.message : error);
  }
}

/** The same event: its title and when it starts. */
const same = (a: CalendarEvent, b: CalendarEvent) => a.allDay === b.allDay && a.title.trim() === b.title.trim() && (a.allDay ? a.start === b.start : Date.parse(a.start) === Date.parse(b.start));
/** The same in everything that is shown. */
const alike = (a: CalendarEvent, b: CalendarEvent) => same(a, b) && (a.allDay ? a.end === b.end : Date.parse(a.end) === Date.parse(b.end)) && (a.location ?? '') === (b.location ?? '');

/** Called by agenda.ts after Google has taken a change: the event as it was, if it was there, and as it is, if it still is. */
export function calendarWritten(change: { gone?: CalendarEvent; here?: CalendarEvent }) {
  const at = Date.now();
  const { gone, here } = change;
  hidden = hidden.filter(young);
  extra = extra.filter(young);
  if (gone) {
    extra = extra.filter((kept) => !same(kept.event, gone));
    hidden = [...hidden.filter((kept) => !same(kept.event, gone)), { at, event: gone }];
  }
  if (here) {
    hidden = hidden.filter((kept) => !same(kept.event, here));
    extra = [...extra.filter((kept) => !same(kept.event, here)), { at, event: here }];
  }
  keepWritten();
  listeners.forEach((listener) => listener());
}

/** The feed as it would be with the recent changes made to it. */
function withWritten(events: CalendarEvent[]): CalendarEvent[] {
  const out = hidden.filter(young).map((kept) => kept.event);
  const put = extra.filter(young).map((kept) => kept.event);
  return [...events.filter((event) => !out.some((gone) => same(event, gone)) && !put.some((here) => same(event, here))), ...put];
}

/** Drop the changes that a download begun after them agrees with. */
function settle(next: Loaded) {
  const before = hidden.length + extra.length;
  const has = (event: CalendarEvent, test: (a: CalendarEvent, b: CalendarEvent) => boolean) => {
    const at = startsAt(event);
    return gather(next.expanders, new Date(at - 2 * DAY_MS), new Date(at + 2 * DAY_MS)).some((found) => test(found, event));
  };
  hidden = hidden.filter((kept) => young(kept) && (next.began <= kept.at || has(kept.event, same)));
  extra = extra.filter((kept) => young(kept) && (next.began <= kept.at || !has(kept.event, alike)));
  if (hidden.length + extra.length !== before) keepWritten();
}

async function download(): Promise<Loaded> {
  const began = Date.now();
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
  const next = { at: Date.now(), began, expanders };
  if (hidden.length + extra.length > 0) settle(next);
  return next;
}

/** The parsed feeds, downloaded again when they are more than a few minutes old. */
async function current(): Promise<Loaded> {
  /* Just after a change of the assistant's own, the feed is watched more closely. */
  const watching = [...hidden, ...extra].some((change) => Date.now() - change.at < WATCH_MS);
  if (loaded && Date.now() - loaded.at < (watching ? QUICK_MS : REFRESH_MS)) return loaded;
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

/** Every event the feeds hold around a span, a day wider on each side. */
function gather(expanders: IcalExpander[], from: Date, to: Date): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const expander of expanders) {
    /* Ask a day wider on each side, then cut precisely: all-day events are compared as dates, not instants. */
    const found = expander.between(new Date(from.getTime() - DAY_MS), new Date(to.getTime() + DAY_MS));
    for (const event of found.events) events.push(toEvent(event, event.startDate, event.endDate));
    for (const occurrence of found.occurrences) events.push(toEvent(occurrence.item, occurrence.startDate, occurrence.endDate));
  }
  return events;
}

/** Events that overlap the given span of local days, in the order they happen. Empty when no calendar is connected. */
export async function eventsBetween(from: Date, to: Date): Promise<CalendarEvent[]> {
  if (!calendarConnected()) return [];
  const { expanders } = await current();
  const events = withWritten(gather(expanders, from, to));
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
  return `Calendar, today and the next six days (from the user's Google Calendar):\n${lines.join('\n')}`;
}
