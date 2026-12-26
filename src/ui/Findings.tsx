import { useSyncExternalStore } from 'react';
import { board } from '../core/board';
import { READ_TOPIC_DAYS, type Finding } from '../core/items';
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

/** A day as "24 Dec", from a timestamp or a day key. */
const shortDay = (day: string) => new Date(`${day.slice(0, 10)}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
/** The day a topic read on `day` clears itself from the list. */
const clearsOn = (day: string) => {
  const date = new Date(`${day}T12:00`);
  date.setDate(date.getDate() + READ_TOPIC_DAYS);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

/** How many saved topics are listed before the rest are asked for: the newest still to be read. */
const FEW = 3;
/** The heading over saved topics that belong to no idea, when others do. */
const LOOSE = 'On their own';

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
 * the topics saved to dig into later. Discussion mode is where the saved
 * topics are listed; everyday talk has only the reading of the idea beside
 * the character.
 *
 * The saved topics are kept short on purpose: the few newest still to be
 * read, one line each, with the rest a press away. Asked for, all of them are
 * listed under the idea each belongs to, those already read after the others.
 */
export function Findings() {
  const { search, mode, about } = useSyncExternalStore(session.subscribe, session.getState);
  const ideas = useSyncExternalStore(thoughts.subscribe, thoughts.getAll);
  const idea = about ? (ideas.find((thought) => thought.id === about) ?? null) : null;
  const saved = useSyncExternalStore(topics.subscribe, topics.getAll);
  const boardOpen = useSyncExternalStore(board.subscribe, () => board.getState().open);
  const everything = useSyncExternalStore(topics.subscribe, topics.allShown);
  const listed = mode === 'discuss' ? saved : idea ? readingOf(idea, saved) : [];
  const showSaved = !boardOpen && listed.length > 0;
  /* Still to be read, the newest first; then what has been read, the latest read first. */
  const waiting = listed.filter((topic) => !topic.doneOn).sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const read = listed.filter((topic) => topic.doneOn).sort((a, b) => b.doneOn!.localeCompare(a.doneOn!) || b.savedAt.localeCompare(a.savedAt));
  const more = listed.length - Math.min(FEW, waiting.length);
  const all = everything || more === 0;
  /* The idea each topic was saved for, and the ideas in the order their first topic comes. */
  const ideaOf = (topic: Topic) => ideas.find((thought) => thought.reading?.includes(topic.id))?.title;
  const rows = useLingering(all ? [...waiting, ...read] : waiting.slice(0, FEW), (topic) => topic.id);
  const groups = all ? [...new Set(rows.map((row) => ideaOf(row.item) ?? LOOSE))].sort((a, b) => Number(a === LOOSE) - Number(b === LOOSE)) : [];
  /* One group is no grouping: the heading would only repeat what the panel beside it says, or say nothing. */
  const grouped = groups.length > 1;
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
            {waiting.length > 0 && <small>{waiting.length} to read</small>}
          </h2>
          {waiting.length === 0 && !all && <p className="query">Nothing waiting to be read.</p>}
          {grouped
            ? groups.map((group) => (
                <div className="group" key={group} role="group" aria-label={group === LOOSE ? group : `For the idea ${group}`}>
                  <h3>{group}</h3>
                  {rows
                    .filter((row) => (ideaOf(row.item) ?? LOOSE) === group)
                    .map(({ item: topic, entering, leaving }) => (
                      <SavedTopic key={topic.id} topic={topic} entering={entering} leaving={leaving} />
                    ))}
                </div>
              ))
            : rows.map(({ item: topic, entering, leaving }) => <SavedTopic key={topic.id} topic={topic} idea={ideaOf(topic)} entering={entering} leaving={leaving} />)}
          {more > 0 && (
            <button type="button" className="all" data-control="all-topics" aria-expanded={everything} onClick={() => topics.showAll(!everything)}>
              {everything ? 'Show fewer' : waiting.length === 0 ? `Show the ${read.length} read` : `Show all ${listed.length}`}
              {!everything && waiting.length > 0 && <small>{[waiting.length > FEW && `${waiting.length - FEW} more to read`, read.length > 0 && `${read.length} read`].filter(Boolean).join(', ')}</small>}
            </button>
          )}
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

/**
 * One saved topic: a line with its name and its date, which opens to the
 * note. The pages that were found are a second step, since the note is what
 * is read first and most of the links never are. Opening one shuts the
 * others (they share a name), so the list stays a list.
 */
function SavedTopic({ topic, idea, entering, leaving }: { topic: Topic; idea?: string; entering: boolean; leaving: boolean }) {
  const done = Boolean(topic.doneOn);
  const pages = topic.results.length;
  return (
    <Fold as="details" name="saved-topics" entering={entering} leaving={leaving} data-id={topic.id} data-done={done}>
      <summary title={topic.title}>
        <strong>{topic.title}</strong>
        <span>{done ? `Read ${shortDay(topic.doneOn!)}` : shortDay(topic.savedAt)}</span>
      </summary>
      {idea && <p className="note for">For your idea “{idea}”, and listed on its page.</p>}
      {topic.note && <p className="note">{topic.note}</p>}
      {done && (
        <p className="note clears">
          It clears itself from this list on {clearsOn(topic.doneOn!)}, into the Recycle bin.
        </p>
      )}
      {pages > 0 && (
        <details className="pages">
          <summary>{pages === 1 ? 'The page found' : `The ${pages} pages found`}</summary>
          <Pages pages={topic.results} />
        </details>
      )}
      <div className="actions">
        <button onClick={() => topics.setDone(topic.id, !done)}>{done ? 'Mark as waiting' : "I've read this"}</button>
        <button onClick={() => topics.remove(topic.id)}>Remove</button>
      </div>
    </Fold>
  );
}
