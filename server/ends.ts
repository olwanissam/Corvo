import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey, type Ending } from '../src/core/items.ts';
import { habits } from './habits.ts';
import { quietNow, settings } from './settings.ts';
import { store } from './store.ts';
import { tellOnTelegram } from './telegram.ts';

/**
 * Things that stop by themselves. A medication, a task or reminder that
 * comes back, or a habit can be given an end: a last day, a number of times
 * to be done, or both (see `Ending` in items.ts). This is the clock that
 * acts on it. No request to the model is made.
 *
 * It does two things. It tells the user on Telegram, once: on the morning
 * of a last day that today is the last, and when the last of a number of
 * times has been done that it was the last. And when the end has come and
 * that day is over, it takes the thing off its list, into the recycle bin,
 * with a line in the activity log.
 *
 * The first of those waits for the hour that things for the day are sent
 * at, and for quiet hours to end. The second answers something the user has
 * just done, so it is said at once whatever the hour.
 */

const FILE = fileURLToPath(new URL('../data/ending.json', import.meta.url));
const CHECK_MS = 20_000;

/** What has been said: under a thing's key and "last", the last day it was told of; under its key and "done", the count it was told was complete. */
type Told = Record<string, string>;

function load(): Told {
  try {
    return JSON.parse(readFileSync(FILE, 'utf8')) as Told;
  } catch {
    return {};
  }
}

function save(told: Told) {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(told));
  } catch (error) {
    console.error('[ends]', error);
  }
}

interface Thing {
  /** The key it is remembered by. */
  key: string;
  /** How it is named in a message: "your Vitamin D", "the task …", "your habit …". */
  called: string;
  /** What one time of it is: a dose, a time, a day. */
  unit: [string, string];
  /** Where it is listed. */
  list: string;
  ends: Ending;
}

/** Everything that has an end just now. */
function ending(): Thing[] {
  return [
    ...store.shown().flatMap((item): Thing[] =>
      item.ends ? [{ key: item.id, called: item.kind === 'medication' ? `your ${item.text}` : `the ${item.kind} "${item.text}"`, unit: item.kind === 'medication' ? ['dose', 'doses'] : ['time', 'times'], list: 'your list', ends: item.ends }] : [],
    ),
    ...habits.endings().map((habit): Thing => ({ key: `habit:${habit.id}`, called: `your habit ${habit.name}`, unit: ['day', 'days'], list: 'your habits', ends: habit.ends })),
  ];
}

const sending = new Set<string>();

/**
 * Say what is to be said and take off what has ended. Returns the messages
 * sent and the names of what was taken off. `tell` resolves false when
 * there is no Telegram chat to send to, in which case nothing is marked and
 * the next check tries again.
 */
export async function endCheck(tell: typeof tellOnTelegram = tellOnTelegram, now = new Date()): Promise<{ told: string[]; ended: string[] }> {
  await habits.ready;
  const today = dayKey(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const { dayAt } = settings();
  const morning = minute >= Number(dayAt.slice(0, 2)) * 60 + Number(dayAt.slice(3)) && !quietNow(now);
  const said = load();
  const told: string[] = [];
  const things = ending();
  for (const thing of things) {
    const { on, after, done = 0 } = thing.ends;
    const complete = after !== undefined && done >= after;
    /* The last of its times is done: said at once, and once for that count. Otherwise its last day, said once that morning. */
    const [slot, mark] = complete ? [`${thing.key} done`, String(after)] : on === today && morning ? [`${thing.key} last`, on] : [null, null];
    if (!slot || said[slot] === mark || sending.has(thing.key)) continue;
    const text = complete
      ? `That was the last of ${thing.called}: ${after} of ${after} ${thing.unit[1]} done. It comes off ${thing.list} when today is over.`
      : `Today is the last day for ${thing.called}. It comes off ${thing.list} after today.`;
    sending.add(thing.key);
    try {
      if (await tell(text)) {
        save({ ...load(), [slot]: mark });
        told.push(text);
      }
    } catch (error) {
      console.error('[ends]', error instanceof Error ? error.message : error);
    } finally {
      sending.delete(thing.key);
    }
  }
  /* Taken off once the day of its end is behind. What is remembered of a thing goes with it. */
  const ended = [...store.endOver(today).map((item) => item.text), ...habits.endOver(today).map((habit) => habit.name)];
  const keys = new Set(ending().map((thing) => thing.key));
  const kept = Object.fromEntries(Object.entries(load()).filter(([key]) => keys.has(key.split(' ')[0])));
  if (Object.keys(kept).length !== Object.keys(load()).length) save(kept);
  return { told, ended };
}

/** Look every twenty seconds for something whose end has come. */
export function startEndings() {
  const shared = globalThis as { companionEndings?: ReturnType<typeof setInterval> };
  clearInterval(shared.companionEndings);
  const check = () => void endCheck().catch((error) => console.error('[ends]', error));
  shared.companionEndings = setInterval(check, CHECK_MS);
  shared.companionEndings.unref();
}
