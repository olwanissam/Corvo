import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey, minutesLate, moments, type Item, type Moment } from '../src/core/items.ts';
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

/** The message for one item, `late` minutes after its time. */
export function reminderText(item: Item, late: number) {
  const at = shownTime(item.time ?? '');
  if (late > ON_TIME_MIN) return item.kind === 'medication' ? `This was due at ${at}: take your ${item.text}.` : `This was due at ${at}: ${item.text}.`;
  return item.kind === 'medication' ? `It's ${at}. Time to take your ${item.text}.` : `It's ${at}. Reminder: ${item.text}.`;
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
  const { quiet } = settings();
  const minute = now.getHours() * 60 + now.getMinutes();
  /* Written as each one goes, from the file as it then stands, so that a slow send does not undo a later one's mark. Earlier days are dropped. */
  const mark = (id: string, stamp: string) => save(Object.fromEntries(Object.entries({ ...load(), [id]: stamp }).filter(([, kept]) => kept.startsWith(today))));
  for (const item of store.shown().flatMap(moments)) {
    const late = minutesLate(item, now);
    const stamp = `${today} ${item.time}`;
    const key = item.dose ? `${item.id}@${item.dose}` : item.id;
    /* One held back by quiet hours is counted late from the minute they ended, not from its own time. */
    const held = item.time ? heldUntil(quiet, item.time) : null;
    const waited = held === null ? late : minute - held;
    if (late === null || waited === null || waited > LATE_LIMIT_MIN || sent[key] === stamp || sending.has(key)) continue;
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
