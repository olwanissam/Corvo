import { PARTS } from './sections';

/**
 * One part of a screen shown by itself, or a chosen few shown together.
 *
 * When the assistant points at a named part of a screen (the cardio charts,
 * the Medication card), or at something inside one, the rest of that screen
 * is put away, so that what is lit is all there is to look at. Asked for
 * several (the tasks and the calendar), it leaves those and puts away the
 * others. It stays that way until the user asks for everything back (a bar
 * on a screen, a switch among those of the day's cards), the assistant shows
 * something else, or the screen is closed.
 *
 * Nothing is asked of the screens for it. Each part and the boxes it sits in
 * are marked on the page, and the stylesheet puts away whatever stands
 * beside a marked box and is not marked itself. So a part drawn later, while
 * others are shown alone, is put away with the rest.
 */

export interface Focus {
  /** The id of the part that is shown: the first of them, when there are several. */
  id: string;
  /** Every part that is shown, in the order the screen has them. */
  ids: string[];
  /** What it is called, or what they are: "Tasks", "Tasks and Calendar". */
  name: string;
  /** Where it is: on a screen, or among the day's cards, which have no screen around them. */
  where: 'screen' | 'cards';
}

/** What holds a screen's parts: the body of a screen, or the day's cards. */
const FIELDS = '.history-body, .board';
/** How often to look whether the part is still there: its screen may be closed under it. */
const WATCH_MS = 400;

let state: Focus | null = null;
/* The parts that are shown, the field they stand in, and the boxes between that were marked for them. */
let only: HTMLElement[] = [];
let ground: HTMLElement | null = null;
let marked: HTMLElement[] = [];
let watch: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function set(next: Focus | null) {
  state = next;
  listeners.forEach((listener) => listener());
}

function unmark() {
  clearInterval(watch);
  only.forEach((part) => part.removeAttribute('data-only'));
  marked.forEach((box) => box.removeAttribute('data-only-path'));
  only = [];
  ground = null;
  marked = [];
}

/** Still on the page, on a screen that is not on its way out, and still marked. */
const stands = (part: HTMLElement) => part.isConnected && !part.closest('[data-leaving]') && part.hasAttribute('data-only');

/** A few names as they are said: "Tasks", "Tasks and Calendar", "Tasks, Calendar and Reminders". */
const said = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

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
   * Show the part this thing is, or sits in, by itself; given several
   * things, their parts together. Something that is in no part (a row of a
   * plain list), or a choice that leaves nothing else to put away, brings
   * everything back instead. Says whether anything is now put away.
   */
  on(given: HTMLElement | readonly HTMLElement[]): boolean {
    const parts: HTMLElement[] = [];
    let field: HTMLElement | null = null;
    for (const element of given instanceof HTMLElement ? [given] : given) {
      const part = element.closest<HTMLElement>('[data-region]');
      const its = part?.parentElement?.closest<HTMLElement>(FIELDS) ?? null;
      /* Parts of one screen only: whatever stands elsewhere is left out. */
      if (!part || !its || (field && its !== field) || parts.includes(part)) continue;
      field = its;
      parts.push(part);
    }
    /* Every part of the screen was asked for, or it has only the one: there is nothing to put away. */
    const rest = field ? [...field.querySelectorAll<HTMLElement>('[data-region]')].filter((other) => !parts.some((part) => part === other || part.contains(other) || other.contains(part))) : [];
    if (!field || rest.length === 0) {
      focus.off();
      return false;
    }
    parts.sort((one, other) => (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    if (parts.length === only.length && parts.every((part, index) => part === only[index] && part.hasAttribute('data-only'))) return true;
    unmark();
    for (const part of parts) {
      part.setAttribute('data-only', '');
      for (let box = part.parentElement; box; box = box.parentElement) {
        if (!marked.includes(box)) {
          box.setAttribute('data-only-path', '');
          marked.push(box);
        }
        if (box === field) break;
      }
    }
    only = parts;
    ground = field;
    watch = setInterval(() => {
      /* The screen was closed, or drew a part afresh, or a card was switched off: what is left of them stays, and with none left there is nothing to hold the rest back for. */
      const left = only.filter(stands);
      if (left.length === only.length) return;
      if (left.length) focus.on(left);
      else focus.off();
    }, WATCH_MS);
    set({ id: parts[0].dataset.id ?? '', ids: parts.map((part) => part.dataset.id ?? ''), name: said(parts.map(nameOf)), where: field.matches('.board') ? 'cards' : 'screen' });
    return true;
  },

  /** Bring one more part back beside those that are shown. */
  add(element: HTMLElement) {
    if (only.length) focus.on([...only, element]);
  },

  /** Bring the rest of the screen back, keeping what was alone in view. */
  off() {
    if (!only.length) return;
    const part = only[0];
    unmark();
    if (part.isConnected) part.scrollIntoView({ block: 'nearest' });
    set(null);
  },

  /** Whether this thing is among what has been put away. */
  hides(element: HTMLElement): boolean {
    if (!ground || only.some((part) => part.contains(element))) return false;
    return ground.contains(element) && !marked.includes(element);
  },
};
