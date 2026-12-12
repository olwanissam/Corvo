import type { AssistantModule } from '../core/modules';

const DOZE_AFTER_MS = 90_000;
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown'] as const;

/** Dozes off when nobody is around and wakes up when they come back. */
export const presence: AssistantModule = {
  id: 'presence',
  start({ assistant }) {
    let timer: ReturnType<typeof setTimeout>;

    const doze = () => {
      if (assistant.getState().mood === 'idle') assistant.setMood('sleepy');
    };

    const onActivity = () => {
      if (assistant.getState().mood === 'sleepy') {
        assistant.setMood('idle');
        assistant.react('surprised', 600);
      }
      clearTimeout(timer);
      timer = setTimeout(doze, DOZE_AFTER_MS);
    };

    ACTIVITY.forEach((type) => window.addEventListener(type, onActivity, { passive: true }));
    timer = setTimeout(doze, DOZE_AFTER_MS);

    return () => {
      clearTimeout(timer);
      ACTIVITY.forEach((type) => window.removeEventListener(type, onActivity));
    };
  },
};
