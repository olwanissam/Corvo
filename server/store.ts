import { randomBytes } from 'node:crypto';
import { dayKey, type Change, type Item, type Kind, type Origin, type Repeat } from '../src/core/items.ts';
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
    return item;
  },

  /** Apply a patch; a key set to undefined clears that field. Returns null when the id is unknown. */
  update(id: string, patch: ItemPatch, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    const next = { ...current, ...patch };
    save(store.list().map((item) => (item.id === id ? next : item)), { kind: next.kind, origin });
    return next;
  },

  remove(id: string, origin: Origin): Item | null {
    const current = items.get().find((item) => item.id === id);
    if (!current) return null;
    save(store.list().filter((item) => item.id !== id), { kind: current.kind, origin });
    return current;
  },

  /** Put back an item that was removed, as it was. Does nothing when it is still there. */
  restore(item: Item, origin: Origin): Item {
    const current = items.get().find((other) => other.id === item.id);
    if (current) return current;
    save([...store.list(), item], { kind: item.kind, origin });
    return item;
  },

  onChange(listener: (change: Change) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
