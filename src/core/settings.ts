import type { Switches, Switchable, Tied } from './abilities';
import type { Theme } from './look';

/**
 * The settings the user picks on the Settings screen and the server keeps
 * (the models are kept apart, see models.ts). The page and the server share
 * these names.
 */

/** Work the assistant does by himself, each of which can be switched off. */
export const BACKGROUND = [
  { id: 'opener', name: 'Speaking first', hint: 'A line from him when you come back to the screen after a while. Off here is off everywhere; each device has its own switch under Voice.' },
  { id: 'keyPoints', name: 'Key points in History', hint: 'Picking the deadlines, contacts and decisions out of a finished conversation.' },
  { id: 'jobSearch', name: 'Morning job search', hint: 'The search he runs each morning once you have asked him for one.' },
  { id: 'review', name: 'Nightly review', hint: 'Reading the day back at night and tending what he remembers.' },
] as const;

export type Background = (typeof BACKGROUND)[number]['id'];

/**
 * How the assistant talks. It changes his manner of speaking and nothing
 * else: what he knows, what he does and what he writes down stay the same.
 */
export const PERSONALITIES = [
  { id: 'classic', name: 'Classic', hint: 'Warm, calm and a little playful. Corvo as he has been.', sample: 'You have the bank call at ten and the gym at six. Want the call out of the way first?' },
  { id: 'genz', name: 'Gen Z', hint: 'Casual, quick and deadpan, with the slang of people in their twenties.', sample: 'Okay so the bank call is at ten, lowkey the boss fight of your day. Gym at six after that. You got this, no cap.' },
  { id: 'millennial', name: 'Millennial', hint: 'Upbeat, wry and a bit self-aware, the way people in their thirties talk.', sample: 'Right, adulting first: the bank call at ten. Then the gym at six, and honestly, after that you have earned a coffee.' },
] as const;

export type Personality = (typeof PERSONALITIES)[number]['id'];
export const isPersonality = (value: unknown): value is Personality => PERSONALITIES.some((entry) => entry.id === value);

/** What happens once the day's spending passes the limit. */
export const OVER_LIMIT = [
  { id: 'warn', name: 'Tell me on Telegram' },
  { id: 'cheaper', name: 'Tell me, and use the cheaper model until tomorrow' },
] as const;

export type OverLimit = (typeof OVER_LIMIT)[number]['id'];

export interface Quiet {
  /** "HH:MM", on the user's clock. From later than to means through the night. */
  from: string;
  to: string;
}

export interface Settings {
  theme: Theme;
  personality: Personality;
  /** Dollars a day spent on the model, or null for no limit. */
  spendLimit: number | null;
  overLimit: OverLimit;
  /** No reminders on Telegram and no speaking first between these two times; null when there are none. */
  quiet: Quiet | null;
  background: Record<Background, boolean>;
  /** Which features are joined. One switched off is no part of the assistant until it is switched on again (see abilities.ts). */
  features: Switches;
}

/** What the Settings screen is given: the settings, and what it needs to show beside them. */
export interface SettingsShown extends Settings {
  /** Spent on the model today, in dollars. */
  today: number;
  /** Whether the day's spending is past the limit. */
  over: boolean;
  /** Whether a morning job search has been set up at all. */
  jobSearchSetUp: boolean;
  /** Whether the key points are switched off for the whole server (KEY_POINTS=off in .env). */
  keyPointsOff: boolean;
  /** The reminders, tasks and habits that belong to each feature: what is put away with it when it is off. */
  tied: Partial<Record<Switchable, Tied[]>>;
}

export const LIMIT_LEAST = 0.05;
export const LIMIT_MOST = 500;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isTime = (value: unknown): value is string => typeof value === 'string' && TIME.test(value);

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Whether a time of day, in minutes since midnight, is inside the quiet hours. The end itself is outside. */
export function isQuiet(quiet: Quiet | null, minute: number): boolean {
  if (!quiet) return false;
  const from = minutes(quiet.from);
  const to = minutes(quiet.to);
  return from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

/**
 * For something due at `time` inside quiet hours that end later the same
 * day: the minute they end, when it may be sent after all. Null when it was
 * not due in quiet hours, or when they run on past midnight from there.
 */
export function heldUntil(quiet: Quiet | null, time: string): number | null {
  if (!quiet || !isQuiet(quiet, minutes(time))) return null;
  const to = minutes(quiet.to);
  return to > minutes(time) ? to : null;
}
