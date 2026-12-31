import { randomBytes } from 'node:crypto';
import { WEEKDAYS, clockTimes, dayKey, dosesOf, ending, hasEnded, isClock, isDay, settled, ticksOn, timesInWords, type Change, type Dose, type Ending, type Item, type Kind, type Origin, type Repeat } from '../src/core/items.ts';
import { activity, clip } from './activity.ts';
import { synced } from './synced.ts';

/**
 * Everything the assistant keeps track of. Every way of feeding the
 * assistant (the cards, the chat, Telegram) writes through here. See
 * synced.ts for where the items are kept.
 */

const listeners = new Set<(change: Change) => void>();

interface Row {
  id: string;
  kind: Kind;
  text: string;
  time: string | null;
  date: string | null;
  important: boolean | null;
  done_on: string | null;
  announced_on: string | null;
  /* Only sent once some item repeats, so the table works before migration 0003 has been run. */
  repeat?: string | null;
  weekday?: number | null;
  /* Only sent once some medication has several doses, so the table works before migration 0008 has been run. */
  doses?: unknown;
  /* Only sent once some item ends by itself, so the table works before migration 0009 has been run. */
  ends?: unknown;
}

const anyEnds = (): boolean => items.get().some((item) => item.ends);
const anyRepeats = (): boolean => items.get().some((item) => item.repeat);
const anyDoses = (): boolean => items.get().some((item) => item.doses);

/** Doses as they come back from the table: whatever is not a time, or not a day, is left out. */
function readDoses(value: unknown): Dose[] {
  if (!Array.isArray(value)) return [];
  return (value as Record<string, unknown>[])
    .filter((dose) => dose && isClock(dose.time))
    .map((dose) => ({ time: dose.time as string, ...(isDay(dose.doneOn) && { doneOn: dose.doneOn }), ...(isDay(dose.announcedOn) && { announcedOn: dose.announcedOn }) }));
}

const items = synced<Item, Row>({
  name: 'knowledge',
  table: 'companion_items',
  toRow: (item) => ({
    id: item.id,
    kind: item.kind,
    text: item.text,
    time: item.time ?? null,
    date: item.date ?? null,
    important: item.important ?? null,
    done_on: item.doneOn ?? null,
    announced_on: item.announcedOn ?? null,
    ...(anyRepeats() && { repeat: item.repeat ?? null, weekday: item.weekday ?? null }),
    ...(anyDoses() && { doses: item.doses ?? null }),
    ...(anyEnds() && { ends: item.ends ?? null }),
  }),
  fromRow: (row) =>
    settled({
      id: row.id,
      kind: row.kind,
      text: row.text,
      ...(row.time && { time: row.time }),
      ...(row.date && { date: row.date }),
      ...(row.important && { important: true }),
      ...(row.done_on && { doneOn: row.done_on }),
      ...(row.announced_on && { announcedOn: row.announced_on }),
      ...((row.repeat === 'daily' || row.repeat === 'weekly') && { repeat: row.repeat }),
      ...(row.repeat === 'weekly' && typeof row.weekday === 'number' && { weekday: row.weekday }),
      ...(readDoses(row.doses).length > 1 && { doses: readDoses(row.doses) }),
      ...(ending(row.ends) && { ends: ending(row.ends) }),
    }),
});

function save(next: Item[], change: Change) {
  items.set(next);
  listeners.forEach((listener) => listener(change));
}

export type ItemPatch = Partial<Pick<Item, 'text' | 'time' | 'date' | 'repeat' | 'weekday' | 'important' | 'doneOn' | 'announcedOn' | 'doses' | 'ends'>>;

