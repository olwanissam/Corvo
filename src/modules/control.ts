import { assistant } from '../core/assistant';
import { ALL_CARDS, board, type CardId } from '../core/board';
import { controls } from '../core/control';
import { focus } from '../core/focus';
import type { Screen, ScreenControl } from '../core/items';
import { isDone, knowledge } from '../core/knowledge';
import type { AssistantModule } from '../core/modules';
import { ASSISTANT_NAME } from '../config';
import { session } from '../core/session';
import { thoughts } from '../core/thoughts';
import { topics } from '../core/topics';
import { find, tour } from '../core/tour';
import { conversation } from '../voice/conversation';
import { canListen } from '../voice/listener';
import { voiceSettings } from '../voice/settings';
import { speaker } from '../voice/speaker';
import { wake } from '../voice/wake';
import { thread } from '../core/thread';
import { hearing } from '../core/hearing';
import { press, see, type Answer } from './hands';

/** How long the highlight stays on what was pointed out. */
const SPOT_MS = 4500;
/** How long to wait for a screen to draw the thing to highlight. */
const FIND_TRIES = 100;
const FIND_EVERY_MS = 50;
/** An idea the talk turned to in everyday conversation is put away when the talk has been left this long: the server starts a new conversation then, too. */
const TALK_OVER_MS = 55 * 60_000;
/** After a reply that put something on the screen, how long the microphone stays open through silence: the user is reading. */
const READING_MS = 45_000;
/**
 * A screen the assistant opened by its own choice, to show what it changed
 * there, closes again by itself this long after its reply has ended, so that
 * it is not left open. A touch on the screen keeps it.
 */
const SELF_CLOSE_MS = 8000;
/** These are opened to be read or worked in, or are not screens over the page at all, and are left as they are. */
const STAYS: ReadonlySet<Screen> = new Set<Screen>(['home', 'today', 'discuss', 'documents', 'jobs', 'guitar', 'language']);

const NAMES: Record<Screen, string> = {
  home: 'the main screen',
  today: "today's cards",
  discuss: 'the saved topics',
  history: 'the History screen',
  activity: 'the Activity screen',
  bin: 'the recycle bin',
  visitors: 'the Visitors screen',
  memory: 'the Memory screen',
  jobs: 'the Jobs screen',
  documents: 'the Documents screen',
  consider: 'the To consider board',
  ideas: `${ASSISTANT_NAME}'s ideas`,
  health: 'the Health screen',
  habits: 'the Habits screen',
  guitar: 'the Guitar screen',
  language: 'the Language screen',
  gallery: 'the Gallery',
  balances: 'the Balances screen',
  usage: 'the Usage screen',
  settings: 'the Settings screen',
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

/**
 * Bring one thing into view, light it up for a few seconds and turn the
 * character's eyes to it. `alone`: the part it is, or sits in, is shown by
 * itself, as when the assistant points at it. The user's own presses (a
 * habit's ring, a notice's Show) light the thing with the rest left as it is.
 */
export async function spotlight(id: string, alone = false) {
  clearSpot();
  let element: HTMLElement | null = null;
  for (let i = 0; i < FIND_TRIES && !element; i++) {
    await sleep(FIND_EVERY_MS);
    /* A task or reminder that is done is off its card: the done ones are brought back, so that it can be shown. */
    const item = knowledge.getItems().find((one) => one.id === id);
    if (item && item.kind !== 'medication' && isDone(item) && !board.getState().finished.includes(item.kind)) {
      board.showFinished(item.kind, true);
      continue;
    }
    element = find(id);
    /* A saved topic outside the few that are listed (an older one, or one already read) is shown by listing them all. */
    if (!element && !topics.allShown() && topics.getAll().some((topic) => topic.id === id)) topics.showAll(true);
  }
  /* Not on screen: its card is switched off, or a filter hides it. The screen is open all the same, with all of it to see. */
  if (!element) return focus.off();
  await unfold(element, alone);
  /* A named part of a screen is shown by itself, and so is the part the thing sits in: the rest is put away until the user asks for it back. */
  if (alone) focus.on(element);
  /* Gone to by the user's own hand: all that changes is that it comes back if it was among what was put away. */
  else if (focus.hides(element)) focus.off();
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

/**
 * Open what is folded away around a thing, and the thing itself when it is
 * a fold: a card of the day's board too, when the thing is in it. `itself`:
 * the card is what was asked for, and a card folded down to its heading
 * would show nothing of what was asked to be seen, so it is opened as well.
 */
async function unfold(element: HTMLElement, itself: boolean) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
    if ((node !== element || itself) && node.matches('.card[data-folded]')) {
      board.fold(node.dataset.card as CardId, false);
      await sleep(FIND_EVERY_MS);
    }
  }
}

