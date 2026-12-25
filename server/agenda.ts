import { dayKey, isClock, isDay, type CalendarEvent } from '../src/core/items.ts';
import { activity } from './activity.ts';
import { calendarWritten } from './calendar.ts';
import { calendarRequest, meet } from './meet.ts';

/**
 * Writing to the user's Google Calendar: adding an event, and moving,
 * changing or removing one that is there. It uses the connection made on
 * the Visitors screen (meet.ts), whose permission is for calendar events.
 *
 * What is shown of the calendar still comes from the read-only feed
 * (calendar.ts), which Google brings up to date some time after a change.
 * So the event to change is found by asking Google for that day, not by
 * looking in the feed, and every change made here is handed to calendar.ts,
 * which shows it until the feed has caught up.
 */

export class AgendaError extends Error {}

/** An event as the assistant deals with it. */
export interface Entry extends CalendarEvent {
  /** Other people invited to it, who are told by Google when it changes. */
  guests: number;
  /** One occurrence of an event that repeats. */
  repeating: boolean;
}

export interface When {
  /** YYYY-MM-DD. */
  date: string;
  /** HH:MM. Without it the event lasts all day. */
  start?: string;
  /** HH:MM. Without it the event lasts an hour. At or before the start, it is taken as the next day. */
  end?: string;
}

export const REPEATS = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type Repeat = (typeof REPEATS)[number];

