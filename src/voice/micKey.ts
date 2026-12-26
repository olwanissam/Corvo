import { parseHotkey, type Hotkey } from '../core/hotkey';

/**
 * The key on the keyboard that opens the microphone. It is set on the
 * server (MIC_KEY), so it is the same in every browser, and asked for once
 * when the page loads. Null until then, and when the server has none.
 */

let key: Hotkey | null = null;
const listeners = new Set<() => void>();

void fetch('/api/voice')
  .then((response) => response.json())
  .then((answer: { micKey?: unknown }) => {
    key = typeof answer.micKey === 'string' ? parseHotkey(answer.micKey) : null;
    listeners.forEach((listener) => listener());
  })
  .catch(() => {});

export const micKey = {
  get: () => key,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
