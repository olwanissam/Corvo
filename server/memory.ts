import { randomBytes } from 'node:crypto';
import { MEMORY_KINDS, type Memory, type MemoryKind } from '../src/core/items.ts';
import { activity, clip } from './activity.ts';
import { synced } from './synced.ts';

/**
 * What the assistant knows about the user for good: who they are, what
 * they are working towards, how they like to be helped. The assistant
 * writes these itself as it learns them, they are given to it with every
 * message, and the user can read and delete them on the Memory screen.
 * The abilities it suggests building are kept here too, as kind `feature`,
 * and shown on the screen of the assistant's own ideas.
 */

interface Row {
  id: string;
  kind: string;
  text: string;
  created_at: string;
  updated_at: string;
}

const list = synced<Memory, Row>({
  name: 'memories',
  table: 'companion_memories',
  toRow: (memory) => ({ id: memory.id, kind: memory.kind, text: memory.text, created_at: memory.savedAt, updated_at: memory.updatedAt }),
  fromRow: (row) => ({
    id: row.id,
    kind: (MEMORY_KINDS as readonly string[]).includes(row.kind) ? (row.kind as MemoryKind) : 'about',
    text: row.text,
    savedAt: row.created_at,
    updatedAt: row.updated_at,
  }),
});

const listeners = new Set<() => void>();
function save(next: Memory[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

const HEADINGS: Record<MemoryKind, string> = {
  about: 'About them',
  goal: 'Goals they are working towards',
  project: 'Projects and ongoing efforts',
  commitment: 'Things they said they would do',
  routine: 'Routines and habits',
  preference: 'How they like to be helped',
  person: 'People in their life',
  journal: 'Recent days, from your nightly review',
  feature: 'Abilities you have suggested the user build for you',
};

/** How a memory reads in the activity log. */
const quoted = (entry: Memory) => `"${clip(entry.text)}"`;

activity.undoable('memory-added', ({ id }) => {
  if (!memory.remove(String(id))) throw new Error('It has already been forgotten.');
});
activity.undoable('memory-changed', ({ before }) => {
  const earlier = before as Memory;
  if (!memory.update(earlier.id, { text: earlier.text, kind: earlier.kind })) throw new Error('That memory is no longer there to change back.');
});
activity.undoable(
  'memory-removed',
  ({ entry }) => void memory.restore(entry as Memory),
  ({ entry }) => ({ kind: (entry as Memory).kind === 'feature' ? 'idea for an ability' : 'memory', text: (entry as Memory).text }),
);

export const memory = {
  ready: list.ready,
  list: () => list.get(),

  add(kind: MemoryKind, text: string): Memory {
    const now = new Date().toISOString();
    const entry: Memory = { id: randomBytes(3).toString('hex'), kind, text, savedAt: now, updatedAt: now };
    save([...list.get(), entry]);
    activity.note({
      area: 'memory',
      text: kind === 'feature' ? `Noted an idea worth building: ${quoted(entry)}` : kind === 'journal' ? `Wrote in the journal: ${quoted(entry)}` : `Remembered: ${quoted(entry)}`,
      where: { screen: kind === 'feature' ? 'ideas' : 'memory', id: entry.id },
      undo: { how: 'memory-added', id: entry.id },
    });
    return entry;
  },

  update(id: string, patch: { text?: string; kind?: MemoryKind }): Memory | null {
    const current = list.get().find((entry) => entry.id === id);
    if (!current) return null;
    const next: Memory = { ...current, ...patch, updatedAt: new Date().toISOString() };
    save(list.get().map((entry) => (entry.id === id ? next : entry)));
    if (next.text !== current.text || next.kind !== current.kind) {
      activity.note({ where: { screen: next.kind === 'feature' ? 'ideas' : 'memory', id: next.id }, area: 'memory', text: `Changed a memory to: ${quoted(next)}`, undo: { how: 'memory-changed', before: current } });
    }
    return next;
  },

  remove(id: string): Memory | null {
    const current = list.get().find((entry) => entry.id === id);
    if (!current) return null;
    save(list.get().filter((entry) => entry.id !== id));
    activity.note({ where: { screen: current.kind === 'feature' ? 'ideas' : 'memory' }, area: 'memory', text: `${current.kind === 'feature' ? 'Dropped the idea' : 'Forgot'}: ${quoted(current)}`, undo: { how: 'memory-removed', entry: current } });
    return current;
  },

  /** Put back a memory that was forgotten, as it was. Does nothing when it is still there. */
  restore(entry: Memory): Memory {
    const current = list.get().find((other) => other.id === entry.id);
    if (current) return current;
    save([...list.get(), entry]);
    return entry;
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Everything remembered, as text for the language model. Each line carries its id and the day it was last changed. */
  describe(): string {
    const all = list.get();
    if (all.length === 0) return 'What you remember about the user: nothing yet.';
    const sections = MEMORY_KINDS.flatMap((kind) => {
      const entries = all.filter((entry) => entry.kind === kind);
      if (entries.length === 0) return [];
      return [`${HEADINGS[kind]}:\n${entries.map((entry) => `- [${entry.id}] ${entry.text} (${entry.updatedAt.slice(0, 10)})`).join('\n')}`];
    });
    return `What you remember about the user, from earlier conversations:\n\n${sections.join('\n\n')}`;
  },
};
