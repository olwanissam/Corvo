import { assistant } from './assistant';
import { session } from './session';

/**
 * The cards around the character: which are on screen, and which one the
 * character is attending to right now.
 */

export type CardId = 'date' | 'calendar' | 'medication' | 'task' | 'reminder';
export const ALL_CARDS: CardId[] = ['date', 'calendar', 'medication', 'task', 'reminder'];

export interface BoardState {
  open: boolean;
  revealed: CardId[];
  active: CardId | null;
  /** Cards the user has switched off. They stay off, also across reloads, until switched back on. */
  hidden: CardId[];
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

let state: BoardState = { open: false, revealed: [], active: null, hidden: savedHidden() };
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
