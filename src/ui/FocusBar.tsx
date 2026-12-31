import { useSyncExternalStore } from 'react';
import { focus } from '../core/focus';
import { tour } from '../core/tour';
import { useLast, usePresence } from './motion';

/**
 * Says which part of a screen is being shown by itself, or which few, and
 * brings the rest back. A tour has a bar of its own and brings everything back when it
 * ends, so this one stands down while a tour runs. The day's cards have no
 * screen for it to sit on, where it would lie over the message box: their
 * way back is among the switches of the cards (see Board.tsx).
 */
export function FocusBar() {
  const current = useSyncExternalStore(focus.subscribe, focus.getState);
  const touring = useSyncExternalStore(tour.subscribe, tour.getState) !== null;
  const { shown, leaving } = usePresence(current?.where === 'screen' && !touring);
  const state = useLast(current);
  if (!shown || !state) return null;
  return (
    <div className="tour-bar focus-bar" role="group" aria-label="Shown by itself" data-leaving={leaving || undefined}>
      <span className="tour-place" aria-live="polite">
        {state.name}
        <small>{state.ids.length > 1 ? 'shown by themselves' : 'shown by itself'}</small>
      </span>
      <button type="button" data-control="show-everything" onClick={() => focus.off()} disabled={leaving}>
        Show everything
      </button>
    </div>
  );
}
