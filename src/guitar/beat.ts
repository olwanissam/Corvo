import { ON_THE_BEAT_MS } from '../core/guitar.ts';
import type { GuitarSession } from '../core/items.ts';
import { magnitudes } from './spectrum.ts';

/**
 * When a string was struck, and how that sits against the click.
 *
 * A strum is found as a sudden rise in the low part of the spectrum, where
 * the guitar is and the metronome's click is not. The click is listened for
 * on its own, at its own pitch, for one purpose: the time between sending
 * a click to the speaker and hearing it in the microphone is the delay of
 * the whole chain, and taking it off is what makes "you are 40 ms behind"
 * a statement about the player and not about the sound card.
 */

/** The pitch of the metronome's click, far above the band a strum is looked for in. */
export const CLICK_HZ = 5000;

const WINDOW = 1024;
const HOP = 256;
/** The band a strum is looked for in: above the hum of a room, below the click. */
const LOW_HZ = 250;
const HIGH_HZ = 2600;
/** How much a faint note is brought up against the loudest before the rise is measured, so that a new note counts even under a loud one. */
const GAIN = 40;
/** The loudest note is forgotten at this rate a hop: by half in about a second. */
const FADES = 0.9963;
/** A loudest note under this is the room, and nothing in it is a strum. */
const QUIET = 0.0008;
/** The spectrum is compared with what it was this many hops ago. */
const BACK = 2;
/** The rise is weighed against its own middle value over this many hops (about a fifth of a second)... */
const MEMORY = 40;
/** ...and is a strum when it stands this far above it, and above this in any case. */
const ABOVE = 2.2;
const AT_LEAST = 0.14;
/** Having crossed the line, a strum is over when the rise is back under this share of it. */
const LET_GO = 0.5;
/** It must stay over the line for this many hops to be one. */
const SURE = 2;
/** Nothing is a strum in the first hops (a fifth of a second) of listening: a microphone opened on a string that is still ringing hears that sound arrive from nowhere. */
const SETTLED = 40;
/** Strings struck this close together are one strum. */
const APART_S = 0.13;
/** A strum is traced back to where its rise began, over at most this many hops. */
const CLIMB = 6;
/**
 * A strum shows this long after it began, because the window weighs its
 * newest samples least. Taken off, so that the time given is the strum's
 * own. Measured in the checks on made-up sound.
 */
const SEEN_AFTER_S = 0.009;

/**
 * Finds the moments strings are struck in a stream of sound. A struck
 * string brings new sound into the spectrum, most of it high and short;
 * a chord left ringing only fades and wavers. So each short stretch is
 * compared, note by note and on a scale that favours the faint, with the
 * stretch just before it, and a rise that stands well clear of the wavering
 * of the last fifth of a second is a strum.
 */
export class Onsets {
  private readonly rate: number;
  private readonly held = new Float32Array(WINDOW);
  private filled = 0;
  private readonly past: Float64Array[] = [];
  private readonly rises: number[] = [];
  private readonly ends: number[] = [];
  private last = -1;
  /** How many hops in a row the rise has been over the line. */
  private run = 0;
  private level = 0;
  private hops = 0;
  /** The latest rise and what it was weighed against, for the checks to look at. */
  seen = { rise: 0, usual: 0 };

  constructor(sampleRate: number) {
    this.rate = sampleRate;
  }

  /** Take in more sound, whose first sample is number `firstFrame` since the start. Gives the times, in seconds, of the strums found in it. */
  push(block: Float32Array, firstFrame: number): number[] {
    const found: number[] = [];
    for (let i = 0; i < block.length; i++) {
      this.held[this.filled++] = block[i];
      if (this.filled < WINDOW) continue;
      const at = this.look((firstFrame + i + 1) / this.rate);
      if (at !== null) found.push(at);
      this.held.copyWithin(0, HOP);
      this.filled = WINDOW - HOP;
    }
    return found;
  }