const DEFAULT_MINUTES = 60;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayAfter = (day: string, days = 1) => {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
const clockOf = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const instant = (entry: CalendarEvent, edge: 'start' | 'end') => new Date(entry.allDay ? `${entry[edge]}T00:00:00` : entry[edge]).getTime();

/** The start and end Google is given: dates for a whole day, otherwise times on the user's own clock with their zone. */
function span(when: { date: string; start?: unknown; end?: unknown }): { start: Record<string, string>; end: Record<string, string> } {
  if (when.start === undefined) {
    if (when.end !== undefined) throw new AgendaError('An end time needs a start time.');
    return { start: { date: when.date }, end: { date: dayAfter(when.date) } };
  }
  if (!isClock(when.start) || (when.end !== undefined && !isClock(when.end))) throw new AgendaError('Give times as HH:MM on the 24-hour clock.');
  const from = minutesOf(when.start);
  const until = when.end === undefined ? from + DEFAULT_MINUTES : minutesOf(when.end) > from ? minutesOf(when.end) : minutesOf(when.end) + 24 * 60;
  const timeZone = zone();
  return {
    start: { dateTime: `${when.date}T${when.start}:00`, timeZone },
    end: { dateTime: `${until >= 24 * 60 ? dayAfter(when.date) : when.date}T${clockOf(until)}:00`, timeZone },
  };
}

type Raw = {
  id?: string;
  summary?: string;
  location?: string;
  status?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  attendees?: { self?: boolean }[];
  recurringEventId?: string;
  recurrence?: string[];
  error?: { message?: string };
};

function read(raw: Raw): Entry {
  const allDay = typeof raw.start?.date === 'string';
  return {
    id: String(raw.id ?? ''),
    title: (raw.summary ?? '').trim() || '(no title)',
    allDay,
    start: allDay ? raw.start!.date! : new Date(raw.start?.dateTime ?? 0).toISOString(),
    end: allDay ? (raw.end?.date ?? dayAfter(raw.start!.date!)) : new Date(raw.end?.dateTime ?? raw.start?.dateTime ?? 0).toISOString(),
    ...(raw.location?.trim() && { location: raw.location.trim() }),
    guests: (raw.attendees ?? []).filter((guest) => !guest.self).length,
    repeating: typeof raw.recurringEventId === 'string' || (raw.recurrence?.length ?? 0) > 0,
  };
}

/** As calendar.ts shows it. */
const shown = ({ guests: _guests, repeating: _repeating, ...event }: Entry): CalendarEvent => event;

/** Ask Google, and turn anything but success into words for the model. */
async function ask(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<Raw & { items?: Raw[] }> {
  if (meet.state() !== 'connected') {
    throw new AgendaError(
      meet.state() === 'lapsed'
        ? 'Google no longer accepts the connection to the calendar. The user has to connect Google Calendar again on the Visitors screen. Nothing was changed.'
        : 'Google Calendar is not connected for writing, so nothing was changed. The user connects it once with the Connect Google Calendar button on the Visitors screen.',
    );
  }
  const answer = await calendarRequest(method, path, body);
  if ('problem' in answer) throw new AgendaError(`${answer.problem}. Nothing was changed.`);
  if (answer.status === 404 || answer.status === 410) throw new AgendaError('That event is no longer on the calendar.');
  if (answer.status < 200 || answer.status >= 300) {
    const said = (answer.body as Raw).error?.message ?? '';
    console.error(`[agenda] ${method} answered ${answer.status} ${said}`);
    throw new AgendaError(`Google answered ${answer.status}${said ? ` (${said})` : ''}. Nothing was changed.`);
  }
  return answer.body as Raw & { items?: Raw[] };
}

/** How an event reads in a sentence: its title, day and times. */
export function eventWords(entry: CalendarEvent): string {
  const day = (value: string) => new Date(entry.allDay ? `${value}T12:00:00` : value).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const lastDay = entry.allDay ? dayAfter(entry.end, -1) : '';
  const when = entry.allDay ? (lastDay > entry.start ? `${day(entry.start)} to ${day(lastDay)}, all day` : `${day(entry.start)}, all day`) : `${day(entry.start)}, ${clock(entry.start)} to ${clock(entry.end)}`;
  return `${JSON.stringify(entry.title)} on ${when}${entry.location ? ` (at ${entry.location})` : ''}`;
}

/** Told to guests when there are any, and to nobody otherwise. */
const telling = (entry: Entry) => `sendUpdates=${entry.guests > 0 ? 'all' : 'none'}`;

export const agenda = {
  /** Whether events can be written at all. */
  ready: () => meet.state() === 'connected',

  /** The events of one day, in the order they happen. */
  async on(day: unknown): Promise<Entry[]> {
    if (!isDay(day)) throw new AgendaError('Give the day as YYYY-MM-DD.');
    const from = new Date(`${day}T00:00:00`);
    const to = new Date(`${dayAfter(day)}T00:00:00`);
    const found = await ask('GET', `?singleEvents=true&orderBy=startTime&maxResults=50&timeMin=${encodeURIComponent(from.toISOString())}&timeMax=${encodeURIComponent(to.toISOString())}`);
    return (found.items ?? []).filter((raw) => raw.status !== 'cancelled').map(read);
  },

  /**
   * The one event on that day whose title contains the words, and that
   * starts at the given time when one is given. Throws, with what is on
   * that day, when there is none or more than one, so that the model can
   * ask the user which they mean.
   */
  async find(day: unknown, words: unknown, at?: unknown): Promise<Entry> {
    const wanted = typeof words === 'string' ? words.trim().toLowerCase() : '';
    if (!wanted) throw new AgendaError('Say which event, by words from its title.');
    if (at !== undefined && !isClock(at)) throw new AgendaError('Give the time it starts now as HH:MM on the 24-hour clock, or leave it out.');
    const there = await agenda.on(day);
    const list = () => (there.length === 0 ? 'Nothing is on the calendar that day.' : `On that day: ${there.map(eventWords).join('; ')}.`);
    const startsThen = (entry: Entry) => !entry.allDay && new Date(entry.start).getHours() * 60 + new Date(entry.start).getMinutes() === minutesOf(at as string);
    const named = there.filter((entry) => entry.title.toLowerCase().includes(wanted) || wanted.includes(entry.title.toLowerCase()));
    const exact = named.filter((entry) => entry.title.toLowerCase() === wanted);
    const titled = exact.length > 0 ? exact : named;
    const matches = at === undefined ? titled : titled.filter(startsThen);
    if (matches.length === 0) throw new AgendaError(`No event on ${String(day)} ${at === undefined ? '' : `at ${String(at)} `}has ${JSON.stringify(words)} in its title. ${list()}`);
    if (matches.length > 1) throw new AgendaError(`More than one event on ${String(day)} matches ${JSON.stringify(words)}: ${matches.map(eventWords).join('; ')}. Ask the user which one, then give the time it starts as well.`);
    return matches[0];
  },

  /**
   * Put an event on the calendar. `already` is true when the same title at
   * the same time was there, in which case nothing is added; `clashes` are
   * the other events it overlaps.
   */
  async add(event: { title: unknown; date: unknown; start?: unknown; end?: unknown; location?: unknown; notes?: unknown; repeat?: unknown }): Promise<{ entry: Entry; already: boolean; clashes: Entry[] }> {
    const title = typeof event.title === 'string' ? event.title.trim().slice(0, 200) : '';
    if (!title) throw new AgendaError('Give the event a title.');
    if (!isDay(event.date)) throw new AgendaError('Give the day as YYYY-MM-DD.');
    if (event.repeat !== undefined && !(REPEATS as readonly unknown[]).includes(event.repeat)) throw new AgendaError(`repeat is one of ${REPEATS.join(', ')}, or left out.`);
    const times = span({ date: event.date, start: event.start, end: event.end });
    const there = await agenda.on(event.date);
    const from = new Date(times.start.dateTime ?? `${times.start.date}T00:00:00`).getTime();
    const until = new Date(times.end.dateTime ?? `${times.end.date}T00:00:00`).getTime();
    const twin = there.find((entry) => entry.title.toLowerCase() === title.toLowerCase() && entry.allDay === (event.start === undefined) && instant(entry, 'start') === from);
    if (twin) return { entry: twin, already: true, clashes: [] };
    const made = read(
      await ask('POST', '?sendUpdates=none', {
        summary: title,
        ...times,
        ...(typeof event.location === 'string' && event.location.trim() && { location: event.location.trim().slice(0, 300) }),
        ...(typeof event.notes === 'string' && event.notes.trim() && { description: event.notes.trim().slice(0, 2000) }),
        ...(event.repeat !== undefined && { recurrence: [`RRULE:FREQ=${String(event.repeat).toUpperCase()}`] }),
      }),
    );
    calendarWritten({ here: shown(made) });
    activity.note({ where: { screen: 'today' }, area: 'item', text: `Added to the calendar: ${eventWords(made)}${event.repeat ? `, repeating ${String(event.repeat)}` : ''}` });
    /* A whole day beside a timed event is not a clash: a birthday does not collide with a meeting. */
    const clashes = event.start === undefined ? [] : there.filter((entry) => !entry.allDay && instant(entry, 'start') < until && instant(entry, 'end') > from);
    return { entry: made, already: false, clashes };
  },

  /** Change what is given and leave the rest. A new day or time keeps the event's length unless an end is given too. */
  async change(entry: Entry, to: { title?: unknown; date?: unknown; start?: unknown; end?: unknown; allDay?: unknown; location?: unknown }): Promise<Entry> {
    const patch: Record<string, unknown> = {};
    if (typeof to.title === 'string' && to.title.trim()) patch.summary = to.title.trim().slice(0, 200);
    if (typeof to.location === 'string') patch.location = to.location.trim().slice(0, 300);
    if (to.date !== undefined || to.start !== undefined || to.end !== undefined || to.allDay === true) {
      const local = (iso: string) => {
        const date = new Date(iso);
        return { day: dayKey(date), clock: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` };
      };
      const date = to.date === undefined ? (entry.allDay ? entry.start : local(entry.start).day) : to.date;
      if (!isDay(date)) throw new AgendaError('Give the new day as YYYY-MM-DD.');
      if (to.allDay === true || (entry.allDay && to.start === undefined)) {
        if (to.start !== undefined || to.end !== undefined) throw new AgendaError('An event that lasts all day has no times. Leave them out, or leave all_day out.');
        /* A whole-day event keeps the number of days it had. */
        const days = entry.allDay ? Math.max(1, Math.round((Date.parse(`${entry.end}T12:00:00`) - Date.parse(`${entry.start}T12:00:00`)) / 86_400_000)) : 1;
        Object.assign(patch, { start: { date, dateTime: null, timeZone: null }, end: { date: dayAfter(date, days), dateTime: null, timeZone: null } });
      } else {
        const start = to.start === undefined ? local(entry.start).clock : to.start;
        if (!isClock(start) || (to.end !== undefined && !isClock(to.end))) throw new AgendaError('Give times as HH:MM on the 24-hour clock.');
        /* Moved without a new end, it lasts as long as it did. */
        const length = entry.allDay ? DEFAULT_MINUTES : Math.max(5, Math.round((Date.parse(entry.end) - Date.parse(entry.start)) / 60_000));
        const ends = to.end === undefined ? undefined : minutesOf(to.end as string);
        const until = ends === undefined ? minutesOf(start) + length : ends > minutesOf(start) ? ends : ends + 24 * 60;
        const timeZone = zone();
        Object.assign(patch, {
          start: { dateTime: `${date}T${start}:00`, timeZone, date: null },
          end: { dateTime: `${dayAfter(date, Math.floor(until / (24 * 60)))}T${clockOf(until % (24 * 60))}:00`, timeZone, date: null },
        });
      }
    }
    if (Object.keys(patch).length === 0) throw new AgendaError('Say what to change: the title, the day, the times or the place.');
    const changed = read(await ask('PATCH', `/${encodeURIComponent(entry.id)}?${telling(entry)}`, patch));
    calendarWritten({ gone: shown(entry), here: shown(changed) });
    activity.note({ where: { screen: 'today' }, area: 'item', text: `Changed on the calendar: ${eventWords(entry)} is now ${eventWords(changed)}` });
    return changed;
  },

  async remove(entry: Entry): Promise<void> {
    await ask('DELETE', `/${encodeURIComponent(entry.id)}?${telling(entry)}`);
    calendarWritten({ gone: shown(entry) });
    activity.note({ where: { screen: 'today' }, area: 'item', text: `Removed from the calendar: ${eventWords(entry)}` });
  },
};
