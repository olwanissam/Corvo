import { randomBytes } from 'node:crypto';
import { WEEKDAYS, dayKey, type Change, type Item, type Kind, type Origin, type Repeat } from '../src/core/items.ts';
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
}

const anyRepeats = (): boolean => items.get().some((item) => item.repeat);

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
  }),
  fromRow: (row) => ({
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
  }),
});

function save(next: Item[], change: Change) {
  items.set(next);
  listeners.forEach((listener) => listener(change));
}

export type ItemPatch = Partial<Pick<Item, 'text' | 'time' | 'date' | 'repeat' | 'weekday' | 'important' | 'doneOn' | 'announcedOn'>>;

/* For the activity log. */
const named = (item: Item) => `the ${item.kind} "${clip(item.text, 100)}"`;
const niceDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

/** When an item is for, in words; empty when it has no day, time or repeat. */
function when(item: Item) {
  return [
    item.repeat === 'daily' && 'every day',
    item.repeat === 'weekly' && `every ${WEEKDAYS[item.weekday ?? 0]}`,
    item.date && `on ${niceDay(item.date)}`,
    item.time && `at ${item.time}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** What a change to an item amounted to, or '' when it is nothing a person would call a change. */
function describeChange(before: Item, after: Item) {
  const said: string[] = [];
  if (before.text !== after.text) said.push(`Reworded ${named(before)} to "${clip(after.text, 100)}"`);
  if (before.doneOn !== after.doneOn) {
    const done = after.doneOn === dayKey();
    said.push(`${after.kind === 'medication' ? (done ? 'Marked as taken' : 'Marked as not taken') : done ? 'Ticked off' : 'Unticked'} ${named(after)}`);
  }
  if (Boolean(before.important) !== Boolean(after.important)) said.push(`${after.important ? 'Starred' : 'Unstarred'} ${named(after)}`);
  if (when(before) !== when(after)) said.push(when(after) ? `Changed ${named(after)}: now ${when(after)}` : `Took the day and time off ${named(after)}`);
  return said.join('; ');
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
activity.undoable('item-removed', ({ item }) => void store.restore(item as Item, 'screen'));

export const store = {
  /** Resolves once the items have been loaded from wherever they live. */
  ready: items.ready,

  /** Current items. Tasks and reminders finished on an earlier day are dropped, unless they repeat. */
  list(): Item[] {
    const today = dayKey();
    return items.get().filter((item) => item.kind === 'medication' || item.repeat || !item.doneOn || item.doneOn === today);
  },

  add(
    input: { kind: Kind; text: string; time?: string; date?: string; repeat?: Repeat; weekday?: number; important?: boolean },
    origin: Origin,
  ): Item {
    const item: Item = { id: randomBytes(4).toString('hex'), ...input };
    save([...store.list(), item], { kind: item.kind, origin });
    activity.note({ where: { screen: 'today', id: item.id }, area: 'item', by: origin, text: `Added ${named(item)}${when(item) ? `, ${when(item)}` : ''}`, undo: { how: 'item-added', id: item.id } });
    return item;
  },

  /** Apply a patch; a key set to undefined clears that field. Returns null when the id is unknown. */
  update(id: string, patch: ItemPatch, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    const next = { ...current, ...patch };
    save(store.list().map((item) => (item.id === id ? next : item)), { kind: next.kind, origin });
    const text = describeChange(current, next);
    if (text) {
      /* What the changed fields held before; a field that was not set goes back to not set. */
      const before = Object.fromEntries(Object.keys(patch).map((key) => [key, current[key as keyof Item] ?? null]));
      activity.note({ where: { screen: 'today', id: id }, area: 'item', by: origin, text, undo: { how: 'item-changed', id, before } });
    }
    return next;
  },

  remove(id: string, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    save(store.list().filter((item) => item.id !== id), { kind: current.kind, origin });
    activity.note({ where: { screen: 'today', id: `today-${current.kind}` }, area: 'item', by: origin, text: `Removed ${named(current)}`, undo: { how: 'item-removed', item: current } });
    return current;
  },

  /** Put back an item that was removed, as it was. Does nothing when it is still there. */
  restore(item: Item, origin: Origin): Item {
    const current = items.get().find((other) => other.id === item.id);
    if (current) return current;
    save([...store.list(), item], { kind: item.kind, origin });
    activity.note({ where: { screen: 'today', id: item.id }, area: 'item', by: origin, text: `Put back ${named(item)}` });
    return item;
  },

  onChange(listener: (change: Change) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
