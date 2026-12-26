import { useEffect, useState, useSyncExternalStore } from 'react';
import { amount, monthName, type BalanceSheet, type Balances as Answer } from '../core/money';
import { PARTS } from '../core/sections';
import { session } from '../core/session';
import { usePresence } from './motion';

const day = (key: string) => new Date(`${key.slice(0, 10)}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * The accounts kept in the expense tracker, what each holds, and what came in
 * and went out this month. Read from the tracker each time the screen opens,
 * so it is the same answer the tracker itself gives.
 */
export function Balances() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().balances);
  const { shown, leaving } = usePresence(open);
  const [sheet, setSheet] = useState<BalanceSheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  /** Raised to read the figures again. */
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    if (!open) return;
    let current = true;
    setReading(true);
    setProblem(null);
    fetch('/api/balances')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((answer: Answer) => {
        if (!current) return;
        if ('sheet' in answer) setSheet(answer.sheet);
        else {
          setSheet(null);
          setProblem(answer.unavailable);
        }
      })
      .catch(() => current && setProblem('The balances could not be read just now.'))
      .finally(() => current && setReading(false));
    return () => {
      current = false;
    };
  }, [open, asked]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showBalances(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shown) return null;

  const most = sheet ? Math.max(...sheet.month.byCategory.map((row) => row.spent), 0) : 0;
  const left = sheet ? sheet.month.income - sheet.month.spent : 0;

  return (
    <div className="history balances" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Balances" onClick={() => session.showBalances(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Balances</h2>
          <span className="spacer" />
          <button className="again" data-control="read-balances" disabled={reading} onClick={() => setAsked((count) => count + 1)}>
            {reading ? 'Reading…' : 'Read again'}
          </button>
          <button aria-label="Close balances" title="Close" onClick={() => session.showBalances(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {problem ? (
            <p className="hint" role="status">
              {problem}
            </p>
          ) : !sheet ? (
            <p className="hint">Reading the accounts…</p>
          ) : (
            <>
              <section className="accounts" aria-label={PARTS.balances[0].name} data-id={PARTS.balances[0].id} data-region="">
                <p className="worth">
                  <small>All together</small>
                  <strong>{amount(sheet.netWorth, 'USD')}</strong>
                </p>
                {sheet.accounts.length === 0 ? (
                  <p className="hint">No accounts yet. They are added in the expense tracker, or by telling the assistant about one.</p>
                ) : (
                  <ul>
                    {sheet.accounts.map((account) => (
                      <li key={account.name} data-account={account.name}>
                        <span className="name">
                          {account.name}
                          {account.asOf && <small>as of {day(account.asOf)}</small>}
                        </span>
                        <span className="holds">
                          <strong>{amount(account.balance, account.currency)}</strong>
                          {account.currency !== 'USD' && <small>{account.inUsd === null ? 'no exchange rate' : `about ${amount(account.inUsd, 'USD')}`}</small>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {sheet.unpriced.length > 0 && <p className="hint">Not in the total, for want of an exchange rate: {sheet.unpriced.join(', ')}.</p>}
              </section>

              <section className="month" aria-label={PARTS.balances[1].name} data-id={PARTS.balances[1].id} data-region="">
                <h3>{monthName(sheet.month.key)}</h3>
                <dl className="totals">
                  <div>
                    <dt>Came in</dt>
                    <dd>{amount(sheet.month.income, 'USD')}</dd>
                  </div>
                  <div>
                    <dt>Spent</dt>
                    <dd>{amount(sheet.month.spent, 'USD')}</dd>
                  </div>
                  <div data-short={left < 0 || undefined}>
                    <dt>{left < 0 ? 'Over' : 'Left over'}</dt>
                    <dd>{amount(Math.abs(left), 'USD')}</dd>
                  </div>
                </dl>
                {sheet.month.byCategory.length > 0 && (
                  <ul className="spent" aria-label="Spent, by category">
                    {sheet.month.byCategory.map((row) => (
                      <li key={row.category}>
                        <span className="name">{row.category}</span>
                        <span className="bar" aria-hidden="true">
                          <i style={{ width: `${most > 0 ? Math.max(2, (row.spent / most) * 100) : 0}%` }} />
                        </span>
                        <span className="sum">{amount(row.spent, 'USD')}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="hint">
                  {monthName(sheet.previous.key)}: {amount(sheet.previous.income, 'USD')} came in and {amount(sheet.previous.spent, 'USD')} was spent. Moves between your own accounts are left out, and other currencies are counted in
                  dollars at the latest rate.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
