import { CHORDS, STRINGS, centsOff, chordOf, hzOf, midiOf, noteName, type Chord } from '../core/guitar.ts';
import type { GuitarSession } from '../core/items.ts';
import type { Frame, Listener, Wants } from './analyser.ts';
import { tempoOf, timingOf } from './beat.ts';
import { blend, guessChord, oneNote, type Chroma } from './spectrum.ts';

/**
 * What each part of the Guitar screen makes of the sound: the tuner, the
 * string-by-string check of a chord, the minute of chord changes, playing
 * along with the click, and freestyle. Each is told about frames and strums
 * by the analyser and can be asked how things stand. None of them touches
 * the browser, so each is run on made-up sound in the checks.
 */

/** What a session measured, before the server gives it an id and a day. */
export type Result = Omit<GuitarSession, 'id' | 'at' | 'day'>;

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];
/** A note is trusted when the sound matches itself this well one period on. */
const CLEAR = 0.9;
/** A chord's notes are looked at from this long after the strum, once the pick's own noise has gone. */
const AFTER_STRUM_S = 0.2;
/** Two chords this close in likeness cannot be told apart. */
const TOO_CLOSE = 0.03;

/* ------------------------------------------------------------------ the tuner */

export interface TunerView {
  note: string;
  /** Hundredths of a semitone from that note: negative is flat. */
  cents: number;
  hz: number;
  /** Which string that is nearest to, 0 for the sixth. Null when it is nowhere near one. */
  string: number | null;
  /** The note is sounding now, and not just the last one heard. */
  fresh: boolean;
}

export class Tuner implements Listener {
  wants: Wants = { pitch: true, chroma: false };
  private recent: number[] = [];
  private heardAt = -1;
  private now = 0;

  frame(frame: Frame) {
    this.now = frame.time;
    if (!frame.pitch || frame.pitch.clarity < CLEAR) return;
    /* After a silence it is a new note, and the old readings would only drag it. */
    if (frame.time - this.heardAt > 0.3) this.recent = [];
    this.recent.push(midiOf(frame.pitch.hz));
    if (this.recent.length > 5) this.recent.shift();
    this.heardAt = frame.time;
  }

  onset() {}

  view(): TunerView | null {
    if (this.recent.length < 2) return null;
    const note = middle(this.recent);
    const nearest = STRINGS.reduce((best, string, index) => (Math.abs(string.note - note) < Math.abs(STRINGS[best].note - note) ? index : best), 0);
    return { note: noteName(note), cents: centsOff(note), hz: 440 * 2 ** ((note - 69) / 12), string: Math.abs(STRINGS[nearest].note - note) <= 4 ? nearest : null, fresh: this.now - this.heardAt < 0.25 };
  }
}

/* ------------------------------------------------- a chord, string by string */

export type StringVerdict = { state: 'rings'; cents: number } | { state: 'muffled' } | { state: 'wrong'; heard: string };

/** A pluck is judged by what is sounding this long after it, set against what was sounding just before. */
const PLUCK_HEARD_S = 0.32;
/** The notes a pluck could be, from below the sixth string to high on the first. */
const LOWEST_NOTE = 38;
const HIGHEST_NOTE = 84;
/** A note is looked for at this many of its overtones. */
const OVERTONES = 4;
/** New sound fainter than this, against the loudest thing already sounding, is a string that was stopped dead. */
const FAINT = 0.12;
const SILENT = 0.0012;
/** The note wanted is the note heard when it explains at least this share of what the likeliest note does. */
const NEAR_ENOUGH = 0.8;
/** Once a string has rung, plucks are not listened for this long: one pluck heard twice must not pass for the next string. */
const REST_S = 0.5;
/** A string that did not ring is asked for again, after this long to put the hand right, */
const FIX_S = 0.9;
/** and is left as it was heard once it has been picked this many times. */
export const CHECK_TRIES = 3;

export interface CheckView {
  chord: Chord;
  /** The string to pick next, 0 for the sixth. Null once every string has been heard. */
  next: number | null;
  /** For each of the six strings: what was heard, null if not yet, and 'skip' for one the chord leaves out. */
  strings: (StringVerdict | null | 'skip')[];
  /** A pluck is being listened to. */
  hearing: boolean;
  /** A pluck now would be listened to: it is not just after the last one. */
  ready: boolean;
  /** The string to pick was picked and did not ring: how it was heard, and how many more picks it gets before the check moves on. */
  trying: { verdict: StringVerdict; left: number } | null;
}

