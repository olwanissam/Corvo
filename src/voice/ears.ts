/**
 * An open microphone that can tell a voice from other sound, so that the
 * user can speak over the assistant and be heard at once.
 *
 * The microphone is opened with the browser's echo cancellation, which
 * takes the sound this page is playing back out of what it hears, and the
 * Silero voice activity detector runs on the result in the browser. No
 * audio leaves the machine from here: the detector only says "a voice
 * started" and "it stopped". The words still come from the speech
 * recogniser in `listener.ts`.
 *
 * The detector (a two-megabyte model and the runtime for it) is fetched
 * the first time it is needed, from this app's own server.
 */

import { voiceSettings } from './settings';

/** Where the detector's files are served from; see `vite.config.ts`. */
const ASSETS = '/vad/';
/**
 * How sure the detector must be that a frame is speech. Stricter than its
 * default, because a false alarm here cuts the assistant off mid-sentence.
 */
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
/* Stricter still on a phone, whose loudspeaker sits beside its microphone: more of his own voice gets back in. */
const SPEECH = PHONE ? 0.75 : 0.6;
const NOT_SPEECH = 0.4;
/** This much speech must be heard before it counts as someone talking, so that a cough or a door does not. */
const CONFIRM_MS = PHONE ? 400 : 250;
/** A voice is taken to have stopped after this much quiet. */
const RELEASE_MS = 500;
/** How often starting the detector is tried before it is given up for this reply, and the wait between tries. One request that fails on the way should not leave a whole reply that cannot be spoken over. */
const TRIES = 3;
const TRY_AGAIN_MS = 700;
/** The microphone was refused or is not there: asking again would only put the browser's question to the user again. */
const REFUSED = ['NotAllowedError', 'NotFoundError', 'SecurityError'];

