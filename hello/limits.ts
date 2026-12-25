import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

/**
 * What keeps the public door from being flooded or run up: how much one
 * visitor, one address and everybody together may do in a day, and what the
 * model has cost today. Counts are kept by day in the door's own folder, so
 * that a restart does not hand everyone a fresh allowance. An address is
 * kept only as a hash salted with the day, which says nothing after it.
 */

export const LIMITS = {
  /** Characters in one message from a visitor. */
  messageLength: 1200,
  /** Messages a visitor may send in one conversation. */
  messagesPerVisit: 16,
  /** Seconds a visitor waits between two messages. */
  cooldownSeconds: 3,
  /** Requests (a message passed on, or a meeting asked for) from one conversation. */
  requestsPerVisit: 2,
  /** In one day, from one address: conversations begun, messages sent, requests passed on. */
  visitsPerAddress: 4,
  messagesPerAddress: 48,
  requestsPerAddress: 3,
  /** In one day, from everybody together. */
  visitsPerDay: 150,
  requestsPerDay: 40,
  /** Minutes a conversation left alone is kept. */
  idleMinutes: 45,
  /** Characters in a word of feedback about the page, and how many such notes are taken in a day from everybody together. */
  feedbackLength: 300,
  feedbackPerDay: 80,
} as const;

/** List prices in US dollars per million tokens: in, out, read from the cache. Anything not listed is charged as the dearest, to err on the side of stopping early. */
const PRICES: Record<string, [number, number, number]> = {
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-opus-5-5': [4, 20, 0.2],
};
const DEAREST: [number, number, number] = [10, 50, 1];
/** Writing to the cache costs more than plain input. */
const CACHE_WRITE = 2;

export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

/** What one answer cost, in dollars. */
export function costOf(model: string, usage: Usage): number {
  const [input, output, read] = PRICES[model] ?? DEAREST;
  return ((usage.input_tokens ?? 0) * input + (usage.cache_creation_input_tokens ?? 0) * input * CACHE_WRITE + (usage.cache_read_input_tokens ?? 0) * read + (usage.output_tokens ?? 0) * output) / 1_000_000;
}

interface Day {
  day: string;
  /** Dollars spent on the model. */
  spent: number;
  /** How many answers that was. */
  answers: number;
  visits: number;
  requests: number;
  /** Notes of feedback about the page. */
  feedback: number;
  /** By hashed address. */
  by: Record<string, { visits: number; messages: number; requests: number }>;
  /** By the link they came by, in numbers alone: what the owner's tracker is made of. */
  links: Record<string, { visits: number; requests: number }>;
}

const today = () => new Date().toISOString().slice(0, 10);
const fresh = (): Day => ({ day: today(), spent: 0, answers: 0, visits: 0, requests: 0, feedback: 0, by: {}, links: {} });

export type Counted = 'visits' | 'messages' | 'requests';

export function counters(folder: string, dailyDollars: number) {
  const file = `${folder}spend.json`;
  let state = fresh();
  try {
    const kept = JSON.parse(readFileSync(file, 'utf8')) as Day;
    if (kept.day === today() && typeof kept.spent === 'number') state = { ...fresh(), ...kept };
  } catch {
    /* Nothing counted yet today. */
  }
  const now = () => {
    if (state.day !== today()) state = fresh();
    return state;
  };
  const save = () => {
    try {
      mkdirSync(folder, { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(state));
      renameSync(`${file}.tmp`, file);
    } catch (error) {
      console.error('[hello] could not write the day\'s counts:', error instanceof Error ? error.message : error);
    }
  };
  const who = (address: string) => createHash('sha256').update(`${today()}|${address}`).digest('hex').slice(0, 16);
  const of = (address: string) => (now().by[who(address)] ??= { visits: 0, messages: 0, requests: 0 });
  const MOST: Record<Counted, number> = { visits: LIMITS.visitsPerAddress, messages: LIMITS.messagesPerAddress, requests: LIMITS.requestsPerAddress };

  return {
    /** Whether the model may still be asked today: what is left covers one more answer at its usual worst. */
    affordable: () => now().spent + 0.02 <= dailyDollars,
    spent: () => now().spent,
    charge(dollars: number) {
      now().spent += dollars;
      state.answers += 1;
      save();
    },
    /** Whether this address, and everybody together, may still do one more of these today. */
    allows(address: string, what: Counted): boolean {
      if (of(address)[what] >= MOST[what]) return false;
      if (what === 'visits') return now().visits < LIMITS.visitsPerDay;
      if (what === 'requests') return now().requests < LIMITS.requestsPerDay;
      return true;
    },
    count(address: string, what: Counted, link?: string) {
      of(address)[what] += 1;
      if (what === 'visits') state.visits += 1;
      if (what === 'requests') state.requests += 1;
      if (link && what !== 'messages') (state.links[link] ??= { visits: 0, requests: 0 })[what] += 1;
      save();
    },
    /** Whether one more note of feedback is taken today. */
    feedbackAllowed: () => now().feedback < LIMITS.feedbackPerDay,
    countFeedback() {
      now().feedback += 1;
      save();
    },
  };
}
