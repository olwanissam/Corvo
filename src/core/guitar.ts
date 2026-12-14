import { dayKey, type Guitar, type GuitarSession } from './items.ts';

/**
 * What the guitar coach knows that is not sound: the notes of the strings,
 * the shapes of the open chords, and the arithmetic over the practice log.
 * The page and the server both read it, so the assistant is told the same
 * figures the Guitar screen shows.
 */

const NOTES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

/** A note as a number of semitones, the way MIDI counts them: 69 is the A at 440 Hz. */
export const hzOf = (note: number) => 440 * 2 ** ((note - 69) / 12);
export const midiOf = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const noteName = (note: number) => NOTES[((Math.round(note) % 12) + 12) % 12];
/** How far a pitch is from the nearest note, in hundredths of a semitone: negative is flat. */
export const centsOff = (note: number) => Math.round((note - Math.round(note)) * 100);

/** The six open strings in standard tuning, the thickest (sixth) first. */
export const STRINGS = [
  { note: 40, name: 'E', number: 6 },
  { note: 45, name: 'A', number: 5 },
  { note: 50, name: 'D', number: 4 },
  { note: 55, name: 'G', number: 3 },
  { note: 59, name: 'B', number: 2 },
  { note: 64, name: 'E', number: 1 },
] as const;

export interface Chord {
  id: string;
  /** As it is written and as it is said. */
  name: string;
  /** The fret on each string, the sixth first: 0 is open, -1 is not played. */
  frets: readonly number[];
  /** The finger on each string (1 is the index), 0 where there is none. */
  fingers: readonly number[];
}

/** The open chords a beginner meets first. */
export const CHORDS: readonly Chord[] = [
  { id: 'Em', name: 'E minor', frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
  { id: 'Am', name: 'A minor', frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0] },
  { id: 'C', name: 'C', frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0] },
  { id: 'G', name: 'G', frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3] },
  { id: 'D', name: 'D', frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2] },
  { id: 'A', name: 'A', frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0] },
  { id: 'E', name: 'E', frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
  { id: 'Dm', name: 'D minor', frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1] },
];

export const chordOf = (id: string) => CHORDS.find((chord) => chord.id === id);
export const isChord = (id: unknown): id is string => typeof id === 'string' && CHORDS.some((chord) => chord.id === id);
/** The note each played string of a chord sounds, the thickest first. */
export const notesOf = (chord: Chord) => chord.frets.flatMap((fret, string) => (fret < 0 ? [] : [STRINGS[string].note + fret]));

/** Minutes of practice a day to aim for, until the user says otherwise. */
export const USUAL_AIM = 15;
/** A day with this many minutes on the Guitar screen counts as a day of practice. */
export const COUNTS_FROM_MINUTES = 5;
/** Within this many milliseconds of the click is on the beat. */
export const ON_THE_BEAT_MS = 60;
/** A lean smaller than this, early or late, is not worth telling someone about. */
const LEAN_MS = 25;

/** Two chords in one fixed order, so that G to C and C to G are the same pair. */
export const pairOf = (chords: readonly string[]) => [...chords].sort((a, b) => CHORDS.findIndex((chord) => chord.id === a) - CHORDS.findIndex((chord) => chord.id === b)).join(' ↔ ');

/** Whether the strums ran ahead of the click, behind it, or with it. */
export function leanOf(mean: number): 'rushing' | 'dragging' | 'steady' {
  return mean <= -LEAN_MS ? 'rushing' : mean >= LEAN_MS ? 'dragging' : 'steady';
}

export const timingWords = (timing: NonNullable<GuitarSession['timing']>) => {
  const lean = leanOf(timing.mean);
  const by = `${Math.abs(Math.round(timing.mean))} ms`;
  return `${timing.on} of ${timing.of} strums on the beat, ${lean === 'steady' ? 'neither rushing nor dragging' : `${lean} by ${by} on average`}`;
};

