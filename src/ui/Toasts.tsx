import { useSyncExternalStore } from 'react';
import { ACTOR_NAMES, SHOWN, activityLog, type Toast } from '../core/activity';
import { controls } from '../core/control';
import { session } from '../core/session';
import { Fold, useLast, useLingering, usePresence } from './motion';
import { shownIn, useHours } from '../core/clockface';

const heading = (toast: Toast) =>
  toast.by === 'telegram' ? 'From Telegram' : toast.by === 'search' ? `Job search${toast.entries.length > 1 ? `: ${toast.entries.length} changes` : ''}` : ACTOR_NAMES[toast.by];

/** Heads-up notes for changes that happen out of sight, one per reply, search or review. */
export function Toasts() {
  useHours();
  const { toasts } = useSyncExternalStore(activityLog.subscribe, activityLog.getState);
  /* Something the assistant would have shown, had the user not been busy elsewhere. */
  const current = useSyncExternalStore(controls.subscribe, controls.getOffer);
  /* A notice that is dismissed, or has had its time, stays a moment to shrink away. */
  const rows = useLingering(toasts, (toast) => toast.key);
  const offering = usePresence(Boolean(current));
  const offer = useLast(current);
  if (rows.length === 0 && !offering.shown) return null;
  /* With more than one on screen, a single button clears the lot. */
  const standing = rows.filter((row) => !row.leaving).length + (current ? 1 : 0);
  const skipAll = () => {
    activityLog.dismissAll();
    controls.dismiss();
  };

  return (
    <div className="toasts" role="status" aria-live="polite">
      {standing > 1 && (
        <button className="toast-skip" title="Dismiss every notice" onClick={skipAll}>
          Skip all
        </button>
      )}
      {offering.shown && offer && (
        <Fold as="div" leaving={offering.leaving} className="toast offer" data-by="assistant">
          <button className="toast-body" title={`Show ${offer.what}`} onClick={controls.accept}>
            <strong>{ACTOR_NAMES.assistant}</strong>
            <span>Wants to show you {offer.what}.</span>
          </button>
          <div className="toast-actions">
            <button onClick={controls.accept}>Show</button>
            <button aria-label="Dismiss" title="Dismiss" onClick={controls.dismiss}>
              ×
            </button>
          </div>
        </Fold>
      )}
      {rows.map(({ item: toast, leaving }) => {
        const undoable = toast.entries.filter((entry) => entry.undoable).length;
        /* Where the first change that still stands is. */
        const place = toast.entries.find((entry) => entry.where && !entry.undoneAt)?.where;
        return (
          <Fold
            as="div"
            key={toast.key}
            leaving={leaving}
            className="toast"
            data-by={toast.by}
            data-outcome={toast.outcome ?? 'fresh'}
            onPointerEnter={() => activityLog.hold(toast.key, true)}
            onPointerLeave={() => activityLog.hold(toast.key, false)}
          >
            <button
              className="toast-body"
              title="Open the activity log"
              onClick={() => {
                activityLog.dismiss(toast.key);
                session.showActivity(true);
              }}
            >
              <strong>{heading(toast)}</strong>
              {toast.outcome === 'undone' ? (
                <span>Undone.</span>
              ) : (
                <>
                  {toast.entries.slice(0, SHOWN).map((entry) => (
                    <span key={entry.id} data-undone={Boolean(entry.undoneAt)}>
                      {shownIn(entry.text)}
                    </span>
                  ))}
                  {toast.entries.length > SHOWN && <span className="rest">and {toast.entries.length - SHOWN} more</span>}
                  {toast.outcome === 'failed' && <span className="trouble">{toast.why}</span>}
                </>
              )}
            </button>
            {toast.outcome !== 'undone' && (
              <div className="toast-actions">
                {place && toast.outcome !== 'undoing' && (
                  <button
                    title="Go to where this is"
                    onClick={() => {
                      activityLog.dismiss(toast.key);
                      controls.show({ open: place.screen, ...(place.id && { id: place.id }), asked: true });
                    }}
                  >
                    Show
                  </button>
                )}
                {undoable > 0 && (
                  <button disabled={toast.outcome === 'undoing'} onClick={() => void activityLog.undoToast(toast.key)}>
                    {toast.outcome === 'undoing' ? 'Undoing…' : undoable > 1 ? `Undo all ${undoable}` : 'Undo'}
                  </button>
                )}
                <button aria-label="Dismiss" title="Dismiss" onClick={() => activityLog.dismiss(toast.key)}>
                  ×
                </button>
              </div>
            )}
          </Fold>
        );
      })}
    </div>
  );
}
