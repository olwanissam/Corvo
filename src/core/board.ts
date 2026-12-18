import { assistant } from './assistant';
import { session } from './session';

/**
 * The cards around the character: which are on screen, and which one the
 * character is attending to right now.
 */

export type CardId = 'date' | 'calendar' | 'medication' | 'task' | 'reminder';
export const ALL_CARDS: CardId[] = ['date', 'calendar', 'medication', 'task', 'reminder'];

/** The cards stand in two columns, one each side of the character. On a narrow screen they are one row: the left column's, then the right's. */
export type Side = 'left' | 'right';
export type Layout = Record<Side, CardId[]>;
export const SIDES: Side[] = ['left', 'right'];
const HOME: Layout = { left: ['date', 'calendar', 'medication'], right: ['task', 'reminder'] };
/** The date has no heading to fold down to, so it is the one card that cannot be folded. */
export const FOLDABLE: CardId[] = ['calendar', 'medication', 'task', 'reminder'];

export interface BoardState {
  open: boolean;
  revealed: CardId[];
  active: CardId | null;
  /** Cards the user has switched off. They stay off, also across reloads, until switched back on. */
  hidden: CardId[];
  /** Where the user has put each card. Kept across reloads. */
  layout: Layout;
  /** Cards folded down to their heading. Kept across reloads. */
  folded: CardId[];
  /** Cards showing what was done today as well as what is left. Off again with a reload. */
  finished: CardId[];
}

const HIDDEN_KEY = 'companion.hiddenCards';

function savedHidden(): CardId[] {
  try {
    const saved = JSON.parse(localStorage.getItem(HIDDEN_KEY) ?? '[]') as unknown[];
    return ALL_CARDS.filter((card) => saved.includes(card));
  } catch {
    return [];
  }
}

const LAYOUT_KEY = 'companion.cardLayout';
const FOLDED_KEY = 'companion.foldedCards';

/** A saved layout made whole: every card once, and one that is missing back on the side it began on. */
export function wholeLayout(saved: unknown): Layout {
  const given = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<Side, unknown>>;
  const seen = new Set<CardId>();
  const layout: Layout = { left: [], right: [] };
  for (const side of SIDES) {
    for (const card of Array.isArray(given[side]) ? (given[side] as unknown[]) : []) {
      if (!ALL_CARDS.includes(card as CardId) || seen.has(card as CardId)) continue;
      seen.add(card as CardId);
      layout[side].push(card as CardId);
    }
  }
  for (const side of SIDES) for (const card of HOME[side]) if (!seen.has(card)) layout[side].push(card);
  return layout;
}

/** A layout with one card moved to stand before another on a side, or last on it. */
export function moved(layout: Layout, card: CardId, side: Side, before: CardId | null): Layout {
  const next: Layout = { left: layout.left.filter((other) => other !== card), right: layout.right.filter((other) => other !== card) };
  const at = before === null || before === card ? -1 : next[side].indexOf(before);
  next[side].splice(at < 0 ? next[side].length : at, 0, card);
  return next;
}

const sameLayout = (one: Layout, other: Layout) => SIDES.every((side) => one[side].join() === other[side].join());

function saved<T>(key: string, read: (value: unknown) => T): T {
  try {
    return read(JSON.parse(localStorage.getItem(key) ?? 'null'));
  } catch {
    return read(null);
  }
}

let state: BoardState = {
  open: false,
  revealed: [],
  active: null,
  hidden: savedHidden(),
  layout: saved(LAYOUT_KEY, wholeLayout),
  folded: saved(FOLDED_KEY, (value) => FOLDABLE.filter((card) => Array.isArray(value) && value.includes(card))),
  finished: [],
};
const listeners = new Set<() => void>();

function set(patch: Partial<BoardState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
/** The board was opened on purpose while a glance had it up, so the glance ending must not close it. */
let kept = false;

export const board = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Open with every card showing, or empty so they can be revealed one at a time. */
  open(cards: CardId[] = ALL_CARDS) {
    /* The cards and the web results share the same part of the screen. */
    session.closeSearch();
    set({ open: true, revealed: cards });
  },

  /** Keep the board up when the glance that opened it is over. */
  keep() {
    kept = true;
  },

  close() {
    kept = false;
    set({ open: false, revealed: [], active: null });
    assistant.lookAt(null);
  },

  /** Switch one card on or off for good. */
  toggleCard(card: CardId) {
    const hidden = state.hidden.includes(card) ? state.hidden.filter((other) => other !== card) : [...state.hidden, card];
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(hidden));
    set({ hidden, active: state.active === card ? null : state.active });
  },

  /** Put a card before another on one side, or last on that side. Whether anything changed. */
  move(card: CardId, side: Side, before: CardId | null) {
    const layout = moved(state.layout, card, side, before);
    if (sameLayout(layout, state.layout)) return false;
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    set({ layout });
    return true;
  },

  /** Fold a card down to its heading, or open it again. */
  fold(card: CardId, down = !state.folded.includes(card)) {
    if (!FOLDABLE.includes(card) || down === state.folded.includes(card)) return;
    const folded = down ? [...state.folded, card] : state.folded.filter((other) => other !== card);
    localStorage.setItem(FOLDED_KEY, JSON.stringify(folded));
    set({ folded });
  },

  /** Show what was done today on a card along with what is left, or only what is left. */
  showFinished(card: CardId, on = !state.finished.includes(card)) {
    if (on === state.finished.includes(card)) return;
    set({ finished: on ? [...state.finished, card] : state.finished.filter((other) => other !== card) });
  },

  /**
   * Bring a card up and look at it for a moment, unless the user has switched
   * it off. Returns a function that puts the board back the way it was.
   */
  peek(card: CardId) {
    if (state.hidden.includes(card)) return () => {};
    const wasOpen = state.open;
    board.reveal(card);
    void board.focus(card);
    return () => {
      if (state.active === card) void board.focus(null);
      if (!wasOpen && state.open && !kept) board.close();
    };
  },

  /** Bring one card up. On a closed board the rest come with it. */
  reveal(card: CardId) {
    if (!state.open) board.open();
    else if (!state.revealed.includes(card)) set({ revealed: [...state.revealed, card] });
  },

  /** Highlight a card and turn the character's eyes to wherever it sits on screen. */
  async focus(card: CardId | null) {
    set({ active: card });
    if (!card) return assistant.lookAt(null);
    await nextFrame();
    await nextFrame();
    if (state.active !== card) return;
    const element = document.querySelector<HTMLElement>(`[data-card="${card}"]`);
    if (!element) return;
    element.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    const box = element.getBoundingClientRect();
    assistant.lookAt({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
  },
};
