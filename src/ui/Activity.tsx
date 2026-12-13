import { useEffect, useState, useSyncExternalStore } from 'react';
import { ACTOR_NAMES, activityLog, type Activity as Entry, type Actor } from '../core/activity';
import { session } from '../core/session';
import { usePresence } from './motion';

const FILTERS: { name: string; by: Actor[] | null }[] = [
  { name: 'Everything', by: null },
  { name: ACTOR_NAMES.assistant, by: ['assistant'] },
  { name: 'Telegram', by: ['telegram'] },
  { name: 'You', by: ['screen'] },
  { name: 'In the background', by: ['search', 'review'] },
];

const clock = (at: string) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
function dayName(at: string) {
  const day = new Date(at);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return 'Today';
  if (day.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Every change made to what the assistant keeps, by whom and when, newest first. */
export function Activity() {
  const open = useSyncExternalStore(session.subscribe, () => session.getState().activity);
  const { shown, leaving } = usePresence(open);
  const { entries, more } = useSyncExternalStore(activityLog.subscribe, activityLog.getState);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState(0);
  /* The change being undone, and the one whose undo was refused, with why. */
  const [undoing, setUndoing] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ id: string; why: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setFailed(false);
    setFilter(0);
    setRefused(null);
    void activityLog.open().then((loaded) => setFailed(!loaded));
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && session.showActivity(false);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      activityLog.close();
    };
  }, [open]);

  if (!shown) return null;

  const wanted = FILTERS[filter].by;
  const listed = (entries ?? []).filter((entry) => !wanted || wanted.includes(entry.by));

  const undo = async (entry: Entry) => {
    setUndoing(entry.id);
    setRefused(null);
    const why = await activityLog.undo(entry.id);
    setUndoing(null);
    if (why) setRefused({ id: entry.id, why });
  };

  return (
    <div className="history activity" role="dialog" data-leaving={leaving || undefined} aria-modal="true" aria-label="Activity" onClick={() => session.showActivity(false)}>
      <div className="history-panel" onClick={(event) => event.stopPropagation()}>
        <header>
          <h2>Activity</h2>
          <span className="spacer" />
          <button aria-label="Close the activity log" title="Close" onClick={() => session.showActivity(false)}>
            ×
          </button>
        </header>

        <div className="history-body">
          <div className="choices" role="group" aria-label="Whose changes to show">
            {FILTERS.map((option, index) => (
              <button key={option.name} aria-pressed={filter === index} onClick={() => setFilter(index)}>
                {option.name}
              </button>
            ))}
          </div>

          {failed && <p className="hint">I couldn't load the activity log. Try again in a moment.</p>}
          {!failed && entries === null && <p className="hint">Loading…</p>}
          {entries !== null && listed.length === 0 && (
            <p className="hint">{entries.length === 0 ? 'Nothing has been changed yet. Every change to your tasks, reminders, memory, money and job hunt will be listed here.' : 'Nothing from there in what is loaded.'}</p>
          )}

          {listed.map((entry, index) => (
            <div key={entry.id}>
              {(index === 0 || dayName(listed[index - 1].at) !== dayName(entry.at)) && <h3>{dayName(entry.at)}</h3>}
              <div className="change" data-id={entry.id} data-by={entry.by} data-undone={Boolean(entry.undoneAt)}>
                <small>
                  {clock(entry.at)} · <b>{ACTOR_NAMES[entry.by]}</b>
                </small>
                <p>{entry.text}</p>
                {entry.undoable && (
                  <button disabled={undoing === entry.id} onClick={() => void undo(entry)}>
                    {undoing === entry.id ? 'Undoing…' : 'Undo'}
                  </button>
                )}
                {entry.undoneAt && <em>Undone</em>}
                {refused?.id === entry.id && <span className="trouble">{refused.why}</span>}
              </div>
            </div>
          ))}

          {entries !== null && more && (
            <button className="older" onClick={() => void activityLog.older()}>
              Load older changes
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
