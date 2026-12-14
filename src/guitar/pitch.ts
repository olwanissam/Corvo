/**
 * The pitch of one note, by the McLeod pitch method: the signal is compared
 * with itself moved along by every lag, and the lag at which it matches best
 * is one period of the note. Written out here in forty lines so that the
 * tuner needs no library.
 *
 * It is right for one note at a time (a plucked string). A strummed chord
 * has no single pitch, and is read from its spectrum instead (`spectrum.ts`).
 */

export interface Pitch {
  hz: number;
  /** How well the signal matched itself one period on, from 0 to 1. A clean note is above 0.9. */
  clarity: number;
}

/** A later peak this close to the best one is taken instead, which keeps the answer from jumping up an octave. */
const NEAR_BEST = 0.9;
/** Quieter than this (mean square) is silence, not a note. */
const QUIET = 2e-7;

export function detectPitch(frame: Float32Array, sampleRate: number, lowest = 62, highest = 1400): Pitch | null {
  const size = frame.length;
  const longest = Math.min(size - 2, Math.floor(sampleRate / lowest));
  /* Squares added up from the start, so the energy of any stretch is one subtraction. */
  const squares = new Float64Array(size + 1);
  for (let i = 0; i < size; i++) squares[i + 1] = squares[i] + frame[i] * frame[i];
  if (squares[size] / size < QUIET) return null;

  const match = new Float64Array(longest + 2);
  for (let lag = 0; lag <= longest + 1; lag++) {
    let product = 0;
    for (let i = 0, end = size - lag; i < end; i++) product += frame[i] * frame[i + lag];
    const energy = squares[size - lag] + squares[size] - squares[lag];
    match[lag] = energy > 0 ? (2 * product) / energy : 0;
  }

  /* The tallest point of each stretch above zero, after the first dip below it. */
  const peaks: number[] = [];
  let lag = 1;
  while (lag <= longest && match[lag] > 0) lag++;
  while (lag <= longest) {
    while (lag <= longest && match[lag] <= 0) lag++;
    let top = 0;
    let at = 0;
    while (lag <= longest && match[lag] > 0) {
      if (match[lag] > top) [top, at] = [match[lag], lag];
      lag++;
    }
    /* A stretch cut off by the longest lag has no top of its own unless it turned down again. */
    if (at > 0 && match[at] >= match[at + 1] && match[at] >= match[at - 1]) peaks.push(at);
  }
  if (peaks.length === 0) return null;
  const best = Math.max(...peaks.map((at) => match[at]));
  const chosen = peaks.find((at) => match[at] >= NEAR_BEST * best)!;

  /* The true top lies between samples: fit a parabola through the three around it. */
  const [before, here, after] = [match[chosen - 1], match[chosen], match[chosen + 1]];
  const bend = before - 2 * here + after;
  const shift = bend === 0 ? 0 : (0.5 * (before - after)) / bend;
  const hz = sampleRate / (chosen + shift);
  if (hz > highest) return null;
  return { hz, clarity: Math.min(1, here - 0.25 * (before - after) * shift) };
}
