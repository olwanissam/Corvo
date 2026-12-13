import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import type { PastExchange } from '../core/items';
import { session } from '../core/session';
import { usePresence } from './motion';

/** A pause this long between two exchanges starts a new session. */
const SESSION_GAP_MS = 30 * 60_000;

interface Session {
  id: string;
  /** Oldest first. */
  exchanges: PastExchange[];
}

/** Split exchanges (newest first) into sessions, newest session first. */
function intoSessions(exchanges: PastExchange[]): Session[] {
  const sessions: Session[] = [];
  for (const exchange of exchanges) {
    const current = sessions.at(-1);
    const earliest = current?.exchanges[0];
    if (current && earliest && Date.parse(earliest.at) - Date.parse(exchange.at) <= SESSION_GAP_MS) {
      current.exchanges.unshift(exchange);
    } else {
      sessions.push({ id: exchange.at, exchanges: [exchange] });
    }
  }
  /* A session is named after its first exchange, which is only known once it is complete. */
  return sessions.map((entry) => ({ ...entry, id: entry.exchanges[0].at }));
}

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

const matches = (exchange: PastExchange, words: string) =>
  `${exchange.heard}\n${exchange.said}\n${exchange.did.map(deed).join('\n')}`.toLowerCase().includes(words);

/** Every conversation with the assistant, grouped into sessions, newest first. */
export function History() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().history);
  const { shown, leaving } = usePresence(open);
  const [exchanges, setExchanges] = useState<PastExchange[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [more, setMore] = useState(false);
  const [words, setWords] = useState('');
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

  useEffect(() => {
    if (!open) return;
    setState('loading');
    setWords('');
    void load();
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showHistory(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const sessions = useMemo(() => {
    const wanted = words.trim().toLowerCase();
    return intoSessions(wanted ? exchanges.filter((exchange) => matches(exchange, wanted)) : exchanges);
  }, [exchanges, words]);

  if (!shown) return null;
  const searching = words.trim() !== '';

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
            return (
              <div key={entry.id}>
                {newDay && <h3>{dayName(first.at)}</h3>}
                <details open={searching || index === 0}>
                  <summary>
                    <strong>{first.heard}</strong>
                    <span>
                      {clock(first.at)}
                      {clock(last.at) !== clock(first.at) && `–${clock(last.at)}`} · {entry.exchanges.length}{' '}
                      {entry.exchanges.length === 1 ? 'exchange' : 'exchanges'} · {places.join(' and ')}
                    </span>
                  </summary>
                  <ol>
                    {entry.exchanges.map((exchange) => (
                      <li key={exchange.at}>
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