/**
 * The chord is held and its strings picked one at a time, the earlier ones
 * still ringing. So a pluck is not judged by the pitch of the whole sound,
 * which is by then a chord, but by what the pluck added to it: the spectrum
 * a third of a second after, less the spectrum just before. What is left is
 * the new string alone, and its note is the one whose overtones account for
 * the most of it.
 *
 * A string that rings is done with, and the next is asked for. One that is
 * muffled or the wrong note stays the one to pick: there is a moment to put
 * the finger right, and it is heard again, three times at most.
 */
export class StringCheck implements Listener {
  wants: Wants = { pitch: false, chroma: false, spectrum: true };
  readonly chord: Chord;
  private readonly heard: (StringVerdict | null)[] = [null, null, null, null, null, null];
  private next: number | null;
  private began: number | null = null;
  /** The sound just before the pluck being listened to, and the latest sound while waiting for one. */
  private before: Float64Array | null = null;
  private latest: Float64Array | null = null;
  private firstAt: number | null = null;
  private lastAt = 0;
  private now = 0;
  /** No pluck is listened for before this. */
  private restUntil = 0;
  /** How often the string to pick has been picked, and how it was last heard when that was not ringing. */
  private tries = 0;
  private trying: StringVerdict | null = null;

  constructor(chord: Chord) {
    this.chord = chord;
    this.next = chord.frets.findIndex((fret) => fret >= 0);
  }

  onset(time: number) {
    if (this.next === null || this.began !== null || time < this.restUntil) return;
    this.began = time;
    this.before = this.latest;
    this.firstAt ??= time;
  }

  frame(frame: Frame) {
    this.now = frame.time;
    if (!frame.spectrum) return;
    if (this.began === null || this.next === null) {
      this.latest = frame.spectrum;
      return;
    }
    if (frame.time < this.began + PLUCK_HEARD_S) return;
    const verdict = this.judge(STRINGS[this.next].note + this.chord.frets[this.next], frame.spectrum, frame.perBin);
    this.began = null;
    this.latest = frame.spectrum;
    this.lastAt = frame.time;
    this.tries++;
    if (verdict.state !== 'rings' && this.tries < CHECK_TRIES) {
      /* Not yet: the same string again, once there has been time to see why. */
      this.trying = verdict;
      this.restUntil = frame.time + FIX_S;
      return;
    }
    this.heard[this.next] = verdict;
    this.tries = 0;
    this.trying = null;
    this.restUntil = frame.time + REST_S;
    const left = this.chord.frets.findIndex((fret, string) => fret >= 0 && !this.heard[string]);
    this.next = left < 0 ? null : left;
  }

  private judge(wanted: number, after: Float64Array, perBin: number): StringVerdict {
    const before = this.before;
    const added = after.map((size, bin) => Math.max(0, size - (before?.[bin] ?? 0)));
    const top = Math.min(added.length - 2, Math.ceil(2600 / perBin));
    let [newest, loudestBefore] = [0, 0];
    for (let bin = Math.floor(70 / perBin); bin <= top; bin++) {
      newest = Math.max(newest, added[bin]);
      loudestBefore = Math.max(loudestBefore, before?.[bin] ?? 0);
    }
    if (newest < Math.max(SILENT, FAINT * loudestBefore)) return { state: 'muffled' };

    /* The tallest of the new sound within a third of a semitone of a frequency, and where exactly it is. */
    const peak = (hz: number) => {
      const [from, to] = [Math.max(1, Math.floor((hz * 0.981) / perBin)), Math.min(top, Math.ceil((hz * 1.019) / perBin))];
      let at = from;
      for (let bin = from; bin <= to; bin++) if (added[bin] > added[at]) at = bin;
      return { size: added[at], at };
    };
    const explains = (note: number) => {
      let sum = 0;
      for (let overtone = 1; overtone <= OVERTONES; overtone++) if (hzOf(note) * overtone <= 2600) sum += peak(hzOf(note) * overtone).size;
      return sum;
    };
    let likeliest = LOWEST_NOTE;
    for (let note = LOWEST_NOTE; note <= HIGHEST_NOTE; note++) if (explains(note) > explains(likeliest)) likeliest = note;
    if (explains(wanted) < NEAR_ENOUGH * explains(likeliest)) return { state: 'wrong', heard: noteName(likeliest) };

    /* How far off the note is, read from its highest clear overtone, where a cent is widest. */
    let off = 0;
    for (let overtone = OVERTONES; overtone >= 1; overtone--) {
      const { size, at } = peak(hzOf(wanted) * overtone);
      if (size < 0.25 * newest || at < 2) continue;
      const [low, mid, high] = [after[at - 1], after[at], after[at + 1]];
      const bend = low - 2 * mid + high;
      off = 1200 * Math.log2(((at + (bend === 0 ? 0 : (0.5 * (low - high)) / bend)) * perBin) / (hzOf(wanted) * overtone));
      break;
    }
    return { state: 'rings', cents: Math.round(off) };
  }

