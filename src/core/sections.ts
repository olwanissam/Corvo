import type { PastExchange } from './items.ts';
import type { Release } from './releases.ts';

/**
 * The named parts of the screens, and the ids of the things on them that
 * have no id of their own.
 *
 * A screen is made of parts a person would name: the cardio charts, the
 * calendar card, last Tuesday's costs. Each is a landmark on the page, with
 * its name for a screen reader and an id the assistant can point at or take
 * the user through. The page draws them and the server tells the assistant
 * about them, so both read the names and the ids from here.
 *
 * Every id starts with its screen, so that the same word on two screens
 * ("medications") is never two things at once.
 */

export interface Part {
  id: string;
  name: string;
}

/** The parts that are always there, in the order the screen shows them. */
export const PARTS = {
  today: [
    { id: 'today-date', name: 'Today' },
    { id: 'today-calendar', name: 'Calendar' },
    { id: 'today-medication', name: 'Medication' },
    { id: 'today-task', name: 'Tasks' },
    { id: 'today-reminder', name: 'Reminders' },
  ],
  health: [
    { id: 'health-vitality', name: 'Vitality' },
    { id: 'health-profile', name: 'Profile' },
    { id: 'health-medications', name: 'Medications' },
    { id: 'health-training', name: 'Training this week' },
    { id: 'health-cardio', name: 'Cardio' },
    { id: 'health-muscles', name: 'Muscles trained lately' },
    { id: 'health-entries', name: 'Latest entries' },
  ],
  language: [
    { id: 'language-today', name: 'Today' },
    { id: 'language-words', name: 'Words' },
    { id: 'language-listen', name: 'Listening' },
    { id: 'language-talk', name: 'Talking' },
    { id: 'language-progress', name: 'Progress' },
  ],
  guitar: [
    { id: 'guitar-today', name: 'Practice today' },
    { id: 'guitar-tuner', name: 'Tuner' },
    { id: 'guitar-check', name: 'Chord check' },
    { id: 'guitar-changes', name: 'One-minute changes' },
    { id: 'guitar-freestyle', name: 'Freestyle' },
    { id: 'guitar-play', name: 'Play along' },
    { id: 'guitar-progress', name: 'Progress' },
  ],
  usage: [{ id: 'usage-totals', name: 'Totals' }],
  settings: [
    { id: 'settings-look', name: 'Look' },
    { id: 'settings-personality', name: 'Personality' },
    { id: 'settings-voice', name: 'Voice' },
    { id: 'settings-models', name: 'Models' },
    { id: 'settings-spending', name: 'Spending' },
    { id: 'settings-quiet', name: 'Reminders and quiet hours' },
    { id: 'settings-features', name: 'Features' },
    { id: 'settings-background', name: 'Background work' },
    { id: 'settings-data', name: 'Your data' },
  ],
  balances: [
    { id: 'balances-accounts', name: 'Accounts' },
    { id: 'balances-month', name: 'This month' },
  ],
} as const satisfies Record<string, readonly Part[]>;

/** One release note on the What's new screen. */
export const releaseId = (release: Pick<Release, 'date' | 'title'>) =>
  `news-${release.date}-${release.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)}`;

/** One day's costs on the Usage screen. */
export const usageDayId = (day: string) => `usage-${day}`;

/** One conversation on the History screen, named after the moment it began. */
export const talkId = (at: string) => `talk-${at.replace(/\D/g, '').slice(0, 14)}`;

/** A pause this long between two exchanges starts a new conversation. */
export const SESSION_GAP_MS = 30 * 60_000;

/** A habit on the Habits screen, and its ring in the toolbar. */
export const habitPartId = (id: string) => `habit-${id}`;

export interface Talk<E extends Pick<PastExchange, 'at'> = PastExchange> {
  /** When its first exchange arrived. */
  id: string;
  /** Oldest first. */
  exchanges: E[];
}

/** Split exchanges (newest first) into conversations, newest conversation first. */
export function intoTalks<E extends Pick<PastExchange, 'at'>>(exchanges: E[]): Talk<E>[] {
  const talks: Talk<E>[] = [];
  for (const exchange of exchanges) {
    const current = talks.at(-1);
    const earliest = current?.exchanges[0];
    if (current && earliest && Date.parse(earliest.at) - Date.parse(exchange.at) <= SESSION_GAP_MS) current.exchanges.unshift(exchange);
    else talks.push({ id: exchange.at, exchanges: [exchange] });
  }
  /* A conversation is named after its first exchange, which is only known once it is complete. */
  return talks.map((talk) => ({ ...talk, id: talk.exchanges[0].at }));
}
