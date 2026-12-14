import { ClickEar, Onsets } from './beat.ts';
import { detectPitch, type Pitch } from './pitch.ts';
import { chromaOf, magnitudes, type Chroma } from './spectrum.ts';

/**
 * Everything read from the microphone, in one place: fed the sound in
 * blocks, it tells whoever is listening about each strum and, some twenty
 * times a second, about the note or the chord that is sounding. It knows
 * nothing of the browser, so the same code is run on made-up sound in the
 * checks.
 */

/** What is sounding at one moment. */
export interface Frame {
  /** Seconds since the sound began, at the end of what was looked at. */
  time: number;
  /** How loud, as a root mean square of the last stretch. */
  level: number;
  /** The single note sounding, when one is asked for and found. */
  pitch: Pitch | null;
  /** The notes sounding together, when asked for and not silent. */
  chroma: Chroma | null;
  /** How much of each frequency is sounding, from 0 Hz up in steps of `perBin`, when asked for. */
  spectrum: Float64Array | null;
  perBin: number;
}

/** What a listener needs worked out. Each costs processor time, so only what is wanted is done. */
export interface Wants {
  pitch: boolean;
  chroma: boolean;
  spectrum?: boolean;
}

export interface Listener {
  wants: Wants;
  frame(frame: Frame): void;
  onset(time: number): void;
}

/** Long enough to tell the notes of a chord apart down to the sixth string. */
const LONG = 8192;
/** Long enough for four periods of the lowest string. */
const FOR_PITCH = 4096;
const FOR_LEVEL = 2048;
/** A new frame after this many samples. */
const EVERY = 2048;

export class Analyser {
  readonly rate: number;
  readonly clicks: ClickEar;
  listener: Listener | null = null;
  /** How loud the last stretch was, as a root mean square. */
  level = 0;
  private readonly onsets: Onsets;
  private readonly held = new Float32Array(LONG);
  private since = 0;

  constructor(sampleRate: number) {
    this.rate = sampleRate;
    this.onsets = new Onsets(sampleRate);
    this.clicks = new ClickEar(sampleRate);
  }

  /** Take in more sound, whose first sample is number `firstFrame` since the start. */
  push(block: Float32Array, firstFrame: number) {
    this.clicks.push(block, firstFrame);
    for (const time of this.onsets.push(block, firstFrame)) this.listener?.onset(time);

    this.held.copyWithin(0, block.length);
    this.held.set(block.length > LONG ? block.subarray(block.length - LONG) : block, Math.max(0, LONG - block.length));
    this.since += block.length;
    if (this.since < EVERY) return;
    this.since %= EVERY;
    const listener = this.listener;
    if (!listener) return;
    const recent = this.held.subarray(LONG - FOR_LEVEL);
    let squares = 0;
    for (let i = 0; i < recent.length; i++) squares += recent[i] * recent[i];
    this.level = Math.sqrt(squares / recent.length);
    const spectrum = listener.wants.chroma || listener.wants.spectrum ? magnitudes(this.held) : null;
    listener.frame({
      time: (firstFrame + block.length) / this.rate,
      level: this.level,
      pitch: listener.wants.pitch ? detectPitch(this.held.subarray(LONG - FOR_PITCH), this.rate) : null,
      chroma: listener.wants.chroma ? chromaOf(spectrum!, this.rate) : null,
      spectrum: listener.wants.spectrum ? spectrum : null,
      perBin: this.rate / LONG,
    });
  }
}
