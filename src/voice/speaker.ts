import type { VoiceOutput } from '../core/assistant';
import { isSpanish } from '../core/language';
import { fillersFor } from './fillers';
import { loudness } from './loudness';
import { beforeListening } from './microphone';
import { voiceSettings } from './settings';

/**
 * Speech output. When the server has a voice (ElevenLabs or Piper), each
 * sentence is fetched from it as audio and played through one audio
 * context; otherwise, or whenever that fails, the browser's built-in
 * synthesiser speaks it with the most natural man's voice it has.
 *
 * It also keeps time for the subtitles: every line reports the moment it
 * can be heard and how long it lasts. While muted, lines pass silently at
 * reading pace, so the subtitles carry on.
 *
 * Three things keep the sound and the words together:
 *  - Sentences are fetched one at a time, in order and ahead of the one
 *    playing, so the next is ready when its turn comes.
 *  - A line is reported as started when its sound reaches the ears, which
 *    is later than when it is handed to the output, most of all over
 *    Bluetooth.
 *  - The output is kept awake between sentences by a hum too quiet to
 *    hear. Bluetooth headphones go to sleep in a silence and drop the
 *    start of whatever comes next while they wake.
 *
 * While an answer is being written the server voice may fill the wait with
 * a short sound of its own (see `fillers.ts`). That sound is not a line: it
 * has no subtitle, the first line of the answer waits for it to end, and one
 * that has not begun by then is dropped.
 */

const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
const STORAGE_KEY = 'companion.voice';
const START_TIMEOUT_MS = 5000;
/** How long the output is given to wake before the first sound after a silence. */
const LEAD_IN_MS = 450;
/** How long the output is kept awake after the last word, in case more follows. */
const STAY_AWAKE_MS = 90_000;
/** The hum's loudness: about eighty decibels below full, yet not nothing once turned into 16-bit sound. */
const HUM_LEVEL = 0.0001;
/**
 * After a sound made while thinking is cut off, no other is made for this
 * long. Being spoken over is a reason to be quiet; and should the microphone
 * ever take the sound itself for the user's voice, the question is asked
 * again, and a second sound must not be there to cut that off too.
 */
const QUIET_AFTER_CUT_MS = 20_000;
/** The breath between a sound made while thinking and the first word of the answer. */
const AFTER_FILLER_MS = 140;
/** A cut-off voice fades over this long instead of clicking. */
const FADE_SECONDS = 0.04;
/** Reading pace for a line with no audio to time it by. */
const readingSeconds = (text: string) => Math.max(1, (text.length * 0.062) / speed);
const NATURAL = /natural|neural|premium|enhanced|google/i;
/* Names of men's voices across Edge, Chrome, macOS and Windows; and women's, to avoid. */
const MALE = /\b(male|guy|andrew|brian|christopher|eric|roger|steffan|davis|tony|jason|ryan|thomas|william|liam|connor|daniel|george|david|mark|james|alex|fred|aaron|arthur|oliver|hamed|shakir|naayf|maged|tarik)\b/i;
const FEMALE = /\b(female|aria|jenny|michelle|ana|emma|ava|sonia|libby|zira|samantha|karen|moira|tessa|victoria|susan|hazel|salma|zariyah|hoda|laila)\b/i;

let enabled = localStorage.getItem(STORAGE_KEY) !== 'off';
let hosted = false;
/** The pace set on the server (VOICE_SPEED), applied to the browser's own voice too. */
let speed = 1;
void fetch('/api/voice')
  .then((response) => response.json())
  .then((answer: { hosted?: boolean; speed?: number }) => {
    hosted = answer.hosted === true;
    if (typeof answer.speed === 'number') speed = answer.speed;
  })
  .catch(() => {});

interface Line {
  text: string;
  /** The server voice's audio for this line; null when there is none. */
  audio: Promise<AudioBuffer | null>;
  onStart?: (seconds: number) => void;
  /**
   * Called when the line's turn comes, ahead of any pause before it. A line
   * with one opens a new part of what is being said (the next item of a
   * tour), which is what `back` and `skip` move by.
   */
  before?: () => void;
}

