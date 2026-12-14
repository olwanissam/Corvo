import { CHORDS, hzOf, midiOf, notesOf, type Chord } from '../core/guitar.ts';

/**
 * What a strummed chord is made of: which of the twelve notes are sounding,
 * read from the spectrum, and which chord that is closest to.
 *
 * A chord is recognised by comparing the twelve-note profile of what is
 * heard with the profile each chord's shape would give, overtones included.
 * Among a handful of open chords that is a clear decision. It is not a
 * transcription: it cannot tell which string of a strummed chord is muted,
 * which is why the string check has each string picked on its own.
 */

/** The band the notes of open chords and their first overtones lie in. */
const LOW_HZ = 72;
const HIGH_HZ = 1350;
/** A peak this far below the tallest is left out, as noise or the skirt of a neighbour. */
const SMALLEST_PEAK = 0.06;
/** A spectrum quieter than this (its tallest peak) is silence. */
const QUIET = 4e-4;

const windows = new Map<number, Float64Array>();
const hann = (size: number) => {
  let made = windows.get(size);
  if (!made) {
    made = new Float64Array(size);
    for (let i = 0; i < size; i++) made[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
    windows.set(size, made);
  }
  return made;
};

/** The size of each frequency in a frame whose length is a power of two, from 0 Hz to half the sample rate. */
export function magnitudes(frame: Float32Array): Float64Array {
  const size = frame.length;
  const window = hann(size);
  const real = new Float64Array(size);
  const imaginary = new Float64Array(size);
  /* Into bit-reversed order, windowed, ready for the transform in place. */
  for (let i = 0, j = 0; i < size; i++) {
    real[j] = frame[i] * window[i];
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let span = 2; span <= size; span <<= 1) {
    const angle = (-2 * Math.PI) / span;
    const [stepReal, stepImaginary] = [Math.cos(angle), Math.sin(angle)];
    for (let start = 0; start < size; start += span) {
      let [turnReal, turnImaginary] = [1, 0];
      for (let k = 0, half = span >> 1; k < half; k++) {
        const [a, b] = [start + k, start + k + half];
        const oddReal = real[b] * turnReal - imaginary[b] * turnImaginary;
        const oddImaginary = real[b] * turnImaginary + imaginary[b] * turnReal;
        real[b] = real[a] - oddReal;
        imaginary[b] = imaginary[a] - oddImaginary;
        real[a] += oddReal;
        imaginary[a] += oddImaginary;
        [turnReal, turnImaginary] = [turnReal * stepReal - turnImaginary * stepImaginary, turnReal * stepImaginary + turnImaginary * stepReal];
      }
    }
  }
  const out = new Float64Array(size / 2);
  for (let i = 0; i < out.length; i++) out[i] = (2 * Math.hypot(real[i], imaginary[i])) / size;
  return out;
}

/** Twelve numbers, C first: how much of each note is sounding. Its length is 1. Null in silence. */
export type Chroma = Float64Array;

export function chromaOf(spectrum: Float64Array, sampleRate: number): Chroma | null {
  const perBin = sampleRate / (spectrum.length * 2);
  const [first, last] = [Math.max(2, Math.floor(LOW_HZ / perBin)), Math.min(spectrum.length - 2, Math.ceil(HIGH_HZ / perBin))];
  let tallest = 0;
  for (let bin = first; bin <= last; bin++) tallest = Math.max(tallest, spectrum[bin]);
  if (tallest < QUIET) return null;

  const chroma = new Float64Array(12);
  for (let bin = first; bin <= last; bin++) {
    const here = spectrum[bin];
    if (here < SMALLEST_PEAK * tallest || here <= spectrum[bin - 1] || here < spectrum[bin + 1]) continue;
    /* The peak's true place between bins, from the three points around it. */
    const [before, after] = [spectrum[bin - 1], spectrum[bin + 1]];
    const bend = before - 2 * here + after;
    const hz = (bin + (bend === 0 ? 0 : (0.5 * (before - after)) / bend)) * perBin;
    const note = Math.round(midiOf(hz));
    /* The square root keeps the thin high strings from being drowned by the low ones. */
    chroma[((note % 12) + 12) % 12] += Math.sqrt(here / tallest);
  }
  return unit(chroma);
}

function unit(values: Float64Array): Float64Array | null {
  const length = Math.hypot(...values);
  if (length === 0) return null;
  for (let i = 0; i < values.length; i++) values[i] /= length;
  return values;
}

/** The profile a set of notes would give, each with its first overtones as far as the band reaches. */
export function profileOf(notes: number[]): Chroma {
  const chroma = new Float64Array(12);
  for (const note of notes) {
    for (let overtone = 1; overtone <= 5; overtone++) {
      const hz = hzOf(note) * overtone;
      if (hz < LOW_HZ || hz > HIGH_HZ) continue;
      chroma[((Math.round(midiOf(hz)) % 12) + 12) % 12] += Math.sqrt(1 / overtone);
    }
  }
  return unit(chroma)!;
}

/** Add profiles up (the frames of one strum, say) into one. */
export function blend(frames: Chroma[]): Chroma | null {
  if (frames.length === 0) return null;
  const sum = new Float64Array(12);
  for (const frame of frames) for (let i = 0; i < 12; i++) sum[i] += frame[i];
  return unit(sum);
}

const alike = (a: Chroma, b: Chroma) => {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += a[i] * b[i];
  return sum;
};

export interface Guess {
  id: string;
  name: string;
  /** How alike the sound and this chord's profile are, from 0 to 1. */
  score: number;
}

interface Known {
  id: string;
  name: string;
  profile: Chroma;
}

/** The open chords, as their shapes sound. */
const SHAPES: Known[] = CHORDS.map((chord: Chord) => ({ id: chord.id, name: chord.name, profile: profileOf(notesOf(chord)) }));

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** Every major and minor chord, for when anything may be played. An open chord keeps its own shape's profile. */
const TRIADS: Known[] = NAMES.flatMap((name, root) =>
  [false, true].map((minor) => {
    const id = `${name}${minor ? 'm' : ''}`;
    const low = 40 + ((root - 4 + 12) % 12);
    const third = minor ? 3 : 4;
    return SHAPES.find((shape) => shape.id === id) ?? { id, name: `${name}${minor ? ' minor' : ''}`, profile: profileOf([low, low + 7, low + 12, low + 12 + third, low + 19, low + 24]) };
  }),
);

/** The chords a sound could be, the likeliest first. `among` narrows it to those ids; `any` widens it to every major and minor chord. */
export function guessChord(chroma: Chroma, among?: readonly string[], any = false): Guess[] {
  const from = (any ? TRIADS : SHAPES).filter((known) => !among || among.includes(known.id));
  return from.map(({ id, name, profile }) => ({ id, name, score: alike(chroma, profile) })).sort((a, b) => b.score - a.score);
}

/** How much of the sound lies on one note and its overtones, from 0 to 1: high for a single string, low for a chord. */
export function oneNote(chroma: Chroma): number {
  let best = 0;
  for (let root = 0; root < 12; root++) best = Math.max(best, chroma[root] ** 2 + chroma[(root + 7) % 12] ** 2 * 0.5);
  return Math.min(1, best);
}
