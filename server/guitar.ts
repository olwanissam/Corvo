import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COUNTS_FROM_MINUTES, USUAL_AIM, chordOf, guitarNow, guitarWords, isChord, practiceDays, sessionWords, timingWords } from '../src/core/guitar.ts';
import { GUITAR_KINDS, dayKey, type Guitar, type GuitarKind, type GuitarSession } from '../src/core/items.ts';
import { PARTS } from '../src/core/sections.ts';
import { activity } from './activity.ts';
import { habits } from './habits.ts';

/**
 * The guitar practice log: what each stretch on the Guitar screen measured,
 * and how many minutes a day to aim for. The listening itself is done in
 * the browser (see src/guitar/); only the outcome of a drill is sent here,
 * a few numbers, never sound.
 *
 * It is one file in data/ and stays on this machine.
 */

const FILE = fileURLToPath(new URL('../data/guitar.json', import.meta.url));
/** The most sessions kept; the oldest go first. */
const MOST_SESSIONS = 4000;

/** A request the log cannot carry out, worded for whoever made it. */
export class GuitarError extends Error {}

let state: Guitar = { aim: USUAL_AIM, sessions: [] };
try {
  const kept = JSON.parse(readFileSync(FILE, 'utf8')) as Partial<Guitar>;
  state = { aim: typeof kept.aim === 'number' ? kept.aim : USUAL_AIM, sessions: Array.isArray(kept.sessions) ? kept.sessions : [] };
} catch {
  /* Nothing kept yet. */
}

const listeners = new Set<() => void>();

function save(next: Guitar) {
  state = next;
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(`${FILE}.tmp`, JSON.stringify(state, null, 2));
  renameSync(`${FILE}.tmp`, FILE);
  listeners.forEach((listener) => listener());
}

const whole = (value: unknown, least: number, most: number, what: string): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < least || value > most) throw new GuitarError(`${what} must be a number from ${least} to ${most}.`);
  return Math.round(value);
};
/** How many chords each kind of session is about. */
const CHORD_COUNT: Record<GuitarKind, [number, number]> = { changes: [2, 2], play: [1, 8], check: [1, 1], freestyle: [0, 8] };

/** Check what the page says a session measured. */
function checked(raw: Record<string, unknown>): Omit<GuitarSession, 'id' | 'at' | 'day'> {
  const kind = raw.kind as GuitarKind;
  if (!GUITAR_KINDS.includes(kind)) throw new GuitarError(`kind must be one of: ${GUITAR_KINDS.join(', ')}.`);
  const chords = Array.isArray(raw.chords) ? [...new Set(raw.chords)] : [];
  const [fewest, most] = CHORD_COUNT[kind];
  if (!chords.every(isChord) || chords.length < fewest || chords.length > most) throw new GuitarError(`A ${kind} session is about ${fewest === most ? fewest : `${fewest} to ${most}`} of the known chords.`);
  const session: Omit<GuitarSession, 'id' | 'at' | 'day'> = { kind, seconds: whole(raw.seconds, 1, 3600, 'seconds'), chords };
  if (kind === 'changes') session.changes = whole(raw.changes, 0, 300, 'changes');
  if (kind === 'check') {
    const strings = (raw.strings ?? {}) as Record<string, unknown>;
    session.strings = { ring: whole(strings.ring, 0, 6, 'strings.ring'), of: whole(strings.of, 1, 6, 'strings.of') };
    if (session.strings.ring > session.strings.of) throw new GuitarError('No more strings can ring than were played.');
  }
  if (kind === 'play') {
    session.bpm = whole(raw.bpm, 30, 240, 'bpm');
    const bars = (raw.bars ?? {}) as Record<string, unknown>;
    session.bars = { clean: whole(bars.clean, 0, 2000, 'bars.clean'), of: whole(bars.of, 1, 2000, 'bars.of') };
    if (session.bars.clean > session.bars.of) throw new GuitarError('No more chords can be right than were called.');
    if (raw.timing) {
      const timing = raw.timing as Record<string, unknown>;
      session.timing = { mean: whole(timing.mean, -1000, 1000, 'timing.mean'), spread: whole(timing.spread, 0, 1000, 'timing.spread'), on: whole(timing.on, 0, 20000, 'timing.on'), of: whole(timing.of, 1, 20000, 'timing.of'), measured: timing.measured === true };
    }
  }
  /* What the coach said of it, for the summing up: a few short sentences at most. */
  const notes = Array.isArray(raw.notes) ? raw.notes.filter((note): note is string => typeof note === 'string' && note.trim() !== '').map((note) => note.trim().slice(0, 200)) : [];
  if (notes.length > 0) session.notes = notes.slice(-6);
  return session;
}