let queue: Line[] = [];
/** The lines taken up so far in this stretch of speech, the one being said last. They can be said again without being fetched again. */
let done: Line[] = [];
/** Waiting: nothing sounds, and the queue stays as it is until `resume`. */
let held = false;
/** A pause, in milliseconds, left before each new part. */
let gap = 0;
/** What is being spoken now, and how to cut it short. */
let current: { line: Line; cancel(): void } | null = null;
/** The clip sounding now. */
let playing: { stop(): void } | null = null;
let waiters: (() => void)[] = [];
const listeners = new Set<() => void>();

/** Everything audible goes through this one context. */
let context: AudioContext | null = null;
/** The voice's volume: 1, or 0 while muted. */
let master: GainNode | null = null;
let hum: AudioBufferSourceNode | null = null;
/** When the output was last woken, by the page's clock; 0 while it sleeps. */
let wokenAt = 0;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;
/** The sound being made while he thinks, if any: whether it can be heard yet, when it is over, and how to drop it. */
interface Filling {
  sounding: boolean;
  over: Promise<void>;
  drop(): void;
}
let filler: Filling | null = null;
/** When one was last cut off while it could be heard, by the page's clock. */
let fillerCutAt = -Infinity;
/** Those sounds as audio, each fetched once and kept while the page is open. */
const fillerClips = new Map<string, Promise<AudioBuffer | null>>();
/** The fetch of the line before, which the next one waits for. */
let fetching: Promise<unknown> = Promise.resolve();
let aborter = new AbortController();

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A phone lets a page's sound start only inside a touch, and takes it away again at a call, at the lock screen and while it listens. */
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/* Browsers stay silent until the first click or key press. */
const touched = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;
const canSound = () => enabled && touched();
/** How long the first words wait for that touch before they pass in writing alone. */
const TOUCH_WAIT_MS = 12_000;
/** The voice is on, there is something to say, and the browser will not let it be heard until the page is touched. */
let unheard = false;
/** The wait has been made once and ran out; later lines pass in writing without it. */
let waited = false;
/** Ends that wait. */
let onTouch: (() => void) | null = null;
/** The lines waiting were queued before the first touch, so no voice has been fetched for them yet. */
let unfetched = false;
/**
 * An iPhone plays a page's sound of this kind only with its silent switch
 * off, as it does a game's. With the setting on, the page asks for its sound
 * to be played as music and video are for as long as he is speaking, and
 * takes that back before anything listens: a page that only plays is not
 * given the microphone.
 */
const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
const canBeLoud = PHONE && audioSession !== undefined;
function playAs(kind: 'playback' | 'auto') {
  if (!canBeLoud || !audioSession) return;
  const { loud, overPhone, interrupt } = voiceSettings.get();
  /* With the experiment on, the microphone is open while he speaks (ears.ts), and a page that only plays is not given it. */
  if (kind === 'playback' && overPhone && interrupt) return;
  const wanted = kind === 'playback' && loud ? 'playback' : 'auto';
  try {
    if (audioSession.type !== wanted) audioSession.type = wanted;
  } catch {
    /* Not a kind this phone knows. */
  }
}
beforeListening.add(() => playAs('auto'));

