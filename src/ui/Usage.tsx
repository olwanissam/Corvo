import { useEffect, useState, useSyncExternalStore } from 'react';
import { ASSISTANT_NAME } from '../config';
import { dayKey } from '../core/items';
import { PARTS, usageDayId } from '../core/sections';
import { session } from '../core/session';
import { usePresence } from './motion';

/** One day's requests for one purpose, as /api/usage gives them. */
interface Row {
  day: string;
  purpose: string;
  requests: number;
  input: number;
  /** The share of the input read from the cache, 0 to 1. */
  cached: number;
  output: number;
  searches: number;
  cost: number;
}

const DAYS = 30;
const PURPOSES: Record<string, string> = {
  chat: 'Everyday conversation',
  discussion: 'Discussion mode',
  application: 'Writing applications',
  review: 'Nightly review',
  'job search': 'Morning job search',
};

const money = (cost: number) => (cost > 0 && cost < 0.005 ? 'under $0.01' : `$${cost.toFixed(2)}`);
const count = (value: number) => value.toLocaleString('en-US');
const dayName = (day: string, today: string) =>
  day === today ? 'Today' : new Date(`${day}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** What the model has cost, by day and by what it was doing. */
export function Usage() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().usage);
  const { shown, leaving } = usePresence(open);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRows(null);
    setFailed(false);
    fetch(`/api/usage?days=${DAYS}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((found: Row[]) => setRows(found))
      .catch(() => setFailed(true));
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showUsage(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const today = dayKey();
  const weekAgo = new Date();
  weekAgo.setDate(weekAgo.getDate() - 6);
  const sum = (from: string) => (rows ?? []).filter((row) => row.day >= from).reduce((total, row) => total + row.cost, 0);
  const days = [...new Set((rows ?? []).map((row) => row.day))];

  return (
    <div className="history usage" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Usage" onClick={() => session.showUsage(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>What {ASSISTANT_NAME} has cost</h2>
          <span className="spacer" />
          <button aria-label="Close usage" title="Close" onClick={() => session.showUsage(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {failed ? (
            <p className="hint">The usage log could not be read just now.</p>
          ) : rows === null ? (
            <p className="hint">Adding it up…</p>
          ) : rows.length === 0 ? (
            <p className="hint">Nothing recorded yet. Every request to the model is logged from now on, and shows up here.</p>
          ) : (
            <>
              <dl className="totals" role="group" aria-label={PARTS.usage[0].name} data-id={PARTS.usage[0].id} data-region="">
                <div>
                  <dt>Today</dt>
                  <dd>{money(sum(today))}</dd>
                </div>
                <div>
                  <dt>Last 7 days</dt>
                  <dd>{money(sum(dayKey(weekAgo)))}</dd>
                </div>
                <div>
                  <dt>Last {DAYS} days</dt>
                  <dd>{money(sum(''))}</dd>
                </div>
              </dl>

              {days.map((day) => {
                const mine = rows.filter((row) => row.day === day);
                return (
                  <section key={day} data-id={usageDayId(day)} aria-label={`${dayName(day, today)}: what it cost`}>
                    <h3>
                      {dayName(day, today)}
                      <span>{money(mine.reduce((total, row) => total + row.cost, 0))}</span>
                    </h3>
                    <table>
                      <thead>
                        <tr>
                          <th scope="col">For</th>
                          <th scope="col">Requests</th>
                          <th scope="col" className="wide">
                            Tokens in
                          </th>
                          <th scope="col" title="The share of what was sent that the model had seen within the hour, billed at a twentieth of the price">
                            From cache
                          </th>
                          <th scope="col" className="wide">
                            Tokens out
                          </th>
                          <th scope="col">Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {mine.map((row) => (
                          <tr key={row.purpose}>
                            <th scope="row">
                              {PURPOSES[row.purpose] ?? row.purpose}
                              {row.searches > 0 && <small> · {row.searches} web searches</small>}
                            </th>
                            <td>{count(row.requests)}</td>
                            <td className="wide">{count(row.input)}</td>
                            <td>{Math.round(row.cached * 100)}%</td>
                            <td className="wide">{count(row.output)}</td>
                            <td>{money(row.cost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                );
              })}
              <p className="hint">Estimates from list prices. The Anthropic Console has the actual bill.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
