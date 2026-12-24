import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIN_DAYS, type Activity, type ActivityArea, type Actor, type Binned, type Where } from '../src/core/items.ts';

/**
 * The record of every change made to what the assistant keeps: who made it
 * (the assistant in a reply, the user on the cards, Telegram, the job search,
 * the nightly review), what it was, and how to take it back where that is
 * possible. The page shows it on the Activity screen and raises a toast for
 * the changes that happen out of sight.
 *
 * The places that change things call `activity.note`. Who is acting comes
 * from the work in progress: `activity.during` marks everything done inside
 * it, across awaits, as one actor's and as one batch. Outside any such work
 * the change is the user's own, made on the screen.
 *
 * The log is a file in data/, one JSON object per line, and stays on this
 * machine.
 *
 * It is also the recycle bin. A removal is recorded with the removed thing
 * itself, which is how it is undone, so what was removed in the last week
 * and not put back is exactly what the bin holds, with nothing kept twice.
 * When a removal is a week old the copy is dropped from the log: from then
 * on it cannot be undone from anywhere.
 */

const FILE = fileURLToPath(new URL('../data/activity.jsonl', import.meta.url));
/** The log is trimmed to this many entries when it has grown well past it. */
const KEEP = 3000;
const SLACK = 500;

/** How a change is taken back: the name of a way registered with `undoable`, and what that way needs. */
export interface Undo {
  how: string;
  [detail: string]: unknown;
}

interface Stored extends Omit<Activity, 'undoable'> {
  undo?: Undo;
  /** It was a removal, and the removed thing has been cleared from the recycle bin for good. */
  cleared?: true;
}

interface Work {
  by: Actor;
  batch: string;
  /** Changes made in here are not recorded: they are an undo, which gets one entry of its own. */
  silent?: boolean;
}

const work = new AsyncLocalStorage<Work>();
const ways = new Map<string, (undo: Undo) => unknown>();
/** The ways that put back something removed, and what each removed thing is, for the recycle bin. */
const removals = new Map<string, (undo: Undo) => Pick<Binned, 'kind' | 'text'>>();
const BIN_MS = BIN_DAYS * 86_400_000;
/** A removal too long ago to be put back. */
const expired = (entry: Stored, now = Date.now()) => Boolean(entry.undo && removals.has(entry.undo.how) && now - Date.parse(entry.at) >= BIN_MS);
const listeners = new Set<(news: { entry: Activity } | { undone: string[] }) => void>();
const newId = () => randomBytes(5).toString('hex');

let log: Stored[] = [];
try {
  log = readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Stored);
} catch {
  /* No log yet. */
}

function rewrite() {
  try {
    mkdirSync(dirname(FILE), { recursive: true });
    writeFileSync(`${FILE}.tmp`, log.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
    renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.error('[activity]', error);
  }
}

/** Cut the log down to its newest entries, and whatever older ones the recycle bin still holds. */
function trim() {
  const from = log.length - KEEP;
  const now = Date.now();
  log = log.filter((entry, index) => index >= from || (entry.undo && !entry.undoneAt && now - Date.parse(entry.at) < BIN_MS));
  rewrite();
}

if (log.length > KEEP + SLACK) trim();

/** An entry as the page sees it: without the details of how to undo it. */
const shown = (stored: Stored): Activity => {
  const { undo, cleared: _cleared, ...entry } = stored;
  return { ...entry, ...(undo && !entry.undoneAt && !expired(stored) && { undoable: true }) };
};

/** Let go for good of what has lain in the bin its full time: the copy kept for putting it back is dropped from the log. */
function clearBin() {
  let dropped = 0;
  for (const entry of log) {
    if (entry.undoneAt || !expired(entry)) continue;
    delete entry.undo;
    entry.cleared = true;
    dropped++;
  }
  if (dropped > 0) rewrite();
}
/* Soon after starting, once every kind of removal has been registered, and then every hour. */
setTimeout(clearBin, 30_000).unref();
setInterval(clearBin, 3_600_000).unref();

/** Shorten a text for one line of the log. */
export const clip = (text: string, most = 140) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
};

