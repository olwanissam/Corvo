import { board } from '../core/board';
import { knowledge } from '../core/knowledge';
import type { AssistantModule } from '../core/modules';

const GLANCE_MS = 4500;

/**
 * When something is recorded from anywhere but the cards themselves (the
 * assistant acting on what it heard, or another channel), bring up the
 * card it landed on and look at it for a moment.
 */
export const attention: AssistantModule = {
  id: 'attention',
  start() {
    let timer: ReturnType<typeof setTimeout>;
    let done: (() => void) | undefined;
    const stop = knowledge.onChange(({ kind, origin }) => {
      if (origin === 'screen') return;
      /* A glance already under way is extended rather than restarted, so the board still closes again afterwards. */
      if (!done) done = board.peek(kind);
      else void board.focus(kind);
      clearTimeout(timer);
      timer = setTimeout(() => {
        done?.();
        done = undefined;
      }, GLANCE_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  },
};
