import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import type { PastExchange } from '../core/items';
import { POINT_LABELS, type KeyPoint } from '../core/keypoints';
import { intoTalks, talkId } from '../core/sections';
import { session } from '../core/session';
import { usePresence } from './motion';

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

function dayName(iso: string) {
  const date = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const field = (input: unknown, name: string) => {
  const value = (input as Record<string, unknown> | null)?.[name];
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
};

/** What a tool call amounted to, in words. */
function deed({ tool, input }: PastExchange['did'][number]): string {
  switch (tool) {
    case 'add_item':
      return `Added ${field(input, 'kind')}: ${field(input, 'text')}`;
    case 'update_item':
      return (input as { done?: unknown } | null)?.done === true ? 'Ticked something off' : 'Changed a tracked item';
    case 'remove_item':
      return 'Removed a tracked item';
    case 'web_search':
    case 'search_web':
      return `Searched the web: ${field(input, 'query')}`;
    case 'save_to_dig_into':
      return `Saved to dig into: ${field(input, 'title')}`;
    case 'finish_saved_topic':
      return 'Closed a saved topic';
    case 'get_finances':
      return 'Looked at your finances';
    case 'find_transactions':
      return 'Looked through your transactions';
    case 'record_money':
      return `Recorded ${field(input, 'direction')}: ${field(input, 'amount')} ${field(input, 'currency')} ${field(input, 'description')}`.replace(/\s+/g, ' ');
    case 'remove_money_record':
      return 'Deleted a money record';
    case 'categorize_transactions':
      return 'Categorised transactions';
    case 'create_money_account':
      return `Created account: ${field(input, 'name')}`;
    case 'save_resume':
      return 'Kept your résumé on file';
    case 'get_resume':
      return 'Read your résumé';
    case 'prepare_application':
      return field(input, 'request') ? 'Had an application rewritten' : `Had an application written${field(input, 'company') ? `: ${field(input, 'role')} at ${field(input, 'company')}` : ''}`;
    case 'read_file':
      return field(input, 'find') ? `Searched a file for \u201c${field(input, 'find')}\u201d` : 'Read further into a file';
    case 'save_application':
      return `Logged an application: ${field(input, 'role')} at ${field(input, 'company')}`;
    case 'update_application':
      return field(input, 'status') ? `Marked an application as ${field(input, 'status')}` : 'Changed an application';
    case 'get_applications':
      return 'Looked at your applications';
    case 'set_job_search':
      return field(input, 'run_now') ? 'Started a job search' : 'Changed the morning job search';
    default:
      return tool.replace(/_/g, ' ');
  }
}

const matches = (exchange: PastExchange, words: string, pinned: KeyPoint[] = []) =>
  `${exchange.heard}\n${exchange.said}\n${exchange.did.map(deed).join('\n')}\n${pinned.map((point) => point.text).join('\n')}`.toLowerCase().includes(words);

/** The key points of one conversation, pinned under its heading. Each leads to the exchange it comes from. */
function Pins({ points, onPick }: { points: KeyPoint[]; onPick: (at: string) => void }) {
  return (
    <ul className="pins" aria-label="Key points">
      {points.map((point) => (
        <li key={`${point.at} ${point.text}`}>
          <button data-kind={point.kind} title="Go to where this was said" onClick={() => onPick(point.at)}>
            <small>{POINT_LABELS[point.kind]}</small>
            <span>{point.text}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Every conversation with the assistant, grouped into sessions, newest first. */
export function History() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().history);
  const { shown, leaving } = usePresence(open);
  const [exchanges, setExchanges] = useState<PastExchange[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [more, setMore] = useState(false);
  const [words, setWords] = useState('');
  /** What was picked out of finished conversations, by the time of the exchange each comes from. */
  const [pinned, setPinned] = useState<Map<string, KeyPoint[]>>(new Map());
  /** The conversations opened or closed by hand, by id; the rest follow the rule (the newest, and all of them in a search). */
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const panel = useRef<HTMLDivElement>(null);

  const load = async (before?: string) => {
    try {
      const response = await fetch(`/api/history${before ? `?before=${encodeURIComponent(before)}` : ''}`);
      if (!response.ok) throw new Error(`History failed with ${response.status}`);
      const page = (await response.json()) as PastExchange[];
      setExchanges((earlier) => (before ? [...earlier, ...page] : page));
      setMore(page.length >= 200);
      setState('ready');
    } catch (error) {
      console.error(error);
      setState('failed');
    }
  };

  /* The key points are an extra: without them the history reads as it always did. */
  const loadPinned = async () => {
    try {
      const response = await fetch('/api/keypoints');
      if (!response.ok) return;
      const byExchange = new Map<string, KeyPoint[]>();
      for (const point of (await response.json()) as KeyPoint[]) byExchange.set(point.at, [...(byExchange.get(point.at) ?? []), point]);
      setPinned(byExchange);
    } catch (error) {
      console.error(error);
    }
  };

  /** Open the conversation a key point belongs to and bring the exchange it comes from into view. */
  const goTo = (talk: string, at: string) => {
    setOpened((earlier) => ({ ...earlier, [talk]: true }));
    /* Two frames: one for the conversation to open, one for it to be laid out. */
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const row = [...(panel.current?.querySelectorAll<HTMLElement>('li[data-at]') ?? [])].find((entry) => entry.dataset.at === at);
        if (!row) return;
        row.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        row.dataset.found = 'true';
        window.setTimeout(() => delete row.dataset.found, 2600);
      }),
    );
  };

  useEffect(() => {
    if (!open) return;
    setState('loading');
    setWords('');
    setOpened({});
    void load();
    void loadPinned();
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showHistory(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const sessions = useMemo(() => {
    const wanted = words.trim().toLowerCase();
    return intoTalks(wanted ? exchanges.filter((exchange) => matches(exchange, wanted, pinned.get(exchange.at))) : exchanges);
  }, [exchanges, words, pinned]);

  const searching = words.trim() !== '';
  /* A search opens everything it finds, whatever was opened or closed before it. */
  useEffect(() => setOpened({}), [searching]);

  if (!shown) return null;

  return (
    <div className="history" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Chat history" onClick={() => session.showHistory(false)}>
      <div className="history-panel" ref={panel} tabIndex={-1} onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>History</h2>
          <input
            type="search"
            value={words}
            onChange={(event) => setWords(event.target.value)}
            placeholder="Search everything said"
            aria-label="Search the history"
          />
          <button aria-label="Close history" title="Close" onClick={() => session.showHistory(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {state === 'loading' && <p className="hint">Loading…</p>}
          {state === 'failed' && <p className="hint">I couldn't load the history. Try again in a moment.</p>}
          {state === 'ready' && sessions.length === 0 && (
            <p className="hint">{searching ? 'Nothing in the history matches that.' : 'No conversations yet.'}</p>
          )}

          {sessions.map((entry, index) => {
            const first = entry.exchanges[0];
            const last = entry.exchanges.at(-1)!;
            const newDay = index === 0 || dayName(sessions[index - 1].exchanges[0].at) !== dayName(first.at);
            const places = [...new Set(entry.exchanges.map((exchange) => (exchange.channel === 'telegram' ? 'Telegram' : 'Screen')))];
            const points = entry.exchanges.flatMap((exchange) => pinned.get(exchange.at) ?? []);
            const isOpen = opened[entry.id] ?? (searching || index === 0);
            const pins = points.length > 0 && <Pins points={points} onPick={(at) => goTo(entry.id, at)} />;
            return (
              <div key={entry.id}>
                {newDay && <h3>{dayName(first.at)}</h3>}
                <div className="talk">
                  <details
                    open={isOpen}
                    data-id={talkId(entry.id)}
                    onToggle={(event) => {
                      const now = event.currentTarget.open;
                      if (now !== isOpen) setOpened((earlier) => ({ ...earlier, [entry.id]: now }));
                    }}
                  >
                    <summary>
                      <strong>{first.heard}</strong>
                      <span>
                        {clock(first.at)}
                        {clock(last.at) !== clock(first.at) && `–${clock(last.at)}`} · {entry.exchanges.length}{' '}
                        {entry.exchanges.length === 1 ? 'exchange' : 'exchanges'} · {places.join(' and ')}
                      </span>
                    </summary>
                    {isOpen && pins}
                    <ol>
                      {entry.exchanges.map((exchange) => (
                        <li key={exchange.at} data-at={exchange.at}>
                          <p className="you">
                            <small>
                              You · {clock(exchange.at)}
                              {exchange.channel === 'telegram' && ' · Telegram'}
                              {exchange.voice && ' · voice note'}
                            </small>
                            {exchange.heard}
                          </p>
                          {exchange.did.length > 0 && (
                            <ul className="deeds">
                              {exchange.did.map((done, at) => (
                                <li key={at} data-failed={done.failed ?? false}>
                                  {done.failed ? `Tried: ${deed(done)}` : deed(done)}
                                </li>
                              ))}
                            </ul>
                          )}
                          {exchange.said && (
                            <p className="them">
                              <small>{ASSISTANT_NAME}</small>
                              {exchange.said}
                            </p>
                          )}
                          {exchange.problem && (
                            <p className="trouble">{exchange.problem === 'interrupted' ? 'Interrupted before it finished.' : 'This one failed.'}</p>
                          )}
                        </li>
                      ))}
                    </ol>
                  </details>
                  {/* Closed, the points stay in sight under the heading. */}
                  {!isOpen && pins}
                </div>
              </div>
            );
          })}

          {state === 'ready' && more && (
            <button className="older" onClick={() => void load(exchanges.at(-1)?.at)}>
              Load older conversations
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
