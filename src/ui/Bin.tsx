import { useEffect, useState, useSyncExternalStore } from 'react';
import { ACTOR_NAMES } from '../core/activity';
import { bin } from '../core/bin';
import { BIN_DAYS, type Binned } from '../core/items';
import { session } from '../core/session';
import { usePresence } from './motion';
import { shownAt, shownIn, useHours } from '../core/clockface';

const HOUR = 3_600_000;

/** When a thing was removed: the time for today, the day and time before that. */
function removedAt(at: string) {
  const when = new Date(at);
  const time = shownAt(when);
  if (when.toDateString() === new Date().toDateString()) return `today at ${time}`;
  return `${when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })} at ${time}`;
}

/** How long a thing has before it is cleared for good. */
function timeLeft(until: string) {
  const left = Date.parse(until) - Date.now();
  if (left < HOUR) return 'under an hour left';
  if (left < 24 * HOUR) {
    const hours = Math.floor(left / HOUR);
    return `${hours} hour${hours === 1 ? '' : 's'} left`;
  }
  const days = Math.ceil(left / (24 * HOUR));
  return `${days} day${days === 1 ? '' : 's'} left`;
}

/** The recycle bin: everything removed in the last week, each with a way to put it back. */
export function Bin() {
  useHours();
  const open = useSyncExternalStore(session.subscribe, () => session.getState().bin);
  const { shown, leaving } = usePresence(open);
  const { entries } = useSyncExternalStore(bin.subscribe, bin.getState);
  const [failed, setFailed] = useState(false);
  /* The thing being put back, and the one that could not be, with why. */
  const [restoring, setRestoring] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; why: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    setRefused(null);
    void bin.open().then((loaded) => setFailed(!loaded));
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showBin(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      bin.close();
    };
  }, [open]);

  if (!shown) return null;

  const restore = async (entry: Binned) => {
    setRestoring(entry.id);
    setRefused(null);
    const why = await bin.restore(entry.id);
    setRestoring(null);
    if (why) setRefused({ id: entry.id, why });
  };

  return (
    <div className="history activity bin" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Recycle bin" onClick={() => session.showBin(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Recycle bin</h2>
          <span className="spacer" />
          <button aria-label="Close the recycle bin" title="Close" onClick={() => session.showBin(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          {failed && <p className="hint">I couldn't load the recycle bin. Try again in a moment.</p>}
          {!failed && entries === null && <p className="hint">Loading…</p>}
          {entries !== null && (
            <p className="hint">
              {entries.length === 0
                ? `The bin is empty. Anything you or I remove is kept here for ${BIN_DAYS} days, so it can be put back.`
                : `Removed in the last ${BIN_DAYS} days. Restore puts a thing back as it was; after ${BIN_DAYS} days it is cleared for good.`}
            </p>
          )}

          {(entries ?? []).map((entry) => (
            <div className="change" key={entry.id} data-id={entry.id} data-by={entry.by} data-soon={Date.parse(entry.until) - Date.now() < 24 * HOUR}>
              <small>
                <i>{entry.kind}</i> · removed {removedAt(entry.at)} by <b>{entry.by === 'screen' ? 'you' : ACTOR_NAMES[entry.by]}</b> · <span>{timeLeft(entry.until)}</span>
              </small>
              <p>{shownIn(entry.text)}</p>
              <button data-control={`restore-${entry.id}`} disabled={restoring === entry.id} onClick={() => void restore(entry)}>
                {restoring === entry.id ? 'Restoring…' : 'Restore'}
              </button>
              {refused?.id === entry.id && <span className="trouble">{refused.why}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