export const activity = {
  /**
   * Run `task` as one actor's work. Every change noted inside it, however
   * deep and across awaits, is recorded as theirs and as part of one batch.
   */
  during<T>(by: Actor, task: () => T): T {
    return activity.work(by)(task);
  },

  /** The same, for work done in several goes: every task run through what this returns belongs to the one batch. */
  work(by: Actor): <T>(task: () => T) => T {
    const batch = newId();
    return (task) => work.run({ by, batch }, task);
  },

  /** Record a change. `by` is used only when no work is in progress; without it the change is the user's, on the screen. */
  note(change: { area: ActivityArea; text: string; undo?: Undo; by?: Actor; where?: Where }) {
    const current = work.getStore();
    if (current?.silent) return;
    const entry: Stored = {
      id: newId(),
      at: new Date().toISOString(),
      by: current?.by ?? change.by ?? 'screen',
      area: change.area,
      text: change.text,
      ...(current && { batch: current.batch }),
      ...(change.where && { where: change.where }),
      ...(change.undo && { undo: change.undo }),
    };
    log.push(entry);
    try {
      mkdirSync(dirname(FILE), { recursive: true });
      appendFileSync(FILE, `${JSON.stringify(entry)}\n`);
    } catch (error) {
      console.error('[activity]', error);
    }
    if (log.length > KEEP + SLACK) trim();
    listeners.forEach((listener) => listener({ entry: shown(entry) }));
  },

  /** Newest first. `before` is an ISO time, for the entries older than one already shown. */
  list(before?: string, limit = 100): Activity[] {
    const older = before ? log.filter((entry) => entry.at < before) : log;
    return older.slice(-limit).reverse().map(shown);
  },

  /**
   * Register how one kind of change is taken back. The way throws, with a
   * sentence for the user, when it no longer can be. `removed`, for a change
   * that took something away, says what that thing is: it puts changes of
   * this kind in the recycle bin.
   */
  undoable(how: string, way: (undo: Undo) => unknown, removed?: (undo: Undo) => Pick<Binned, 'kind' | 'text'>) {
    ways.set(how, way);
    if (removed) removals.set(how, removed);
  },

  /** The recycle bin: what was removed in the last week and not put back, newest first. Putting one back is undoing its removal. */
  bin(): Binned[] {
    clearBin();
    return log
      .filter((entry) => entry.undo && !entry.undoneAt && removals.has(entry.undo.how))
      .reverse()
      .map((entry) => ({ id: entry.id, at: entry.at, by: entry.by, ...removals.get(entry.undo!.how)!(entry.undo!), until: new Date(Date.parse(entry.at) + BIN_MS).toISOString() }));
  },

  /**
   * A removed thing has come back some other way than by undoing its
   * removal, as with the Undo a card offers just after one. Its removal
   * leaves the recycle bin and is marked as undone. Hands back what was kept
   * with each such removal, for whoever has more to put back.
   */
  returned(how: string, same: (undo: Undo) => boolean): Undo[] {
    const found = log.filter((entry) => entry.undo?.how === how && !entry.undoneAt && !expired(entry) && same(entry.undo));
    if (found.length === 0) return [];
    const at = new Date().toISOString();
    for (const entry of found) entry.undoneAt = at;
    rewrite();
    listeners.forEach((listener) => listener({ undone: found.map((entry) => entry.id) }));
    return found.map((entry) => entry.undo!);
  },

  /**
   * Take back the changes with these ids, newest first, so that a run of
   * changes to one thing unwinds in order. Each one undone is marked, and
   * one new entry records the undoing itself.
   */
  async undo(ids: string[]): Promise<{ undone: string[]; failed: { id: string; why: string }[] }> {
    const wanted = log.filter((entry) => ids.includes(entry.id)).reverse();
    const undone: string[] = [];
    const failed: { id: string; why: string }[] = [];
    for (const entry of wanted) {
      const way = entry.undo && ways.get(entry.undo.how);
      if (entry.cleared || (!entry.undoneAt && expired(entry))) failed.push({ id: entry.id, why: `That was removed more than ${BIN_DAYS} days ago and is gone for good.` });
      else if (!entry.undo || !way) failed.push({ id: entry.id, why: 'That cannot be undone.' });
      else if (entry.undoneAt) failed.push({ id: entry.id, why: 'That was already undone.' });
      else {
        try {
          await work.run({ by: 'screen', batch: newId(), silent: true }, () => way(entry.undo!));
          entry.undoneAt = new Date().toISOString();
          undone.push(entry.id);
        } catch (error) {
          failed.push({ id: entry.id, why: error instanceof Error ? error.message : 'That could not be undone.' });
        }
      }
    }
    if (undone.length > 0) {
      rewrite();
      listeners.forEach((listener) => listener({ undone }));
      /* In the order they were made. */
      const taken = wanted.filter((entry) => undone.includes(entry.id)).reverse();
      activity.note({ area: taken[0].area, by: 'screen', text: taken.length === 1 ? `Undid: ${taken[0].text}` : `Undid ${taken.length} changes: ${taken.map((entry) => entry.text).join('; ')}` });
    }
    return { undone, failed };
  },

  onChange(listener: (news: { entry: Activity } | { undone: string[] }) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
