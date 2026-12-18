import { assistant } from './assistant';

/**
 * What the user has in front of them, for showing a change where it
 * happened. A thing the assistant has just changed and that is in sight is
 * lit up where it stands; `activity.ts` raises a notice for the rest.
 */

/** How long to wait for the page to draw the thing: the change and the news of it arrive together. */
const WAIT_MS = 800;
const EVERY_MS = 50;
/** How long a changed thing stays lit, the same as something pointed out. */
const FRESH_MS = 4500;
const GLANCE_MS = 3000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The thing with this id, if the user can see it: on the screen that is open
 * or, with none open, on what lies behind them, the day's cards and the
 * panels beside the character. An idea counts when its page is the one
 * beside the character.
 */
export function inFront(id: string): HTMLElement | null {
  const escaped = CSS.escape(id);
  const front = [...document.querySelectorAll<HTMLElement>('.history:not([data-leaving])')].at(-1);
  /* A thing may have two places, its row in a list and its own page: the first that can be seen. Folded away inside something closed, it has none. */
  const places = (front ?? document).querySelectorAll<HTMLElement>(`[data-id="${escaped}"], [data-about="${escaped}"]`);
  return [...places].find((element) => element.getClientRects().length > 0) ?? null;
}

/** The same, giving the page a moment to draw it. */
export async function comesInFront(id: string): Promise<HTMLElement | null> {
  for (let waited = 0; waited <= WAIT_MS; waited += EVERY_MS) {
    const element = inFront(id);
    if (element) return element;
    await sleep(EVERY_MS);
  }
  return null;
}

const lit = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
let glance: ReturnType<typeof setTimeout> | undefined;

/** Light a thing up where it stands for a few seconds. With `lead` it is also brought into view and the character looks at it: for the first of several changed at once. */
export function flash(element: HTMLElement, lead: boolean) {
  clearTimeout(lit.get(element));
  /* Lit a second time, the glow starts over. */
  element.removeAttribute('data-fresh');
  void element.offsetWidth;
  element.setAttribute('data-fresh', 'true');
  lit.set(
    element,
    setTimeout(() => {
      element.removeAttribute('data-fresh');
      lit.delete(element);
    }, FRESH_MS),
  );
  if (!lead) return;
  element.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  const box = element.getBoundingClientRect();
  assistant.lookAt({ x: box.left + box.width / 2, y: box.top + Math.min(box.height, 240) / 2 });
  clearTimeout(glance);
  glance = setTimeout(() => assistant.lookAt(null), GLANCE_MS);
}