/** Lines that passed in writing alone are reported once each, in a word, so that it can be found out why. */
function report(reason: string) {
  void fetch('/api/voice/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'silent', reason, output: context?.state ?? 'none' }), keepalive: true }).catch(() => {});
}

function setUnheard(next: boolean) {
  if (unheard === next) return;
  unheard = next;
  listeners.forEach((listener) => listener());
}

function output(): AudioContext | null {
  if (!canSound()) return null;
  if (!context) {
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
    master = context.createGain();
    master.gain.value = enabled ? 1 : 0;
    master.connect(context.destination);
  }
  return context;
}

/** Let the output go back to sleep, unless something is still being said. */
function sleep() {
  if (current) {
    sleepTimer = setTimeout(sleep, STAY_AWAKE_MS);
    return;
  }
  try {
    hum?.stop();
  } catch {
    /* It had not started. */
  }
  hum = null;
  wokenAt = 0;
  /* Not on a phone, where an output put to sleep may not start again without a touch. */
  if (!PHONE) void context?.suspend().catch(() => {});
}

/** Wake the output and keep it awake for a while. */
function wake() {
  const ctx = output();
  if (!ctx) return;
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(sleep, STAY_AWAKE_MS);
  if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  if (hum) return;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = (Math.random() * 2 - 1) * HUM_LEVEL;
  hum = ctx.createBufferSource();
  hum.buffer = buffer;
  hum.loop = true;
  /* Past the volume control: the output is kept awake whether or not the voice is muted. */
  hum.connect(ctx.destination);
  hum.start();
  wokenAt = performance.now();
}

/** Resolves once the output has been awake long enough to play a sound from its first moment. */
function awake() {
  wake();
  const left = wokenAt ? LEAD_IN_MS - (performance.now() - wokenAt) : 0;
  return left > 0 ? wait(left) : Promise.resolve();
}

/** Whether the context is running, giving it a moment to start if it was suspended. */
async function running(ctx: AudioContext) {
  if (ctx.state === 'running') return true;
  await Promise.race([ctx.resume().catch(() => {}), wait(800)]);
  return (ctx.state as AudioContextState) === 'running';
}

function fetchClip(text: string): Promise<AudioBuffer | null> {
  const ctx = hosted ? output() : null;
  if (!ctx) return Promise.resolve(null);
  const { signal } = aborter;
  /* One at a time and in order, so the sentence about to be spoken never waits behind later ones. */
  const clip = fetching.then(async () => {
    if (signal.aborted) return null;
    try {
      const response = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal });
      if (!response.ok) return null;
      return await ctx.decodeAudioData(await response.arrayBuffer());
    } catch {
      return null;
    }
  });
  fetching = clip;
  return clip;
}

/** The audio of a sound made while thinking. */
function fillerClip(text: string): Promise<AudioBuffer | null> {
  const kept = fillerClips.get(text);
  if (kept) return kept;
  const ctx = hosted ? output() : null;
  if (!ctx) return Promise.resolve(null);
  const clip = fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
    .then(async (response) => (response.ok ? await ctx.decodeAudioData(await response.arrayBuffer()) : null))
    .catch(() => null);
  fillerClips.set(text, clip);
  /* One that failed is asked for again the next time. */
  void clip.then((buffer) => !buffer && fillerClips.delete(text));
  return clip;
}

function languageOf(text: string) {
  if (/[؀-ۿ]/.test(text)) return 'ar-SA';
  if (isSpanish(text)) return 'es-ES';
  return navigator.language.startsWith('ar') ? 'en-US' : navigator.language || 'en-US';
}

function voiceFor(lang: string) {
  const family = lang.slice(0, 2).toLowerCase();
  const voices = synth!.getVoices().filter((v) => v.lang.toLowerCase().startsWith(family));
  const score = (v: SpeechSynthesisVoice) =>
    (MALE.test(v.name) ? 8 : FEMALE.test(v.name) ? -8 : 0) + (NATURAL.test(v.name) ? 4 : 0) + (v.lang.replace('_', '-') === lang ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a))[0];
}

/** Speak with the browser's synthesiser; resolves when it has finished or given up. */
function synthesise(text: string, isCurrent: () => boolean, onStart: () => void) {
  return new Promise<void>((resolve) => {
    if (!synth) return resolve();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = languageOf(text);
    const voice = voiceFor(utterance.lang);
    if (voice) utterance.voice = voice;
    /* A voice we can't tell is a man's is lowered a little. */
    if (!voice || !MALE.test(voice.name)) utterance.pitch = 0.8;
    utterance.rate = 1.03 * speed;
    /* A synthesiser that never starts must not leave the character waiting forever. */
    const watchdog = setTimeout(() => {
      if (isCurrent()) synth.cancel();
      resolve();
    }, START_TIMEOUT_MS);
    /* Online voices report a start before any sound has arrived; the first word they report is the sound itself. */
    let begun = false;
    const begin = () => {
      if (begun) return;
      begun = true;
      clearTimeout(watchdog);
      setTimeout(onStart, voiceSettings.get().delay);
    };
    let early: ReturnType<typeof setTimeout> | undefined;
    utterance.onstart = () => {
      clearTimeout(watchdog);
      early = setTimeout(begin, 200);
    };
    utterance.onboundary = () => {
      clearTimeout(early);
      begin();
    };
    utterance.onend = utterance.onerror = () => {
      clearTimeout(watchdog);
      clearTimeout(early);
      resolve();
    };
    /* Held on the function so the browser can't collect it mid-speech and drop its end event. */
    synthesise.holding = utterance;
    synth.speak(utterance);
  });
}
synthesise.holding = null as SpeechSynthesisUtterance | null;

