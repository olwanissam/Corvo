import { dayKey } from './items.ts';
import { dayAfter } from './vitality.ts';

/**
 * The language coach: what a course is made of, how its words are spaced
 * out for review, how a typed answer is judged, and how the practice stands.
 * It is shared by the browser, which runs the lessons, and the server, which
 * keeps the record and tells the assistant the same figures, so it must
 * stay free of anything specific to either.
 *
 * The method is the plain one that research on learning supports. A word is
 * recalled from memory (the English is shown, the word is typed), not
 * recognised from a list. Each recall that succeeds pushes the next one
 * further away, and one that fails brings the word back the next day.
 * Listening is to short passages the learner can mostly follow, and talking
 * is done with the assistant, who corrects as it goes.
 */

export const LEVELS = [
  { id: 'beginner', name: 'Beginner', hint: 'A1: first words and set phrases.' },
  { id: 'elementary', name: 'Elementary', hint: 'A2: everyday talk, the past, getting around.' },
  { id: 'intermediate', name: 'Intermediate', hint: 'B1: opinions, connectors and longer sentences.' },
] as const;
export type Level = (typeof LEVELS)[number]['id'];
export const isLevel = (value: unknown): value is Level => LEVELS.some((level) => level.id === value);
export const levelName = (level: Level) => LEVELS.find((entry) => entry.id === level)!.name;
/** The levels up to and including this one: what a learner at it is taught from. */
export const levelsUpTo = (level: Level): Level[] => LEVELS.slice(0, LEVELS.findIndex((entry) => entry.id === level) + 1).map((entry) => entry.id);

/** One thing to learn: a word or a short phrase, with what it means. */
export interface Word {
  id: string;
  level: Level;
  /** What it belongs with: "food", "getting around". */
  theme: string;
  /** In the language being learned. */
  there: string;
  /** In English, worded so that only this answer fits. */
  here: string;
  /** Other answers that are as right. */
  also?: string[];
}

/** A short text to listen to, a sentence at a time, with what each means and a few questions on it. */
export interface Passage {
  id: string;
  level: Level;
  title: string;
  lines: string[];
  meaning: string[];
  questions: { ask: string; choices: string[]; right: number }[];
}

export interface Course {
  id: string;
  /** The language's name in English. */
  name: string;
  /** The tag a browser's voice and its speech recognition know it by. */
  voice: string;
  words: Word[];
  passages: Passage[];
}

/** Days until a word comes back, by how many recalls in a row it has stood: the next day, then three days, a week, and on to three months. */
export const BOX_DAYS = [0, 1, 3, 7, 16, 35, 90] as const;
export const LAST_BOX = BOX_DAYS.length - 1;
/** From this box on a word counts as known. */
export const KNOWN_FROM = 4;

/** How one word stands for this learner. */
export interface Card {
  box: number;
  /** The day (YYYY-MM-DD) it is next to be recalled. */
  due: string;
  /** The day it was first met. */
  since: string;
  seen: number;
  missed: number;
}

export const LANGUAGE_KINDS = ['review', 'listen', 'talk'] as const;
export type LanguageKind = (typeof LANGUAGE_KINDS)[number];

/** One stretch of practice. */
export interface LanguageSession {
  id: string;
  at: string;
  day: string;
  kind: LanguageKind;
  seconds: number;
  /** A review: the words recalled and how many of them at the first try. A passage: its questions. */
  right?: number;
  of?: number;
  /** The passage listened to. */
  passage?: string;
}

/** Something the learner said in conversation, and how it is better said. */
export interface Correction {
  at: string;
  said: string;
  better: string;
  why?: string;
}

/** Everything the coach keeps. */
export interface Language {
  course: string;
  level: Level;
  /** New words a day. */
  fresh: number;
  cards: Record<string, Card>;
  /** Words that came up in conversation and were added to the course's own. */
  own: Word[];
  sessions: LanguageSession[];
  corrections: Correction[];
}

export const USUAL_FRESH = 8;
export const FRESH_LEAST = 0;
export const FRESH_MOST = 30;
/** A day with this many minutes of practice counts as a day practised. */
export const COUNTS_FROM_MINUTES = 3;

/** How a word stands after one recall: on to the next box, or back to tomorrow. */
export function recalled(card: Card | undefined, right: boolean, today = dayKey()): Card {
  const box = right ? Math.min((card?.box ?? 0) + 1, LAST_BOX) : 1;
  return { box, due: dayAfter(today, BOX_DAYS[box]), since: card?.since ?? today, seen: (card?.seen ?? 0) + 1, missed: (card?.missed ?? 0) + (right ? 0 : 1) };
}

/** Every word the learner is taught from: the course's up to their level, and their own. */
export const wordsFor = (state: Pick<Language, 'level' | 'own'>, course: Course): Word[] => {
  const levels = levelsUpTo(state.level);
  return [...state.own, ...course.words.filter((word) => levels.includes(word.level))];
};

/**
 * What is to be practised today: the words that have come due, the oldest
 * first, and then new ones, up to the day's number less those already met
 * today. A learner's own words come before the course's.
 */
export function queueOf(state: Language, course: Course, today = dayKey()): { due: Word[]; fresh: Word[] } {
  const words = wordsFor(state, course);
  const due = words.filter((word) => state.cards[word.id] && state.cards[word.id].due <= today).sort((a, b) => state.cards[a.id].due.localeCompare(state.cards[b.id].due));
  const metToday = Object.values(state.cards).filter((card) => card.since === today).length;
  const fresh = words.filter((word) => !state.cards[word.id]).slice(0, Math.max(0, state.fresh - metToday));
  return { due, fresh };
}

