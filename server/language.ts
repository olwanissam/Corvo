import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dayKey } from '../src/core/items.ts';
import {
  COUNTS_FROM_MINUTES,
  FRESH_LEAST,
  FRESH_MOST,
  KNOWN_FROM,
  LANGUAGE_KINDS,
  USUAL_FRESH,
  isLevel,
  languageNow,
  languageWords,
  levelName,
  queueOf,
  recalled,
  sessionWords,
  wordsFor,
  type Correction,
  type Language,
  type LanguageKind,
  type LanguageSession,
  type Word,
} from '../src/core/language.ts';
import { PARTS } from '../src/core/sections.ts';
import { COURSES, courseOf } from '../src/language/index.ts';
import { activity } from './activity.ts';

/**
 * The language coach's record: how each word stands, the practice done, and
 * what was corrected in conversation. The lessons themselves run in the
 * browser from the course's own files (src/language/); only their outcome
 * is sent here. Reviewing and listening make no request to the model.
 *
 * It is one file in data/ and stays on this machine.
 */

const FILE = fileURLToPath(new URL('../data/language.json', import.meta.url));
const MOST_SESSIONS = 1500;
const MOST_CORRECTIONS = 200;
const MOST_OWN = 500;

/** A request the coach cannot carry out, worded for whoever made it. */
export class LanguageError extends Error {}

const fresh = (): Language => ({ course: COURSES[0].id, level: 'beginner', fresh: USUAL_FRESH, cards: {}, own: [], sessions: [], corrections: [] });

let state = fresh();
try {
  const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Language>;
  state = {
    course: COURSES.some((course) => course.id === kept.course) ? kept.course! : COURSES[0].id,
    level: isLevel(kept.level) ? kept.level : 'beginner',
    fresh: typeof kept.fresh === 'number' ? kept.fresh : USUAL_FRESH,
    cards: kept.cards && typeof kept.cards === 'object' ? kept.cards : {},
    own: Array.isArray(kept.own) ? kept.own : [],
    sessions: Array.isArray(kept.sessions) ? kept.sessions : [],
    corrections: Array.isArray(kept.corrections) ? kept.corrections : [],
  };
} catch {
  /* Nothing kept yet. */
}

const listeners = new Set<() => void>();

function save(next: Language) {
  state = next;
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  listeners.forEach((listener) => listener());
}

const course = () => courseOf(state.course);
const whole = (value: unknown, least: number, most: number, what: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < least || value > most) throw new LanguageError(`${what} must be a number from ${least} to ${most}.`);
  return Math.round(value);
};
const words = (value: unknown, most: number) => (typeof value === 'string' && value.trim() ? value.trim().replace(/\s+/g, ' ').slice(0, most) : undefined);
const slug = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/* Taking a change back. */
activity.undoable('language-session', ({ id }) => {
  if (!state.sessions.some((session) => session.id === id)) throw new Error('It has already been removed.');
  save({ ...state, sessions: state.sessions.filter((session) => session.id !== id) });
});
activity.undoable('language-settings', ({ level, fresh: was }) => save({ ...state, level: isLevel(level) ? level : state.level, fresh: typeof was === 'number' ? was : state.fresh }));
activity.undoable('language-words', ({ ids }) => {
  const gone = new Set(ids as string[]);
  save({ ...state, own: state.own.filter((word) => !gone.has(word.id)), cards: Object.fromEntries(Object.entries(state.cards).filter(([id]) => !gone.has(id))) });
});

/** Add words that are not in the course or the learner's own already. Returns the ones added. */
function addWords(raw: unknown): Word[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set(wordsFor({ level: 'intermediate', own: state.own }, course()).map((word) => slug(word.there)));
  const added: Word[] = [];
  for (const entry of raw.slice(0, 20) as Record<string, unknown>[]) {
    const there = words(entry?.word, 80);
    const here = words(entry?.english, 120);
    if (!there || !here || known.has(slug(there))) continue;
    known.add(slug(there));
    added.push({ id: `own-${slug(there)}-${randomBytes(2).toString('hex')}`, level: state.level, theme: 'from conversation', there, here });
  }
  return added;
}

