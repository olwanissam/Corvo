/**
 * How loud his voice is at this moment, for his mouth to follow: open on
 * the loud sounds, shut in the pauses.
 *
 * His voice arrives as clips the page plays itself, so a clip's loudness is
 * worked out from its samples before it is played, and looked up by the
 * clock while it plays. That is why this is not a meter on the output: the
 * clip is known in advance, so the mouth can be set to the moment the sound
 * reaches the ears, later than the moment it is handed to the output by the
 * output's own delay and by what the user has added for their headphones.
 *
 * The browser's own voice gives the page nothing to measure, and with the
 * voice off there is no sound at all. `at` answers null then, and the mouth
 * moves on its own as it always has.
 */

/** One level for every hundredth of a second. */
const STEP_SECONDS = 0.01;
/** Quieter than this share of the clip's loud sounds counts as a pause: breath and room noise do not open the mouth. */
const FLOOR = 0.1;
/** A clip quieter than this throughout is silence, whatever its loudest moment. */
const SILENCE = 0.002;

/** What is read of a decoded clip. An `AudioBuffer` is one. */
export interface Sound {
  readonly sampleRate: number;
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * A clip's loudness over time, from 0 (a pause) to 1 (its loud sounds).
 * Measured against the clip itself, so a quiet voice opens the mouth as far
 * as a loud one, and against its loud sounds in general, not its single
 * loudest moment, so one click does not flatten the rest.
 */
export function levelsOf(sound: Sound): Float32Array {
  const hop = Math.max(1, Math.round(sound.sampleRate * STEP_SECONDS));
  const levels = new Float32Array(Math.ceil(sound.length / hop));
  const samples = sound.getChannelData(0);
  for (let i = 0; i < levels.length; i++) {
    const end = Math.min(sound.length, (i + 1) * hop);
    let sum = 0;
    for (let j = i * hop; j < end; j++) sum += samples[j] * samples[j];
    levels[i] = Math.sqrt(sum / (end - i * hop));
  }
  const loud = Float32Array.from(levels).sort()[Math.floor(levels.length * 0.95)] ?? 0;
  if (loud < SILENCE) return levels.fill(0);
  for (let i = 0; i < levels.length; i++) {
    const share = levels[i] / loud;
    /* The root lifts the middle: a sound half as loud opens the mouth well over half as far, as a mouth does. */
    levels[i] = share <= FLOOR ? 0 : Math.min(1, Math.sqrt((share - FLOOR) / (1 - FLOOR)));
  }
  return levels;
}

interface Playing {
  levels: Float32Array;
  /** When its first sound is heard, by the page's clock, in milliseconds. */
  from: number;
}

const measured = new WeakMap<Sound, Float32Array>();
/* The clip being heard, and the one after it: with a long delay the next is handed over while the last is still in the ears. */
let heard: Playing | null = null;
let coming: Playing | null = null;
let known = false;

export const loudness = {
  /** A clip is about to play, and will be heard from `from`. Returns what to call if it is cut short. */
  begin(sound: Sound, from: number) {
    let levels = measured.get(sound);
    if (!levels) measured.set(sound, (levels = levelsOf(sound)));
    const mine: Playing = { levels, from };
    known = true;
    if (heard && performance.now() < from) coming = mine;
    else {
      heard = mine;
      coming = null;
    }
    return () => {
      if (heard === mine) heard = null;
      if (coming === mine) coming = null;
    };
  },

  /** The words are being said some other way: by the browser's own voice, or shown without a sound. */
  unknown() {
    known = false;
    heard = coming = null;
  },

  /** How loud his voice is at `now` (the page's clock, in milliseconds), 0 to 1. Null when there is nothing to go by. */
  at(now: number): number | null {
    if (!known) return null;
    if (coming && now >= coming.from) {
      heard = coming;
      coming = null;
    }
    if (!heard) return 0;
    return heard.levels[Math.floor((now - heard.from) / 1000 / STEP_SECONDS)] ?? 0;
  },
};
