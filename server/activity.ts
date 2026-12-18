import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Activity, ActivityArea, Actor, Where } from '../src/core/items.ts';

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
}

interface Work {
  by: Actor;
  batch: string;
  /** Changes made in here are not recorded: they are an undo, which gets one entry of its own. */
  silent?: boolean;
}

const work = new AsyncLocalStorage<Work>();
const ways = new Map<string, (undo: Undo) => unknown>();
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

if (log.length > KEEP + SLACK) {
  log = log.slice(-KEEP);
  rewrite();
}

/** An entry as the page sees it: without the details of how to undo it. */
const shown = ({ undo, ...entry }: Stored): Activity => ({ ...entry, ...(undo && !entry.undoneAt && { undoable: true }) });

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
    if (log.length > KEEP + SLACK) {
      log = log.slice(-KEEP);
      rewrite();
    }
    listeners.forEach((listener) => listener({ entry: shown(entry) }));
  },

  /** Newest first. `before` is an ISO time, for the entries older than one already shown. */
  list(before?: string, limit = 100): Activity[] {
    const older = before ? log.filter((entry) => entry.at < before) : log;
    return older.slice(-limit).reverse().map(shown);
  },

  /** Register how one kind of change is taken back. The way throws, with a sentence for the user, when it no longer can be. */
  undoable(how: string, way: (undo: Undo) => unknown) {
    ways.set(how, way);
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
      if (!entry.undo || !way) failed.push({ id: entry.id, why: 'That cannot be undone.' });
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