  private look(end: number): number | null {
    const perBin = this.rate / WINDOW;
    const [first, last] = [Math.ceil(LOW_HZ / perBin), Math.floor(HIGH_HZ / perBin)];
    const sizes = magnitudes(this.held).subarray(first, last + 1);
    /* Everything is measured against the loudest note of the last second or so, so that soft playing is read as loud playing is. */
    const loudest = Math.max(...sizes);
    this.hops++;
    this.level = Math.max(this.level * FADES, loudest);
    /* A stretch in which nothing sounds counts as empty. Measured against so small a loudest note, its last sliver, where a string has just been struck, would look like a full chord and hide the strike that follows. */
    const now = loudest < QUIET ? new Float64Array(sizes.length) : sizes.map((size) => Math.log1p((GAIN * size) / this.level));
    const before = this.past.length >= BACK ? this.past[this.past.length - BACK] : null;
    this.past.push(now);
    if (this.past.length > BACK) this.past.shift();
    if (!before) return null;
    let rise = 0;
    for (let bin = 0; bin < now.length; bin++) rise += Math.max(0, now[bin] - before[bin]);
    rise /= now.length;

    const usual = this.rises.length >= 8 ? [...this.rises].sort((a, b) => a - b)[this.rises.length >> 1] : 0;
    this.rises.push(rise);
    if (this.rises.length > MEMORY) this.rises.shift();
    this.ends.push(end);
    if (this.ends.length > MEMORY) this.ends.shift();
    this.seen = { rise, usual };
    /* Nothing is a strum in a quiet room, or before there is anything to weigh a rise against. */
    if (loudest < QUIET || this.hops < SETTLED) {
      this.run = 0;
      return null;
    }
    const line = Math.max(AT_LEAST, ABOVE * usual);
    /* Once over the line it is the same strum until the rise has well and truly gone again. */
    this.run = rise >= (this.run >= SURE ? line * LET_GO : line) ? this.run + 1 : 0;
    /* One hop over the line is the wavering of a ringing chord; a struck string stays over it. */
    if (this.run !== SURE || end - this.last < APART_S) return null;
    this.last = end;
    /* The strum began where the climb began, a few hops before the line was crossed. */
    let start = this.rises.length - SURE;
    while (start > 0 && this.rises.length - start < CLIMB && this.rises[start - 1] < this.rises[start] * 0.7 && this.rises[start - 1] > usual * 1.2) start--;
    return this.ends[start] - SEEN_AFTER_S;
  }
}

const CLICK_HOP = 128;
/** How long the click's loudness is kept, to be looked through once a click is due to have been heard. */
const KEEP_S = 3;
/** A click is looked for from the moment it was sent until this long after. */
export const CLICK_WITHIN_S = 0.45;
/** The click is one pure pitch: it must be this much louder there than a little above and below, which a pick on a string is not. */
const PURE = 6;
/** And it arrives all at once: this much louder than a moment before. */
const SUDDEN = 5;
const CLICK_QUIET = 2e-9;

/** How loud one pitch is in a stretch of sound, added up sample by sample. */
class Pitched {
  private readonly turn: number;
  private s1 = 0;
  private s2 = 0;

  constructor(hz: number, sampleRate: number) {
    this.turn = 2 * Math.cos((2 * Math.PI * hz) / sampleRate);
  }

  add(sample: number) {
    const s0 = sample + this.turn * this.s1 - this.s2;
    this.s2 = this.s1;
    this.s1 = s0;
  }

  /** The loudness since the last time this was asked. */
  take(): number {
    const power = (this.s1 * this.s1 + this.s2 * this.s2 - this.turn * this.s1 * this.s2) / (CLICK_HOP * CLICK_HOP);
    this.s1 = this.s2 = 0;
    return power;
  }
}

/** Hears the metronome's own click in the microphone, to measure how late sound comes back. */
export class ClickEar {
  private readonly rate: number;
  private readonly at: Pitched;
  private readonly sides: [Pitched, Pitched];
  private count = 0;
  private readonly times: number[] = [];
  private readonly powers: number[] = [];
  /** Whether each stretch sounded like the click starting. */
  private readonly clicks: boolean[] = [];

  constructor(sampleRate: number) {
    this.rate = sampleRate;
    this.at = new Pitched(CLICK_HZ, sampleRate);
    /* Two steps of the measure's own resolution to either side, where a steady pure pitch leaves nothing. */
    const step = (2 * sampleRate) / CLICK_HOP;
    this.sides = [new Pitched(CLICK_HZ - step, sampleRate), new Pitched(CLICK_HZ + step, sampleRate)];
  }

