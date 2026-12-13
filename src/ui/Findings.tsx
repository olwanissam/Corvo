import { useSyncExternalStore } from 'react';
import { board } from '../core/board';
import type { Finding } from '../core/items';
import { session } from '../core/session';
import { topics, type Topic } from '../core/topics';

const site = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const savedOn = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Pages({ pages }: { pages: Finding[] }) {
  return (
    <ol>
      {pages.map((page) => (
        <li key={page.url}>
          <a href={page.url} target="_blank" rel="noreferrer noopener">
            <strong>{page.title || site(page.url)}</strong>
            <span>{site(page.url)}</span>
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * The left-hand side of the screen when the day's cards are away: the pages
 * the assistant has just found on the web and, in discussion mode, the
 * topics saved to dig into later.
 */
export function Findings() {
  const { search, mode } = useSyncExternalStore(session.subscribe, session.getState);
  const saved = useSyncExternalStore(topics.subscribe, topics.getAll);
  const boardOpen = useSyncExternalStore(board.subscribe, () => board.getState().open);
  const showSaved = mode === 'discuss' && !boardOpen && saved.length > 0;
  if (!search && !showSaved) return null;

  return (
    <div className="side">
      {search && (
        <section className="findings" data-panel="findings" aria-label="Found online" aria-busy={search.busy}>
          <h2>
            <span>{search.busy ? 'Searching the web…' : 'Found online'}</span>
            <button aria-label="Close search results" title="Close" onClick={session.closeSearch}>
              ×
            </button>
          </h2>
          {search.query && <p className="query">“{search.query}”</p>}
          {search.results.length === 0 && !search.busy && <p className="query">Nothing came back for that search.</p>}
          <Pages pages={search.results} />
        </section>
      )}
      {showSaved && (
        <section className="findings saved" aria-label="Saved to dig into">
          <h2>
            <span>To dig into</span>
          </h2>
          {[...saved]
            .sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn)) || b.savedAt.localeCompare(a.savedAt))
            .map((topic) => (
              <SavedTopic key={topic.id} topic={topic} />
            ))}
        </section>
      )}
    </div>
  );
}

/** One saved topic: a line that opens to show the note and the pages. */
function SavedTopic({ topic }: { topic: Topic }) {
  const done = Boolean(topic.doneOn);
  return (
    <details data-id={topic.id} data-done={done}>
      <summary>
        <strong>{topic.title}</strong>
        <span>
          {done ? 'Read' : 'Waiting'} · {topic.results.length} pages · {savedOn(topic.savedAt)}
        </span>
      </summary>
      {topic.note && <p className="note">{topic.note}</p>}
      <Pages pages={topic.results} />
      <div className="actions">
        <button onClick={() => topics.setDone(topic.id, !done)}>{done ? 'Mark as waiting' : "I've read this"}</button>
        <button onClick={() => topics.remove(topic.id)}>Remove</button>
      </div>
    </details>
  );
}
