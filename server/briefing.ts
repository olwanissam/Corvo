import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey, isClock, isDone, isLater, moments, sortItems, taskGroup, type CalendarEvent, type Item, type Weather } from '../src/core/items.ts';
import { activity } from './activity.ts';
import { eventsBetween, startsAt } from './calendar.ts';
import { habits } from './habits.ts';
import { store } from './store.ts';
import { tellOnTelegram } from './telegram.ts';
import { shownAt, shownTime, switchedOn } from './settings.ts';
import { weatherFor } from './weather.ts';

/**
 * The morning briefing: one Telegram message a day, at a time the user
 * chooses, with the day's weather, calendar, medications, reminders, tasks
 * and how the week's habits stand. It is put together from what the server
 * already holds, so no request to the model is made and it costs nothing.
 *
 * It can only be sent while this server is running. If the server was off
 * at the time, it is still sent when it starts, up to four hours late;
 * after that the morning has passed and the day's is skipped.
 */

const FILE = fileURLToPath(new URL('../data/briefing.json', import.meta.url));
const CHECK_MS = 30_000;
const DEFAULT_TIME = '08:00';
const LATE_LIMIT_MIN = 240;
/** No more of any one list than this; the rest are counted. */
const MOST_LINES = 8;

interface Kept {
  on: boolean;
  /** "HH:MM", on the user's clock. */
  time: string;
  /** The day (YYYY-MM-DD) the last one was sent for. */
  sentOn?: string;
}

export class BriefingError extends Error {}

function load(): Kept {
  try {
    const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Kept>;
    return { on: kept.on !== false, time: isClock(kept.time) ? kept.time : DEFAULT_TIME, ...(typeof kept.sentOn === 'string' && { sentOn: kept.sentOn }) };
  } catch {
    return { on: true, time: DEFAULT_TIME };
  }
}

function save(kept: Kept) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(kept));
  } catch (error) {
    console.error('[briefing]', error instanceof Error ? error.message : error);
  }
}

/** Where the weather and the calendar come from; stood in for when this is tested. */
export interface Sources {
  weather: () => Promise<Weather>;
  events: (from: Date, to: Date) => Promise<CalendarEvent[]>;
}
const SOURCES: Sources = { weather: () => weatherFor(), events: eventsBetween };

/* On the clock the user picked, as everything they read is. */
const clock = (iso: string) => shownAt(iso);
const listed = (lines: string[]) => (lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `• and ${lines.length - MOST_LINES} more`] : lines);
/** A task that is finished for good, or ticked for today when it repeats. */
const finished = (item: Item, today: string) => (item.repeat ? item.doneOn === today : Boolean(item.doneOn));

/** The message for the day `now` falls on. Never throws: a part that cannot be read is left out. */
export async function briefingText(now = new Date(), sources: Sources = SOURCES): Promise<string> {
  await Promise.all([store.ready, habits.ready]);
  const today = dayKey(now);
  const parts: string[] = [`Good morning. It's ${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`];

  try {
    if (!switchedOn('weather')) throw new Error('switched off');
    const { place, days } = await sources.weather();
    const day = days.find((entry) => entry.date === today) ?? days[0];
    if (day) parts.push(`Weather in ${place}: ${day.sky}, ${day.low} to ${day.high}°C, ${day.rainChance}% chance of rain.`);
  } catch {
    /* No weather today. */
  }

  try {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const events = switchedOn('calendar') ? await sources.events(start, end) : [];
    if (events.length > 0) {
      const lines = events.map((event) => `• ${event.allDay || startsAt(event) < start.getTime() ? 'All day' : `${clock(event.start)} to ${clock(event.end)}`}: ${event.title}${event.location ? ` (${event.location})` : ''}`);
      parts.push(['Calendar', ...listed(lines)].join('\n'));
    }
  } catch (error) {
    console.error('[briefing] calendar:', error instanceof Error ? error.message : error);
  }

  const items = store.shown();
  /* Medications and reminders that are for today and not yet ticked, by the clock, those with no time last. */
  const timed = (kind: 'medication' | 'reminder') =>
    sortItems(kind, items, now)
      .filter((item) => !isLater(item))
      .flatMap(moments)
      .filter((item) => !isDone(item))
      .map((item) => `• ${item.time ? `${shownTime(item.time)} ` : ''}${item.text}`);
  const medications = timed('medication');
  if (medications.length > 0) parts.push(['Medications', ...listed(medications)].join('\n'));
  const reminders = timed('reminder');
  if (reminders.length > 0) parts.push(['Reminders', ...listed(reminders)].join('\n'));

  const tasks = sortItems('task', items, now).filter((item) => !finished(item, today));
  const due = tasks.filter((item) => ['overdue', 'today'].includes(taskGroup(item, now)));
  const undated = tasks.filter((item) => taskGroup(item, now) === 'none');
  const coming = tasks.length - due.length - undated.length;
  if (due.length > 0 || undated.length > 0 || coming > 0) {
    const lines = due.map((item) => `• ${item.text}${taskGroup(item, now) === 'overdue' ? ` (overdue since ${item.date})` : ''}${item.important ? ' (important)' : ''}`);
    /* With nothing due, the undated ones are what there is to pick from. */
    const open = due.length === 0 ? undated.map((item) => `• ${item.text}${item.important ? ' (important)' : ''}`) : [];
    const rest = [due.length > 0 && undated.length > 0 && `${undated.length} with no date`, coming > 0 && `${coming} for later days`].filter(Boolean).join(', ');
    parts.push([due.length > 0 ? 'Tasks for today' : open.length > 0 ? 'Open tasks, none of them dated' : 'Tasks', ...listed([...lines, ...open]), ...(rest ? [due.length + open.length > 0 ? `Also: ${rest}.` : `Nothing for today. ${rest[0].toUpperCase()}${rest.slice(1)}.`] : [])].join('\n'));
  }

  const kept = switchedOn('habits') ? habits.shown().habits : [];
  if (kept.length > 0) {
    const lines = kept.map((habit) => {
      const stands = habits.now(habit.id);
      return `• ${habit.name}: ${stands.week.done} of ${stands.target} ${stands.target === 1 ? 'day' : 'days'}${stands.week.done >= stands.target ? ', done for the week' : ''}`;
    });
    parts.push(['Habits this week', ...lines].join('\n'));
  }

  if (parts.length === 1) parts.push('Nothing is planned and nothing is due today.');
  return parts.join('\n\n');
}