/**
 * Play a clip. `onStart` is called when its sound can be heard, with its
 * length in seconds. Resolves true when it played to the end, false when it
 * was cut short.
 */
/*
 * A touch lets the sound out. The output is made and started inside the
 * first one, and on a phone started again inside any later one when the
 * phone has taken it away meanwhile, so every touch is listened for and not
 * only the first. The voice is then fetched for what was waiting to be said.
 */
const TOUCHES = ['pointerup', 'mousedown', 'keydown', 'touchend'] as const;
function released() {
  const free = () => {
    if (!enabled || !touched()) return;
    /* On a computer an output that went to sleep by itself is left asleep until there is something to say. */
    const stopped = context !== null && context.state !== 'running';
    if (!context || (stopped && (PHONE || unheard || current !== null))) wake();
    if (!unheard) return;
    setUnheard(false);
    waited = false;
    if (unfetched) for (const line of queue) line.audio = fetchClip(line.text);
    unfetched = false;
    onTouch?.();
  };
  /* Some browsers count the touch only once its event has been handled. */
  if (touched()) free();
  else setTimeout(free, 0);
}
TOUCHES.forEach((type) => window.addEventListener(type, released, true));
/* When the phone hands the output back (the call is over, the page is in front again) it is started again, if the phone lets it. */
document.addEventListener('visibilitychange', () => {
  if (PHONE && !document.hidden && enabled && context && context.state !== 'running') void context.resume().catch(() => {});
});

function playClip(ctx: AudioContext, buffer: AudioBuffer, onStart: (seconds: number) => void) {
  return new Promise<boolean>((resolve) => {
    const source = ctx.createBufferSource();
    const volume = ctx.createGain();
    source.buffer = buffer;
    source.connect(volume);
    volume.connect(master!);

    const lead = 0.03;
    /* What the output reports of its own delay, and what the user has added for headphones that play later still. */
    const late = (ctx.outputLatency || ctx.baseLatency || 0) * 1000 + voiceSettings.get().delay;
    let told = false;
    const tell = () => {
      if (told) return;
      told = true;
      onStart(buffer.duration);
    };
    const telling = setTimeout(tell, lead * 1000 + late);
    /* His mouth is told when the clip will be heard, which is when its line is shown. */
    const hushed = loudness.begin(buffer, performance.now() + lead * 1000 + late);
    let done = false;
    const finish = (played: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(telling);
      clearTimeout(watchdog);
      if (playing === mine) playing = null;
      /* A clip shorter than the delay still gets its line shown. */
      if (played) tell();
      resolve(played);
    };
    /* Should the output stall, the line still ends. */
    const watchdog = setTimeout(() => finish(true), (lead + buffer.duration) * 1000 + late + 1500);
    const mine = {
      stop() {
        source.onended = null;
        try {
          volume.gain.setTargetAtTime(0, ctx.currentTime, FADE_SECONDS / 4);
          source.stop(ctx.currentTime + FADE_SECONDS);
        } catch {
          /* It had not started. */
        }
        hushed();
        finish(false);
      },
    };
    playing = mine;
    source.onended = () => finish(true);
    source.start(ctx.currentTime + lead);
  });
}

/**
 * Make a sound while he thinks. Nothing happens if he is already speaking,
 * or if the answer arrives (`off`) before the sound is ready.
 */
function fill(text: string, onSound: (seconds: number) => void, off: () => boolean) {
  if (filler || current || queue.length > 0 || held) return;
  const ctx = output();
  if (!ctx) return;
  let dropped = false;
  const mine: Filling = {
    sounding: false,
    over: Promise.resolve(),
    drop() {
      dropped = true;
      if (!mine.sounding) return;
      fillerCutAt = performance.now();
      playing?.stop();
    },
  };
  const stale = () => dropped || off() || current !== null || !canSound();
  const sound = async () => {
    const clip = await fillerClip(text);
    if (!clip || stale()) return;
    await awake();
    if (stale() || !(await running(ctx)) || stale()) return;
    mine.sounding = true;
    await playClip(ctx, clip, onSound);
  };
  filler = mine;
  mine.over = sound().finally(() => {
    if (filler === mine) filler = null;
  });
}

