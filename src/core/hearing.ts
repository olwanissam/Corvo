/**
 * The language the microphone listens for. A browser's speech recognition
 * makes out one language at a time, so while the user practises another
 * with the assistant it has to be told which. Null is the user's own, as
 * the browser has it. It is kept for this page only: opened afresh, the
 * page listens for the user's own language again.
 */

let lang: string | null = null;
const listeners = new Set<() => void>();

export const hearing = {
  get: () => lang,

  set(next: string | null) {
    if (next === lang) return;
    lang = next;
    listeners.forEach((listener) => listener());
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
