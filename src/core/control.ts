import type { PageState, ScreenControl } from './items';

/**
 * The assistant's hand on the page. A reply can carry a request to open a
 * screen, highlight something on it, or switch the voice, the listening or
 * the wake word. `brain.ts` passes those here as they arrive, and the
 * control module (src/modules/control.ts) carries them out; this file is
 * only the meeting point, so that neither has to know the other.
 *
 * It also holds the one thing of this that is shown: an offer. When showing
 * something was the assistant's own idea and the user is busy elsewhere,
 * the screen is not switched under them. They get a notice with a Show
 * button instead.
 */

export interface Offer {
  /** What would be shown, in a few words: "the Jobs screen". */
  what: string;
  change: ScreenControl;
}

interface Hands {
  apply(change: ScreenControl): void;
  page(): PageState;
  /** A message has just gone to the assistant. */
  sent(): void;
  /** Its reply is over; `answered` is false when it was cut short or failed. */
  done(answered: boolean): void;
  /** `alone`: what is pointed at is shown by itself, as the assistant's pointing is. */
  show(change: ScreenControl, alone?: boolean): void;
}

let hands: Hands | null = null;
let offer: Offer | null = null;
let expiry: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/** An offer nobody takes goes away by itself, after as long as the longest toast stays. */
const OFFER_MS = 10_000;

function setOffer(next: Offer | null) {
  clearTimeout(expiry);
  offer = next;
  if (next) expiry = setTimeout(() => setOffer(null), OFFER_MS);
  listeners.forEach((listener) => listener());
}

export const controls = {
  /** The module that carries the changes out takes its place. Returns a function that steps away again. */
  connect(next: Hands) {
    hands = next;
    return () => {
      if (hands === next) hands = null;
      setOffer(null);
    };
  },

  apply: (change: ScreenControl) => hands?.apply(change),
  page: () => hands?.page(),
  sent: () => hands?.sent(),
  done: (answered: boolean) => hands?.done(answered),
  /** Take the user somewhere because they pressed for it. */
  show: (change: ScreenControl) => hands?.show(change),

  getOffer: () => offer,
  offer: setOffer,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** The user pressed Show on the offer. */
  accept() {
    const taken = offer;
    setOffer(null);
    /* It is the assistant's pointing, taken up a moment later. */
    if (taken) hands?.show(taken.change, true);
  },

  dismiss: () => setOffer(null),
};
