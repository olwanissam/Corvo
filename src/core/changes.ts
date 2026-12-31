/**
 * What changed between two versions of a text, by paragraph.
 *
 * When the assistant replaces a document with a new version, the page
 * lights the paragraphs that are new or were changed, and marks the places
 * where one was taken out, so that the reader sees at a glance what was
 * done. The assistant always sends the whole new text, so the difference is
 * worked out here from the two versions, and nothing is asked of it.
 *
 * Paragraphs are what a blank line separates. Two are the same when their
 * words are: a line broken elsewhere, or a space more, is no change.
 */

export interface Changes {
  /**
   * The new text cut up for drawing: paragraphs at the even places, and at
   * the odd ones the blank lines between them, exactly as they were written,
   * so that put together again they are the text.
   */
  parts: string[];
  /** The paragraphs, counted from 0, that are new or were changed. */
  changed: Set<number>;
  /**
   * Where something was taken out and nothing put in its place: before the
   * paragraph with this number, or at the very end when it is the number of
   * paragraphs.
   */
  gaps: Set<number>;
}

/** What stands between two paragraphs: a line end, and one blank line or more after it. */
const BETWEEN = /(\n(?:[ \t]*\n)+)/;
/** Beyond this many pairs of paragraphs to compare, the middle of the text is taken as changed whole. */
const MOST_PAIRS = 400_000;

const words = (paragraph: string) => paragraph.replace(/\s+/g, ' ').trim();
const paragraphs = (text: string) => text.split(BETWEEN).filter((_, index) => index % 2 === 0);

/**
 * The paragraphs of `after` that `before` did not have, and the places where
 * `after` lacks what `before` had. Nothing when the two say the same.
 */
export function changedIn(before: string, after: string): Changes | null {
  const parts = after.split(BETWEEN);
  const now = paragraphs(after).map(words);
  const then = paragraphs(before).map(words);
  /* What the two begin and end with alike is set aside, which is most of a text in which one paragraph was touched. */
  let head = 0;
  while (head < now.length && head < then.length && now[head] === then[head]) head++;
  let tail = 0;
  while (tail < now.length - head && tail < then.length - head && now[now.length - 1 - tail] === then[then.length - 1 - tail]) tail++;
  const old = then.slice(head, then.length - tail);
  const fresh = now.slice(head, now.length - tail);
  const changed = new Set<number>();
  const gaps = new Set<number>();
  /* A run between two paragraphs that stayed: what is new in it is lit, and where it only lost something the place is marked. */
  const run = (lost: number, from: number, to: number) => {
    for (let index = from; index < to; index++) if (fresh[index] !== '') changed.add(head + index);
    if (lost > 0 && to === from) gaps.add(head + to);
  };
  if (old.length * fresh.length > MOST_PAIRS) run(old.length, 0, fresh.length);
  else {
    /* The longest run of paragraphs the two share, in order: those stayed, and the rest is the change. */
    const width = fresh.length + 1;
    const longest = new Uint32Array((old.length + 1) * width);
    for (let i = old.length - 1; i >= 0; i--) {
      for (let j = fresh.length - 1; j >= 0; j--) {
        longest[i * width + j] = old[i] === fresh[j] ? longest[(i + 1) * width + j + 1] + 1 : Math.max(longest[(i + 1) * width + j], longest[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    let lost = 0;
    let from = 0;
    while (i < old.length && j < fresh.length) {
      if (old[i] === fresh[j]) {
        run(lost, from, j);
        lost = 0;
        i++;
        j++;
        from = j;
      } else if (longest[(i + 1) * width + j] >= longest[i * width + j + 1]) {
        /* An empty paragraph that went is no loss worth marking. */
        if (old[i] !== '') lost++;
        i++;
      } else j++;
    }
    for (; i < old.length; i++) if (old[i] !== '') lost++;
    run(lost, from, fresh.length);
  }
  return changed.size || gaps.size ? { parts, changed, gaps } : null;
}
