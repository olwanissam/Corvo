/**
 * How the user likes to talk and listen, kept in this browser.
 */
export interface VoiceSettings {
  /** 'tap': press the microphone once and talk, hands free. 'hold': it listens only while the microphone button is held down. */
  talk: 'tap' | 'hold';
  /** Milliseconds of quiet after the last word before a spoken message is taken as finished. */
  pause: number;
  /** Speaking while the assistant talks stops it. The microphone stays open during its replies for this. */
  interrupt: boolean;
  /** Milliseconds to hold the subtitles back, for headphones that play later than they report. */
  delay: number;
  /** Listen for the wake word while the page is open, so a conversation can start without a click. */
  wake: boolean;
  /** The assistant may speak first when the user comes back to the page after hours away. */
  first: boolean;
  /** On standby the character passes the time: a cigarette, a coffee, a yawn. */
  standby: boolean;
  /** A wait for an answer is filled with a "hmm" or a "let me see" instead of silence. */
  fill: boolean;
  /** On an iPhone, play the voice as music and video are played, so that the silent switch does not silence it. */
  loud: boolean;
  /** On a phone, an experiment: open the microphone while the assistant answers, so that it can be spoken over there too. */
  overPhone: boolean;
}

export const PAUSES = [
  { ms: 1000, name: 'Short', hint: 'about a second' },
  { ms: 1800, name: 'Normal', hint: 'nearly two seconds' },
  { ms: 2500, name: 'Long', hint: 'two and a half seconds' },
  { ms: 3500, name: 'Very long', hint: 'three and a half seconds' },
] as const;
export const MAX_DELAY_MS = 1000;

const STORAGE_KEY = 'companion.voiceSettings';
const DEFAULTS: VoiceSettings = { talk: 'tap', pause: 1800, interrupt: true, delay: 0, wake: false, first: true, standby: true, fill: true, loud: false, overPhone: false };

function load(): VoiceSettings {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<VoiceSettings>;
    return {
      talk: kept.talk === 'hold' ? 'hold' : 'tap',
      pause: PAUSES.some((pause) => pause.ms === kept.pause) ? kept.pause! : DEFAULTS.pause,
      interrupt: typeof kept.interrupt === 'boolean' ? kept.interrupt : DEFAULTS.interrupt,
      delay: typeof kept.delay === 'number' && kept.delay >= 0 ? Math.min(MAX_DELAY_MS, Math.round(kept.delay)) : DEFAULTS.delay,
      wake: kept.wake === true,
      first: typeof kept.first === 'boolean' ? kept.first : DEFAULTS.first,
      standby: typeof kept.standby === 'boolean' ? kept.standby : DEFAULTS.standby,
      fill: typeof kept.fill === 'boolean' ? kept.fill : DEFAULTS.fill,
      loud: kept.loud === true,
      overPhone: kept.overPhone === true,
    };
  } catch {
    return DEFAULTS;
  }
}

let settings = load();
const listeners = new Set<() => void>();

export const voiceSettings = {
  get: () => settings,

  set(patch: Partial<VoiceSettings>) {
    settings = { ...settings, ...patch };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    listeners.forEach((listener) => listener());
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