/**
 * Show several named parts of a screen together, with the rest of it put
 * away: the tasks and the calendar of the day's cards, two of the charts on
 * Health. Those that are not on the page are left out; with none of them
 * there, the screen shows all of itself.
 */
async function together(ids: string[]) {
  clearSpot();
  let found: HTMLElement[] = [];
  for (let i = 0; i < FIND_TRIES && found.length < ids.length; i++) {
    await sleep(FIND_EVERY_MS);
    found = ids.map(find).filter((element): element is HTMLElement => element !== null);
    /* A part that is never drawn (a card whose feature is off) is not waited for all the way. */
    if (found.length && i >= FIND_TRIES / 5) break;
  }
  if (!found.length) return focus.off();
  for (const element of found) await unfold(element, true);
  focus.on(found);
  found[0].scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  await sleep(350);
  if (spotted) return;
  const box = found[0].getBoundingClientRect();
  assistant.lookAt({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  spotTimer = setTimeout(() => assistant.lookAt(null), SPOT_MS);
}

/** The card of the day's board that a thing is, or lies on. */
function cardOf(id: string): CardId | null {
  const named = /^today-(\w+)$/.exec(id)?.[1] as CardId | undefined;
  if (named && ALL_CARDS.includes(named)) return named;
  return knowledge.getItems().find((one) => one.id === id)?.kind ?? null;
}

/** Whether one of the Menu's screens is the one open. The day's cards and the main page are put in place again every time. */
function isOpen(screen: Screen): boolean {
  const open = session.getState();
  const flags: Partial<Record<Screen, boolean>> = { history: open.history, activity: open.activity, bin: open.bin, visitors: open.visitors, memory: open.memory, jobs: open.jobs, documents: open.documents, consider: open.consider, ideas: open.ideas, health: open.health, habits: open.habits, guitar: open.guitar, language: open.language, gallery: open.gallery, balances: open.balances, usage: open.usage, settings: open.settings, voice: open.voice, news: open.news };
  return flags[screen] === true;
}

/** Tell the server what came of a control it asked to have worked. */
function answer(token: string, result: Answer) {
  void fetch('/api/control/answer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, ...result }) }).catch(() => {});
}

/** Open a screen, and highlight one thing on it, show a few of its parts together, or begin a tour of several, when asked to. `during`: a reply is in progress. */
function show({ open, id, parts, tour: rows, pace, asked }: ScreenControl, during = false, alone = false) {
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
    /* A card the user asks to see is switched on again if they had switched it off: nothing else would show it. */
    if (asked) {
      for (const one of [id, ...(parts ?? [])]) {
        const card = one ? cardOf(one) : null;
        if (card && board.getState().hidden.includes(card)) board.toggleCard(card);
      }
    }
  } else if (open === 'discuss') {
    /* The saved topics take the place of the day's cards. */
    board.close();
    /* With the id of one of the user's ideas, that idea is loaded for the discussion. */
    if (id && thoughts.get(id)) {
      session.discuss(id);
      clearSpot();
      return;
    }
    session.setMode('discuss');
  } else if (open === 'history') session.showHistory(true);
  else if (open === 'activity') session.showActivity(true);
  else if (open === 'bin') session.showBin(true);
  else if (open === 'visitors') session.showVisitors(true);
  else if (open === 'memory') session.showMemory(true);
  else if (open === 'jobs') {
    if (id) session.wrote(id);
    session.showJobs(true);
  } else if (open === 'consider') {
    /* What is pointed at or toured is a row of the list. */
    if (id || rows?.length) session.setConsiderView('list');
    session.showConsider(true);
  }
  else if (open === 'ideas') session.showIdeas(true);
  /* A document that is pointed at is opened for reading. */
  else if (open === 'documents') session.showDocuments(true, id ?? null);
  else if (open === 'health') session.showHealth(true);
  else if (open === 'habits') session.showHabits(true);
  else if (open === 'guitar') session.showGuitar(true);
  else if (open === 'language') session.showLanguage(true);
  /* A photo that is pointed at is opened large. */
  else if (open === 'gallery') session.showGallery(true, id ?? null);
  else if (open === 'balances') session.showBalances(true);
  else if (open === 'usage') session.showUsage(true);
  else if (open === 'settings') session.showSettings(true);
  else if (open === 'voice') session.showVoice(true);
  else if (open === 'news') session.showNews(true);
  if (rows?.length) {
    clearSpot();
    void tour.start(rows, pace, during);
  } else if (parts?.length && open !== 'gallery') void together(parts);
  else if (id && open !== 'gallery') void spotlight(id, alone);
  else {
    /* A photo opened large fills the screen by itself: there is nothing beside it to pick it out from. */
    clearSpot();
    /* A screen opened with nothing pointed at shows all of itself. */
    focus.off();
  }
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
    /* When the last message went, by the clock. */
    let talkedAt = 0;
    let touchedAt = 0;
    let listenAfter = false;
    /* Between a message going and its reply ending. */
    let replying = false;
    /* The reply put something in front of the user: a screen, a part of one, or more of a list. */
    let moved = false;
    /* What is to be pressed once the reply has been spoken to the end. */
    let afterSpeaking: (() => void)[] = [];
    /* One control at a time, in the order asked for. */
    let hand: Promise<unknown> = Promise.resolve();
    /* The screen that will close by itself, and the wait for it. */
    let own: Screen | null = null;
    let ownTimer: ReturnType<typeof setTimeout> | undefined;
    /* A line along the top of the screen runs out while it waits, so that closing is no surprise. */
    const mark = (on: boolean) => document.querySelectorAll('.history').forEach((screen) => screen.toggleAttribute('data-closing-soon', on && !screen.hasAttribute('data-leaving')));
    const holdOwn = () => {
      clearTimeout(ownTimer);
      mark(false);
    };
    const keepOwn = () => {
      holdOwn();
      own = null;
    };
    const closeOwnSoon = () => {
      holdOwn();
      if (!own) return;
      if (!isOpen(own)) return void (own = null);
      mark(true);
      ownTimer = setTimeout(() => {
        const screen = own;
        keepOwn();
        /* Not while it is being walked through, and not if something else has been opened over it since. */
        if (!screen || !isOpen(screen) || tour.getState()) return;
        clearSpot();
        focus.off();
        session.closeScreens();
      }, SELF_CLOSE_MS);
    };
    const touched = (event: Event) => {
      touchedAt = performance.now();
      /* Taken up by the user, the screen is theirs and stays. */
      if (own && event.target instanceof Element && event.target.closest('.history')) keepOwn();
    };
    const signs = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    signs.forEach((sign) => window.addEventListener(sign, touched, { capture: true, passive: true }));

    const disconnect = controls.connect({
      page() {
        /* An idea taken up in passing does not outlast the talk it belonged to. */
        if (session.getState().mode === 'assist' && session.getState().about && talkedAt > 0 && Date.now() - talkedAt > TALK_OVER_MS) session.discuss(null);
        return {
          voice: speaker.isEnabled(),
          hears: canListen,
          wake: !wake.available ? 'none' : voiceSettings.get().wake ? 'on' : 'off',
          ...(wake.phone && { phone: true }),
          ...(thread.isOn() && { chat: true }),
          ...(hearing.get() && { hearing: hearing.get()! }),
          ...(focus.getState() && { alone: focus.getState()!.ids.filter(Boolean) }),
          ...(session.getState().about && { about: session.getState().about! }),
        };
      },

      sent() {
        talkedAt = Date.now();
        sentAt = performance.now();
        replying = true;
        listenAfter = false;
        moved = false;
        afterSpeaking = [];
        conversation.reading(0);
        controls.dismiss();
        /* Talking on about what is shown: the wait starts over when this reply has ended. */
        holdOwn();
      },

      apply(change) {
        /* The talk turned out to be about one of the user's ideas: its page goes beside the character, where the day's cards would be, and the conversation carries on in the mode it is in. */
        if (change.discussing) {
          board.close();
          session.adopt(change.discussing);
        }
        if (change.wake !== undefined && wake.available) voiceSettings.set({ wake: change.wake });
        if (change.voice !== undefined) speaker.setEnabled(change.voice);
        /* After the voice, since the chat is what decides it: on, he is silent; off, he is as he was before it. */
        if (change.chat !== undefined) thread.set(change.chat);
        if (change.hear !== undefined) hearing.set(change.hear);
        if (change.microphone === false) {
          listenAfter = false;
          conversation.end();
        } else if (change.microphone) listenAfter = true;
        if (change.scroll) tour.scroll(change.scroll);
        if (change.scroll || (change.open && change.open !== 'home')) moved = true;
        if (change.press || change.see) {
          const { press: pressed, see: looked, token, open } = change;
          /* The screen it is on is opened first, unless it is the one in front: opening it again would stop what is running there. */
          if (open && !isOpen(open)) show({ open, asked: true }, replying);
          hand = hand
            .then(() => (pressed ? press(pressed, (act) => afterSpeaking.push(act)) : see(looked?.within)))
            .catch((error: unknown) => ({ ok: false, text: `The page could not do that: ${error instanceof Error ? error.message : String(error)}` }))
            .then((result) => token && answer(token, result));
          return;
        }
        if (!change.open) return;
        if (!change.asked && touchedAt > sentAt) controls.offer({ what: NAMES[change.open], change });
        else {
          const mine = !change.asked && !STAYS.has(change.open) && !change.tour?.length && (!isOpen(change.open) || own === change.open);
          /* What the assistant points at is shown by itself. */
          show(change, replying, true);
          holdOwn();
          own = mine ? change.open : null;
        }
      },

      done(answered) {
        replying = false;
        tour.replyDone();
        /* What was to wait for the end of the reply is done now, a moment after a spoken conversation has opened its microphone again: the Guitar screen closes that, and opens it once more when it stops. */
        const waiting = afterSpeaking;
        afterSpeaking = [];
        if (answered && waiting.length) setTimeout(() => waiting.forEach((act) => act()), 250);
        /* They were given something to look at, and looking takes longer than the pause a conversation allows. */
        if (moved && answered) conversation.reading(READING_MS);
        closeOwnSoon();
        if (!listenAfter) return;
        listenAfter = false;
        /* After a spoken turn the conversation may already be listening again; this is for when it is not. */
        if (answered && canListen) setTimeout(() => !conversation.getState().live && conversation.start(), 0);
      },

      /* Asked for from a notice's Show button: opened by the user, so it stays. */
      show: (change, alone) => {
        keepOwn();
        show(change, false, alone);
      },
    });

    return () => {
      disconnect();
      keepOwn();
      clearSpot();
      tour.stop();
      focus.off();
      signs.forEach((sign) => window.removeEventListener(sign, touched, { capture: true }));
    };
  },
};