  push(block: Float32Array, firstFrame: number) {
    for (let i = 0; i < block.length; i++) {
      this.at.add(block[i]);
      this.sides[0].add(block[i]);
      this.sides[1].add(block[i]);
      if (++this.count < CLICK_HOP) continue;
      this.count = 0;
      const power = this.at.take();
      const beside = (this.sides[0].take() + this.sides[1].take()) / 2;
      let before = 0;
      for (let back = 3; back <= 8; back++) before += (this.powers.at(-back) ?? 0) / 6;
      this.times.push((firstFrame + i + 1 - CLICK_HOP) / this.rate);
      this.powers.push(power);
      this.clicks.push(power >= CLICK_QUIET && power >= PURE * beside && power >= SUDDEN * before);
    }
    const oldest = (firstFrame + block.length) / this.rate - KEEP_S;
    while (this.times.length > 0 && this.times[0] < oldest) {
      this.times.shift();
      this.powers.shift();
      this.clicks.shift();
    }
  }

  /** How long after it was sent (at `time`) the click came back, in seconds. Null when it was not heard: headphones, or the sound turned down. */
  delayOf(time: number): number | null {
    const within: number[] = [];
    for (let i = 0; i < this.times.length; i++) if (this.clicks[i] && this.times[i] >= time - 0.004 && this.times[i] <= time + CLICK_WITHIN_S) within.push(i);
    if (within.length === 0) return null;
    const loudest = Math.max(...within.map((i) => this.powers[i]));
    return this.times[within.find((i) => this.powers[i] >= loudest / 4)!] - time;
  }
}

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1];

/** The delay of the sound, from the clicks heard so far. One strum's pick is not mistaken for it, because the clicks must agree. */
export class Delay {
  private readonly heard: number[] = [];
  /** What the browser reports of its own output and input, used until the click has been heard. */
  private readonly reported: number;

  constructor(reported: number) {
    this.reported = reported;
  }

  add(delay: number | null) {
    if (delay === null) return;
    this.heard.push(delay);
    if (this.heard.length > 16) this.heard.shift();
  }

  get(): { seconds: number; measured: boolean } {
    if (this.heard.length >= 4) {
      const usual = middle(this.heard);
      if (middle(this.heard.map((delay) => Math.abs(delay - usual))) <= 0.012) return { seconds: usual, measured: true };
    }
    return { seconds: this.reported, measured: false };
  }
}

/** Keeps the delay up to date as the clicks of a steady beat go by. */
export class ClickTrack {
  readonly first: number;
  readonly period: number;
  private readonly ear: ClickEar;
  private readonly delay: Delay;
  private checked = 0;

  /** The first click is sent at `first`, and one every `period` seconds after it. */
  constructor(first: number, period: number, ear: ClickEar, reported: number) {
    this.first = first;
    this.period = period;
    this.ear = ear;
    this.delay = new Delay(reported);
  }

  /** The delay as far as it is known, having listened for every click due before `now` in the microphone. */
  upTo(now: number) {
    while (this.first + this.checked * this.period + CLICK_WITHIN_S + 0.05 < now) this.delay.add(this.ear.delayOf(this.first + this.checked++ * this.period));
    return this.delay.get();
  }
}

/** The usual pace of a run of strums, in beats a minute. Null until there are enough to tell. */
export function tempoOf(onsets: number[]): number | null {
  const gaps: number[] = [];
  for (let i = Math.max(1, onsets.length - 8); i < onsets.length; i++) {
    const gap = onsets[i] - onsets[i - 1];
    if (gap >= 0.2 && gap <= 2) gaps.push(gap);
  }
  if (gaps.length < 3) return null;
  /* The usual gap, then the average of the gaps near it: a down strum and an up strum are heard a shade apart, and averaging takes that out. */
  const usual = middle(gaps);
  const near = gaps.filter((gap) => Math.abs(gap - usual) <= 0.25 * usual);
  return Math.round(60 / (near.reduce((sum, gap) => sum + gap, 0) / near.length));
}

/** Strums against the click, summed up. Offsets are in seconds, negative when early. */
export function timingOf(offsets: number[], measured: boolean): NonNullable<GuitarSession['timing']> | undefined {
  if (offsets.length === 0) return undefined;
  const ms = offsets.map((offset) => offset * 1000);
  return {
    mean: Math.round(ms.reduce((sum, value) => sum + value, 0) / ms.length),
    spread: Math.round(ms.reduce((sum, value) => sum + Math.abs(value), 0) / ms.length),
    on: ms.filter((value) => Math.abs(value) <= ON_THE_BEAT_MS).length,
    of: ms.length,
    measured,
  };
}
