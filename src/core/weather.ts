import type { Weather } from './items';

/** The browser's view of the weather where the user is, fetched from this app's server. */

const REFRESH_MS = 5 * 60_000;

let state: Weather | null = null;
const listeners = new Set<() => void>();

async function refresh() {
  try {
    const response = await fetch('/api/weather');
    if (!response.ok) return;
    state = (await response.json()) as Weather;
    listeners.forEach((listener) => listener());
  } catch (error) {
    console.error(error);
  }
}

const ready = refresh();
setInterval(() => void refresh(), REFRESH_MS);

export const weather = {
  /** Resolves once the weather has been asked for the first time. */
  ready,
  refresh,
  /** Null until it has loaded, or when the weather service is unreachable. */
  getState: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
