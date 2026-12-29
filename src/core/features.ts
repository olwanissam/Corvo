import { allOn, isSwitchable, type Switchable, type Switches } from './abilities';
import { serverEvents } from './knowledge';

/**
 * Which features are switched on, as the server keeps it (see abilities.ts).
 * The Menu, the cards and the date card read it, so that a feature switched
 * off on the Settings screen, here or on another device, is gone from the
 * page at once. Until the server has answered, everything counts as on.
 */

let state: Switches = allOn();
const listeners = new Set<() => void>();

function take(next: unknown) {
  if (!next || typeof next !== 'object') return;
  const given = next as Record<string, unknown>;
  const now = { ...allOn() };
  for (const id of Object.keys(now) as Switchable[]) if (typeof given[id] === 'boolean') now[id] = given[id];
  if ((Object.keys(now) as Switchable[]).every((id) => now[id] === state[id])) return;
  state = now;
  listeners.forEach((listener) => listener());
}

async function refresh() {
  try {
    const response = await fetch('/api/settings');
    if (response.ok) take(((await response.json()) as { features?: unknown }).features);
  } catch {
    /* The server could not be asked: the page keeps what it knows. */
  }
}

export const features = {
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** Whether a feature is on. Anything that is not a feature with a switch always is. */
  on: (id: string) => !isSwitchable(id) || state[id],
  /** What the Settings screen was just told by the server. */
  take,
  refresh,
};

void refresh();
serverEvents.addEventListener('features', () => void refresh());
serverEvents.addEventListener('open', () => void refresh());