/** Cut off the line being said, without moving on to the next. */
function interrupt() {
  if (!current) return;
  current.cancel();
  current = null;
  playing?.stop();
  synth?.cancel();
}

/** Go back to an earlier line and carry on from there. */
function restart(from: number) {
  interrupt();
  queue.unshift(...done.splice(from));
  if (!held) void next();
}

async function next() {
  if (held) return;
  const line = queue.shift();
  if (!line) {
    playAs('auto');
    current = null;
    done = [];
    waiters.splice(0).forEach((resolve) => resolve());
    return;
  }
  let cancelled = false;
  let skip = () => {};
  const mine = {
    line,
    cancel() {
      cancelled = true;
      skip();
    },
  };
  current = mine;
  done.push(line);
  const isCurrent = () => current === mine && !cancelled;
  if (line.before) {
    line.before();
    /* Time for the screen to arrive at what is spoken of next. Nothing has been said yet when it is the very first line. */
    if (gap > 0 && done.length > 1) {
      await new Promise<void>((resolve) => {
        skip = resolve;
        setTimeout(resolve, gap);
      });
      skip = () => {};
    }
  }
  /*
   * The voice is on, but the page has not been touched since it loaded, so
   * the browser would keep him silent: say so on the screen and wait a while
   * for the touch, so that the first words are heard and not only shown.
   */
  if (enabled && !touched() && isCurrent()) {
    setUnheard(true);
    unfetched = true;
    if (!waited) {
      await new Promise<void>((resolve) => {
        skip = resolve;
        onTouch = resolve;
        setTimeout(resolve, TOUCH_WAIT_MS);
      });
      skip = () => {};
      onTouch = null;
      if (touched()) line.audio = fetchClip(line.text);
      else waited = true;
    }
  }
  const estimate = readingSeconds(line.text);
  let started = false;
  const start = (seconds: number | null) => {
    if (started || !isCurrent()) return;
    started = true;
    line.onStart?.(seconds ?? estimate);
  };

  const clip = await line.audio;
  /* A sound he is making while thinking is let finish, with a breath after it; one not yet begun is dropped. */
  if (filler && isCurrent()) {
    if (filler.sounding) {
      await filler.over;
      await wait(AFTER_FILLER_MS);
    } else filler.drop();
  }
  if (isCurrent() && canSound()) await awake();
  /*
   * The voice is there but the output will not start. A phone lets it start
   * only inside a touch, and takes it away at a call, at the lock screen or
   * while it listens. Say so on the screen and wait for that touch, as before
   * the first one, or for the output to come back by itself.
   */
  const blocked = context;
  if (blocked && clip && isCurrent() && canSound() && !(await running(blocked)) && isCurrent()) {
    setUnheard(true);
    if (!waited) {
      await new Promise<void>((resolve) => {
        const back = () => blocked.state === 'running' && resolve();
        blocked.addEventListener('statechange', back);
        skip = resolve;
        onTouch = resolve;
        setTimeout(resolve, TOUCH_WAIT_MS);
        void Promise.resolve().then(back);
      });
      skip = () => {};
      onTouch = null;
      if (blocked.state !== 'running') waited = true;
    }
  }
  if (isCurrent()) {
    const ctx = context;
    if (clip) playAs('playback');
    const played = clip && ctx && (await running(ctx)) && isCurrent() ? await playClip(ctx, clip, start) : false;
    if (played) setUnheard(false);
    /* From here the words are said, if at all, by a voice the page cannot measure. */
    if (!played && !started && isCurrent()) loudness.unknown();
    if (!played && !started && isCurrent() && canSound()) await synthesise(line.text, isCurrent, () => start(null));
    /* His own voice was there and could not be played, so the browser's spoke instead: worth knowing as well. */
    if (clip && !played && started && isCurrent()) report('browser voice');
    /* Nothing could be heard (muted, or no voice at all): let the line pass at reading pace. */
    if (!started && isCurrent()) {
      if (enabled) report(!touched() ? 'not touched yet' : !hosted ? 'no voice of the browser' : !clip ? 'no clip' : 'output not running');
      start(null);
      await new Promise<void>((resolve) => {
        skip = resolve;
        setTimeout(resolve, estimate * 1000);
      });
    }
  }
  if (current === mine) void next();
}