/* Taking a change back. */
activity.undoable('guitar-session', ({ id }) => {
  if (!state.sessions.some((session) => session.id === id)) throw new Error('It has already been removed.');
  save({ ...state, sessions: state.sessions.filter((session) => session.id !== id) });
});
activity.undoable('guitar-removed', ({ session }) => {
  const back = session as GuitarSession;
  if (state.sessions.some((other) => other.id === back.id)) return;
  save({ ...state, sessions: [...state.sessions, back].sort((a, b) => a.at.localeCompare(b.at)) });
}, ({ session }) => ({ kind: 'guitar session', text: sessionWords(session as GuitarSession) }));
activity.undoable('guitar-aim', ({ was }) => save({ ...state, aim: Number(was) || USUAL_AIM }));

const minutes = (seconds: number) => Math.floor(seconds / 60);
const names = (ids: string[]) => ids.map((id) => chordOf(id)?.name ?? id).join(', ');

export const guitar = {
  ready: habits.ready,
  get: (): Guitar => state,

  /** Keep what a stretch of practice measured. */
  add(raw: Record<string, unknown>): GuitarSession {
    const counted = practiceDays(state);
    const session: GuitarSession = { id: randomBytes(4).toString('hex'), at: new Date().toISOString(), day: dayKey(), ...checked(raw) };
    save({ ...state, sessions: [...state.sessions, session].slice(-MOST_SESSIONS) });
    activity.note({ where: { screen: 'guitar', id: 'guitar-progress' }, area: 'guitar', text: `Guitar: ${sessionWords(session)}`, undo: { how: 'guitar-session', id: session.id } });
    /* The day has just come to enough practice to count: the habit that counts it is marked. */
    if (!counted.includes(session.day) && practiceDays(state).includes(session.day)) habits.practised(session.day, counted.length === 0);
    return session;
  },

  remove(id: string): boolean {
    const session = state.sessions.find((other) => other.id === id);
    if (!session) return false;
    save({ ...state, sessions: state.sessions.filter((other) => other.id !== id) });
    activity.note({ where: { screen: 'guitar', id: 'guitar-progress' }, area: 'guitar', text: `Removed from the guitar log: ${sessionWords(session)}`, undo: { how: 'guitar-removed', session } });
    return true;
  },

  setAim(raw: unknown): Guitar {
    const aim = whole(raw, 5, 120, 'The minutes a day to aim for');
    if (aim === state.aim) return state;
    const was = state.aim;
    save({ ...state, aim });
    activity.note({ where: { screen: 'guitar', id: 'guitar-today' }, area: 'guitar', text: `Guitar practice is now aimed at ${aim} minutes a day`, undo: { how: 'guitar-aim', was } });
    return state;
  },

  /** How the practice stands in a line, for the assistant to keep in mind. */
  describe(): string {
    return `Guitar practice (measured on the Guitar screen, which has a tuner, a string-by-string chord check, one-minute chord changes, playing along with a click, and freestyle; get_guitar has the detail): ${guitarWords(guitarNow(state))}.`;
  },

  /** What each part of the Guitar screen shows, in words, for a tour or for pointing at one. */
  parts(): Record<(typeof PARTS.guitar)[number]['id'], string> {
    const now = guitarNow(state);
    const latest = (kind: GuitarKind) => state.sessions.filter((session) => session.kind === kind).at(-1);
    const changes = latest('changes');
    return {
      'guitar-today': `Practice today: ${minutes(now.today)} of the ${now.aim} minutes aimed for, and ${now.week} of the last 7 days with at least ${COUNTS_FROM_MINUTES} minutes, which is what counts as a day practised.`,
      'guitar-tuner': 'The tuner. Press Start and pick one string: it shows the note, how many cents flat or sharp it is, and which of the six strings that is. Nothing here is kept.',
      'guitar-check': `The chord check. Choose a chord, hold it, and pick its strings one at a time: each is marked as ringing, muffled or the wrong note. ${now.checks.length ? `Latest: ${now.checks.map((check) => `${chordOf(check.chord)?.name ?? check.chord} ${check.ring} of ${check.of} strings ringing (${check.day})`).join('; ')}.` : 'No chord has been checked yet.'}`,
      'guitar-changes': `One-minute changes: two chords, a count-in, and a minute in which every change between them is counted. ${now.pairs.length ? `So far: ${now.pairs.map((pair) => `${pair.pair} best ${pair.best}, latest ${pair.latest}, first ${pair.first}, tried ${pair.tries} ${pair.tries === 1 ? 'time' : 'times'}`).join('; ')}.` : 'Not tried yet.'}${changes ? ` The latest was on ${changes.day}.` : ''}`,
      'guitar-play': `Play along: a click at a chosen tempo, the next chord shown a bar ahead and said aloud before the change, one strum on each click. It shows whether each strum was ahead of the click or behind it, and whether each chord was the one called. ${now.played ? `Latest (${now.played.day}): ${sessionWords(now.played)}.${now.played.timing && !now.played.timing.measured ? ' The click could not be heard in the microphone that time (headphones, most likely), so the timing is approximate.' : ''}` : 'Not played yet.'}`,
      'guitar-freestyle': 'Freestyle: play anything. It shows the note or the chord sounding and the pace of the strumming, and says nothing about it. Only the time played is kept.',
      'guitar-progress': state.sessions.length ? `Progress: the minutes practised on each of the last fourteen days, the best one-minute changes for each pair of chords, and the latest sessions. The latest: ${state.sessions.slice(-4).reverse().map((session) => `${session.day}: ${sessionWords(session)}`).join('; ')}.` : 'Progress: nothing has been practised on this screen yet.',
    };
  },

  /** Everything in the log as text. */
  detail(): string {
    if (state.sessions.length === 0) return 'Nothing has been practised on the Guitar screen yet. It has a tuner, a chord check, one-minute changes, play along and freestyle; the user starts each by pressing its button there.';
    const now = guitarNow(state);
    const days = [...new Set(state.sessions.map((session) => session.day))];
    const played = state.sessions.filter((session) => session.kind === 'play' && session.timing);
    const remarked = state.sessions.filter((session) => session.notes?.length).slice(-8);
    return [
      `Today is ${dayKey()}. ${guitarWords(now)}. Practised on ${days.length} ${days.length === 1 ? 'day' : 'days'} in all, the first ${days[0]}, the latest ${days.at(-1)}. A day counts as practised from ${COUNTS_FROM_MINUTES} minutes.`,
      now.pairs.length ? `One-minute changes, by pair:\n${now.pairs.map((pair) => `- ${pair.pair}: first ${pair.first}, best ${pair.best}, latest ${pair.latest}, over ${pair.tries} ${pair.tries === 1 ? 'try' : 'tries'}`).join('\n')}` : 'No one-minute changes yet.',
      played.length ? `With the click, oldest first (negative is ahead of the click):\n${played.slice(-8).map((session) => `- ${session.day} at ${session.bpm} bpm, ${names(session.chords)}: ${session.bars!.clean} of ${session.bars!.of} chords right; ${timingWords(session.timing!)}, ${session.timing!.spread} ms from the click on average${session.timing!.measured ? '' : ' (approximate: the click was not heard in the microphone)'}`).join('\n')}` : 'Nothing played along with the click yet.',
      now.checks.length ? `Chords checked string by string, latest of each: ${now.checks.map((check) => `${chordOf(check.chord)?.name ?? check.chord} ${check.ring} of ${check.of} ringing (${check.day})`).join('; ')}.` : 'No chord checked string by string yet.',
      remarked.length ? `What the coach said aloud during the latest drills, oldest first (its own rule-made remarks: use them to say what kept going wrong and what went well):\n${remarked.map((session) => `- ${session.day}, ${sessionWords(session)}: ${session.notes!.join(' ')}`).join('\n')}` : '',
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
