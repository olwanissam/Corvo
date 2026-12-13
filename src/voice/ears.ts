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

/** Where the detector's files are served from; see `vite.config.ts`. */
const ASSETS = '/vad/';
/**
 * How sure the detector must be that a frame is speech. Stricter than its
 * default, because a false alarm here cuts the assistant off mid-sentence.
 */
const SPEECH = 0.6;
const NOT_SPEECH = 0.4;
/** This much speech must be heard before it counts as someone talking, so that a cough or a door does not. */
const CONFIRM_MS = 250;
/** A voice is taken to have stopped after this much quiet. */
const RELEASE_MS = 500;

/** What the detector fetches as it starts: its model, its audio worklet, and the runtime that executes the model. */
const FILES = ['silero_vad_v5.onnx', 'vad.worklet.bundle.min.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/**
 * Whether this browser can keep a microphone open beside the speech
 * recogniser. Phones cannot share the microphone between the two, and a
 * page not served over HTTPS (or from localhost) gets no microphone at all.
 */
const available = !PHONE && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode === 'function';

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

let fetched: Promise<void> | null = null;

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

function release(tracks: MediaStream | null, vad: Detector | null) {
  tracks?.getTracks().forEach((track) => track.stop());
  void vad?.destroy().catch(() => {});
}

export const ears = {
  available,

  /** Open the microphone and start listening for a voice. Resolves false when that cannot be done. */
  open(): Promise<boolean> {
    if (!available) return Promise.resolve(false);
    if (opening) return opening;
    const mine = ++generation;
    const attempt = (async () => {
      let tracks: MediaStream | null = null;
      let vad: Detector | null = null;
      try {
        tracks = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        await fetchDetectorFiles();
        const { MicVAD } = await import('@ricky0123/vad-web/dist/real-time-vad');
        const held = tracks;
        vad = await MicVAD.new({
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
      } catch (error) {
        console.warn('[ears] the microphone or the voice detector could not be started', error);
        release(tracks, vad);
        if (mine === generation) opening = null;
        return false;
      }
      /* Closed while it was opening. */
      if (mine !== generation) {
        release(tracks, vad);
        return false;
      }
      stream = tracks;
      detector = vad;
      return true;
    })();
    opening = attempt;
    return attempt;
  },

  close() {
    generation++;
    opening = null;
    voiced = false;
    release(stream, detector);
    stream = null;
    detector = null;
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