export interface PairNow {
  pair: string;
  /** Changes in a minute: the best ever, the latest, and the first, with how many times it was tried. */
  best: number;
  latest: number;
  first: number;
  tries: number;
}

export interface GuitarNow {
  aim: number;
  /** Seconds practised today. */
  today: number;
  /** Days with enough practice to count, among the last seven including today. */
  week: number;
  /** The last day anything was practised. */
  lastDay: string | null;
  pairs: PairNow[];
  /** The latest session played along with the click. */
  played: GuitarSession | null;
  /** Strings ringing in the latest check of each chord. */
  checks: { chord: string; ring: number; of: number; day: string }[];
}

const minutes = (seconds: number) => Math.floor(seconds / 60);

/** Seconds of practice on each day there was any. */
export function secondsByDay(log: Guitar): Map<string, number> {
  const days = new Map<string, number>();
  for (const session of log.sessions) days.set(session.day, (days.get(session.day) ?? 0) + session.seconds);
  return days;
}

/** The days that count as practised. */
export const practiceDays = (log: Guitar) => [...secondsByDay(log)].filter(([, seconds]) => minutes(seconds) >= COUNTS_FROM_MINUTES).map(([day]) => day);

export function guitarNow(log: Guitar, today = dayKey()): GuitarNow {
  const days = secondsByDay(log);
  const weekAgo = new Date(`${today}T12:00`);
  weekAgo.setDate(weekAgo.getDate() - 6);
  const from = dayKey(weekAgo);
  const pairs = new Map<string, PairNow>();
  /* Sessions are kept oldest first. */
  for (const session of log.sessions) {
    if (session.kind !== 'changes' || session.changes === undefined) continue;
    const pair = pairOf(session.chords);
    const now = pairs.get(pair);
    pairs.set(pair, now ? { ...now, best: Math.max(now.best, session.changes), latest: session.changes, tries: now.tries + 1 } : { pair, best: session.changes, latest: session.changes, first: session.changes, tries: 1 });
  }
  const checks = new Map<string, GuitarNow['checks'][number]>();
  for (const session of log.sessions) if (session.kind === 'check' && session.strings) checks.set(session.chords[0], { chord: session.chords[0], ...session.strings, day: session.day });
  return {
    aim: log.aim,
    today: days.get(today) ?? 0,
    week: practiceDays(log).filter((day) => day >= from && day <= today).length,
    lastDay: log.sessions.at(-1)?.day ?? null,
    pairs: [...pairs.values()],
    played: log.sessions.filter((session) => session.kind === 'play').at(-1) ?? null,
    checks: [...checks.values()],
  };
}

/** How the practice stands, in a line. */
export function guitarWords(now: GuitarNow): string {
  if (!now.lastDay) return 'nothing practised on the Guitar screen yet';
  const best = [...now.pairs].sort((a, b) => b.best - a.best)[0];
  return [
    `${minutes(now.today)} of ${now.aim} minutes today`,
    `${now.week} of the last 7 days practised`,
    best && `best chord changes ${best.pair}: ${best.best} a minute`,
    now.played?.timing && `last time with the click (${now.played.bpm} bpm): ${timingWords(now.played.timing)}`,
  ]
    .filter(Boolean)
    .join('; ');
}

/** One session in a line. */
export function sessionWords(session: GuitarSession): string {
  const chords = session.chords.map((id) => chordOf(id)?.name ?? id);
  if (session.kind === 'changes') return `One-minute changes, ${chords.join(' and ')}: ${session.changes}`;
  if (session.kind === 'check') return `String check of ${chords[0]}: ${session.strings?.ring} of ${session.strings?.of} strings ring`;
  if (session.kind === 'freestyle') return `Freestyle, ${Math.max(1, minutes(session.seconds))} min`;
  const marks = [session.bars && `${session.bars.clean} of ${session.bars.of} chords right`, session.timing && timingWords(session.timing)].filter(Boolean).join(', ');
  return `Played along at ${session.bpm} bpm for ${Math.max(1, minutes(session.seconds))} min (${chords.join(', ')})${marks && `: ${marks}`}`;
}
