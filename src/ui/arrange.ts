import type { PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import type { CardId, Side } from '../core/board';
import { still } from './motion';

/**
 * Arranging the day's cards by hand: picking one up by its heading and
 * putting it down somewhere else, in either column, and folding one down to
 * its heading. The board decides nothing here and is only told where a card
 * was dropped; everything is read from where the cards stand on the screen,
 * so a card that is switched off or has nothing to show is simply not in
 * the way.
 *
 * While a card is carried it stays in its place in the page and is only
 * drawn elsewhere, so the others do not shuffle about under the pointer. A
 * line shows where it would land. Once it is dropped, every card glides
 * from where it stood to where it stands now.
 */

/** Where a card was put: before another card on a side, or last on that side. */
export interface Drop {
  side: Side;
  before: CardId | null;
}

/** How far the pointer travels before a press on a heading becomes a drag. */
const LIFT_PX = 6;
/** On a narrow screen the row of cards creeps along while a card is held near its end. */
const EDGE_PX = 56;
const CREEP_PX = 12;
const GLIDE_MS = 260;
const FOLD_MS = 220;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
/** Half the space between two cards, for the line drawn before the first and after the last. */
const HALF_GAP = 7;

/** One row to swipe through, as the stylesheet lays the cards out on a narrow screen, instead of two columns. */
const inARow = () => matchMedia('(max-aspect-ratio: 3/2)').matches;
const cardsOf = (board: ParentNode) => [...board.querySelectorAll<HTMLElement>('.card[data-card]:not([data-leaving])')];
const idOf = (card: HTMLElement) => card.dataset.card as CardId;
const sideOf = (card: HTMLElement) => (card.closest<HTMLElement>('.board-col')?.dataset.side === 'right' ? 'right' : 'left') as Side;

interface Place {
  drop: Drop;
  /** The line that shows it, in the window. */
  line: { left: number; top: number; width: number; height: number };
}

/** Where a card held at a point would land, or null where that is the place it already has. */
function placeAt(x: number, y: number, held: HTMLElement): Place | null {
  const board = held.closest<HTMLElement>('.board');
  if (!board) return null;
  const all = cardsOf(board);
  const row = inARow();
  const side: Side = x < window.innerWidth / 2 ? 'left' : 'right';
  const others = all.filter((card) => card !== held && (row || sideOf(card) === side));
  const boxes = new Map(others.map((card) => [card, card.getBoundingClientRect()]));
  const next = others.find((card) => (row ? x < boxes.get(card)!.left + boxes.get(card)!.width / 2 : y < boxes.get(card)!.top + boxes.get(card)!.height / 2)) ?? null;
  const prev = (next ? others[others.indexOf(next) - 1] : others.at(-1)) ?? null;

  /* The card that follows it where it stands. Dropped before that one, nothing has moved. */
  const beside = row ? all : all.filter((card) => sideOf(card) === sideOf(held));
  const follows = beside[beside.indexOf(held) + 1] ?? null;
  if ((row || sideOf(held) === side) && next === follows) return null;

  if (row) {
    /* Between the last card of one column and the first of the other, it stays in its own column if that is one of the two. */
    const drop: Drop = prev && (!next || (sideOf(prev) !== sideOf(next) && sideOf(prev) === sideOf(held))) ? { side: sideOf(prev), before: null } : next ? { side: sideOf(next), before: idOf(next) } : { side: sideOf(held), before: null };
    const box = boxes.get((next ?? prev)!);
    if (!box) return { drop, line: { left: 0, top: 0, width: 0, height: 0 } };
    const at = next && prev ? (boxes.get(prev)!.right + box.left) / 2 : next ? box.left - HALF_GAP : box.right + HALF_GAP;
    return { drop, line: { left: at - 1.5, top: box.top, width: 3, height: Math.max(box.height, 40) } };
  }

  const column = board.querySelector<HTMLElement>(`.board-col[data-side="${side}"]`)?.getBoundingClientRect();
  if (!column) return null;
  const at = next && prev ? (boxes.get(prev)!.bottom + boxes.get(next)!.top) / 2 : next ? boxes.get(next)!.top - HALF_GAP : prev ? boxes.get(prev)!.bottom + HALF_GAP : column.top + HALF_GAP;
  return { drop: { side, before: next ? idOf(next) : null }, line: { left: column.left + 6, top: at - 1.5, width: column.width - 12, height: 3 } };
}

/**
 * Begin watching a press on a card's heading. Nothing happens until the
 * pointer has travelled a little, so a plain press still folds the card.
 * With a finger only the grip picks a card up: anywhere else, a swipe is
 * the row of cards being scrolled.
 */
export function grab(event: ReactPointerEvent<HTMLElement>, onDrop: (drop: Drop) => void) {
  if (event.button !== 0) return;
  const target = event.target as HTMLElement;
  const onGrip = Boolean(target.closest('.grip'));
  if (event.pointerType !== 'mouse' && !onGrip) return;
  if (!onGrip && target.closest('button:not(.fold), input, a')) return;
  const found = event.currentTarget.closest<HTMLElement>('.card[data-card]');
  const board = found?.closest<HTMLElement>('.board');
  if (!found || !board) return;
  const card: HTMLElement = found;

  const pointer = event.pointerId;
  const from = { x: event.clientX, y: event.clientY, scroll: board.scrollLeft };
  let last = { x: from.x, y: from.y };
  let lifted = false;
  let place: Place | null = null;
  let line: HTMLElement | null = null;
  let frame = 0;

  const draw = () => {
    const row = inARow();
    /* In a row the card keeps to the row; the row scrolling under it is made up for. */
    const dx = last.x - from.x + (board.scrollLeft - from.scroll);
    const dy = row ? 0 : last.y - from.y;
    card.style.transform = `translate(${dx}px, ${dy}px)${row ? '' : ' rotate(1.2deg)'}`;
    place = placeAt(last.x, last.y, card);
    if (!line) return;
    line.style.display = place ? 'block' : 'none';
    if (place) Object.assign(line.style, { left: `${place.line.left}px`, top: `${place.line.top}px`, width: `${place.line.width}px`, height: `${place.line.height}px` });
  };

  const creep = () => {
    frame = requestAnimationFrame(creep);
    if (!inARow()) return;
    const box = board.getBoundingClientRect();
    const step = last.x < box.left + EDGE_PX ? -CREEP_PX : last.x > box.right - EDGE_PX ? CREEP_PX : 0;
    if (!step) return;
    const was = board.scrollLeft;
    board.scrollLeft += step;
    if (board.scrollLeft !== was) draw();
  };

  const lift = () => {
    lifted = true;
    document.body.dataset.arranging = '';
    card.dataset.dragging = '';
    line = document.createElement('div');
    line.className = 'drop-line';
    document.body.append(line);
    frame = requestAnimationFrame(creep);
  };

  const onMove = (moved: PointerEvent) => {
    if (moved.pointerId !== pointer) return;
    last = { x: moved.clientX, y: moved.clientY };
    if (!lifted) {
      if (Math.hypot(last.x - from.x, last.y - from.y) < LIFT_PX) return;
      lift();
    }
    moved.preventDefault();
    draw();
  };

  const end = (dropped: boolean) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    cancelAnimationFrame(frame);
    if (!lifted) return;
    line?.remove();
    /* The press that ends a drag is not a press of the heading. */
    const swallow = (click: MouseEvent) => {
      click.stopPropagation();
      click.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);

    const carried = card.style.transform;
    /* Told while the card is still where it was let go, so that it glides from there. */
    if (dropped && place) onDrop(place.drop);
    else if (!still()) card.animate([{ transform: carried }, { transform: 'none' }], { duration: GLIDE_MS, easing: EASE });
    card.style.transform = '';
    delete card.dataset.dragging;
    delete document.body.dataset.arranging;
  };
  const onUp = (up: PointerEvent) => up.pointerId === pointer && end(true);
  const onCancel = (cancel: PointerEvent) => cancel.pointerId === pointer && end(false);
  /* Escape puts it back. */
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== 'Escape' || !lifted) return;
    key.stopPropagation();
    end(false);
  };

  window.addEventListener('pointermove', onMove, { passive: false });
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('keydown', onKey, true);
}

