import { createElement, useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode, type Ref } from 'react';

/**
 * The little there is of movement in the interface that CSS cannot do by
 * itself. CSS animates what arrives; nothing in it can animate what React
 * has already taken away, or grow a row from no height to a height nobody
 * wrote down. So three small things live here, and no library:
 *
 * - `usePresence` keeps something drawn for a moment after it is closed,
 *   marked as leaving, so a stylesheet rule can show it go.
 * - `useLingering` does the same for the rows of a list, and says which
 *   rows are new.
 * - `Fold` grows a row in and folds it away at its real height.
 *
 * With "reduce motion" set in the system, nothing lingers and nothing
 * moves: things appear and disappear as they did before.
 */

/** How long something takes to leave. The stylesheet's `--leave` is the same. */
export const LEAVE_MS = 170;
/** How long a new row takes to grow in. */
export const ENTER_MS = 220;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** More new rows than this in one go are taken for a list arriving, and are not animated. */
const MOST_ADDED = 3;

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Whether the user has asked their system for less movement. */
export const still = () => reduced?.matches ?? false;

/** Keeps something on screen for a moment after `open` turns false, so it can be seen leaving. */
export function usePresence(open: boolean, ms = LEAVE_MS) {
  const [kept, setKept] = useState(open);
  if (open && !kept) setKept(true);
  useEffect(() => {
    if (open) return;
    if (still()) return setKept(false);
    const timer = setTimeout(() => setKept(false), ms);
    return () => clearTimeout(timer);
  }, [open, ms]);
  return { shown: open || kept, leaving: !open && kept };
}

/** The last value that was not null or undefined, for drawing something while it leaves after its data has gone. */
export function useLast<T>(value: T | null | undefined): T | null {
  const last = useRef<T | null>(null);
  useEffect(() => {
    if (value != null) last.current = value;
  }, [value]);
  return value ?? last.current;
}

export interface Row<T> {
  item: T;
  key: string;
  /** New since the list was first drawn: to be grown in. */
  entering: boolean;
  /** Gone from the list, and drawn a moment longer so it can be seen going. */
  leaving: boolean;
}

/**
 * The rows of a list, with those just removed kept in their places for a
 * moment. Rows there from the start are not marked as entering, so a list
 * does not animate merely because its screen was opened.
 */
export function useLingering<T>(items: readonly T[], keyOf: (item: T) => string, ms = LEAVE_MS): Row<T>[] {
  /* What was drawn last time, and when each row arrived or left. Only changed after a render, so drawing twice gives the same answer. */
  const drawn = useRef<Row<T>[] | null>(null);
  const arrived = useRef(new Map<string, number>());
  const left = useRef(new Map<string, number>());
  const [, redraw] = useState(0);
  const now = performance.now();
  const moving = !still();

  const current = new Set(items.map(keyOf));
  const isKnown = (key: string) => drawn.current?.some((row) => row.key === key && !row.leaving) ?? true;
  /* Several rows turning up at once is the list being loaded, not something being added to it. */
  const loading = items.filter((item) => !isKnown(keyOf(item))).length > MOST_ADDED;
  const rows: Row<T>[] = items.map((item) => {
    const key = keyOf(item);
    const since = arrived.current.get(key);
    return { item, key, leaving: false, entering: moving && ((!isKnown(key) && !loading) || (since !== undefined && now - since < ENTER_MS)) };
  });
  if (moving) {
    (drawn.current ?? []).forEach((old, index, all) => {
      if (current.has(old.key)) return;
      const since = left.current.get(old.key);
      if (since !== undefined && now - since >= ms) return;
      /* Back where it was: after the nearest row before it that is still here. */
      let at = 0;
      for (let before = index - 1; before >= 0; before--) {
        const found = rows.findIndex((row) => row.key === all[before].key);
        if (found >= 0) {
          at = found + 1;
          break;
        }
      }
      rows.splice(at, 0, { ...old, entering: false, leaving: true });
    });
  }

  useLayoutEffect(() => {
    const at = performance.now();
    for (const row of rows) {
      if (row.leaving) {
        if (!left.current.has(row.key)) left.current.set(row.key, at);
      } else {
        left.current.delete(row.key);
        if (row.entering && !arrived.current.has(row.key)) arrived.current.set(row.key, at);
      }
    }
    for (const key of [...arrived.current.keys()]) if (!current.has(key)) arrived.current.delete(key);
    for (const key of [...left.current.keys()]) if (!rows.some((row) => row.key === key)) left.current.delete(key);
    drawn.current = rows;
  });

  /* Draw once more when the last of the leavers is due to go. */
  const leavers = rows.filter((row) => row.leaving).map((row) => row.key).join('|');
  useEffect(() => {
    if (!leavers) return;
    const timer = setTimeout(() => redraw((count) => count + 1), ms + 20);
    return () => clearTimeout(timer);
  }, [leavers, ms]);

  return rows;
}

/** An element as it stands, and as it is when folded to nothing, for animating between the two. */
function folded(element: HTMLElement): [Keyframe, Keyframe] {
  const { height, paddingTop, paddingBottom, marginTop, marginBottom, borderTopWidth, borderBottomWidth } = getComputedStyle(element);
  /* In a column with a gap between its rows, the gap after this one closes with it, or the row below would jump at the end. */
  const column = element.parentElement && getComputedStyle(element.parentElement);
  const gap = column?.display.includes('flex') && column.flexDirection.startsWith('column') ? parseFloat(column.rowGap) || 0 : 0;
  return [
    { height, paddingTop, paddingBottom, marginTop, marginBottom, borderTopWidth, borderBottomWidth, opacity: 1, transform: 'none', overflow: 'hidden' },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: `${-gap}px`, borderTopWidth: '0px', borderBottomWidth: '0px', opacity: 0, transform: 'scale(0.96)', overflow: 'hidden' },
  ];
}

/** Grows an element in from nothing when it arrives, and folds it away to nothing when it leaves, at whatever height it really has. */
export function useFold<E extends HTMLElement>(entering: boolean, leaving: boolean) {
  const ref = useRef<E>(null);
  const grown = useRef(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !entering || grown.current || still()) return;
    grown.current = true;
    const [open, shut] = folded(element);
    element.animate([shut, open], { duration: ENTER_MS, easing: EASE });
  }, [entering]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !leaving || still()) return;
    const going = element.animate(folded(element), { duration: LEAVE_MS, easing: EASE, fill: 'forwards' });
    /* Should it come back, as when a removal is undone, it is itself again. */
    return () => going.cancel();
  }, [leaving]);

  return ref;
}

type FoldProps = HTMLAttributes<HTMLElement> & {
  as?: 'li' | 'div' | 'details' | 'section';
  entering?: boolean;
  leaving?: boolean;
  /** For a details element: whether it is open. */
  open?: boolean;
  /** For a details element: a name shared with others, of which the browser then keeps only one open. */
  name?: string;
  children?: ReactNode;
} & Record<`data-${string}`, unknown>;

/** A row that grows in and folds away. While leaving it can no longer be pressed, and is hidden from screen readers. */
export function Fold({ as = 'li', entering = false, leaving = false, children, ...rest }: FoldProps) {
  const ref = useFold<HTMLElement>(entering, leaving);
  return createElement(as, { ...rest, ref: ref as Ref<HTMLElement>, 'data-leaving': leaving || undefined, 'aria-hidden': leaving || undefined, inert: leaving || undefined }, children);
}
