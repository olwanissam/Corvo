import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

/**
 * What keeps the demo from being flooded or run up: how much one visitor,
 * one address and everybody together may do in a day, and what the model
 * has cost today. Counts are kept by day in the demo's own folder, so that
 * a restart does not hand everyone a fresh allowance. An address is kept
 * only as a hash salted with the day, which says nothing after it.
 */

export const LIMITS = {
  /** Characters in one question, and questions in one visit. */
  questionLength: 300,
  questionsPerVisit: 5,
  /** Seconds between two questions from one visitor. */
  cooldownSeconds: 2,
  /** In one day, from one address: questions asked, and times the waiting list is joined. */
  questionsPerAddress: 15,
  joinsPerAddress: 3,
  /** In one day, from everybody together. */
  joinsPerDay: 200,
  /** Characters in an email address and in the line that may go with it. */
  emailLength: 254,
  noteLength: 300,
  /** Minutes a visit left alone is kept. */
  idleMinutes: 30,
} as const;

interface Day {
  day: string;
  /** Dollars spent on the model, and how many answers that was. */
  spent: number;
  answers: number;
  /** Times the waiting list was joined. */
  joins: number;
  /** By hashed address. */
  by: Record<string, { questions: number; joins: number }>;
}

const today = () => new Date().toISOString().slice(0, 10);
const fresh = (): Day => ({ day: today(), spent: 0, answers: 0, joins: 0, by: {} });

export type Counted = 'questions' | 'joins';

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
      console.error('[demo] could not write the day\'s counts:', error instanceof Error ? error.message : error);
    }
  };
  const who = (address: string) => createHash('sha256').update(`${today()}|${address}`).digest('hex').slice(0, 16);
  const of = (address: string) => (now().by[who(address)] ??= { questions: 0, joins: 0 });
  const MOST: Record<Counted, number> = { questions: LIMITS.questionsPerAddress, joins: LIMITS.joinsPerAddress };

  return {
    /** Whether the model may still be asked today: what is left covers one more answer at its usual worst. */
    affordable: () => dailyDollars > 0 && now().spent + 0.005 <= dailyDollars,
    charge(dollars: number) {
      now().spent += dollars;
      state.answers += 1;
      save();
    },
    /** Whether this address, and everybody together, may still do one more of these today. */
    allows(address: string, what: Counted): boolean {
      if (of(address)[what] >= MOST[what]) return false;
      return what !== 'joins' || now().joins < LIMITS.joinsPerDay;
    },
    count(address: string, what: Counted) {
      of(address)[what] += 1;
      if (what === 'joins') state.joins += 1;
      save();
    },
  };
}