export const language = {
  get: (): Language => state,
  course,

  /** One word recalled, or not. Counted at once, so that closing the screen half way loses nothing. */
  recall(raw: Record<string, unknown>): Language {
    const word = wordsFor(state, course()).find((other) => other.id === raw.word);
    if (!word) throw new LanguageError(`No word of the course has the id ${JSON.stringify(raw.word)}.`);
    if (typeof raw.right !== 'boolean') throw new LanguageError('right must be true or false.');
    save({ ...state, cards: { ...state.cards, [word.id]: recalled(state.cards[word.id], raw.right) } });
    return state;
  },

  /** Keep what a stretch of practice came to. */
  add(raw: Record<string, unknown>): LanguageSession {
    const kind = raw.kind as LanguageKind;
    if (!LANGUAGE_KINDS.includes(kind)) throw new LanguageError(`kind must be one of: ${LANGUAGE_KINDS.join(', ')}.`);
    const session: LanguageSession = { id: randomBytes(4).toString('hex'), at: new Date().toISOString(), day: dayKey(), kind, seconds: whole(raw.seconds, 1, 7200, 'seconds') };
    if (kind !== 'talk' && raw.of !== undefined) {
      session.of = whole(raw.of, 1, 500, 'of');
      session.right = whole(raw.right ?? 0, 0, session.of, 'right');
    }
    if (kind === 'listen') {
      if (!course().passages.some((passage) => passage.id === raw.passage)) throw new LanguageError('That passage is not in the course.');
      session.passage = String(raw.passage);
    }
    save({ ...state, sessions: [...state.sessions, session].slice(-MOST_SESSIONS) });
    activity.note({ where: { screen: 'language', id: 'language-progress' }, area: 'language', text: `${course().name}: ${sessionWords(session, course())}`, undo: { how: 'language-session', id: session.id } });
    return session;
  },

  /** Change the level taught at, or the new words a day. A missing key leaves that one alone. */
  set(raw: Record<string, unknown>): Language {
    const level = raw.level === undefined ? state.level : raw.level;
    if (!isLevel(level)) throw new LanguageError('level must be one of: beginner, elementary, intermediate.');
    const each = raw.fresh === undefined ? state.fresh : whole(raw.fresh, FRESH_LEAST, FRESH_MOST, 'The new words a day');
    if (level === state.level && each === state.fresh) return state;
    const before = { level: state.level, fresh: state.fresh };
    save({ ...state, level, fresh: each });
    const said = [level !== before.level && `now taught at the ${levelName(level).toLowerCase()} level`, each !== before.fresh && `${each} new ${each === 1 ? 'word' : 'words'} a day`].filter(Boolean);
    activity.note({ where: { screen: 'language', id: 'language-today' }, area: 'language', text: `${course().name}: ${said.join(', ')}`, undo: { how: 'language-settings', ...before } });
    return state;
  },

  /**
   * What a conversation in the language came to, as the assistant tells it:
   * how long it was, what was corrected, and the words worth keeping, which
   * join the learner's own and come up for review like any other.
   */
  talked(raw: Record<string, unknown>): { session: LanguageSession | null; corrections: number; added: Word[] } {
    const corrections: Correction[] = (Array.isArray(raw.corrections) ? (raw.corrections as Record<string, unknown>[]) : [])
      .slice(0, 12)
      .flatMap((entry) => {
        const said = words(entry?.said, 200);
        const better = words(entry?.better, 200);
        return said && better ? [{ at: new Date().toISOString(), said, better, ...(words(entry?.why, 200) && { why: words(entry?.why, 200) }) }] : [];
      });
    const added = addWords(raw.words);
    if (corrections.length > 0 || added.length > 0) save({ ...state, corrections: [...state.corrections, ...corrections].slice(-MOST_CORRECTIONS), own: [...state.own, ...added].slice(-MOST_OWN) });
    if (added.length > 0) activity.note({ where: { screen: 'language', id: 'language-words' }, area: 'language', text: `${course().name}: added ${added.length === 1 ? `the word "${added[0].there}"` : `${added.length} words (${added.map((word) => word.there).join(', ')})`} from conversation`, undo: { how: 'language-words', ids: added.map((word) => word.id) } });
    const session = typeof raw.minutes === 'number' && raw.minutes > 0 ? language.add({ kind: 'talk', seconds: Math.min(7200, Math.round(raw.minutes * 60)) }) : null;
    return { session, corrections: corrections.length, added };
  },

  /** How the practice stands in a line, for the assistant to keep in mind. */
  describe(): string {
    return `Language coach (the Language screen runs the word reviews and the listening by itself; get_language has the detail): ${languageWords(languageNow(state, course()), course())}.`;
  },

  /** What each part of the Language screen shows, in words, for a tour or for pointing at one. */
  parts(): Record<(typeof PARTS.language)[number]['id'], string> {
    const now = languageNow(state, course());
    const heard = new Set(state.sessions.filter((session) => session.kind === 'listen').map((session) => session.passage));
    const atLevel = course().passages.filter((passage) => passage.level === state.level);
    const latest = state.corrections.slice(-3).reverse();
    return {
      'language-today': `Today: ${now.due} ${now.due === 1 ? 'word' : 'words'} due for review and ${now.fresh} new, ${Math.floor(now.today / 60)} minutes practised, ${now.week} of the last 7 days practised${now.streak > 1 ? `, ${now.streak} in a row` : ''}. The level is ${levelName(state.level).toLowerCase()}, with ${state.fresh} new words a day; both are set here.`,
      'language-words': `Words: the English of a word is shown and its ${course().name} is typed from memory, then checked. One recalled comes back further off each time (after a day, three days, a week, and on to three months); one missed comes back tomorrow. A new word is shown with its meaning first.`,
      'language-listen': `Listening: short passages at the ${levelName(state.level).toLowerCase()} level, read aloud a sentence at a time by the device's own ${course().name} voice, with the text hidden until asked for and three questions after. ${heard.size ? `Heard so far: ${atLevel.filter((passage) => heard.has(passage.id)).length} of the ${atLevel.length} at this level.` : 'None heard yet.'}`,
      'language-talk': `Talking: a button that starts a conversation with you in ${course().name}. ${latest.length ? `The latest corrections: ${latest.map((entry) => `"${entry.said}" is better "${entry.better}"`).join('; ')}.` : 'Nothing corrected yet.'}`,
      'language-progress': `Progress: ${now.known} words known, ${now.learning} being learned and ${now.unmet} not yet met, the minutes practised on each of the last fourteen days, and the latest sessions.${state.sessions.length ? ` The latest: ${state.sessions.slice(-3).reverse().map((session) => `${session.day}, ${sessionWords(session, course())}`).join('; ')}.` : ''}`,
    };
  },

  /** Everything in the record as text. */
  detail(): string {
    const now = languageNow(state, course());
    const all = wordsFor(state, course());
    const shaky = all.filter((word) => (state.cards[word.id]?.missed ?? 0) >= 2).sort((a, b) => state.cards[b.id].missed - state.cards[a.id].missed).slice(0, 12);
    const queue = queueOf(state, course());
    const days = [...new Set(state.sessions.map((session) => session.day))];
    return [
      `Today is ${dayKey()}. ${languageWords(now, course())}. A day counts as practised from ${COUNTS_FROM_MINUTES} minutes. A word counts as known once it has been recalled ${KNOWN_FROM} times in a row.`,
      days.length ? `Practised on ${days.length} ${days.length === 1 ? 'day' : 'days'} in all, the first ${days[0]}, the latest ${days.at(-1)}.` : 'Nothing practised yet: the Language screen has word review, listening and a button to talk with you.',
      queue.due.length ? `Due today: ${queue.due.slice(0, 20).map((word) => `${word.there} (${word.here})`).join('; ')}.` : '',
      shaky.length ? `Missed most often: ${shaky.map((word) => `${word.there} (${word.here}), missed ${state.cards[word.id].missed} times`).join('; ')}.` : '',
      state.own.length ? `Words added from conversation: ${state.own.slice(-20).map((word) => `${word.there} (${word.here})`).join('; ')}.` : '',
      state.corrections.length ? `Corrected in conversation, latest last:\n${state.corrections.slice(-10).map((entry) => `- ${entry.at.slice(0, 10)}: "${entry.said}" is better "${entry.better}"${entry.why ? ` (${entry.why})` : ''}`).join('\n')}` : '',
      state.sessions.length ? `Latest sessions, newest first: ${state.sessions.slice(-8).reverse().map((session) => `${session.day}, ${sessionWords(session, course())}`).join('; ')}.` : '',
    ]
      .filter(Boolean)
      .join('\n');
  },

  onChange(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