/* For the activity log. */
const named = (item: Item) => `the ${item.kind} "${clip(item.text, 100)}"`;
const niceDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** When an item is for, in words; empty when it has no day, time or repeat. */
function when(item: Item) {
  return [
    item.repeat === 'daily' && 'every day',
    item.repeat === 'weekly' && `every ${WEEKDAYS[item.weekday ?? 0]}`,
    item.date && `on ${niceDay(item.date)}`,
    dosesOf(item).length > 0 ? `at ${timesInWords(dosesOf(item).map((dose) => dose.time))}` : item.time && `at ${item.time}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a change to an item amounted to, or '' when it is nothing a person would call a change. */
function describeChange(before: Item, after: Item) {
  const said: string[] = [];
  if (before.text !== after.text) said.push(`Reworded ${named(before)} to "${clip(after.text, 100)}"`);
  /* The doses whose tick changed, among those the medication had before and still has. One dose, or some of them, is said dose by dose; all of them at once is the medication as a whole. */
  const was = new Map(dosesOf(before).map((dose) => [dose.time, dose.doneOn]));
  const ticked = dosesOf(after).filter((dose) => was.has(dose.time) && was.get(dose.time) !== dose.doneOn);
  if (ticked.length > 0 && ticked.length < dosesOf(after).length) {
    for (const dose of ticked) said.push(`${dose.doneOn === dayKey() ? 'Marked as taken' : 'Marked as not taken'} the ${dose.time} dose of ${named(after)}`);
  } else if (before.doneOn !== after.doneOn) {
    const done = after.doneOn === dayKey();
    said.push(`${after.kind === 'medication' ? (done ? 'Marked as taken' : 'Marked as not taken') : done ? 'Ticked off' : 'Unticked'} ${named(after)}`);
  }
  if (Boolean(before.important) !== Boolean(after.important)) said.push(`${after.important ? 'Starred' : 'Unstarred'} ${named(after)}`);
  if (when(before) !== when(after)) said.push(when(after) ? `Changed ${named(after)}: now ${when(after)}` : `Took the day and time off ${named(after)}`);
  /* When it is to end, not how far along it is: that is said by the ticks. */
  const end = (item: Item) => `${item.ends?.on ?? ''}/${item.ends?.after ?? ''}`;
  if (end(before) !== end(after)) said.push(after.ends ? `Set ${named(after)} to end by itself ${endWords(after.ends)}` : `Took the end off ${named(after)}: it goes on until it is removed`);
  return said.join('; ');
}

/** An ending for the log: "after 20 times", "after Mon, 4 Jan", or both. */
const endWords = (ends: Ending) => [ends.after !== undefined && `after ${ends.after} ${ends.after === 1 ? 'time' : 'times'}`, ends.on !== undefined && `after ${niceDay(ends.on)}`].filter(Boolean).join(', or ');

/**
 * How many more times an item was ticked today after a change than before
 * it; fewer is a negative number. Counted dose by dose where both have the
 * same doses, so that taking a dose's time away is not an untick.
 */
function ticksMore(before: Item, after: Item): number {
  const today = dayKey();
  const was = dosesOf(before);
  const now = dosesOf(after);
  if (was.length === 0 && now.length === 0) return ticksOn(after, today) - ticksOn(before, today);
  if (was.length === 0 || now.length === 0) return 0;
  return now.reduce((sum, dose) => {
    const earlier = was.find((other) => other.time === dose.time);
    return earlier ? sum + Number(dose.doneOn === today) - Number(earlier.doneOn === today) : sum;
  }, 0);
}

/* Taking a change back. Each throws when the item it needs is no longer there. */
activity.undoable('item-added', ({ id }) => {
  if (!store.remove(String(id), 'screen')) throw new Error('It has already been removed.');
});
activity.undoable('item-changed', ({ id, before }) => {
  /* The log holds null where a field was not set. */
  const patch = Object.fromEntries(Object.entries(before as Record<string, unknown>).map(([key, value]) => [key, value ?? undefined])) as ItemPatch;
  if (!store.update(String(id), patch, 'screen')) throw new Error('It is no longer there to change back.');
});
activity.undoable(
  'item-removed',
  ({ item }) => void store.restore(item as Item, 'screen'),
  ({ item }) => ({ kind: (item as Item).kind, text: (item as Item).text }),
);
/* One that ended by itself comes back without its end: with it, it would be over again and go the same way within the minute. */
activity.undoable(
  'item-ended',
  ({ item }) => void store.restore((({ ends: _over, ...rest }) => rest)(item as Item), 'screen'),
  ({ item }) => ({ kind: (item as Item).kind, text: (item as Item).text }),
);

/**
 * What else is known of an item elsewhere and would be lost with it: its
 * place in the plan of an idea. Whoever knows (see thoughts.ts) says so
 * here, so that it is kept with a removed item and put back with it.
 */
interface Keeper {
  /** What to keep for an item about to be removed. Undefined when there is nothing. */
  of(item: Item): unknown;
  /** The item is back: put back what was kept for it. */
  back(item: Item, kept: unknown): void;
}
let keeper: Keeper | null = null;
/** Says which items are put away just now (see ties.ts). They stay in the list; they are only not shown and not sent. */
let away: ((item: Item) => boolean) | null = null;

export const store = {
  /** Resolves once the items have been loaded from wherever they live. */
  ready: items.ready,

  /** Current items. Tasks and reminders finished on an earlier day are dropped, unless they repeat. */
  list(): Item[] {
    const today = dayKey();
    return items.get().filter((item) => item.kind === 'medication' || item.repeat || !item.doneOn || item.doneOn === today);
  },

  /** The items to show and to send reminders for: all of them but those put away with a feature that is switched off. */
  shown(): Item[] {
    return store.list().filter((item) => !away?.(item));
  },

  /** Whoever knows what is put away says so here. */
  hides(test: (item: Item) => boolean) {
    away = test;
  },

  /** `times`, for a medication taken more than once a day: a dose at each. One time alone is the item's time. */
  add(
    input: { kind: Kind; text: string; time?: string; times?: string[]; date?: string; repeat?: Repeat; weekday?: number; important?: boolean; ends?: Ending },
    origin: Origin,
  ): Item {
    const { times, ...rest } = input;
    const item: Item = settled({ id: randomBytes(4).toString('hex'), ...rest, ...(rest.kind === 'medication' && times && { doses: clockTimes(times).map((time) => ({ time })) }) });
    save([...store.list(), item], { kind: item.kind, origin });
    activity.note({ where: { screen: 'today', id: item.id }, area: 'item', by: origin, text: `Added ${named(item)}${when(item) ? `, ${when(item)}` : ''}${item.ends ? `, to end by itself ${endWords(item.ends)}` : ''}`, undo: { how: 'item-added', id: item.id } });
    return item;
  },

  /**
   * Apply a patch; a key set to undefined clears that field. Returns null
   * when the id is unknown. For a medication with several doses, `doses`
   * says exactly how they stand; without it, `doneOn` ticks or unticks every
   * dose at once, and a single `time` makes it one dose a day again.
   */
  update(id: string, patch: ItemPatch, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    const merged = { ...current, ...patch };
    if (current.doses && !('doses' in patch)) {
      if ('time' in patch) merged.doses = patch.time ? [{ time: patch.time, doneOn: current.doneOn }] : [];
      else if ('doneOn' in patch) merged.doses = current.doses.map((dose) => ({ ...dose, doneOn: patch.doneOn }));
    }
    let next = settled(merged);
    /* An item that ends after a number of times counts its ticks as they are made and taken back. */
    const more = next.ends?.after !== undefined ? ticksMore(current, next) : 0;
    if (more !== 0) next = { ...next, ends: { ...next.ends, done: Math.max(0, (next.ends!.done ?? 0) + more) } };
    save(store.list().map((item) => (item.id === id ? next : item)), { kind: next.kind, origin });
    const text = describeChange(current, next);
    if (text) {
      /* What the changed fields held before; a field that was not set goes back to not set. With doses on either side, they and what follows from them go back together. */
      const keys = [...new Set([...Object.keys(patch), ...(current.doses || next.doses ? ['doses', 'time', 'doneOn', 'announcedOn'] : [])])];
      const before = Object.fromEntries(keys.map((key) => [key, current[key as keyof Item] ?? null]));
      activity.note({ where: { screen: 'today', id: id }, area: 'item', by: origin, text, undo: { how: 'item-changed', id, before } });
    }
    return next;
  },

  /** Tick or untick one dose of a medication taken several times a day, by its time. Null when there is no such medication or dose. */
  tick(id: string, dose: string, done: boolean, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current || !dosesOf(current).some((entry) => entry.time === dose)) return null;
    return store.update(id, { doses: dosesOf(current).map((entry) => (entry.time === dose ? { ...entry, doneOn: done ? dayKey() : undefined } : entry)) }, origin);
  },

  /** Note that one dose has been spoken up about today. */
  announced(id: string, dose: string, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current || !dosesOf(current).some((entry) => entry.time === dose)) return null;
    return store.update(id, { doses: dosesOf(current).map((entry) => (entry.time === dose ? { ...entry, announcedOn: dayKey() } : entry)) }, origin);
  },

  remove(id: string, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    /* Asked before it goes, since its going is what takes it out of a plan. */
    const kept = keeper?.of(current);
    save(store.list().filter((item) => item.id !== id), { kind: current.kind, origin });
    activity.note({ where: { screen: 'today', id: `today-${current.kind}` }, area: 'item', by: origin, text: `Removed ${named(current)}`, undo: { how: 'item-removed', item: current, ...(kept !== undefined && { kept }) } });
    return current;
  },

  /**
   * Take off the list every item whose end has come (see `hasEnded`), and
   * hand them back. Each goes to the recycle bin like one removed by hand,
   * and is logged as work done in the background. Called by the clock, not
   * by anyone's asking (see ends.ts).
   */
  endOver(today = dayKey()): Item[] {
    const over = items.get().filter((item) => hasEnded(item, today));
    for (const current of over) {
      const kept = keeper?.of(current);
      save(store.list().filter((item) => item.id !== current.id), { kind: current.kind, origin: 'assistant' });
      const why = current.ends?.on !== undefined && today > current.ends.on ? `it was to run until ${niceDay(current.ends.on)}` : `it was for ${current.ends?.after} ${current.ends?.after === 1 ? 'time' : 'times'}, and they are done`;
      activity.note({ where: { screen: 'today', id: `today-${current.kind}` }, area: 'item', by: 'review', text: `Ended ${named(current)}: ${why}`, undo: { how: 'item-ended', item: current, ...(kept !== undefined && { kept }) } });
    }
    return over;
  },

  /** Say what else is to be kept with a removed item, and how it is put back. */
  keeps(what: Keeper) {
    keeper = what;
  },

  /**
   * Take several off the board at once and hand them back, with no line in
   * the log for each: for the tasks of an idea that is being paused, which
   * is logged as one thing by whoever asked.
   */
  hold(ids: string[], origin: Origin): Item[] {
    const held = items.get().filter((item) => ids.includes(item.id));
    if (held.length === 0) return [];
    save(store.list().filter((item) => !ids.includes(item.id)), { kind: held[0].kind, origin });
    return held;
  },

  /** Put back what `hold` took, as it was. One that is on the board again already is left alone. */
  release(held: Item[], origin: Origin): Item[] {
    const back = held.filter((item) => !items.get().some((other) => other.id === item.id)).map((item) => settled(item));
    if (back.length > 0) save([...store.list(), ...back], { kind: back[0].kind, origin });
    return back;
  },

  /** Put back an item that was removed, as it was. Does nothing when it is still there. */
  restore(item: Item, origin: Origin): Item {
    const current = items.get().find((other) => other.id === item.id);
    if (current) return current;
    item = settled(item);
    save([...store.list(), item], { kind: item.kind, origin });
    activity.note({ where: { screen: 'today', id: item.id }, area: 'item', by: origin, text: `Put back ${named(item)}` });
    /* However it came back, from the recycle bin or by the Undo its card offered, it is out of the bin, and what was kept with it comes back too. */
    const back = item;
    for (const how of ['item-removed', 'item-ended']) for (const undo of activity.returned(how, (removal) => (removal.item as Item).id === back.id)) if (undo.kept !== undefined) keeper?.back(back, undo.kept);
    return item;
  },

  onChange(listener: (change: Change) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
