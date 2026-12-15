import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey, minutesLate, type Item } from '../src/core/items.ts';
import { store } from './store.ts';
import { tellOnTelegram } from './telegram.ts';

/**
 * Reminders on the phone. The page speaks up when a medication or a
 * reminder comes due, but only while it is open. This sends the same thing
 * to the user's Telegram chat at its time, with a Done button, so it
 * arrives whether a page is open or not. No request to the model is made.
 *
 * It can only send while this server is running. One that came due while
 * it was off is still sent when it starts, up to an hour late and said as
 * such; after that it is left for the user to find on the board.
 */

const FILE = fileURLToPath(new URL('../data/reminded.json', import.meta.url));
const CHECK_MS = 20_000;
/** Later than this, a reminder is not sent at all. */
const LATE_LIMIT_MIN = 60;
/** Up to this late it is said as the present. */
const ON_TIME_MIN = 5;

/** What has been sent: an item's id, and the day and time it was sent for. A time moved later in the day is sent again. */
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
  if (late > ON_TIME_MIN) return item.kind === 'medication' ? `This was due at ${item.time}: take your ${item.text}.` : `This was due at ${item.time}: ${item.text}.`;
  return item.kind === 'medication' ? `It's ${item.time}. Time to take your ${item.text}.` : `It's ${item.time}. Reminder: ${item.text}.`;
}

/** Being sent right now, so that two checks that overlap do not both send it. */
const sending = new Set<string>();

/**
 * Send whatever has come due and has not been sent today. Returns what was
 * sent. `tell` resolves false when there is no Telegram chat to send to, in
 * which case nothing is marked and the next check tries again.
 */
export async function remindCheck(tell: typeof tellOnTelegram = tellOnTelegram, now = new Date()): Promise<Item[]> {
  await store.ready;
  const today = dayKey(now);
  const sent = load();
  const told: Item[] = [];
  /* Written as each one goes, from the file as it then stands, so that a slow send does not undo a later one's mark. Earlier days are dropped. */
  const mark = (id: string, stamp: string) => save(Object.fromEntries(Object.entries({ ...load(), [id]: stamp }).filter(([, kept]) => kept.startsWith(today))));
  for (const item of store.list()) {
    const late = minutesLate(item, now);
    const stamp = `${today} ${item.time}`;
    if (late === null || late > LATE_LIMIT_MIN || sent[item.id] === stamp || sending.has(item.id)) continue;
    sending.add(item.id);
    try {
      if (await tell(reminderText(item, late), { done: `${item.id}:${today}` })) {
        mark(item.id, stamp);
        told.push(item);
      }
    } catch (error) {
      console.error('[remind]', error instanceof Error ? error.message : error);
    } finally {
      sending.delete(item.id);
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
