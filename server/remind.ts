import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey, isDone, isLater, isOver, moments, type Item, type Moment } from '../src/core/items.ts';
import { heldUntil } from '../src/core/settings.ts';
import { quietNow, settings, shownTime } from './settings.ts';
import { store } from './store.ts';
import { tellOnTelegram } from './telegram.ts';

/**
 * Reminders on the phone. The page speaks up when a medication or a
 * reminder comes due, but only while it is open. This sends the same thing
 * to the user's Telegram chat at its time, with a Done button, so it
 * arrives whether a page is open or not. No request to the model is made.
 * A medication taken several times a day is sent at each dose's time, and
 * the button under each ticks that dose alone.
 *
 * A task reaches the phone too when it is set for a moment or for a day: one
 * with a time is sent at that time, and a task or a reminder put on a day
 * with no time (a date, or one day of the week) is sent that day at the hour
 * picked on the Settings screen. One with no day of its own, or that comes
 * back every day, is on the board and is not sent unless it has a time.
 *
 * It can only send while this server is running. One that came due while
 * it was off is still sent when it starts, up to an hour late and said as
 * such; after that it is left for the user to find on the board.
 *
 * In quiet hours (the Settings screen) nothing is sent. What came due
 * during them is sent when they end, said as late, however long ago it was
 * due; quiet hours that run on past midnight hold nothing over to the next
 * day.
 */

const FILE = fileURLToPath(new URL('../data/reminded.json', import.meta.url));
const CHECK_MS = 20_000;
/** Later than this, a reminder is not sent at all. */
const LATE_LIMIT_MIN = 60;
/** Up to this late it is said as the present. */
const ON_TIME_MIN = 5;

/** What has been sent: an item's id (with the dose's time after an @, for one dose of several), and the day and time it was sent for. A time moved later in the day is sent again. */
type Sent = Record<string, string>;

function load(): Sent {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Sent;
  } catch {
    return {};
  }
}

function save(sent: Sent) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(sent));
  } catch (error) {
    console.error('[remind]', error);
  }
}

/** The message for one item, `late` minutes after its time. One with no time of its own is said as being for the day, however late in it. */
export function reminderText(item: Item, late: number) {
  if (!item.time) return `On your list for today: ${item.text}.`;
  const at = shownTime(item.time);
  if (late > ON_TIME_MIN) return item.kind === 'medication' ? `This was due at ${at}: take your ${item.text}.` : `This was due at ${at}: ${item.text}.`;
  return item.kind === 'medication' ? `It's ${at}. Time to take your ${item.text}.` : `It's ${at}. ${item.kind === 'task' ? 'On your list' : 'Reminder'}: ${item.text}.`;
}

/**
 * The time of day something is sent at today, or null when it is not sent:
 * its own time, or the day's hour for a task or reminder that was put on
 * this day without one. Nothing is sent for what is ticked off, for another
 * day, or past its end.
 */
export function sentAt(item: Item, dayAt: string, now = new Date()): string | null {
  if (isDone(item) || isLater(item) || isOver(item, dayKey(now))) return null;
  if (item.time) return item.time;
  if (item.kind === 'medication') return null;
  return item.date === dayKey(now) || item.repeat === 'weekly' ? dayAt : null;
}

/** Being sent right now, so that two checks that overlap do not both send it. */
const sending = new Set<string>();

/**
 * Send whatever has come due and has not been sent today. Returns what was
 * sent. `tell` resolves false when there is no Telegram chat to send to, in
 * which case nothing is marked and the next check tries again.
 */
export async function remindCheck(tell: typeof tellOnTelegram = tellOnTelegram, now = new Date()): Promise<Moment[]> {
  await store.ready;
  const today = dayKey(now);
  const sent = load();
  const told: Moment[] = [];
  if (quietNow(now)) return told;
  const { quiet, dayAt } = settings();
  const minute = now.getHours() * 60 + now.getMinutes();
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  /* Written as each one goes, from the file as it then stands, so that a slow send does not undo a later one's mark. Earlier days are dropped. */
  const mark = (id: string, stamp: string) => save(Object.fromEntries(Object.entries({ ...load(), [id]: stamp }).filter(([, kept]) => kept.startsWith(today))));
  for (const item of store.shown().flatMap(moments)) {
    const time = sentAt(item, dayAt, now);
    if (time === null || minute < minutes(time)) continue;
    const late = minute - minutes(time);
    /* What is for the day is sent once that day, whatever the hour for the day is changed to afterwards. */
    const stamp = `${today} ${item.time ?? 'day'}`;
    const key = item.dose ? `${item.id}@${item.dose}` : item.id;
    /* One held back by quiet hours is counted late from the minute they ended, not from its own time. */
    const held = heldUntil(quiet, time);
    const waited = held === null ? late : minute - held;
    /* What is for the day and not for a moment is still worth sending late in it. */
    if ((item.time && waited > LATE_LIMIT_MIN) || sent[key] === stamp || sending.has(key)) continue;
    sending.add(key);
    try {
      if (await tell(reminderText(item, late), { done: `${item.id}:${today}${item.dose ? `:${item.dose}` : ''}` })) {
        mark(key, stamp);
        told.push(item);
      }
    } catch (error) {
      console.error('[remind]', error instanceof Error ? error.message : error);
    } finally {
      sending.delete(key);
    }
  }
  return told;
}

/** Look every twenty seconds for a medication or reminder that has come due. */
export function startReminders() {
  const shared = globalThis as { companionReminders?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionReminders);
  const check = () => void remindCheck().catch((error) => console.error('[remind]', error));
  shared.companionReminders = setInterval(check, CHECK_MS);
  shared.companionReminders.unref();
}