  /** Carry on with a microphone opened anew, whose clock has started over. What was heard of each string is kept. */
  resume() {
    this.began = null;
    this.before = null;
    this.latest = null;
    this.firstAt = null;
    this.lastAt = 0;
    this.now = 0;
    this.restUntil = 0;
  }

  /** Hear one string again. */
  again(string: number) {
    if (this.chord.frets[string] < 0) return;
    this.heard[string] = null;
    this.next = string;
    this.began = null;
    this.tries = 0;
    this.trying = null;
    this.restUntil = 0;
  }

  get done() {
    return this.next === null;
  }

  view(): CheckView {
    return {
      chord: this.chord,
      next: this.next,
      strings: this.chord.frets.map((fret, string) => (fret < 0 ? 'skip' : this.heard[string])),
      hearing: this.began !== null,
      ready: this.next !== null && this.began === null && this.now >= this.restUntil,
      trying: this.next !== null && this.trying ? { verdict: this.trying, left: CHECK_TRIES - this.tries } : null,
    };
  }

  result(): Result {
    const played = this.heard.filter((verdict, string) => this.chord.frets[string] >= 0 && verdict);
    return { kind: 'check', seconds: Math.round(Math.min(180, Math.max(10, this.lastAt - (this.firstAt ?? this.lastAt)))), chords: [this.chord.id], strings: { ring: played.filter((verdict) => verdict!.state === 'rings').length, of: played.length } };
  }
}

/* ------------------------------------------------------- a minute of changes */

export interface ChangesView {
  chords: [Chord, Chord];
  phase: 'ready' | 'going' | 'done';
  /** Seconds until it starts, or until it ends. */
  left: number;
  changes: number;
  /** The chord last heard. */
  heard: string | null;
}

export class Changes implements Listener {
  wants: Wants = { pitch: false, chroma: true };
  private readonly chords: [Chord, Chord];
  private readonly from: number;
  private readonly seconds: number;
  private now = 0;
  private strum: { at: number; frames: Chroma[] } | null = null;
  private heard: string | null = null;
  private changes = 0;

  /** `from` is the moment the minute starts, after the count-in. */
  constructor(first: string, second: string, from: number, seconds = 60) {
    this.chords = [chordOf(first)!, chordOf(second)!];
    this.from = from;
    this.seconds = seconds;
  }

  get done() {
    return this.now >= this.from + this.seconds;
  }

  onset(time: number) {
    if (time < this.from || time >= this.from + this.seconds) return;
    this.settle();
    this.strum = { at: time, frames: [] };
  }

  frame(frame: Frame) {
    const was = this.done;
    this.now = frame.time;
    if (this.strum && frame.chroma && frame.time >= this.strum.at + AFTER_STRUM_S && !was) {
      this.strum.frames.push(frame.chroma);
      if (this.strum.frames.length >= 2) this.settle();
    }
    if (this.done && !was) this.settle();
  }

  /** Decide which of the two chords the last strum was. One too unclear to call changes nothing. */
  private settle() {
    const sound = this.strum && blend(this.strum.frames);
    this.strum = null;
    if (!sound) return;
    const [likely, other] = guessChord(sound, [this.chords[0].id, this.chords[1].id]);
    if (likely.score - other.score < TOO_CLOSE) return;
    if (this.heard && this.heard !== likely.id) this.changes++;
    this.heard = likely.id;
  }

  view(): ChangesView {
    const phase = this.now < this.from ? 'ready' : this.done ? 'done' : 'going';
    return { chords: this.chords, phase, left: Math.max(0, Math.ceil(phase === 'ready' ? this.from - this.now : this.from + this.seconds - this.now)), changes: this.changes, heard: this.heard };
  }