const bare = (text: string) =>
  text
    .toLowerCase()
    .replace(/[¿?¡!.,;:…"“”()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const plain = (text: string) => bare(text).normalize('NFD').replace(/\p{M}/gu, '');
/** Without the article a noun is listed with. */
const noArticle = (text: string) => text.replace(/^(el|la|los|las|un|una) /, '');

export type Verdict = 'right' | 'accent' | 'wrong';

/**
 * Judge a typed answer. Capitals and punctuation do not matter, and a noun
 * given without its article is taken. One that is right but for its
 * accents is counted as right and said to be so, with the accents shown.
 */
export function judge(answer: string, word: Pick<Word, 'there' | 'also'>): Verdict {
  const wanted = [word.there, ...(word.also ?? [])];
  const given = bare(answer);
  if (!given) return 'wrong';
  if (wanted.some((one) => bare(one) === given || noArticle(bare(one)) === given)) return 'right';
  if (wanted.some((one) => plain(one) === plain(answer) || noArticle(plain(one)) === plain(answer))) return 'accent';
  return 'wrong';
}

/** How the practice stands today. */
export interface LanguageNow {
  level: Level;
  /** Words due today, and new ones still to meet today. */
  due: number;
  fresh: number;
  /** Of the words taught at this level: not yet met, being learned, known. */
  unmet: number;
  learning: number;
  known: number;
  /** Seconds practised today. */
  today: number;
  /** Days practised of the last seven, and the run of days up to today or yesterday. */
  week: number;
  streak: number;
}

/** The days that count as practised: those with enough minutes, oldest first. */
export function practisedDays(state: Pick<Language, 'sessions'>): string[] {
  const seconds = new Map<string, number>();
  for (const session of state.sessions) seconds.set(session.day, (seconds.get(session.day) ?? 0) + session.seconds);
  return [...seconds].filter(([, total]) => total >= COUNTS_FROM_MINUTES * 60).map(([day]) => day).sort();
}

export function languageNow(state: Language, course: Course, today = dayKey()): LanguageNow {
  const words = wordsFor(state, course);
  const queue = queueOf(state, course, today);
  const days = new Set(practisedDays(state));
  let streak = 0;
  /* A run still stands on a day not yet practised: it is counted up to yesterday. */
  for (let day = days.has(today) ? today : dayAfter(today, -1); days.has(day); day = dayAfter(day, -1)) streak++;
  return {
    level: state.level,
    due: queue.due.length,
    fresh: queue.fresh.length,
    unmet: words.filter((word) => !state.cards[word.id]).length,
    learning: words.filter((word) => state.cards[word.id] && state.cards[word.id].box < KNOWN_FROM).length,
    known: words.filter((word) => state.cards[word.id] && state.cards[word.id].box >= KNOWN_FROM).length,
    today: state.sessions.filter((session) => session.day === today).reduce((sum, session) => sum + session.seconds, 0),
    week: Array.from({ length: 7 }, (_, index) => dayAfter(today, -index)).filter((day) => days.has(day)).length,
    streak,
  };
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** How it stands in a sentence, for the assistant and for a screen reader. */
export function languageWords(now: LanguageNow, course: Course) {
  return (
    `${course.name} at the ${levelName(now.level).toLowerCase()} level: ${count(now.known, 'word', 'words')} known, ${now.learning} being learned, ${now.unmet} not yet met. ` +
    `Today: ${count(now.due, 'word', 'words')} due for review and ${now.fresh} new to meet, ${Math.floor(now.today / 60)} ${Math.floor(now.today / 60) === 1 ? 'minute' : 'minutes'} practised. ` +
    `Practised on ${now.week} of the last 7 days${now.streak > 1 ? `, ${now.streak} days in a row` : ''}`
  );
}

/** One session in a few words. */
export function sessionWords(session: LanguageSession, course: Course) {
  const time = session.seconds >= 60 ? count(Math.round(session.seconds / 60), 'minute', 'minutes') : count(session.seconds, 'second', 'seconds');
  if (session.kind === 'review') return `reviewed ${count(session.of ?? 0, 'word', 'words')}, ${session.right ?? 0} recalled at the first try, in ${time}`;
  if (session.kind === 'listen') return `listened to "${course.passages.find((passage) => passage.id === session.passage)?.title ?? 'a passage'}"${session.of ? `, ${session.right ?? 0} of ${session.of} questions right` : ''}`;
  return `talked with the assistant for ${time}`;
}

/** Small words that mark a sentence as Spanish, and as English: whichever a sentence has more of is the one it is read in. */
const SPANISH_WORDS = /(?<![\p{L}])(el|la|los|las|un|una|de|del|que|y|en|es|por|con|para|sí|muy|pero|como|cómo|qué|está|están|estoy|tengo|tienes|quiero|puedes|hola|gracias|bien|más|también|porque|yo|tú|mi|te|se|lo|al|su|este|esta|hay|soy|eres|vamos|hoy|mañana|dónde|cuándo|bueno|buenos|buenas)(?![\p{L}])/giu;
const ENGLISH_WORDS = /\b(the|a|an|of|and|is|are|to|in|it|you|that|was|for|on|with|this|but|not|have|has|what|your|can|will|do|does|i|my|we|they|at|be|so|if|or|as)\b/gi;

/** Whether a sentence is Spanish: more of its small words than of English ones, its own marks counting too. */
export function isSpanish(text: string) {
  const spanish = (text.match(SPANISH_WORDS) ?? []).length + (/[¿¡ñ]/i.test(text) ? 2 : 0);
  return spanish >= 2 && spanish > (text.match(ENGLISH_WORDS) ?? []).length;
}
