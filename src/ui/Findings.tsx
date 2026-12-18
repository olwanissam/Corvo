import { useSyncExternalStore } from 'react';
import { board } from '../core/board';
import type { Finding } from '../core/items';
import { session, type Search } from '../core/session';
import { readingOf } from '../core/consider';
import { thoughts } from '../core/thoughts';
import { topics, type Topic } from '../core/topics';
import { Discussing } from './Discussing';
import { Fold, useLast, useLingering, usePresence } from './motion';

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
 * the assistant has just found on the web, the idea the talk is about, and
 * the topics saved to dig into later. Discussion mode lists every saved
 * topic; everyday talk only the reading of the idea beside the character.
 */
export function Findings() {
  const { search, mode, about } = useSyncExternalStore(session.subscribe, session.getState);
  const ideas = useSyncExternalStore(thoughts.subscribe, thoughts.getAll);
  const idea = about ? (ideas.find((thought) => thought.id === about) ?? null) : null;
  const saved = useSyncExternalStore(topics.subscribe, topics.getAll);
  const boardOpen = useSyncExternalStore(board.subscribe, () => board.getState().open);
  const listed = mode === 'discuss' ? saved : idea ? readingOf(idea, saved) : [];
  const showSaved = !boardOpen && listed.length > 0;
  const rows = useLingering(
    [...listed].sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn)) || b.savedAt.localeCompare(a.savedAt)),
    (topic) => topic.id,
  );
  /* Each panel stays a moment while it goes; the results one is drawn from the last search it showed. */
  const results = usePresence(Boolean(search));
  const shownSearch = useLast(search);
  const topicsPanel = usePresence(showSaved);
  /* The idea steps aside for the day's cards, as the saved topics do. */
  const ideaPanel = usePresence(Boolean(idea) && !boardOpen);
  const shownIdea = useLast(idea);
  if (!results.shown && !topicsPanel.shown && !ideaPanel.shown) return null;

  return (
    <div className="side">
      {results.shown && shownSearch && (
        <FoundOnline search={shownSearch} leaving={results.leaving} />
      )}
      {ideaPanel.shown && shownIdea && <Discussing thought={shownIdea} all={ideas} saved={saved} leaving={ideaPanel.leaving} />}
      {topicsPanel.shown && (
        <section className="findings saved" aria-label="Saved to dig into" data-leaving={topicsPanel.leaving || undefined}>
          <h2>
            <span>To dig into</span>
          </h2>
          {rows.map(({ item: topic, entering, leaving }) => (
            <SavedTopic key={topic.id} topic={topic} idea={ideas.find((thought) => thought.reading?.includes(topic.id))?.title} entering={entering} leaving={leaving} />
          ))}
        </section>
      )}
    </div>
  );
}

/** The pages a web search has just brought back. */
function FoundOnline({ search, leaving }: { search: Search; leaving: boolean }) {
  return (
        <section className="findings" data-panel="findings" aria-label="Found online" aria-busy={search.busy} data-leaving={leaving || undefined}>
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
  );
}

/** One saved topic: a line that opens to show the note and the pages. */
function SavedTopic({ topic, idea, entering, leaving }: { topic: Topic; idea?: string; entering: boolean; leaving: boolean }) {
  const done = Boolean(topic.doneOn);
  return (
    <Fold as="details" entering={entering} leaving={leaving} data-id={topic.id} data-done={done}>
      <summary>
        <strong>{topic.title}</strong>
        <span>
          {done ? 'Read' : 'Waiting'} · {topic.results.length} pages · {savedOn(topic.savedAt)}
        </span>
      </summary>
      {idea && <p className="note for">For your idea “{idea}”, and listed on its page.</p>}
      {topic.note && <p className="note">{topic.note}</p>}
      <Pages pages={topic.results} />
      <div className="actions">
        <button onClick={() => topics.setDone(topic.id, !done)}>{done ? 'Mark as waiting' : "I've read this"}</button>
        <button onClick={() => topics.remove(topic.id)}>Remove</button>
      </div>
    </Fold>
  );
}
