import { useSyncExternalStore } from 'react';
import { tour, type TourCommand } from '../core/tour';
import { useLast, usePresence } from './motion';

const PACES = ['Quickest', 'Quick', 'Normal pace', 'Slow', 'Slowest'];

/**
 * The controls of a tour, shown while the assistant takes the user through
 * a list. They do what saying "slower", "pause", "go back" and "stop" does,
 * for when speaking over him is not possible, and show where the tour is.
 */
export function TourBar() {
  const current = useSyncExternalStore(tour.subscribe, tour.getState);
  const { shown, leaving } = usePresence(current !== null);
  const state = useLast(current);
  if (!shown || !state) return null;
  const button = (command: TourCommand, label: string, off = false) => (
    <button type="button" onClick={() => tour.act(command)} disabled={off || leaving}>
      {label}
    </button>
  );
  return (
    <div className="tour-bar" role="group" aria-label="Tour" data-leaving={leaving || undefined} data-paused={state.paused}>
      <span className="tour-place" aria-live="polite">
        {state.index + 1} of {state.ids.length}
        <small>{state.paused ? 'Paused' : PACES[state.pace + 2]}</small>
      </span>
      {button('back', 'Back', state.index === 0)}
      {state.paused ? button('resume', 'Continue') : button('pause', 'Pause')}
      {button('next', 'Next')}
      {button('slower', 'Slower', state.pace >= 2)}
      {button('faster', 'Faster', state.pace <= -2)}
      {button('stop', 'Stop')}
    </div>
  );
}
