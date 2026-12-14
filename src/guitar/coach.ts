import { STRINGS, chordOf, leanOf, midiOf, noteName, pairOf, type GuitarNow } from '../core/guitar.ts';
import type { CheckView, PlayView, Result, TunerView } from './drills.ts';

/**
 * The coach: what is worth saying aloud while a drill runs and when it
 * ends. It is rules, not the model. A remark has to come within a second
 * of what it is about, cost nothing, and be rare enough to be listened to,
 * so each rule here fires on something repeated or something new (the same
 * chord missed twice, eight strums ahead of the click, a best beaten), and
 * then keeps quiet about it for a while. The model's part is the summing up
 * afterwards, for which the remarks are kept with the session.
 *
 * Nothing here touches the microphone or the speaker: it is given what the
 * drills show and gives back a sentence or nothing.
 */

/** A string as it is spoken of, 0 for the sixth. */
export const stringWords = (string: number) => `the ${string === 0 ? 'low E' : string === STRINGS.length - 1 ? 'high E' : STRINGS[string].name} string`;
const capital = (words: string) => words[0].toUpperCase() + words.slice(1);
const list = (words: string[]) => (words.length <= 1 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** What the coach remembers from one drill to the next, for as long as the page is open. */
export interface CoachMemory {
  /** For a chord and one of its strings ("C:4"), how many checks running it has not rung. */
  faults: Map<string, number>;
  /** The day on which reaching the aim was last spoken of. */
  aimSaidOn: string | null;
}
export const freshMemory = (): CoachMemory => ({ faults: new Map(), aimSaidOn: null });

/* --------------------------------------------------------------------- tuner */

/** Within this many cents is in tune, and further than OFF is worth a word. Between the two the needle says enough. */
const IN_TUNE = 5;
const OFF = 12;
const WELL_OFF = 60;
/** How long a string has to stay as it is before it is spoken of. */
const HELD_IN_S = 0.7;
const HELD_OFF_S = 1.5;
/** The same thing is not said of the same string again sooner than this. */
const SAME_AGAIN_S = 10;
const BETWEEN_S = 2;

export class TunerCoach {
  private string: number | null = null;
  private what: 'in' | 'flat' | 'sharp' | null = null;
  private since = 0;
  private lastAt = -Infinity;
  private readonly said = new Map<number, { what: 'in' | 'flat' | 'sharp'; at: number }>();
  private readonly tuned = new Set<number>();
  private allSaid = false;

  /** What the tuner shows now, at a time in seconds. */
  hear(view: TunerView | null, at: number): string | null {
    if (!view || !view.fresh || view.string === null) return null;
    /* Against the string's own note: one a semitone flat is flat, though it sits right on the note below. */
    const cents = 100 * (midiOf(view.hz) - STRINGS[view.string].note);
    const what = Math.abs(cents) <= IN_TUNE ? 'in' : Math.abs(cents) < OFF ? null : cents < 0 ? 'flat' : 'sharp';
    if (view.string !== this.string || what !== this.what) {
      this.string = view.string;
      this.what = what;
      this.since = at;
      return null;
    }
    if (what === null || at - this.lastAt < BETWEEN_S) return null;
    const before = this.said.get(view.string);
    if (what === 'in') {
      if (at - this.since < HELD_IN_S || before?.what === 'in') return null;
      this.tuned.add(view.string);
      this.said.set(view.string, { what, at });
      this.lastAt = at;
      if (this.tuned.size === STRINGS.length && !this.allSaid) {
        this.allSaid = true;
        return `${capital(stringWords(view.string))} is in tune. That is all six.`;
      }
      return `${capital(stringWords(view.string))} is in tune.`;
    }
    if (at - this.since < HELD_OFF_S || (before?.what === what && at - before.at < SAME_AGAIN_S)) return null;
    this.tuned.delete(view.string);
    this.said.set(view.string, { what, at });
    this.lastAt = at;
    return `${capital(stringWords(view.string))} is ${Math.abs(cents) >= WELL_OFF ? 'well ' : ''}${what}. ${what === 'flat' ? 'Tighten' : 'Loosen'} it.`;
  }
}

/* ---------------------------------------------------------------- play along */

/** At least this many bars between two remarks. */
const BARS_BETWEEN = 3;
/** The same chord is not spoken of again within this many bars. */
const CHORD_AGAIN_BARS = 8;
/** The timing is judged over this many strums, and spoken of when it leans this far, with most of them on that side. */
const STRUMS = 8;
const LEANING_MS = 45;
const MOST = 6;
const BACK_ON_MS = 25;
/** The same lean is not spoken of again within this many strums. */
const LEAN_AGAIN_STRUMS = 24;
const STREAKS = [8, 16] as const;

export class PlayCoach {
  private readonly offsets: number[] = [];
  private readonly bars: PlayView['bars'] = [];
  private strums = 0;
  private lastBar = -Infinity;
  private readonly chordAt = new Map<string, number>();
  private lean: 'rushing' | 'dragging' | null = null;
  private leanAt = 0;
  private streak = 0;
  private streakSaid = 0;

  /** What play along shows now. `measured`: the timing is measured against the click as heard, not estimated. */
  hear(view: PlayView, measured: boolean): string | null {
    if (view.strums !== this.strums && view.last !== null) {
      this.strums = view.strums;
      this.offsets.push(view.last);
    }
    /* Something is said, if at all, when a bar has just been judged. */
    if (view.of <= this.bars.length) return null;
    const latest = view.bars.at(-1)!;
    this.bars.push(latest);
    this.streak = latest.ok ? this.streak + 1 : 0;
    const bar = this.bars.length;
    if (bar - this.lastBar < BARS_BETWEEN) return null;
    const say = (words: string) => {
      this.lastBar = bar;
      return words;
    };

    /* A chord that has gone wrong twice of its last three times. */
    if (!latest.ok && bar - (this.chordAt.get(latest.chord) ?? -Infinity) >= CHORD_AGAIN_BARS) {
      const missed = this.bars
        .filter((one) => one.chord === latest.chord)
        .slice(-3)
        .filter((one) => !one.ok);
      if (missed.length >= 2) {
        this.chordAt.set(latest.chord, bar);
        const name = chordOf(latest.chord)!.name;
        const heard = latest.heard && latest.heard !== latest.chord ? chordOf(latest.heard)?.name : undefined;
        return say(heard ? `${name} came out as ${heard} again. Check your fingers.` : latest.heard === null ? `No strum heard on ${name} again.` : `${name} is not coming through cleanly. Check your fingers.`);
      }
    }

    /* Ahead of the click or behind it, strum after strum. An estimated delay could be the whole of the lean, so nothing is said of one. */
    if (measured && this.offsets.length - this.leanAt >= STRUMS) {
      const late = this.offsets.slice(-STRUMS);
      const mean = late.reduce((sum, value) => sum + value, 0) / late.length;
      const lean = Math.abs(mean) >= LEANING_MS ? leanOf(mean) : 'steady';
      const thatSide = late.filter((value) => (mean < 0 ? value < 0 : value > 0)).length;
      if (lean !== 'steady' && thatSide >= MOST && (lean !== this.lean || this.offsets.length - this.leanAt >= LEAN_AGAIN_STRUMS)) {
        this.lean = lean;
        this.leanAt = this.offsets.length;
        return say(`You are ${lean}: about ${Math.max(10, Math.round(Math.abs(mean) / 10) * 10)} milliseconds ${lean === 'rushing' ? 'ahead of' : 'behind'} the click.`);
      }
      if (this.lean && Math.abs(mean) < BACK_ON_MS) {
        this.lean = null;
        this.leanAt = this.offsets.length;
        return say('That is on the click now.');
      }
    }

    const reached = STREAKS.find((count) => this.streak === count && this.streakSaid < count);
    if (reached) {
      this.streakSaid = reached;
      return say(`${reached === 8 ? 'Eight' : 'Sixteen'} bars clean.`);
    }
    return null;
  }
}

/* ------------------------------------------------------------ the day's aim */

/**
 * Said once on the day the aim is reached, at the moment it is. `before`
 * is how the log stood when the drill began, and `seconds` what the drill
 * has added since.
 */
export function aimReached(before: GuitarNow | null, seconds: number, memory: CoachMemory, today: string): string | null {
  if (!before || memory.aimSaidOn === today) return null;
  const aim = before.aim * 60;
  if (before.today >= aim || before.today + seconds < aim) return null;
  memory.aimSaidOn = today;
  return `That is your ${before.aim} minutes for today.`;
}

/* ------------------------------------------------------- when a drill ends */

/** What a muffled string and a wrong note are usually down to. */
const MUFFLED_TIP = 'Press closer to the fret, and arch the finger beside it.';
const WRONG_TIP = 'Check which fret that finger is on.';

/** The line for a chord check that has just finished. It also keeps count of the strings that keep failing. */
function checkLine(view: CheckView, memory: CoachMemory): string {
  const { chord } = view;
  const played = view.strings.flatMap((verdict, string) => (verdict && verdict !== 'skip' ? [{ string, verdict, key: `${chord.id}:${string}` }] : []));
  const hadFaults = played.some(({ key }) => memory.faults.has(key));
  const faults = played.filter(({ verdict }) => verdict.state !== 'rings');
  for (const { key, verdict } of played) {
    if (verdict.state === 'rings') memory.faults.delete(key);
    else memory.faults.set(key, (memory.faults.get(key) ?? 0) + 1);
  }
  const ring = played.length - faults.length;
  if (faults.length === 0) return `All ${played.length} strings of ${chord.name} ring.${hadFaults ? ' That fixed it.' : ''}`;
  if (faults.length > 1) return `${ring} of ${played.length} ring. Not ringing: ${list(faults.map(({ string }) => stringWords(string)))}.`;
  const [{ string, verdict, key }] = faults;
  const times = memory.faults.get(key)!;
  const again = times >= 2 ? `, ${times} times running` : '';
  if (verdict.state === 'wrong') return `${ring} of ${played.length} ring. ${capital(stringWords(string))} is sounding ${verdict.heard}, not ${noteName(STRINGS[string].note + chord.frets[string])}${again}. ${WRONG_TIP}`;
  return `${ring} of ${played.length} ring. ${capital(stringWords(string))} is muffled${again}. ${MUFFLED_TIP}`;
}

/**
 * What to say when a drill has ended: how it came out, set against what
 * came before. Null when there is nothing worth the breath.
 */
export function endLine(result: Result | null, before: GuitarNow | null, memory: CoachMemory, today: string, check?: CheckView): string | null {
  if (!result) return null;
  let line: string | null = null;
  if (result.kind === 'check' && check) line = checkLine(check, memory);
  if (result.kind === 'changes' && result.changes !== undefined) {
    const was = before?.pairs.find((pair) => pair.pair === pairOf(result.chords));
    const count = `${result.changes} ${result.changes === 1 ? 'change' : 'changes'}`;
    if (!was) line = `${count}. That is your mark to beat for ${list(result.chords.map((id) => chordOf(id)?.name ?? id))}.`;
    else if (result.changes > was.best) line = `${count}: a new best, ${result.changes - was.best} more than before.`;
    else if (result.changes === was.best) line = `${count}: level with your best.`;
    else line = `${count}. Your best is ${was.best}.`;
  }
  if (result.kind === 'play' && result.bars) {
    const lean = result.timing?.measured ? leanOf(result.timing.mean) : null;
    const timing = !lean ? '' : lean === 'steady' ? ', and on the click' : `, ${lean} by about ${Math.max(10, Math.round(Math.abs(result.timing!.mean) / 10) * 10)} milliseconds`;
    line = `${result.bars.clean} of ${result.bars.of} chords right${timing}.`;
  }
  const aim = aimReached(before, result.seconds, memory, today);
  return [line, aim].filter(Boolean).join(' ') || null;
}