/** What the detector fetches as it starts: its model, its audio worklet, and the runtime that executes the model. */
const WORKLET = 'vad.worklet.bundle.min.js';
const FILES = ['silero_vad_v5.onnx', WORKLET, 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

/** A page not served over HTTPS (or from localhost) gets no microphone at all. */
const possible = window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode === 'function';
/**
 * Whether the detector may be used here. A computer keeps a microphone open
 * for it beside the speech recogniser. A phone gives its microphone to one
 * listener at a time, so there it is an experiment the user switches on:
 * the detector has the microphone only while the assistant answers, and
 * lets go of it before the recogniser starts (see `conversation.ts`).
 */
const available = () => possible && (!PHONE || voiceSettings.get().overPhone);

/* An iPhone hears through the microphone only when the page's sound is of the kind that both plays and records. */
const audioSession = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
function sessionAs(kind: 'play-and-record' | 'auto') {
  if (!PHONE || !audioSession) return;
  try {
    if (audioSession.type !== kind) audioSession.type = kind;
  } catch {
    /* Not a kind this phone knows. */
  }
}

interface Detector {
  destroy(): Promise<void>;
}

let stream: MediaStream | null = null;
let detector: Detector | null = null;
/** Bumped by every open and close, so that an opening overtaken by a close cleans up after itself. */
let generation = 0;
let opening: Promise<boolean> | null = null;
let voiced = false;
const listeners = new Set<() => void>();
/** The sound graph the detector runs on. Kept here, so that it can be started again and looked at. */
let context: AudioContext | null = null;
/** Why the last opening failed, or had to be done the second way, in the browser's own few words. */
let problem = '';
/** The detector is running in the page itself, the second way, because the file it normally runs in could not be loaded. */
let plain = false;
/** How much sound the detector has been through since it was last asked, and the most it took any of it for speech (0 to 1). */
let frames = 0;
let peak = 0;

let fetched: Promise<void> | null = null;

/**
 * The detector's code, which is a file of its own. Asked for twice it is
 * fetched once; a fetch that failed is forgotten, so the next asking tries
 * again.
 */
let library: Promise<typeof import('@ricky0123/vad-web/dist/real-time-vad')> | null = null;
export function loadDetector() {
  library ??= import('@ricky0123/vad-web/dist/real-time-vad').catch((error: unknown) => {
    library = null;
    throw error;
  });
  return library;
}

/**
 * Bring the detector's files into the browser's cache, trying each twice.
 * The detector then starts from the cache. Left to fetch them itself it
 * gives up for good, until the page is reloaded, if any one request fails.
 */
export function fetchDetectorFiles() {
  fetched ??= Promise.all(
    FILES.map(async (name) => {
      for (let attempt = 1; ; attempt++) {
        try {
          const response = await fetch(ASSETS + name);
          if (!response.ok) throw new Error(`${name}: ${response.status}`);
          await response.arrayBuffer();
          return;
        } catch (error) {
          /* The detector can do without this one file (see `open`), so its loss is not the end of the attempt. */
          if (attempt === 2 && name === WORKLET) return;
          if (attempt === 2) throw error;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }
    }),
  ).then(
    () => {},
    (error) => {
      /* Not kept, so the next conversation tries again. */
      fetched = null;
      throw error;
    },
  );
  return fetched;
}

/** An error in a few plain words, for the log. */
const words = (error: unknown) => (error instanceof Error ? `${error.name} ${error.message}` : String(error)).replace(/[^\w -]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 70);

function release(tracks: MediaStream | null, vad: Detector | null, sound: AudioContext | null) {
  tracks?.getTracks().forEach((track) => track.stop());
  void (vad ? vad.destroy().catch(() => {}) : Promise.resolve()).then(() => sound?.close().catch(() => {}));
}

/*
 * A browser may leave a sound graph stopped until the page is clicked or
 * typed in, and puts one to sleep when the sound device changes. Stopped, the
 * detector hears nothing and says nothing, so it is started again at the next touch.
 */
const wake = () => context?.state === 'suspended' && void context.resume().catch(() => {});
window.addEventListener('pointerdown', wake, true);
window.addEventListener('keydown', wake, true);

/*
 * That code is fetched a few seconds after the page opens, and not at the
 * first reply. Its file is named afresh by every update of the app, so a
 * page that had been open since before an update, and only then came to
 * need it, asked for a file that was no longer there: its replies could not
 * be spoken over until the page was loaded again, and nothing said so.
 */
if (available()) setTimeout(() => void loadDetector().catch(() => {}), 4000);
/* Switched on later, on a phone: fetched then, so that the first reply after it can already be spoken over. */
voiceSettings.subscribe(() => PHONE && available() && void loadDetector().catch(() => {}));

export const ears = {
  /** Whether the detector may be used here, now. */
  get available() {
    return available();
  },
  /** A phone that could run it: the experiment can be offered. */
  offered: PHONE && possible,
  /** Here the microphone goes to one listener at a time. */
  phone: PHONE,

  /** Open the microphone and start listening for a voice. Resolves false when that cannot be done. */
  open(): Promise<boolean> {
    if (!available()) return Promise.resolve(false);
    if (opening) return opening;
    const mine = ++generation;
    const once = async (last: boolean): Promise<boolean | 'again'> => {
      let tracks: MediaStream | null = null;
      let vad: Detector | null = null;
      let sound: AudioContext | null = null;
      try {
        sessionAs('play-and-record');
        tracks = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        await fetchDetectorFiles();
        const { MicVAD } = await loadDetector();
        const held = tracks;
        const start = (processorType: 'AudioWorklet' | 'ScriptProcessor') => {
          /* Made and started here, not left to the detector, which never starts one that the browser has stopped. */
          const running = new AudioContext();
          sound = running;
          void running.resume().catch(() => {});
          running.addEventListener('statechange', () => running.state === 'suspended' && mine === generation && void running.resume().catch(() => {}));
          return MicVAD.new({
            audioContext: running,
            processorType,
            model: 'v5',
            baseAssetPath: ASSETS,
            onnxWASMBasePath: ASSETS,
            /* The microphone is this module's to open and close, not the detector's. */
            getStream: async () => held,
            pauseStream: async () => {},
            resumeStream: async () => held,
            positiveSpeechThreshold: SPEECH,
            negativeSpeechThreshold: NOT_SPEECH,
            minSpeechMs: CONFIRM_MS,
            redemptionMs: RELEASE_MS,
            preSpeechPadMs: 0,
            startOnLoad: true,
            ortConfig: (ort) => {
              ort.env.logLevel = 'error';
              /* More than one thread needs a specially isolated page, and this small model does not need them. */
              ort.env.wasm.numThreads = 1;
            },
            onFrameProcessed: (probabilities) => {
              if (mine !== generation) return;
              frames++;
              if (probabilities.isSpeech > peak) peak = probabilities.isSpeech;
            },
            onSpeechStart: () => {
              if (mine === generation) voiced = true;
            },
            onSpeechRealStart: () => {
              if (mine === generation) listeners.forEach((listener) => listener());
            },
            onSpeechEnd: () => {
              if (mine === generation) voiced = false;
            },
            onVADMisfire: () => {
              if (mine === generation) voiced = false;
            },
          });
        };
        let second = '';
        try {
          vad = await start('AudioWorklet');
        } catch (error) {
          /*
           * The detector's sound normally runs in a small file of its own,
           * loaded as it starts. Where that fails, for whatever reason, it
           * is run the older way, in the page itself, which needs no file.
           * Without this the reply simply could not be spoken over.
           */
          console.warn('[ears] the voice detector could not be started in its own file, so it runs in the page', error);
          second = words(error);
          void (sound as AudioContext | null)?.close().catch(() => {});
          sound = null;
          vad = await start('ScriptProcessor');
        }
        if (mine === generation) {
          plain = second !== '';
          problem = second;
        }
      } catch (error) {
        console.warn('[ears] the microphone or the voice detector could not be started', error);
        release(tracks, vad, sound);
        if (mine !== generation) return false;
        problem = words(error);
        plain = false;
        if (!last && !(error instanceof Error && REFUSED.includes(error.name))) return 'again';
        opening = null;
        return false;
      }
      /* Closed while it was opening. */
      if (mine !== generation) {
        release(tracks, vad, sound);
        return false;
      }
      stream = tracks;
      detector = vad;
      context = sound;
      frames = 0;
      peak = 0;
      return true;
    };
    const attempt = (async () => {
      for (let go = 1; ; go++) {
        const outcome = await once(go === TRIES);
        if (outcome !== 'again') return outcome;
        await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_MS));
        if (mine !== generation) return false;
      }
    })();
    opening = attempt;
    return attempt;
  },

  close() {
    generation++;
    opening = null;
    voiced = false;
    if (stream || detector) sessionAs('auto');
    release(stream, detector, context);
    stream = null;
    detector = null;
    context = null;
  },

  /**
   * How it is doing, for the server's log, in a few fixed words and numbers
   * and never any sound or speech: whether it is open, whether its sound
   * graph is running, how many pieces of sound it has been through since
   * this was last asked, and the most it took any of them for a voice, out
   * of 100; and, where it had to be started the second way, that and why.
   * Asking starts the count again.
   */
  report(): string {
    if (!available()) return 'not possible here';
    if (!detector) return opening ? 'opening' : problem ? `failed ${problem}` : 'closed';
    const said = `open ${context?.state ?? 'unknown'} ${frames} frames peak ${Math.round(peak * 100)}${plain ? ` in the page after ${problem}` : ''}`;
    frames = 0;
    peak = 0;
    return said;
  },

  /** The microphone is open and the detector is running. */
  isOpen: () => detector !== null,

  /** A voice can be heard right now. Always false while closed. */
  voiced: () => voiced,

  /** Call `listener` each time a voice starts, once enough of it has been heard to be sure. */
  onVoice(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
