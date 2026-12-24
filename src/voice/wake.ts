import { assistant } from '../core/assistant';
import { session } from '../core/session';
import { conversation } from './conversation';
import { fetchDetectorFiles } from './ears';
import { beforeListening } from './microphone';
import { voiceSettings } from './settings';
import { speaker } from './speaker';

/**
 * The wake word: while the page is open, a small model listens for a
 * phrase and, on hearing it, unmutes the assistant, clears the screens in
 * front of it and starts listening, so a conversation can begin without a
 * click.
 *
 * It all runs here in the browser. The microphone's sound goes through
 * three small openWakeWord models (see server/wake.ts for the files), 80
 * milliseconds at a time: sound to spectrogram, spectrogram to speech
 * features, and the last second and a half of features to a score for the
 * phrase. No audio leaves the machine and nothing is sent to the language
 * model until the phrase has been heard and the user speaks.
 *
 * The models run on the same runtime as the voice detector in `ears.ts`.
 */

export interface WakeState {
  /**
   * off: not switched on, or not possible here. starting: loading.
   * listening: the phrase will be heard. waiting: the browser will not let
   * sound run until the page has been clicked once. blocked: no microphone
   * permission. failed: the models could not be loaded. resting: on a
   * phone, it has let go of the microphone while the assistant listens or
   * speaks, and takes it back when all is quiet.
   */
  status: 'off' | 'starting' | 'listening' | 'waiting' | 'blocked' | 'failed' | 'resting';
  /** The words to say. */
  phrase: string;
}

/** The models were trained on sound at this rate, taken this many samples at a time. */
const RATE = 16000;
const CHUNK = 1280;
/** Extra sound before each chunk, so the spectrogram's frames line up across chunks. */
const OVERLAP = 480;
const MEL_BINS = 32;
/** Each chunk gives this many spectrogram frames; the features are computed over a window of them. */
const FRAMES_PER_CHUNK = 8;
const MEL_WINDOW = 76;
const FEATURE_SIZE = 96;
/** How many feature vectors the phrase model looks at: about a second and a half. */
const FEATURE_WINDOW = 16;
/** How sure the model must be, from 0 to 1. Its makers' default. */
const THRESHOLD = 0.5;
/** Scores right after starting come from a history that is not real sound, so they are ignored. */
const SETTLE_CHUNKS = 6;
/** After the phrase, nothing counts for this long, so one saying of it wakes once. */
const COOLDOWN_MS = 2500;
/** If the page falls this many chunks behind, it lets them go and catches up. */
const MOST_WAITING = 8;

/**
 * A phone gives its microphone to one listener at a time. There the wake
 * word has it only while nothing else is listening and nothing is being
 * said: it lets go before the recogniser starts and takes it back when all
 * has been quiet for a moment. The models and the sound graph are kept
 * meanwhile, so only the microphone itself comes and goes.
 */
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
/** Whether this browser can listen for the phrase at all. */
const possible = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode === 'function';
const MICROPHONE = { audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } };
/** How long all must have been quiet before a phone's microphone is taken back, and how long the recogniser is given to get it after the phrase. */
const BACK_AFTER_MS = 1500;
const HANDOVER_MS = 250;

const WORKLET = `
class WakeChunks extends AudioWorkletProcessor {
  constructor() { super(); this.chunk = new Float32Array(${CHUNK}); this.at = 0; }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (input) for (let i = 0; i < input.length; i++) {
      this.chunk[this.at++] = input[i];
      if (this.at === ${CHUNK}) { this.port.postMessage(this.chunk.slice()); this.at = 0; }
    }
    return true;
  }
}
registerProcessor('wake-chunks', WakeChunks);`;

