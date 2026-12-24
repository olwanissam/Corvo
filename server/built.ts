import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RELEASES, type Release } from '../src/core/releases.ts';
import { memory } from './memory.ts';

/**
 * Keeping the assistant's own Ideas board to what is not built yet.
 *
 * The board is his list of abilities worth building; the release notes are
 * the list of what has been built. Nothing tied the two together, so an idea
 * stayed on the board after it shipped. Now, the first time a conversation
 * starts after a new release, he is asked once to compare them and cross off
 * what has been built. He does the comparing, in the conversation he is
 * already having, so no request of its own is made for it.
 */

const FILE = fileURLToPath(new URL('../data/built.json', import.meta.url));
/** The releases shown in full when there is nothing to compare, and the most that are shown when there is. */
const USUAL = 3;
const MOST = 8;

const key = (release: Release) => `${release.date}|${release.title}`;

function compared(): string | undefined {
  try {
    const latest = (JSON.parse(readFileSync(FILE, 'utf8')) as { compared?: unknown }).compared;
    return typeof latest === 'string' ? latest : undefined;
  } catch {
    return undefined;
  }
}

const WORDS =
  'Your own Ideas board has entries, and there are release notes here that you have not yet compared it with. Compare them now, before anything else you do in this reply. For each idea on your board that a release has built in full, cross it off with forget (it goes to the recycle bin, where the user can put it back), and tell the user in one short sentence which idea came off and that it is built. Leave an idea that is built only in part. If nothing comes off, say nothing about this.';

/**
 * What to show at the start of a conversation when the board has not been
 * compared with the newest release: how many releases to show in full, and
 * the request to compare. Null when there is nothing to compare.
 */
export function ideasToCompare(releases: Release[] = RELEASES): { count: number; words: string } | null {
  if (releases.length === 0) return null;
  const before = compared();
  if (before === key(releases[0])) return null;
  /* An empty board has nothing on it that a release could have built; what is added later is newer than these notes. */
  if (!memory.list().some((entry) => entry.kind === 'feature')) {
    ideasCompared(releases);
    return null;
  }
  const at = before === undefined ? -1 : releases.findIndex((release) => key(release) === before);
  return { count: Math.min(MOST, Math.max(USUAL, at < 0 ? USUAL : at)), words: WORDS };
}

/** The request has been made for the newest release; it is not made again until there is a newer one. */
export function ideasCompared(releases: Release[] = RELEASES) {
  if (releases.length === 0) return;
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify({ compared: key(releases[0]) }));
  } catch (error) {
    console.error('[built]', error instanceof Error ? error.message : error);
  }
}
