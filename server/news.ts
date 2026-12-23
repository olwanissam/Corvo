import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSISTANT_NAME } from '../src/config.ts';
import { RELEASES, type ChangeKind, type Release } from '../src/core/releases.ts';
import { tellOnTelegram } from './telegram.ts';

/**
 * Telling the user on Telegram what is new in the app, once it is running.
 *
 * The release notes are part of the code, so the server that has just
 * started is the one that knows what it can now do. A little after it comes
 * up it compares the notes with the last entry it announced, kept in
 * data/announced.json, and sends whatever is newer. Nothing is sent when a
 * change is merely written or committed: only the running app announces, and
 * only what it is itself running. A copy with no Telegram bot, such as one
 * under test, announces nothing and remembers nothing.
 */

const FILE = fileURLToPath(new URL('../data/announced.json', import.meta.url));
/** Long enough for the restarts that follow one another when several files are saved at once to settle on the last. */
const SETTLE_MS = 8000;
const RETRY_MS = 60_000;
const KIND_WORDS: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' };

/** What names an entry: its day and its title. */
export const releaseKey = (release: Release) => `${release.date}|${release.title}`;

/**
 * The entries newer than the last one announced, oldest first. With nothing
 * announced before, or an entry that is no longer in the notes, that is the
 * newest alone: the first run does not recite the app's whole history.
 */
export function unannounced(releases: Release[], latest: string | undefined): Release[] {
  const at = latest === undefined ? -1 : releases.findIndex((release) => releaseKey(release) === latest);
  return (at < 0 ? releases.slice(0, 1) : releases.slice(0, at)).reverse();
}

/** The message for them: one entry under its title, or several one after another. */
export function newsWords(releases: Release[]): string {
  const entry = (release: Release) => `${release.title}\n${release.changes.map((change) => `• ${KIND_WORDS[change.kind]}: ${change.text}`).join('\n')}`;
  const heading = releases.length === 1 ? `${ASSISTANT_NAME} has been updated, and the change is live.` : `${ASSISTANT_NAME} has been updated, and these ${releases.length} changes are live.`;
  return `${heading}\n\n${releases.map(entry).join('\n\n')}`;
}

function announced(): string | undefined {
  try {
    const latest = (JSON.parse(readFileSync(FILE, 'utf8')) as { latest?: unknown }).latest;
    return typeof latest === 'string' ? latest : undefined;
  } catch {
    return undefined;
  }
}

function remember(latest: string | undefined) {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(latest === undefined ? {} : { latest }));
}

/**
 * Send what is new, if anything is. Resolves to how many entries were
 * announced. `tell` is the way to the user; it answers false when there is
 * none, and then nothing is remembered, so the news waits for a bot.
 */
export async function announceReleases(releases: Release[] = RELEASES, tell: (text: string) => Promise<boolean> = tellOnTelegram): Promise<number> {
  if (releases.length === 0) return 0;
  const before = announced();
  const fresh = unannounced(releases, before);
  if (fresh.length === 0) return 0;
  /* Remembered before it is sent, so that another copy starting meanwhile does not send it too; taken back if it does not go. */
  remember(releaseKey(releases[0]));
  try {
    if (await tell(newsWords(fresh))) return fresh.length;
  } catch (error) {
    remember(before);
    throw error;
  }
  remember(before);
  return 0;
}

/** Announce shortly after starting, and once more a minute later if Telegram could not be reached. Returns a function that calls it off. */
export function startNews(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const attempt = (again: boolean) =>
    void announceReleases().then(
      (count) => count > 0 && console.log(`[news] told on Telegram of ${count === 1 ? 'one update' : `${count} updates`}`),
      (error) => {
        console.error('[news] not announced:', error instanceof Error ? error.message : error);
        if (again) (timer = setTimeout(() => attempt(false), RETRY_MS)).unref();
      },
    );
  (timer = setTimeout(() => attempt(true), SETTLE_MS)).unref();
  return () => clearTimeout(timer);
}
