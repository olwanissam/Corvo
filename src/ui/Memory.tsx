import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { ASSISTANT_NAME } from '../config';
import { MEMORY_KINDS, type Memory as Entry, type MemoryKind } from '../core/items';
import { serverEvents } from '../core/knowledge';
import { session } from '../core/session';
import { Fold, useLingering, usePresence } from './motion';

const TITLES: Record<MemoryKind, string> = {
  about: 'About you',
  goal: 'Goals',
  project: 'Projects',
  commitment: 'Things you said you would do',
  routine: 'Routines',
  preference: 'How you like to be helped',
  person: 'People',
  journal: 'Recent days',
  feature: `Things worth building for ${ASSISTANT_NAME}`,
};

/** Ideas for what to build are kept in the memory too, but have a screen of their own. */
const SHOWN = MEMORY_KINDS.filter((kind) => kind !== 'feature');

/** Everything the assistant remembers about the user, to read, add to and delete. */

/** The memories of one kind. One that is forgotten folds away, and the heading goes with the last of them. */
function Group<E extends { id: string; text: string }>({ title, entries, forget }: { title: string; entries: E[]; forget: (id: string) => unknown }) {
  const rows = useLingering(entries, (entry) => entry.id);
  if (rows.length === 0) return null;
  return (
    <section>
      <h3>{title}</h3>
      <ul className="memories">
        {rows.map(({ item: entry, entering, leaving }) => (
          <Fold key={entry.id} entering={entering} leaving={leaving} data-id={entry.id}>
            <span>{entry.text}</span>
            <button aria-label={`Forget: ${entry.text}`} title="Forget this" onClick={() => void forget(entry.id)}>
              ×
            </button>
          </Fold>
        ))}
      </ul>
    </section>
  );
}

export function Memory() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().memory);
  const { shown, leaving } = usePresence(open);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<MemoryKind>('about');
  const [review, setReview] = useState('');

  const load = () =>
    fetch('/api/memories')
      .then((response) => response.json())
      .then((list: Entry[]) => setEntries(list))
      .catch(console.error);

  useEffect(() => {
    if (!open) return;
    void load();
    /* What is remembered while the screen is open shows on it at once. */
    const onNews = () => void load();
    serverEvents.addEventListener('memories', onNews);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showMemory(false);
    window.addEventListener('keydown', onKey);
    return () => {
      serverEvents.removeEventListener('memories', onNews);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!shown) return null;

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    await fetch('/api/memories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, text: text.trim() }) });
    setText('');
    void load();
  };
  const reviewNow = async () => {
    setReview('Reviewing recent conversations…');
    try {
      const response = await fetch('/api/reflect', { method: 'POST' });
      if (!response.ok) throw new Error();
      const { reviewed, added, updated, removed } = (await response.json()) as Record<string, number>;
      setReview(reviewed === 0 ? 'Nothing new to review.' : `Reviewed ${reviewed} exchanges: ${added} added, ${updated} updated, ${removed} removed.`);
      void load();
    } catch {
      setReview('The review failed. Try again in a moment.');
    }
  };
  const forget = async (id: string) => {
    setEntries((list) => list?.filter((entry) => entry.id !== id) ?? null);
    await fetch(`/api/memories/${id}`, { method: 'DELETE' });
    void load();
  };

  return (
    <div className="history memory" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Memory" onClick={() => session.showMemory(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>What {ASSISTANT_NAME} remembers</h2>
          <span className="spacer">{review}</span>
          <button className="review" title="Read back recent conversations and tidy the memory now. This also happens by itself every night." onClick={() => void reviewNow()}>
            Review now
          </button>
          <button aria-label="Close memory" title="Close" onClick={() => session.showMemory(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {entries === null && <p className="hint">Loading…</p>}
          {entries?.every((entry) => entry.kind === 'feature') && (
            <p className="hint">
              Nothing yet. {ASSISTANT_NAME} adds to this as you talk: your goals, routines, the people you mention, how you like to be helped.
            </p>
          )}
          {SHOWN.map((group) => (
            <Group key={group} title={TITLES[group]} entries={entries?.filter((entry) => entry.kind === group) ?? []} forget={forget} />
          ))}
        </div>

        <form className="memory-add" onSubmit={add}>
          <select value={kind} onChange={(event) => setKind(event.target.value as MemoryKind)} aria-label="Kind of memory">
            {SHOWN.filter((option) => option !== 'journal').map((option) => (
              <option key={option} value={option}>
                {TITLES[option]}
              </option>
            ))}
          </select>
          <input value={text} onChange={(event) => setText(event.target.value)} placeholder="Tell it something to remember" aria-label="Something to remember" />
          <button type="submit" disabled={!text.trim()}>
            Add
          </button>
        </form>
      </div>
    </div>
  );
}
