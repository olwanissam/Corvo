import { assistant } from '../core/assistant';
import { board } from '../core/board';
import { controls } from '../core/control';
import type { Screen, ScreenControl } from '../core/items';
import type { AssistantModule } from '../core/modules';
import { session } from '../core/session';
import { find, tour } from '../core/tour';
import { conversation } from '../voice/conversation';
import { canListen } from '../voice/listener';
import { voiceSettings } from '../voice/settings';
import { speaker } from '../voice/speaker';
import { wake } from '../voice/wake';

/** How long the highlight stays on what was pointed out. */
const SPOT_MS = 4500;
/** How long to wait for a screen to draw the thing to highlight. */
const FIND_TRIES = 100;
const FIND_EVERY_MS = 50;
/** After a reply that put something on the screen, how long the microphone stays open through silence: the user is reading. */
const READING_MS = 45_000;

const NAMES: Record<Screen, string> = {
  home: 'the main screen',
  today: "today's cards",
  discuss: 'the saved topics',
  history: 'the History screen',
  activity: 'the Activity screen',
  memory: 'the Memory screen',
  jobs: 'the Jobs screen',
  ideas: 'the Ideas screen',
  health: 'the Health screen',
  habits: 'the Habits screen',
  guitar: 'the Guitar screen',
  usage: 'the Usage screen',
  voice: 'the Voice settings',
  news: 'the release notes',
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let spotted: HTMLElement | null = null;
let spotTimer: ReturnType<typeof setTimeout> | undefined;

function clearSpot() {
  clearTimeout(spotTimer);
  spotted?.removeAttribute('data-spot');
  spotted = null;
}

/** Bring one thing into view, light it up for a few seconds and turn the character's eyes to it. */
export async function spotlight(id: string) {
  clearSpot();
  let element: HTMLElement | null = null;
  for (let i = 0; i < FIND_TRIES && !element; i++) {
    await sleep(FIND_EVERY_MS);
    element = find(id);
  }
  /* Not on screen: its card is switched off, or a filter hides it. The screen is open all the same. */
  if (!element) return;
  /* Something folded away is unfolded, along with whatever it sits inside. */
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  element.scrollIntoView({ block: 'center', behavior: 'smooth' });
  element.setAttribute('data-spot', 'true');
  spotted = element;
  await sleep(350);
  if (spotted !== element) return;
  const box = element.getBoundingClientRect();
  assistant.lookAt({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  spotTimer = setTimeout(() => {
    clearSpot();
    assistant.lookAt(null);
  }, SPOT_MS);
}

/** Open a screen, and highlight one thing on it, or begin a tour of several, when asked to. `during`: a reply is in progress. */
function show({ open, id, tour: rows, pace }: ScreenControl, during = false) {
  if (!open) return;
  tour.stop();
  session.closeScreens();
  if (open === 'home') {
    board.close();
    session.closeSearch();
  } else if (open === 'today') {
    board.open();
    /* A card brought up only to glance at something closes again by itself; this one was asked for. */
    board.keep();
  } else if (open === 'discuss') {
    /* The saved topics take the place of the day's cards. */
    board.close();
    session.setMode('discuss');
  } else if (open === 'history') session.showHistory(true);
  else if (open === 'activity') session.showActivity(true);
  else if (open === 'memory') session.showMemory(true);
  else if (open === 'jobs') {
    if (id) session.wrote(id);
    session.showJobs(true);
  } else if (open === 'ideas') session.showIdeas(true);
  else if (open === 'health') session.showHealth(true);
  else if (open === 'habits') session.showHabits(true);
  else if (open === 'guitar') session.showGuitar(true);
  else if (open === 'usage') session.showUsage(true);
  else if (open === 'voice') session.showVoice(true);
  else if (open === 'news') session.showNews(true);
  if (rows?.length) {
    clearSpot();
    void tour.start(rows, pace, during);
  } else if (id) void spotlight(id);
  else clearSpot();
}

/**
 * Carries out what the assistant asks of the page: opening screens,
 * highlighting, and switching its voice, its listening and the wake word.
 *
 * A screen the user asked for opens at once. One the assistant opens on
 * its own account gives way to a user who has touched the page since
 * sending their message: they are offered it instead.
 */
export const control: AssistantModule = {
  id: 'control',
  start() {
    let sentAt = 0;
    let touchedAt = 0;
    let listenAfter = false;
    /* Between a message going and its reply ending. */
    let replying = false;
    /* The reply put something in front of the user: a screen, a part of one, or more of a list. */
    let moved = false;
    const touched = () => (touchedAt = performance.now());
    const signs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    signs.forEach((sign) => window.addEventListener(sign, touched, { capture: true, passive: true }));

    const disconnect = controls.connect({
      page: () => ({
        voice: speaker.isEnabled(),
        hears: canListen,
        wake: !wake.available ? 'none' : voiceSettings.get().wake ? 'on' : 'off',
      }),

      sent() {
        sentAt = performance.now();
        replying = true;
        listenAfter = false;
        moved = false;
        conversation.reading(0);
        controls.dismiss();
      },

      apply(change) {
        if (change.wake !== undefined && wake.available) voiceSettings.set({ wake: change.wake });
        if (change.voice !== undefined) speaker.setEnabled(change.voice);
        if (change.microphone === false) {
          listenAfter = false;
          conversation.end();
        } else if (change.microphone) listenAfter = true;
        if (change.scroll) tour.scroll(change.scroll);
        if (change.scroll || (change.open && change.open !== 'home')) moved = true;
        if (!change.open) return;
        if (!change.asked && touchedAt > sentAt) controls.offer({ what: NAMES[change.open], change });
        else show(change, replying);
      },

      done(answered) {
        replying = false;
        tour.replyDone();
        /* They were given something to look at, and looking takes longer than the pause a conversation allows. */
        if (moved && answered) conversation.reading(READING_MS);
        if (!listenAfter) return;
        listenAfter = false;
        /* After a spoken turn the conversation may already be listening again; this is for when it is not. */
        if (answered && canListen) setTimeout(() => !conversation.getState().live && conversation.start(), 0);
      },

      show: (change) => show(change),
    });

    return () => {
      disconnect();
      clearSpot();
      tour.stop();
      signs.forEach((sign) => window.removeEventListener(sign, touched, { capture: true }));
    };
  },
};
