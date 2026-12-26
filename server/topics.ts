import { randomBytes } from 'node:crypto';
import { READ_TOPIC_DAYS, dayKey, type Finding, type Topic } from '../src/core/items.ts';
import { activity, clip } from './activity.ts';
import { synced } from './synced.ts';

/**
 * Things the assistant looked up that the user wants to read into later:
 * a title, a short note on why it matters, and the pages that were found.
 * They show as panels in the Discuss view, and the assistant is told about
 * the ones still waiting so it can bring them up.
 */

interface Row {
  id: string;
  title: string;
  note: string;
  results: Finding[];
  created_at: string;
  done_on: string | null;
}

const list = synced<Topic, Row>({
  name: 'topics',
  table: 'companion_topics',
  toRow: (topic) => ({
    id: topic.id,
    title: topic.title,
    note: topic.note,
    results: topic.results,
    created_at: topic.savedAt,
    done_on: topic.doneOn ?? null,
  }),
  fromRow: (row) => ({
    id: row.id,
    title: row.title,
    note: row.note,
    results: row.results ?? [],
    savedAt: row.created_at,
    ...(row.done_on && { doneOn: row.done_on }),
  }),
});

/** The day on or before which a topic was read for it to be cleared now. */
const stale = (now = new Date()) => dayKey(new Date(now.getTime() - READ_TOPIC_DAYS * 86_400_000));

const listeners = new Set<() => void>();
function save(next: Topic[]) {
  list.set(next);
  listeners.forEach((listener) => listener());
}

activity.undoable('topic-added', ({ id }) => {
  if (!topics.remove(String(id))) throw new Error('It has already been removed.');
});
activity.undoable('topic-marked', ({ id, done }) => {
  if (!topics.setDone(String(id), done === true)) throw new Error('That topic is no longer there.');
});
activity.undoable(
  'topic-removed',
  ({ topic }) => {
    const back = topic as Topic;
    if (list.get().some((other) => other.id === back.id)) return;
    /* One read long enough ago to be cleared would go straight back to the bin: put back, it counts as read today, and stays a week. */
    save([...list.get(), back.doneOn && back.doneOn <= stale() ? { ...back, doneOn: dayKey() } : back]);
  },
  ({ topic }) => ({ kind: 'saved topic', text: (topic as Topic).title }),
);

export const topics = {
  ready: list.ready,
  list: () => list.get(),

  add(input: { title: string; note: string; results: Finding[] }): Topic {
    const topic: Topic = { id: randomBytes(4).toString('hex'), savedAt: new Date().toISOString(), ...input };
    save([...list.get(), topic]);
    activity.note({ where: { screen: 'discuss', id: topic.id }, area: 'topic', text: `Saved "${clip(topic.title, 100)}" to dig into later`, undo: { how: 'topic-added', id: topic.id } });
    return topic;
  },

  /** Mark a topic as read into, or as waiting again. Returns null when the id is unknown. */
  setDone(id: string, done: boolean): Topic | null {
    const current = list.get().find((topic) => topic.id === id);
    if (!current) return null;
    const next: Topic = { ...current, doneOn: done ? dayKey() : undefined };
    save(list.get().map((topic) => (topic.id === id ? next : topic)));
    if (Boolean(current.doneOn) !== done) {
      activity.note({ where: { screen: 'discuss', id: id }, area: 'topic', text: `Marked "${clip(current.title, 100)}" as ${done ? 'read' : 'waiting again'}`, undo: { how: 'topic-marked', id, done: !done } });
    }
    return next;
  },

  remove(id: string): Topic | null {
    const current = list.get().find((topic) => topic.id === id);
    if (!current) return null;
    save(list.get().filter((topic) => topic.id !== id));
    activity.note({ where: { screen: 'discuss' }, area: 'topic', text: `Removed the saved topic "${clip(current.title, 100)}"`, undo: { how: 'topic-removed', topic: current } });
    return current;
  },

  /**
   * Take the topics read a week ago or more off the list, so that it holds
   * what is still to be read and what was read lately. Each goes to the
   * recycle bin, as one removed by hand does. Returns how many went.
   */
  clearRead(now = new Date()): number {
    const before = stale(now);
    const old = list.get().filter((topic) => topic.doneOn && topic.doneOn <= before);
    if (old.length === 0) return 0;
    save(list.get().filter((topic) => !old.includes(topic)));
    for (const topic of old) {
      activity.note({ by: 'review', where: { screen: 'discuss' }, area: 'topic', text: `Cleared the saved topic "${clip(topic.title, 100)}", read ${READ_TOPIC_DAYS} days ago or more`, undo: { how: 'topic-removed', topic } });
    }
    return old.length;
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/* Read topics clear themselves: once the list is loaded, and then every hour, which is often enough for a rule counted in days. */
void list.ready.then(() => {
  topics.clearRead();
  setInterval(() => topics.clearRead(), 3_600_000).unref();
});
