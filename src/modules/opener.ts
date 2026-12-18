import type { AssistantModule } from '../core/modules';
import { tour } from '../core/tour';
import { conversation } from '../voice/conversation';
import { canListen } from '../voice/listener';
import { voiceSettings } from '../voice/settings';

/** Set by the day's briefing (see today.ts): the first visit of a day gets that, not this. */
const BRIEFED_KEY = 'companion.briefedOn';
/** The page hidden this long, a return to it counts as coming back. */
const AWAY_MS = 30 * 60_000;
/** The page in view but untouched this long, the first touch counts as coming back. */
const UNTOUCHED_MS = 2 * 60 * 60_000;
/** The page asks no more often than this; the server decides whether there is anything to say. */
const ASK_EVERY_MS = 20 * 60_000;
const SETTLE_MS = 2500;
const TOUCHES = ['pointermove', 'pointerdown', 'keydown'] as const;

/**
 * Speaks first when the user comes back after hours away: a line asked of
 * the server (see server/opener.ts), which says nothing far more often than
 * it says something. Can be switched off in the Voice settings.
 */
export const opener: AssistantModule = {
  id: 'opener',
  start({ assistant }) {
    let stopped = false;
    let askedAt = 0;
    let touchedAt = Date.now();
    let hiddenAt: number | null = document.visibilityState === 'visible' ? null : Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;

    /* In the middle of something, it keeps quiet. */
    const free = () => ['idle', 'sleepy'].includes(assistant.getState().mood) && !conversation.getState().live && !tour.getState();

    const arrive = async () => {
      if (stopped || !voiceSettings.get().first || document.visibilityState !== 'visible' || !free()) return;
      if (Date.now() - askedAt < ASK_EVERY_MS) return;
      askedAt = Date.now();
      try {
        const response = await fetch('/api/opener', { method: 'POST' });
        if (!response.ok) return;
        const { say } = (await response.json()) as { say?: string | null };
        /* Something began while the line was being written: the moment has passed. */
        if (!say || stopped || !free()) return;
        assistant.react('happy', 1500);
        const finished = await assistant.say(say);
        /* Where the microphone is already open for the wake word, the answer can simply be spoken. */
        if (finished && canListen && voiceSettings.get().wake && voiceSettings.get().talk === 'tap' && !conversation.getState().live) conversation.start();
      } catch {
        /* Not reaching the server only means saying nothing. */
      }
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void arrive(), SETTLE_MS);
    };

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return void (hiddenAt = Date.now());
      if (hiddenAt !== null && Date.now() - hiddenAt >= AWAY_MS) soon();
      hiddenAt = null;
    };
    const onTouch = () => {
      if (Date.now() - touchedAt >= UNTOUCHED_MS) soon();
      touchedAt = Date.now();
    };

    document.addEventListener('visibilitychange', onVisible);
    TOUCHES.forEach((type) => window.addEventListener(type, onTouch, { passive: true }));
    /* Opening the page is coming back too, except on the day's first visit. */
    if (localStorage.getItem(BRIEFED_KEY) === new Date().toDateString()) soon();

    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      TOUCHES.forEach((type) => window.removeEventListener(type, onTouch));
    };
  },
};
