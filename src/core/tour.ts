import { speaker } from '../voice/speaker';
import { assistant } from './assistant';
import { focus } from './focus';
import type { ScrollDirection, TourPace } from './items';

/**
 * A guided tour of a screen, and scrolling at the assistant's hand.
 *
 * The assistant asks for a tour of some rows of a list, or of the named
 * parts of a screen (see `show_screen` and `sections.ts`), and then
 * speaks of each in turn, opening what it says about a row with that row's
 * marker. The voice reports each marker as its sentence's turn comes
 * (`assistant.onPoint`), and the tour scrolls to that row and lights it in
 * the short pause the voice leaves before it begins. So the words and the
 * screen stay in step whatever the voice's speed.
 *
 * When a reply names no rows at all, the tour walks through them by itself
 * on a timer once the reply is over.
 *
 * Slower, faster, pause, back, next and stop are carried out here on the
 * page, whether spoken or pressed. Nothing is asked of the model for them.
 */

export type TourCommand = 'slower' | 'faster' | 'pause' | 'resume' | 'back' | 'next' | 'stop';

export interface TourState {
  ids: string[];
  /** Which of them is lit. */
  index: number;
  paused: boolean;
  /** From -2, the quickest, to 2, the most unhurried. */
  pace: number;
}

const PACE_KEY = 'companion.tourPace';
const PACES: Record<TourPace, number> = { fast: -1, normal: 0, slow: 1 };
const SLOWEST = 2;
const QUICKEST = -2;
/** The pause before each row is spoken of, in which the screen moves to it. */
const gapMs = (pace: number) => Math.round(900 * 1.6 ** pace);
/** How long the move itself takes: most of that pause. */
const glideMs = (pace: number) => Math.min(Math.round(gapMs(pace) * 0.8), 1200);
/** With nothing being said about the rows, how long each stays lit. */
const DWELL_MS = 2200;
/** How long the last row stays lit once the tour is over. */
const LINGER_MS = 2500;
/** A page of scrolling is a little less than what is in view, so the eye keeps its place. */
const PAGE = 0.85;
/* Some screens ask the server for what they show before they can draw it. */
const FIND_TRIES = 100;
const FIND_EVERY_MS = 50;

let state: TourState | null = null;
const listeners = new Set<() => void>();
/** The reply that asked for the tour is still being written or spoken. */
let replying = false;
/** The reply has named at least one row, so the voice is what moves the tour on. */
let narrated = false;
let lit: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** The tour has a part of the screen shown by itself, and brings the rest back when it ends. */
let alone = false;
/** Bumped when a tour starts or stops, so that a step of an earlier one stands down. */
let run = 0;
let gliding = 0;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const storedPace = () => {
  const kept = Number(localStorage.getItem(PACE_KEY));
  return Number.isInteger(kept) && kept >= QUICKEST && kept <= SLOWEST ? kept : 0;
};

function set(next: TourState | null) {
  state = next;
  listeners.forEach((listener) => listener());
}

/**
 * The thing on the page with this id: a row of a list, or a named part of a
 * screen. The screen in front is looked in first, since it covers whatever is
 * behind it.
 */
export function find(id: string) {
  const selector = `[data-id="${CSS.escape(id)}"]`;
  const front = [...document.querySelectorAll<HTMLElement>('.history:not([data-leaving])')].at(-1);
  return front?.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(selector);
}
const rowOf = find;
const scrolls = (element: HTMLElement) => element.scrollHeight > element.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(element).overflowY);