/** Where an arrow key takes a card: one place along its column or row, or across to the other column at about the same height. */
export function nudged(card: HTMLElement, key: string): Drop | null {
  const board = card.closest<HTMLElement>('.board');
  if (!board) return null;
  const all = cardsOf(board);
  const row = inARow();
  const side = sideOf(card);
  const run = row ? all : all.filter((other) => sideOf(other) === side);
  const at = run.indexOf(card);
  if (key === (row ? 'ArrowLeft' : 'ArrowUp')) {
    const over = run[at - 1];
    return over ? { side: sideOf(over), before: idOf(over) } : null;
  }
  if (key === (row ? 'ArrowRight' : 'ArrowDown')) {
    const over = run[at + 1];
    const after = run[at + 2];
    if (!over) return null;
    return after && sideOf(after) === sideOf(over) ? { side: sideOf(after), before: idOf(after) } : { side: sideOf(over), before: null };
  }
  if (!row && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    const to: Side = key === 'ArrowLeft' ? 'left' : 'right';
    if (to === side) return null;
    const top = card.getBoundingClientRect().top;
    const next = all.find((other) => {
      const box = other.getBoundingClientRect();
      return sideOf(other) === to && box.top + box.height / 2 > top;
    });
    return { side: to, before: next ? idOf(next) : null };
  }
  return null;
}