/** Being sent right now, so that two checks that overlap do not both send it. */
let sending = false;

/**
 * Send today's briefing if its time has come and it has not gone out yet.
 * Returns whether it was sent. `tell` resolves false when there is no
 * Telegram chat to send to, in which case nothing is marked and the next
 * check tries again.
 */
export async function briefingCheck(tell: typeof tellOnTelegram = tellOnTelegram, now = new Date(), sources: Sources = SOURCES): Promise<boolean> {
  const kept = load();
  const today = dayKey(now);
  if (!kept.on || !switchedOn('briefing') || kept.sentOn === today || sending) return false;
  const late = now.getHours() * 60 + now.getMinutes() - (Number(kept.time.slice(0, 2)) * 60 + Number(kept.time.slice(3)));
  if (late < 0 || late > LATE_LIMIT_MIN) return false;
  sending = true;
  try {
    if (!(await tell(await briefingText(now, sources)))) return false;
    /* From the file as it now stands, so that a change made while it was being sent is kept. */
    save({ ...load(), sentOn: today });
    return true;
  } finally {
    sending = false;
  }
}

export const briefing = {
  get: (): { on: boolean; time: string } => {
    const { on, time } = load();
    return { on, time };
  },

  /** Switch it on or off, or move its time. A time moved to later today, after today's has gone, does not send a second one. */
  set(change: { on?: unknown; time?: unknown }): { on: boolean; time: string } {
    const before = load();
    if (change.time !== undefined && !isClock(change.time)) throw new BriefingError('Give the time as HH:MM on the 24-hour clock, such as 07:30.');
    if (change.on !== undefined && typeof change.on !== 'boolean') throw new BriefingError('Say whether it is on with true or false.');
    const after: Kept = { ...before, ...(typeof change.on === 'boolean' && { on: change.on }), ...(isClock(change.time) && { time: change.time }) };
    if (after.on === before.on && after.time === before.time) return { on: after.on, time: after.time };
    save(after);
    activity.note({
      where: { screen: 'today' },
      area: 'setting',
      text: !after.on ? 'Switched the morning briefing on Telegram off' : before.on ? `Moved the morning briefing on Telegram to ${after.time}` : `Switched the morning briefing on Telegram on, at ${after.time}`,
    });
    return { on: after.on, time: after.time };
  },

  /** Send today's to Telegram now, whatever the time and whether or not it has gone already. Resolves false when there is no chat to send to. */
  send: async (): Promise<boolean> => tellOnTelegram(await briefingText()),

  /** One line for the model. */
  describe(): string {
    const { on, time } = load();
    return on ? `Morning briefing on Telegram: on, sent at ${time} each day.` : 'Morning briefing on Telegram: off.';
  },
};

/** Look twice a minute for the briefing's time having come. */
export function startBriefing() {
  const shared = globalThis as { companionBriefing?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionBriefing);
  const check = () => void briefingCheck().catch((error) => console.error('[briefing]', error));
  shared.companionBriefing = setInterval(check, CHECK_MS);
  shared.companionBriefing.unref();
}