let state: WakeState = { status: 'off', phrase: '' };
const listeners = new Set<() => void>();
function set(patch: Partial<WakeState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/** What is running, so it can all be let go of. Bumped generation marks a start that was overtaken by a stop. */
let generation = 0;
let stream: MediaStream | null = null;
let context: AudioContext | null = null;
let lastWoke = 0;
/** The microphone's place in the sound graph, and the node its sound goes to, for letting go of it and taking it back. */
let source: MediaStreamAudioSourceNode | null = null;
let chunks: AudioWorkletNode | null = null;
/** Tells the judging that sound was missed, so its history starts again. */
let afterGap: (() => void) | null = null;
let resting = false;
let taking = false;
let backTimer: ReturnType<typeof setTimeout> | undefined;
/** The highest score lately and how long a chunk takes to judge, for diagnosis. */
const stats = { peak: 0, ms: 0, chunks: 0 };

function release() {
  clearTimeout(backTimer);
  resting = false;
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  source = null;
  chunks = null;
  afterGap = null;
  void context?.close().catch(() => {});
  context = null;
}

/** Nothing is listening and nothing is being said or worked out, with the page in front: the microphone is free. */
const quiet = () => {
  const { mood } = assistant.getState();
  return !document.hidden && !conversation.getState().live && !conversation.getState().armed && mood !== 'listening' && mood !== 'thinking' && mood !== 'speaking';
};

/** On a phone: hand the microphone over. */
function letGo() {
  if (!PHONE || resting || !stream) return;
  resting = true;
  stream.getTracks().forEach((track) => track.stop());
  stream = null;
  source?.disconnect();
  source = null;
  set({ status: 'resting' });
}

/** And take it back. */
async function takeBack() {
  if (!resting || taking || !context || !chunks) return;
  const mine = generation;
  taking = true;
  try {
    const tracks = await navigator.mediaDevices.getUserMedia(MICROPHONE);
    if (mine !== generation || !resting || !quiet() || !context || !chunks) return void tracks.getTracks().forEach((track) => track.stop());
    stream = tracks;
    source = context.createMediaStreamSource(tracks);
    source.connect(chunks);
    afterGap?.();
    resting = false;
    void context.resume().catch(() => {});
    set({ status: context.state === 'running' ? 'starting' : 'waiting' });
  } catch (error) {
    console.warn('[wake] the microphone did not come back', error);
    if (mine !== generation) return;
    generation++;
    release();
    set({ status: 'blocked' });
  } finally {
    taking = false;
  }
}

/** On a phone, follow what the assistant is doing: let go as soon as it listens or speaks, take back once all has been quiet a moment. */
function share() {
  if (!PHONE || state.status === 'off') return;
  clearTimeout(backTimer);
  if (!quiet()) letGo();
  else if (resting) backTimer = setTimeout(() => quiet() && void takeBack(), BACK_AFTER_MS);
}

/** A soft two-note sound, to say the phrase was heard. */
function chime(ctx: AudioContext) {
  const now = ctx.currentTime;
  [660, 880].forEach((pitch, index) => {
    const tone = ctx.createOscillator();
    const level = ctx.createGain();
    tone.frequency.value = pitch;
    const at = now + index * 0.11;
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(0.12, at + 0.02);
    level.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
    tone.connect(level).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.25);
  });
}

/** The phrase was heard. */
function woke() {
  lastWoke = Date.now();
  if (!speaker.isEnabled()) speaker.setEnabled(true);
  session.closeScreens();
  if (assistant.getState().mood === 'sleepy') assistant.setMood('idle');
  assistant.react('surprised', 600);
  if (context) chime(context);
  /* A page in the background can ask to be brought forward; most browsers only flash the tab. */
  window.focus();
  if (!PHONE) return void conversation.start();
  /* There the recogniser needs the microphone to itself, so it is handed over first. */
  letGo();
  setTimeout(() => conversation.start(), HANDOVER_MS);
}

/** Nothing is judged while the user is already being listened to; they have the assistant's ear. */
const busy = () => conversation.getState().live || conversation.getState().armed;