export const speaker = {
  supported: true,

  speak(sentence: string, onStart?: (seconds: number) => void, before?: () => void) {
    const text = sentence.trim();
    if (!text) return;
    /* Waking the output now gives it the time the audio takes to arrive. */
    wake();
    queue.push({ text, audio: fetchClip(text), onStart, before });
    if (!current) void next();
  },

  /** Fall silent where it is. The line cut off is said again from its start on `resume`. */
  hold() {
    if (held) return;
    held = true;
    if (current) restart(done.length - 1);
  },

  resume() {
    if (!held) return;
    held = false;
    if (!current) void next();
  },

  /** Say the part before this one again, or this one from its start when it is the first. */
  back() {
    const starts = done.flatMap((line, index) => (line.before ? [index] : []));
    /* While waiting, the line to come is not among those taken up; when it opens a part, the one before it is the last begun. */
    const opening = !current && Boolean(queue[0]?.before);
    restart((opening ? starts.at(-1) : (starts.at(-2) ?? starts.at(-1))) ?? 0);
  },

  /** Leave the rest of this part unsaid and go on to the next. */
  skip() {
    if (current) interrupt();
    else queue.shift();
    while (queue.length > 0 && !queue[0].before) queue.shift();
    if (!held) void next();
  },

  /** How long to pause before each new part. */
  setGap(ms: number) {
    gap = Math.max(0, ms);
  },

  stop() {
    aborter.abort();
    aborter = new AbortController();
    fetching = Promise.resolve();
    queue = [];
    done = [];
    held = false;
    filler?.drop();
    if (!current) return;
    current.cancel();
    current = null;
    playing?.stop();
    synth?.cancel();
    waiters.splice(0).forEach((resolve) => resolve());
  },

  idle() {
    if (!current && !held) return Promise.resolve();
    return new Promise<void>((resolve) => waiters.push(resolve));
  },

  /** Wake the audio output ahead of a reply, so that it is ready by the first word. */
  wake,

  /** Fill the wait for an answer with a sound or two. Only the server's voice does this, and only when it can be heard. */
  waiting(heard: string, onSound: (seconds: number) => void) {
    if (!hosted || !canSound() || !voiceSettings.get().fill || performance.now() - fillerCutAt < QUIET_AFTER_CUT_MS) return () => {};
    let off = false;
    const plan = fillersFor(heard);
    /* Each is fetched ahead of its moment: the first now, the next as the one before it sounds. */
    if (plan[0]) void fillerClip(plan[0].text);
    const timers = plan.map(({ afterMs, text }, index) =>
      setTimeout(() => {
        if (off) return;
        fill(text, onSound, () => off);
        if (plan[index + 1]) void fillerClip(plan[index + 1].text);
      }, afterMs),
    );
    return () => {
      off = true;
      timers.forEach(clearTimeout);
    };
  },

  /**
   * Whether the voice is sound this page plays itself. The browser can
   * then take it back out of what the microphone hears, which it cannot do
   * for its built-in synthesiser.
   */
  isHosted: () => hosted,

  isEnabled: () => enabled,

  /** The voice is on and has something to say, but the browser keeps it silent until the page is touched. */
  isUnheard: () => unheard,
  /** Whether this is a phone whose silent switch the voice can be played past. */
  canBeLoud,

  setEnabled(on: boolean) {
    enabled = on;
    if (!on) setUnheard(false);
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    /* Muting silences what is playing but lets the lines, and so the subtitles, carry on. */
    if (master && context) master.gain.setTargetAtTime(on ? 1 : 0, context.currentTime, 0.01);
    if (!on) synth?.cancel();
    listeners.forEach((listener) => listener());
  },

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
} satisfies VoiceOutput & Record<string, unknown>;
