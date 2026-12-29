import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Waitlist, WaitlistEntry } from '../src/core/items.ts';
import { tellOnTelegram } from './telegram.ts';

/**
 * The waiting list of the demo page (demo/). The demo is a server of its
 * own that shares nothing with the app: when somebody leaves an address
 * there it writes a file into its inbox folder, and that is all that passes
 * between the two. This side takes those files in, as a stranger's text
 * that is checked again, keeps the list, tells the owner on Telegram, and
 * shows it on the Visitors screen.
 *
 * The list is the owner's to use for one thing, writing to these people when
 * the assistant opens to others, which is what the page promised them. The
 * assistant itself is never shown it: there is no tool that reads it.
 */

const FILE = fileURLToPath(new URL('../data/waitlist.json', import.meta.url));
const DEMO = process.env.DEMO_DATA?.replace(/\/?$/, '/') || fileURLToPath(new URL('../data/demo/', import.meta.url));
const INBOX = `${DEMO}inbox/`;
const MOST = 5000;
const EMAIL = /^[^\s@<>"',;:\\]{1,64}@[^\s@<>"',;:\\]{1,190}\.[^\s@<>"',;:\\.]{2,24}$/;

let kept: WaitlistEntry[] = [];
try {
  const read = JSON.parse(readFileSync(FILE, 'utf8')) as unknown;
  if (Array.isArray(read)) kept = read as WaitlistEntry[];
} catch {
  /* Nobody has joined yet. */
}

const listeners = new Set<() => void>();
function save() {
  try {
    mkdirSync(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true });
    writeFileSync(`${FILE}.tmp`, JSON.stringify(kept, null, 1));
    renameSync(`${FILE}.tmp`, FILE);
  } catch (error) {
    console.error('[waitlist] could not be written:', error instanceof Error ? error.message : error);
  }
  listeners.forEach((listener) => listener());
}

const tidy = (value: unknown, most: number) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** One file from the demo's inbox, as an entry, or null when it is not one. */
function read(raw: string): WaitlistEntry | null {
  let given: unknown;
  try {
    given = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!given || typeof given !== 'object') return null;
  const { id, at, email, note } = given as Record<string, unknown>;
  const address = tidy(email, 255).toLowerCase();
  if (typeof id !== 'string' || !/^[0-9a-f]{12}$/.test(id) || address.length > 254 || !EMAIL.test(address)) return null;
  const when = typeof at === 'string' && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date().toISOString();
  const words = tidy(note, 300);
  return { id, at: when, email: address, ...(words && { note: words }) };
}

/** Take in whatever the demo has left. Somebody already on the list is not added or announced again. */
function collect() {
  let names: string[] = [];
  try {
    names = readdirSync(INBOX).filter((name) => /^[0-9a-f]{12}\.json$/.test(name));
  } catch {
    return;
  }
  const joined: WaitlistEntry[] = [];
  for (const name of names.slice(0, 50)) {
    try {
      const raw = readFileSync(`${INBOX}${name}`, 'utf8').slice(0, 4000);
      unlinkSync(`${INBOX}${name}`);
      const entry = read(raw);
      if (!entry || kept.length + joined.length >= MOST) continue;
      if (kept.some((other) => other.email === entry.email || other.id === entry.id) || joined.some((other) => other.email === entry.email)) continue;
      joined.push(entry);
    } catch (error) {
      console.error('[waitlist] could not take an address in:', error instanceof Error ? error.message : error);
    }
  }
  if (joined.length === 0) return;
  kept = [...kept, ...joined];
  save();
  /* One message for what arrived together, so that a burst of them is not a burst of messages. */
  const named = joined.slice(0, 5).map((entry) => `${entry.email}${entry.note ? `, who wrote: "${entry.note}"` : ''}`);
  const more = joined.length > named.length ? `\n…and ${joined.length - named.length} more.` : '';
  const total = `That makes ${kept.length} on the list. They are on the Visitors screen.`;
  tellOnTelegram(joined.length === 1 ? `Someone joined Corvo's waiting list on the demo page: ${named[0]}. ${total}` : `${joined.length} people joined Corvo's waiting list on the demo page:\n${named.map((line) => `- ${line}`).join('\n')}${more}\n${total}`).catch((error) =>
    console.error('[waitlist] could not tell on Telegram:', error instanceof Error ? error.message : error),
  );
}

/** What the demo has done today, from its own count of the day. Nothing in it says who anybody was. */
function today(): Waitlist['today'] {
  try {
    const day = JSON.parse(readFileSync(`${DEMO}spend.json`, 'utf8')) as { day?: string; spent?: number; answers?: number; joins?: number };
    if (day.day === new Date().toISOString().slice(0, 10)) return { spent: Number(day.spent) || 0, answers: Number(day.answers) || 0, joins: Number(day.joins) || 0 };
  } catch {
    /* Nothing counted today. */
  }
  return { spent: 0, answers: 0, joins: 0 };
}

export const waitlist = {
  /** What the Visitors screen shows of the demo: who is waiting, newest first, and the day's numbers. */
  view(): Waitlist {
    const cap = Number(process.env.DEMO_DAILY_DOLLARS ?? 1);
    return {
      entries: [...kept].sort((a, b) => b.at.localeCompare(a.at)),
      address: (process.env.DEMO_URL ?? '').trim().replace(/\/+$/, ''),
      today: today(),
      cap: Number.isFinite(cap) ? Math.min(Math.max(cap, 0), 20) : 1,
    };
  },

  /** Take somebody off the list for good, as they are promised they can be. */
  remove(id: string): boolean {
    const before = kept.length;
    kept = kept.filter((entry) => entry.id !== id);
    if (kept.length === before) return false;
    save();
    return true;
  },

  collect,
  onChange(listener: () => void): () => void {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

/** Look in the demo's inbox now and every few seconds. Returns how to stop. */
export function startWaitlist(): () => void {
  collect();
  const collecting = setInterval(collect, 5000);
  collecting.unref();
  return () => clearInterval(collecting);
}
