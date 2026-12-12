import type { VoiceOutput } from '../core/assistant';

/**
 * Speech output. When the server has a hosted voice (ElevenLabs), each
 * sentence is fetched from it as audio and played; otherwise, or whenever
 * that fails, the browser's built-in synthesiser speaks it with the most
 * natural man's voice it has.
 *
 * It also keeps time for the subtitles: every line reports the moment it
 * starts and how long it lasts. While muted, lines pass silently at reading
 * pace, so the subtitles carry on.
 */

const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
const STORAGE_KEY = 'companion.voice';
const START_TIMEOUT_MS = 5000;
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
  /** The hosted voice's audio for this line, fetched as soon as the line is queued; null when there is none. */
  audio: Promise<string | null>;
  onStart?: (seconds: number) => void;
}

let queue: Line[] = [];
/** What is being spoken now, and how to cut it short. */
let current: { line: Line; cancel(): void } | null = null;
let waiters: (() => void)[] = [];
const listeners = new Set<() => void>();
const player = new Audio();

/* Browsers stay silent until the first click or key press. */
const canSound = () => enabled && !(navigator.userActivation && !navigator.userActivation.hasBeenActive);

async function fetchAudio(text: string): Promise<string | null> {
  if (!hosted || !canSound()) return null;
  try {
    const response = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!response.ok) return null;
    return URL.createObjectURL(await response.blob());
  } catch {
    return null;
  }
}

function languageOf(text: string) {
  if (/[؀-ۿ]/.test(text)) return 'ar-SA';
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
    utterance.onstart = () => {
      clearTimeout(watchdog);
      onStart();
    };
    utterance.onend = utterance.onerror = () => {
      clearTimeout(watchdog);
      resolve();
    };
    /* Held on the function so the browser can't collect it mid-speech and drop its end event. */
    synthesise.holding = utterance;
    synth.speak(utterance);
  });
}
synthesise.holding = null as SpeechSynthesisUtterance | null;

/** Play fetched audio; resolves true when it played to the end, false when it could not play. */
function play(url: string, onStart: (seconds: number | null) => void) {
  return new Promise<boolean>((resolve) => {
    player.onplaying = () => onStart(Number.isFinite(player.duration) ? player.duration : null);
    player.onended = () => resolve(true);
    player.onerror = () => resolve(false);
    player.src = url;
    player.play().catch(() => resolve(false));
  }).finally(() => URL.revokeObjectURL(url));
}

async function next() {
  const line = queue.shift();
  if (!line) {
    current = null;
    waiters.splice(0).forEach((resolve) => resolve());
    return;
  }
  let cancelled = false;
  let wake = () => {};
  const mine = {
    line,
    cancel() {
      cancelled = true;
      wake();
    },
  };
  current = mine;
  const isCurrent = () => current === mine && !cancelled;
  const estimate = readingSeconds(line.text);
  let started = false;
  const start = (seconds: number | null) => {
    if (started || !isCurrent()) return;
    started = true;
    line.onStart?.(seconds ?? estimate);
  };

  const url = await line.audio;
  if (!isCurrent()) {
    if (url) URL.revokeObjectURL(url);
  } else {
    const played = url ? await play(url, start) : false;
    if (!played && !started && isCurrent() && canSound()) await synthesise(line.text, isCurrent, () => start(null));
    /* Nothing could be heard (muted, or no voice at all): let the line pass at reading pace. */
    if (!started && isCurrent()) {
      start(null);
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, estimate * 1000);
      });
    }
  }
  if (current === mine) void next();
}

export const speaker = {
  supported: true,

  speak(sentence: string, onStart?: (seconds: number) => void) {
    const text = sentence.trim();
    if (!text) return;
    queue.push({ text, audio: fetchAudio(text), onStart });
    if (!current) void next();
  },

  stop() {
    for (const line of queue) void line.audio.then((url) => url && URL.revokeObjectURL(url));
    queue = [];
    if (!current) return;
    current.cancel();
    current = null;
    player.pause();
    synth?.cancel();
    waiters.splice(0).forEach((resolve) => resolve());
  },

  idle() {
    if (!current) return Promise.resolve();
    return new Promise<void>((resolve) => waiters.push(resolve));
  },

  isEnabled: () => enabled,

  setEnabled(on: boolean) {
    enabled = on;
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    /* Muting silences what is playing but lets the lines, and so the subtitles, carry on. */
    player.muted = !on;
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