async function start() {
  const mine = ++generation;
  set({ status: 'starting' });
  let tracks: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  const current = () => mine === generation;
  try {
    const described = await fetch('/api/wake');
    if (!described.ok) throw new Error(`The wake word is not available (${described.status}).`);
    const { phrase, files } = (await described.json()) as { phrase: string; files: [string, string, string] };
    if (current()) set({ phrase });

    try {
      tracks = await navigator.mediaDevices.getUserMedia(MICROPHONE);
    } catch (error) {
      if (current()) set({ status: 'blocked' });
      console.warn('[wake] no microphone', error);
      return;
    }

    const [bytes, { ort }] = await Promise.all([
      Promise.all(
        files.map(async (name) => {
          const response = await fetch(`/api/wake/${encodeURIComponent(name)}`);
          if (!response.ok) throw new Error(`${name}: ${response.status}`);
          return new Uint8Array(await response.arrayBuffer());
        }),
      ),
      fetchDetectorFiles().then(() => import('@ricky0123/vad-web/dist/real-time-vad')),
    ]);
    ort.env.wasm.wasmPaths = '/vad/';
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    const [toMel, toFeatures, toScore] = await Promise.all(bytes.map((model) => ort.InferenceSession.create(model, { executionProviders: ['wasm'] })));

    ctx = new AudioContext({ sampleRate: RATE });
    if (ctx.sampleRate !== RATE) throw new Error(`This browser gave sound at ${ctx.sampleRate} Hz, not the ${RATE} the models need.`);
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
    if (!current()) return;
    const node = new AudioWorkletNode(ctx, 'wake-chunks', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    const input = ctx.createMediaStreamSource(tracks);
    input.connect(node);
    /* A node is only run while it leads to the output, so it is given a silent way there. */
    const silent = ctx.createGain();
    silent.gain.value = 0;
    node.connect(silent).connect(ctx.destination);

    /* The rolling history each model looks back over. */
    let sound = new Float32Array(0);
    const mels = new Float32Array(MEL_WINDOW * MEL_BINS).fill(1);
    const features = new Float32Array(FEATURE_WINDOW * FEATURE_SIZE);
    let settled = 0;
    let waiting = 0;
    let skipped = false;
    let judging: Promise<void> = Promise.resolve();

    const judge = async (chunk: Float32Array) => {
      const began = performance.now();
      /* The models were trained on 16-bit sample values, not on fractions of one. */
      const scaled = new Float32Array(Math.min(sound.length, OVERLAP) + CHUNK);
      scaled.set(sound.subarray(Math.max(0, sound.length - OVERLAP)));
      for (let i = 0; i < CHUNK; i++) scaled[scaled.length - CHUNK + i] = chunk[i] * 32767;
      sound = scaled;

      const mel = await toMel.run({ [toMel.inputNames[0]]: new ort.Tensor('float32', scaled, [1, scaled.length]) });
      const frames = mel[toMel.outputNames[0]].data as Float32Array;
      const fresh = Math.min(frames.length, FRAMES_PER_CHUNK * MEL_BINS);
      mels.copyWithin(0, fresh);
      for (let i = 0; i < fresh; i++) mels[mels.length - fresh + i] = frames[frames.length - fresh + i] / 10 + 2;

      const embedded = await toFeatures.run({ [toFeatures.inputNames[0]]: new ort.Tensor('float32', mels, [1, MEL_WINDOW, MEL_BINS, 1]) });
      features.copyWithin(0, FEATURE_SIZE);
      features.set((embedded[toFeatures.outputNames[0]].data as Float32Array).subarray(0, FEATURE_SIZE), features.length - FEATURE_SIZE);

      const scored = await toScore.run({ [toScore.inputNames[0]]: new ort.Tensor('float32', features, [1, FEATURE_WINDOW, FEATURE_SIZE]) });
      const score = (scored[toScore.outputNames[0]].data as Float32Array)[0];
      stats.ms = performance.now() - began;
      stats.chunks++;
      if (++settled <= SETTLE_CHUNKS) return;
      stats.peak = Math.max(stats.peak, score);
      if (score >= THRESHOLD && Date.now() - lastWoke > COOLDOWN_MS && current() && !busy()) woke();
    };

    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (!current() || resting) return;
      if (state.status !== 'listening') set({ status: 'listening' });
      if (busy() || waiting >= MOST_WAITING) {
        skipped = true;
        return;
      }
      /* After a gap the history no longer runs up to now, so it starts again. */
      if (skipped) {
        skipped = false;
        sound = new Float32Array(0);
        mels.fill(1);
        features.fill(0);
        settled = 0;
      }
      waiting++;
      judging = judging
        .then(() => judge(event.data))
        .catch((error) => console.warn('[wake]', error))
        .finally(() => void waiting--);
    };

    if (!current()) return;
    stream = tracks;
    context = ctx;
    source = input;
    chunks = node;
    afterGap = () => void (skipped = true);
    tracks = null;
    ctx = null;
    /* Without a click on the page since it loaded, some browsers hold sound back until there is one. */
    if (context.state !== 'running') {
      set({ status: 'waiting' });
      const resume = () => void context?.resume();
      window.addEventListener('pointerdown', resume, { once: true });
      window.addEventListener('keydown', resume, { once: true });
      void context.resume().catch(() => {});
    }
    /* Ready in the middle of a conversation: the microphone is the recogniser's for now. */
    share();
  } catch (error) {
    console.warn('[wake] could not start', error);
    if (current()) set({ status: 'failed' });
  } finally {
    /* Whatever was opened by a start that did not finish. */
    tracks?.getTracks().forEach((track) => track.stop());
    void ctx?.close().catch(() => {});
  }
}

function stop() {
  generation++;
  release();
  set({ status: 'off' });
}

/** Follow the setting: listen while it is on, wherever that is possible. */
function follow() {
  const wanted = voiceSettings.get().wake && possible;
  if (wanted && state.status === 'off') void start();
  else if (!wanted && state.status !== 'off') stop();
}

voiceSettings.subscribe(follow);
follow();
if (PHONE) {
  conversation.subscribe(share);
  assistant.subscribe(share);
  document.addEventListener('visibilitychange', share);
  beforeListening.add(letGo);
  /* The sound graph may only run again once the page has been touched. */
  window.addEventListener('pointerdown', () => !resting && context && context.state !== 'running' && void context.resume().catch(() => {}));
}

export const wake = {
  /** Whether this browser can listen for the phrase at all. */
  available: possible,
  /** On a phone it takes turns with the recogniser for the microphone, which is less sure than on a computer. */
  phone: PHONE,
  getState: () => state,
  /** For looking into why it did or did not wake: the highest score since loading, and the time one chunk takes. */
  stats: () => ({ ...stats }),

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Try again after a failure, or after the microphone has been allowed. */
  retry() {
    if (state.status === 'blocked' || state.status === 'failed') {
      state = { ...state, status: 'off' };
      follow();
    }
  },
};