  result(): Result {
    return { kind: 'changes', seconds: this.seconds, chords: this.chords.map((chord) => chord.id), changes: this.changes };
  }
}

/* ------------------------------------------------- playing along with the click */

export const BEATS = 4;
/** A strum further than this share of a beat from any click was not aimed at one. */
const OFF_BEAT = 0.35;

export interface PlayView {
  /** Null during the count-in. */
  chord: Chord | null;
  next: Chord | null;
  /** The beat of the bar that is sounding, 0 to 3. */
  beat: number;
  countingIn: boolean;
  /** The last chords called, oldest first, and whether each was the chord heard. */
  bars: { chord: string; heard: string | null; ok: boolean }[];
  clean: number;
  of: number;
  /** The last strum against the click, in milliseconds: negative is early. Null before the first. */
  last: number | null;
  /** How many strums ago that was, so the page can tell a new one from the same one. */
  strums: number;
  timing: ReturnType<typeof timingOf>;
}

export class PlayAlong implements Listener {
  wants: Wants = { pitch: false, chroma: true };
  /** How late the sound comes back, and whether that was measured. Kept up to date by whoever runs the click. */
  delay = { seconds: 0, measured: false };
  readonly bpm: number;
  private readonly among: string[];
  private readonly period: number;
  private readonly random: () => number;
  private first: number | null = null;
  private now = 0;
  private readonly called: string[] = [];
  private readonly bars: PlayView['bars'] = [];
  private readonly offsets: number[] = [];
  private readonly quiet: [number, number][] = [];
  private bar = 0;
  private strumAt: number | null = null;
  private frames: Chroma[] = [];
  private strummed = false;

  constructor(chords: string[], bpm: number, random: () => number = Math.random) {
    this.among = chords;
    this.bpm = bpm;
    this.period = 60 / bpm;
    this.random = random;
  }

  /** The click starts: its first beat is sent at `time`. The first bar counts in. */
  begin(time: number) {
    this.first = time;
  }

  /** The chord of a bar, where bar 1 is the first after the count-in. Decided once, one bar ahead. */
  chordOfBar(bar: number): string {
    while (this.called.length < bar) {
      const others = this.among.length > 1 ? this.among.filter((id) => id !== this.called.at(-1)) : this.among;
      this.called.push(others[Math.floor(this.random() * others.length)]);
    }
    return this.called[bar - 1];
  }

  /** The voice says something from `from` to `to`, as sent: what the microphone hears then is not the guitar. */
  hush(from: number, to: number) {
    this.quiet.push([from - 0.05, to + 0.12]);
    /* Those long past are of no more use. */
    while (this.quiet.length > 0 && this.quiet[0][1] < this.now - this.delay.seconds - 5) this.quiet.shift();
  }

  /** A moment in the microphone, as the place in the music the player was hearing then, in beats. */
  private place(time: number) {
    return (time - this.delay.seconds - (this.first ?? 0)) / this.period;
  }

  private hushed(time: number) {
    const sent = time - this.delay.seconds;
    return this.quiet.some(([from, to]) => sent >= from && sent <= to);
  }

  onset(time: number) {
    if (this.first === null || this.hushed(time)) return;
    const place = this.place(time);
    const beat = Math.round(place);
    if (beat < BEATS || Math.abs(place - beat) > OFF_BEAT) return;
    this.offsets.push((place - beat) * this.period);
    /* A strum just ahead of the bar line belongs to the bar it was aimed at. */
    if (Math.floor(beat / BEATS) > this.bar) this.turn(Math.floor(beat / BEATS));
    this.strummed = true;
    this.strumAt = time;
  }

  frame(frame: Frame) {
    this.now = frame.time;
    if (this.first === null) return;
    const bar = Math.floor(this.place(frame.time) / BEATS);
    if (bar > this.bar) this.turn(bar);
    if (bar >= 1 && frame.chroma && this.strumAt !== null && frame.time >= this.strumAt + AFTER_STRUM_S && !this.hushed(frame.time)) this.frames.push(frame.chroma);
  }