/** Where every card stands now, to glide from after the board has been drawn again. */
export function standing(board: HTMLElement | null): Map<CardId, DOMRect> {
  return new Map(board ? cardsOf(board).map((card) => [idOf(card), card.getBoundingClientRect()]) : []);
}

/** After a move: each card slides from where it stood to where it stands. */
export function glide(board: HTMLElement, from: Map<CardId, DOMRect>) {
  for (const card of cardsOf(board)) {
    /* A card the page had to take out and put back would otherwise fade in again as if it had just arrived. */
    for (const animation of card.getAnimations()) if ((animation as CSSAnimation).animationName === 'card-in') animation.finish();
    const was = from.get(idOf(card));
    if (!was || still()) continue;
    const now = card.getBoundingClientRect();
    const dx = was.left - now.left;
    const dy = was.top - now.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: EASE });
  }
}

const folding = new WeakMap<HTMLElement, Animation>();

/**
 * Fold a card down to its heading or open it again, at whatever height it
 * really has. `toggle` makes the change; the card is measured either side
 * of it. While it folds down, what is in it stays drawn, so it is seen
 * going rather than vanishing first.
 */
export function fold(card: HTMLElement | null, toggle: () => void) {
  if (!card || still()) return toggle();
  const from = card.getBoundingClientRect().height;
  folding.get(card)?.cancel();
  flushSync(toggle);
  delete card.dataset.folding;
  const to = card.getBoundingClientRect().height;
  if (Math.abs(from - to) < 1) return;
  card.dataset.folding = '';
  const animation = card.animate(
    [
      { height: `${from}px`, minHeight: '0px', overflow: 'hidden' },
      { height: `${to}px`, minHeight: '0px', overflow: 'hidden' },
    ],
    { duration: FOLD_MS, easing: EASE },
  );
  folding.set(card, animation);
  const done = () => {
    if (folding.get(card) !== animation) return;
    folding.delete(card);
    delete card.dataset.folding;
  };
  animation.onfinish = done;
  animation.oncancel = done;
}
