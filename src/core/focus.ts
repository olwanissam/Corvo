import { PARTS } from './sections';

/**
 * One part of a screen shown by itself.
 *
 * When the assistant points at a named part of a screen (the cardio charts,
 * the Medication card), or at something inside one, the rest of that screen
 * is put away, so that what is lit is all there is to look at. It stays that
 * way until the user asks for everything back (a bar on a screen, a switch
 * among those of the day's cards), the assistant shows something else, or
 * the screen is closed.
 *
 * Nothing is asked of the screens for it. The part and the boxes it sits in
 * are marked on the page, and the stylesheet puts away whatever stands
 * beside a marked box and is not marked itself. So a part drawn later, while
 * one is shown alone, is put away with the rest.
 */

export interface Focus {
  /** The id of the part that is shown. */
  id: string;
  name: string;
  /** Where it is: on a screen, or among the day's cards, which have no screen around them. */
  where: 'screen' | 'cards';
}

/** What holds a screen's parts: the body of a screen, or the day's cards. */
const FIELDS = '.history-body, .board';
/** How often to look whether the part is still there: its screen may be closed under it. */
const WATCH_MS = 400;

let state: Focus | null = null;
let only: HTMLElement | null = null;
let marked: HTMLElement[] = [];
let watch: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function set(next: Focus | null) {
  state = next;
  listeners.forEach((listener) => listener());
}

function unmark() {
  clearInterval(watch);
  only?.removeAttribute('data-only');
  marked.forEach((box) => box.removeAttribute('data-only-path'));
  only = null;
  marked = [];
}

/** What the part is called: the name it was given, or the one a screen reader would read. */
function nameOf(part: HTMLElement) {
  const id = part.dataset.id ?? '';
  const known = Object.values(PARTS)
    .flat()
    .find((one) => one.id === id);
  const labelled = part.getAttribute('aria-labelledby');
  const words = part.getAttribute('aria-label') ?? (labelled ? document.getElementById(labelled)?.textContent : null) ?? part.querySelector('h2, h3, h4')?.textContent;
  return known?.name ?? words?.replace(/\s+/g, ' ').trim() ?? 'This part';
}

export const focus = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /**
   * Show the part this thing is, or sits in, by itself. Something that is in
   * no part (a row of a plain list), or on a screen with nothing else to put
   * away, brings everything back instead. Says whether a part is now alone.
   */
  on(element: HTMLElement): boolean {
    const part = element.closest<HTMLElement>('[data-region]');
    const field = part?.parentElement?.closest<HTMLElement>(FIELDS);
    if (!part || !field || field.querySelectorAll('[data-region]').length < 2) {
      focus.off();
      return false;
    }
    if (part === only && part.hasAttribute('data-only')) return true;
    unmark();
    part.setAttribute('data-only', '');
    for (let box = part.parentElement; box; box = box.parentElement) {
      box.setAttribute('data-only-path', '');
      marked.push(box);
      if (box === field) break;
    }
    only = part;
    watch = setInterval(() => {
      /* The screen was closed, or drew the part afresh: there is nothing left to hold the rest back for. */
      if (!part.isConnected || part.closest('[data-leaving]') || !part.hasAttribute('data-only')) focus.off();
    }, WATCH_MS);
    set({ id: part.dataset.id ?? '', name: nameOf(part), where: field.matches('.board') ? 'cards' : 'screen' });
    return true;
  },

  /** Bring the rest of the screen back, keeping the part that was alone in view. */
  off() {
    if (!only) return;
    const part = only;
    unmark();
    if (part.isConnected) part.scrollIntoView({ block: 'nearest' });
    set(null);
  },

  /** Whether this thing is among what has been put away. */
  hides(element: HTMLElement): boolean {
    if (!only || only.contains(element)) return false;
    const field = marked.at(-1);
    return Boolean(field?.contains(element)) && !marked.includes(element);
  },
};