/** Scroll a box to a place over a set time, easing in and out. The browser's own smooth scrolling has one speed; this has whichever is asked for. */
function glide(box: HTMLElement, to: number, ms: number) {
  const mine = ++gliding;
  const from = box.scrollTop;
  const target = Math.max(0, Math.min(to, box.scrollHeight - box.clientHeight));
  if (still() || ms <= 0 || Math.abs(target - from) < 2) {
    box.scrollTop = target;
    return;
  }
  const began = performance.now();
  const step = (now: number) => {
    if (mine !== gliding) return;
    const t = Math.min(1, (now - began) / ms);
    const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    box.scrollTop = from + (target - from) * eased;
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function unlight() {
  lit?.removeAttribute('data-spot');
  lit = null;
}

/** Bring one row of the tour into view, a little above the middle, and light it. */
function go(index: number) {
  if (!state) return;
  const at = Math.max(0, Math.min(index, state.ids.length - 1));
  const row = rowOf(state.ids[at]);
  /* The screen was closed under the tour: there is nothing left to show. */
  if (!row && !state.ids.some(rowOf)) return void tour.act('stop');
  if (at !== state.index) set({ ...state, index: at });
  /* Not on the page: a card switched off, or a list filtered. What was lit is let go, and the telling carries on. */
  if (!row) return unlight();
  /* A row inside something folded away is unfolded; the row itself is left as the user had it. */
  for (let node = row.parentElement; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
  if (lit !== row) unlight();
  /* A named part of a screen is shown by itself while it is spoken of, and so is the part a row sits in. */
  if (focus.on(row)) alone = true;
  row.setAttribute('data-spot', 'tour');
  lit = row;
  const ms = glideMs(state.pace);
  let box = row.parentElement;
  while (box && !scrolls(box)) box = box.parentElement;
  if (box) {
    const place = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    glide(box, place - Math.max(0, (box.clientHeight - row.offsetHeight) * 0.4), ms);
  }
  const mine = run;
  setTimeout(() => {
    if (mine !== run || lit !== row) return;
    const shape = row.getBoundingClientRect();
    assistant.lookAt({ x: shape.left + shape.width / 2, y: shape.top + shape.height / 2 });
  }, ms + 60);
}

/** With nothing said about the rows, move on by the clock. */
function tick() {
  clearTimeout(timer);
  if (!state || state.paused || replying || narrated) return;
  const mine = run;
  timer = setTimeout(() => {
    if (mine !== run || !state) return;
    if (state.index >= state.ids.length - 1) return finish();
    go(state.index + 1);
    tick();
  }, gapMs(state.pace) + DWELL_MS);
}

function stop() {
  run++;
  gliding++;
  clearTimeout(timer);
  unlight();
  if (alone) focus.off();
  alone = false;
  speaker.setGap(0);
  if (state) assistant.lookAt(null);
  replying = false;
  narrated = false;
  if (state) set(null);
}

/** The last row has been reached: leave it lit a moment, then let go. */
function finish() {
  clearTimeout(timer);
  const mine = run;
  timer = setTimeout(() => mine === run && stop(), LINGER_MS);
}

/* The voice says which row it is about to speak of. When it is cut off, or something else is said, the tour is over. */
assistant.onPoint((id) => {
  if (!state) return;
  if (id === null) return void stop();
  const index = state.ids.indexOf(id);
  if (index < 0) return;
  narrated = true;
  clearTimeout(timer);
  go(index);
});

export const tour = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Whether the reply that asked for the tour is still going, so that a voice heard may be a word for the tour and not a new message. */
  isBeingTold: () => state !== null && replying,

  /** Begin a tour of these rows. `during`: a reply is in progress, and may speak of them one by one. */
  async start(ids: string[], pace: TourPace | undefined, during: boolean) {
    stop();
    if (ids.length === 0) return;
    const mine = ++run;
    replying = during;
    const level = pace ? PACES[pace] : storedPace();
    speaker.setGap(gapMs(level));
    set({ ids, index: 0, paused: false, pace: level });
    /* The screen has only just been asked to open; its rows are drawn a moment later. */
    for (let tries = 0; tries < FIND_TRIES && mine === run && !ids.some(rowOf); tries++) await new Promise((resolve) => setTimeout(resolve, FIND_EVERY_MS));
    if (mine !== run || !state) return;
    /* The voice may already have moved it on. */
    if (!narrated) go(0);
    tick();
  },

  /** The reply is over. If it spoke of the rows, so is the tour; if it named none, the tour now walks through them by itself. */
  replyDone() {
    if (!state || !replying) return;
    replying = false;
    if (narrated) finish();
    else tick();
  },

  act(command: TourCommand) {
    if (!state) return;
    /* While the reply is being spoken the voice sets the pace, and moving the voice moves the tour. */
    const told = replying;
    if (command === 'stop') {
      stop();
      if (told) assistant.hush();
    } else if (command === 'slower' || command === 'faster') {
      const pace = Math.max(QUICKEST, Math.min(SLOWEST, state.pace + (command === 'slower' ? 1 : -1)));
      localStorage.setItem(PACE_KEY, String(pace));
      speaker.setGap(gapMs(pace));
      set({ ...state, pace });
      tick();
    } else if (command === 'pause') {
      if (state.paused) return;
      set({ ...state, paused: true });
      clearTimeout(timer);
      if (told) assistant.pause();
    } else if (command === 'resume') {
      if (!state.paused) return;
      set({ ...state, paused: false });
      if (told) assistant.resume();
      else if (narrated) finish();
      else tick();
    } else {
      const to = state.index + (command === 'back' ? -1 : 1);
      /* Past the last row there is nothing more to see. */
      if (to >= state.ids.length && !told) return void stop();
      clearTimeout(timer);
      go(to);
      if (told) (command === 'back' ? assistant.back : assistant.skip)();
      else tick();
    }
  },

  stop,

  /**
   * Move what is in front of the user by a page, or to an end, at an easy
   * speed. With a screen open that is the screen, and never what lies behind
   * it: the day's cards are still on the page under it, and a card with a
   * long list would otherwise be the one that moved.
   */
  scroll(direction: ScrollDirection) {
    const front = [...document.querySelectorAll<HTMLElement>('.history:not([data-leaving])')].at(-1);
    const roots = front ? [front] : [...document.querySelectorAll<HTMLElement>('.side, .board-col')];
    let box: HTMLElement | undefined;
    for (const root of roots) {
      box = [root, ...root.querySelectorAll<HTMLElement>('*')].find(scrolls);
      if (box) break;
    }
    if (!box) return false;
    const page = box.clientHeight * PAGE;
    const to = direction === 'top' ? 0 : direction === 'bottom' ? box.scrollHeight : box.scrollTop + (direction === 'down' ? page : -page);
    glide(box, to, direction === 'top' || direction === 'bottom' ? 900 : 600);
    return true;
  },
};

const COMMANDS: [TourCommand, RegExp][] = [
  ['slower', /^(?:(?:go|a bit|a little|much|even) )*(?:slower|slow down|too fast)$/],
  ['faster', /^(?:(?:go|a bit|a little|much|even) )*(?:faster|quicker|speed up|too slow)$/],
  ['pause', /^(?:pause|wait|hold on|one moment|one second|just a moment|pause it|pause there)$/],
  ['resume', /^(?:continue|resume|go on|carry on|keep going|go ahead|play|unpause)$/],
  ['back', /^(?:go back|back|previous|previous one|go back one|again|repeat that|say that again)$/],
  ['next', /^(?:next|next one|skip|skip this|skip that|skip it|skip this one|move on)$/],
  ['stop', /^(?:stop|stop it|stop there|stop the tour|end the tour|that's enough|thats enough|that is enough|enough|cancel)$/],
];

/** Whether what was heard is a word for the tour itself, such as "slower" or "go back", and not a message. */
export function tourCommand(heard: string): TourCommand | null {
  const words = heard
    .toLowerCase()
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\b(?:please|corvo|okay|ok|now)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return COMMANDS.find(([, pattern]) => pattern.test(words))?.[0] ?? null;
}