  /** A new bar: say what the one before it was. */
  private turn(bar: number) {
    if (this.bar >= 1) {
      const chord = this.chordOfBar(this.bar);
      const sound = blend(this.frames);
      const guesses = sound ? guessChord(sound) : [];
      const ok = guesses.length > 0 && guesses.find((guess) => guess.id === chord)!.score >= guesses[0].score - TOO_CLOSE;
      this.bars.push({ chord, heard: this.strummed ? (ok ? chord : (guesses[0]?.id ?? null)) : null, ok });
    }
    this.bar = bar;
    this.frames = [];
    this.strumAt = null;
    this.strummed = false;
  }

  view(): PlayView {
    const place = this.first === null ? 0 : Math.max(0, this.place(this.now));
    const bar = Math.floor(place / BEATS);
    const clean = this.bars.filter((bar) => bar.ok).length;
    return {
      chord: bar >= 1 ? chordOf(this.chordOfBar(bar))! : null,
      next: chordOf(this.chordOfBar(bar + 1))!,
      beat: Math.floor(place) % BEATS,
      countingIn: bar < 1,
      bars: this.bars.slice(-8),
      clean,
      of: this.bars.length,
      last: this.offsets.length ? Math.round(this.offsets.at(-1)! * 1000) : null,
      strums: this.offsets.length,
      timing: timingOf(this.offsets, this.delay.measured),
    };
  }

  /** Null when not one whole bar was played. */
  result(): Result | null {
    if (this.bars.length === 0) return null;
    const clean = this.bars.filter((bar) => bar.ok).length;
    return { kind: 'play', seconds: Math.round(this.bars.length * BEATS * this.period), chords: this.among, bpm: this.bpm, bars: { clean, of: this.bars.length }, timing: timingOf(this.offsets, this.delay.measured) };
  }
}

/* ------------------------------------------------------------------ freestyle */

/** Louder than this is playing. */
const PLAYING = 0.004;
/** A pause up to this long between strums is still playing. */
const STILL_PLAYING_S = 4;

export interface FreestyleView {
  /** The note or the chord sounding, as it is written. Null in silence. */
  label: string | null;
  kind: 'note' | 'chord' | null;
  bpm: number | null;
  /** Seconds played so far. */
  seconds: number;
}

export class Freestyle implements Listener {
  wants: Wants = { pitch: true, chroma: true };
  private onsets: number[] = [];
  private shown: { label: string; kind: 'note' | 'chord' } | null = null;
  private maybe: string | null = null;
  private loudAt = -10;
  private before: number | null = null;
  private played = 0;
  private readonly seen = new Set<string>();

  onset(time: number) {
    /* A long silence starts the count of the pace again. */
    if (this.onsets.length && time - this.onsets.at(-1)! > 3) this.onsets = [];
    this.onsets.push(time);
    if (this.onsets.length > 12) this.onsets.shift();
  }

  frame(frame: Frame) {
    if (frame.level >= PLAYING) this.loudAt = frame.time;
    if (this.before !== null && frame.time - this.loudAt < STILL_PLAYING_S) this.played += frame.time - this.before;
    this.before = frame.time;
    if (frame.time - this.loudAt > 1.2) this.shown = null;
    if (!frame.chroma || frame.level < PLAYING) return;

    const single = frame.pitch && frame.pitch.clarity >= 0.93 && oneNote(frame.chroma) >= 0.8;
    const [likely] = guessChord(frame.chroma, undefined, true);
    const heard = single ? { label: noteName(midiOf(frame.pitch!.hz)), kind: 'note' as const } : likely.score >= 0.8 ? { label: likely.id, kind: 'chord' as const } : null;
    /* It is shown once two frames in a row agree, so the name does not flicker as a chord rings out. */
    if (heard && heard.label === this.maybe) {
      this.shown = heard;
      if (heard.kind === 'chord' && CHORDS.some((chord) => chord.id === heard.label)) this.seen.add(heard.label);
    }
    this.maybe = heard?.label ?? null;
  }

  view(): FreestyleView {
    const idle = this.before !== null && this.onsets.length > 0 && this.before - this.onsets.at(-1)! > 3;
    return { label: this.shown?.label ?? null, kind: this.shown?.kind ?? null, bpm: idle ? null : tempoOf(this.onsets), seconds: Math.round(this.played) };
  }

  /** Null when too little was played to be worth keeping. */
  result(): Result | null {
    return this.played < 30 ? null : { kind: 'freestyle', seconds: Math.round(this.played), chords: [...this.seen] };
  }
}
