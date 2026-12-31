import type { Screen } from './items';

/**
 * The features that can be switched on and off on the Settings screen. Each
 * is one ability of the assistant (see server/abilities/): switched off, its
 * tools, its part of the instructions, its screen and its card are all
 * taken away together, and the reminders, tasks and habits that belong to
 * it are put away with it. Nothing is deleted; switching it on again brings
 * everything back as it was. The page and the server share these names.
 *
 * What is not listed here is always on: the conversation itself, the tasks,
 * reminders and medications, memory, the recycle bin and working the screen.
 */
export const SWITCHABLE = [
  { id: 'calendar', name: 'Calendar', hint: 'Your Google Calendar on the Today board, and events added or moved for you.', screens: [], card: 'calendar' },
  { id: 'weather', name: 'Weather', hint: 'The forecast on the date card, and when you ask.', screens: [], card: null },
  { id: 'search', name: 'Web search', hint: 'Looking things up on the web while you talk. Each search costs a little.', screens: [], card: null },
  { id: 'finances', name: 'Finances', hint: 'Balances, what you spend and earn, and receipts read from photos.', screens: ['balances'], card: null },
  { id: 'jobs', name: 'Jobs', hint: 'Applications, your résumé and the morning job search.', screens: ['jobs'], card: null },
  { id: 'documents', name: 'Documents', hint: 'Letters and other things written out for you to keep.', screens: ['documents'], card: null },
  { id: 'consider', name: 'To consider', hint: 'Your own ideas, from a passing thought to a project with a plan.', screens: ['consider'], card: null },
  { id: 'health', name: 'Health', hint: 'Training, cardio and weight, and how the week stands. Your medications stay on the Today board either way.', screens: ['health'], card: null },
  { id: 'habits', name: 'Habits', hint: 'Your habits and how strong each one is.', screens: ['habits'], card: null },
  { id: 'guitar', name: 'Guitar', hint: 'The tuner, the chord check and the practice drills.', screens: ['guitar'], card: null },
  { id: 'language', name: 'Language coach', hint: 'Words to review, passages to listen to and conversation practice, in the language you are learning.', screens: ['language'], card: null },
  { id: 'gallery', name: 'Gallery', hint: 'Your photos with their captions, from the screen or from Telegram.', screens: ['gallery'], card: null },
  { id: 'briefing', name: 'Morning briefing', hint: 'One Telegram message each morning with the day ahead.', screens: [], card: null },
] as const satisfies readonly { id: string; name: string; hint: string; screens: readonly Screen[]; card: string | null }[];

export type Switchable = (typeof SWITCHABLE)[number]['id'];
export type Switches = Record<Switchable, boolean>;

export const isSwitchable = (value: unknown): value is Switchable => SWITCHABLE.some((entry) => entry.id === value);
export const featureName = (id: Switchable) => SWITCHABLE.find((entry) => entry.id === id)!.name;
export const allOn = (): Switches => Object.fromEntries(SWITCHABLE.map((entry) => [entry.id, true])) as Switches;

/** The feature a screen belongs to, or null for a screen that is always there. */
export const featureOfScreen = (screen: Screen): Switchable | null => SWITCHABLE.find((entry) => (entry.screens as readonly Screen[]).includes(screen))?.id ?? null;

/**
 * Words that say a reminder, a task or a habit belongs to a feature, for
 * the ones nobody tied to it by hand. Kept narrow on purpose: a thing put
 * away by a wrong guess is a reminder that never comes.
 */
const WORDS: Partial<Record<Switchable, RegExp>> = {
  language: /\bspanish\b|\bespañol\b|\bvocabulary\b|\blanguage (practice|lesson|coach)\b/i,
  guitar: /\bguitar|\bchords?\b|\bstrumm?ing\b|\bfretboard\b|\bcapo\b|جيتار|غيتار|قيثار/i,
  health: /\bgym\b|\bwork-?outs?\b|\bcardio\b|\bweigh-?in\b/i,
  jobs: /\bjob (application|search|interview|hunt)s?\b|\binterview\b|\brésumé\b|\bcover letter\b/i,
};

/** The feature some words belong to by what they say, or null. */
export const featureInWords = (words: string): Switchable | null => (Object.keys(WORDS) as Switchable[]).find((id) => WORDS[id]!.test(words)) ?? null;

/** What the Settings screen shows as belonging to a feature: put away with it when it is off. */
export interface Tied {
  id: string;
  kind: 'reminder' | 'task' | 'habit';
  text: string;
}
