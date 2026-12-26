/* Made-up guitar sound for the checks: strings as sums of overtones that die away, strummed into chords, with the metronome's click. */
export const RATE = 48000;
export const CLICK_HZ = 5000;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hz = (note) => 440 * 2 ** ((note - 69) / 12);
export const OPEN = [40, 45, 50, 55, 59, 64];
export const SHAPES = { Em: [0, 2, 2, 0, 0, 0], Am: [-1, 0, 2, 2, 1, 0], C: [-1, 3, 2, 0, 1, 0], G: [3, 2, 0, 0, 0, 3], D: [-1, -1, 0, 2, 3, 2], A: [-1, 0, 2, 2, 2, 0], E: [0, 2, 2, 1, 0, 0], Dm: [-1, -1, 0, 2, 3, 1] };

/** One plucked string. `muted` dies in a few hundredths of a second; `thin` is a small microphone that hears little below 180 Hz. */
export function pluck(note, seconds, { rand = Math.random, muted = false, thin = false, rate = RATE, loud = 0.12 } = {}) {
  const out = new Float32Array(Math.round(seconds * rate));
  const f = hz(note);
  for (let h = 1; h * f < 5200 && h <= 14; h++) {
    let amp = h ** -1.1 * (0.55 + 0.9 * rand());
    if (thin) amp *= Math.min(1, ((h * f) / 180) ** 1.5);
    /* The low overtones ring for seconds; the high ones are gone in a few tenths, as on steel strings. */
    const tau = (muted ? 0.03 : 1.3) / (1 + 0.45 * (h - 1) ** 1.3);
    const phase = rand() * 2 * Math.PI;
    const w = (2 * Math.PI * h * f) / rate;
    /* A turning, shrinking arrow: one sample of a dying sine for four multiplications. */
    const shrink = Math.exp(-1 / (tau * rate));
    const [c, sn] = [shrink * Math.cos(w), shrink * Math.sin(w)];
    let [re, im] = [loud * amp * Math.cos(phase), loud * amp * Math.sin(phase)];
    const rise = 0.003 * rate;
    for (let i = 0; i < out.length; i++) {
      out[i] += i < rise ? (im * i) / rise : im;
      [re, im] = [re * c - im * sn, re * sn + im * c];
      if (i > rise && re * re + im * im < 1e-12) break;
    }
  }
  /* It ends by fading, not by stopping dead, which would be a click of its own. */
  const tail = Math.min(out.length, Math.round(0.08 * rate));
  for (let i = 0; i < tail; i++) out[out.length - 1 - i] *= i / tail;
  /* The pick on the string. */
  let last = 0;
  for (let i = 0; i < Math.min(out.length, Math.round(0.008 * rate)); i++) {
    const n = rand() * 2 - 1;
    out[i] += loud * 0.6 * (n - last) * (1 - i / (0.008 * rate));
    last = n;
  }
  return out;
}

export function mix(into, sound, at, gain = 1, rate = RATE) {
  const start = Math.round(at * rate);
  for (let i = 0; i < sound.length && start + i < into.length; i++) if (start + i >= 0) into[start + i] += gain * sound[i];
  return into;
}

/** A chord strummed across its strings, twelve milliseconds from one to the next. `swap` plays other frets on some strings; `muted` lists strings held dead. */
export function strum(name, seconds, { rand = Math.random, muted = [], thin = false, up = false, rate = RATE, loud = 0.12, ring = 1 } = {}) {
  const out = new Float32Array(Math.round(seconds * rate));
  const frets = SHAPES[name];
  const played = frets.map((fret, string) => ({ fret, string })).filter(({ fret }) => fret >= 0);
  if (up) played.reverse();
  played.forEach(({ fret, string }, index) => mix(out, pluck(OPEN[string] + fret, seconds * ring, { rand, muted: muted.includes(string), thin, rate, loud }), index * 0.012, 1, rate));
  return out;
}

/**
 * A guitar played over time. Unlike sounds simply laid on top of each other, a string struck again stops
 * what it was sounding before, as a real one does: without that, a chord strummed over the last one
 * would be far quieter against it than it is in life.
 */
export class Guitar {
  constructor(seconds, { rand = Math.random, thin = false, rate = RATE, loud = 0.12 } = {}) {
    Object.assign(this, { rand, thin, rate, loud });
    this.strings = OPEN.map(() => new Float32Array(Math.round(seconds * rate)));
  }
  /** Pluck one string (0 is the sixth) at a fret. `note` overrides the pitch, for a string out of tune. */
  pluck(string, fret, at, { muted = false, ring = 3, loud = this.loud, off = 0 } = {}) {
    const line = this.strings[string];
    const start = Math.round(at * this.rate);
    const fade = Math.round(0.004 * this.rate);
    for (let i = Math.max(0, start); i < line.length; i++) line[i] *= i - start < fade ? 1 - (i - start) / fade : 0;
    mix(line, pluck(OPEN[string] + fret + off, ring, { rand: this.rand, muted, thin: this.thin, rate: this.rate, loud }), at, 1, this.rate);
    return this;
  }
  strum(name, at, { up = false, muted = [], loud = this.loud, ring = 3 } = {}) {
    const played = SHAPES[name].map((fret, string) => ({ fret, string })).filter(({ fret }) => fret >= 0);
    if (up) played.reverse();
    played.forEach(({ fret, string }, index) => this.pluck(string, fret, at + index * 0.012, { muted: muted.includes(string), loud, ring }));
    return this;
  }
  /** Everything played, with the room's hiss. */
  sound(noise = 0.0005) {
    const out = new Float32Array(this.strings[0].length);
    for (const line of this.strings) for (let i = 0; i < out.length; i++) out[i] += line[i];
    return hiss(out, noise, this.rand);
  }
}

/** The metronome's click as the page makes it: 30 ms at 5 kHz, rising over two milliseconds and dying away. */
export function click(rate = RATE, loud = 0.2) {
  const out = new Float32Array(Math.round(0.03 * rate));
  for (let i = 0; i < out.length; i++) out[i] = loud * Math.min(1, i / (0.002 * rate)) * Math.exp(-i / (0.006 * rate)) * Math.sin((2 * Math.PI * CLICK_HZ * i) / rate);
  return out;
}

export function hiss(into, level, rand) {
  for (let i = 0; i < into.length; i++) into[i] += level * (rand() * 2 - 1);
  return into;
}

/** Hand sound to an analyser in blocks, as the microphone would. `each(time)` is called after every block. */
export function feed(analyser, sound, { block = 512, from = 0, each } = {}) {
  for (let at = 0; at + block <= sound.length; at += block) {
    analyser.push(sound.subarray(at, at + block), from + at);
    each?.((from + at + block) / analyser.rate);
  }
}

/** Sixteen-bit mono WAV bytes of a sound. */
export function wav(sound, rate = RATE) {
  const bytes = Buffer.alloc(44 + sound.length * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + sound.length * 2, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(sound.length * 2, 40);
  for (let i = 0; i < sound.length; i++) bytes.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sound[i] * 32767))), 44 + i * 2);
  return bytes;
}
