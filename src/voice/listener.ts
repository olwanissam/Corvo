/**
 * Speech input through the browser's speech recognition (Chrome, Edge and
 * Safari have it; Firefox does not). One call hears one message.
 *
 * The browser's own idea of when someone has finished is impatient: it
 * stops at the first breath. So the decision is made here instead. The
 * recogniser is left running, started again whenever it stops by itself,
 * and the message is over only when no new word has come for the pause the
 * user chose, or, in hold-to-talk, when the button is let go.
 */

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface RecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
}

export type Heard = { text: string } | { problem: 'silence' | 'blocked' | 'error' };

export interface Listening {
  /** Stop now and report what was heard so far. */
  stop(): void;
  /** Stop and report nothing at all. */
  cancel(): void;
  /** For a listener started quiet: what is heard from now on counts. */
  begin(): void;
}

export interface ListenOptions {
  /** The words so far, each time they change. */
  onInterim(text: string): void;
  /** The outcome, exactly once, unless the listener was cancelled. */
  onEnd(heard: Heard): void;
  /** Milliseconds of quiet after the last word before the message is taken as finished. 0: only `stop()` ends it. */
  pause: number;
  /** Start quiet: listen, but report nothing and never finish, until `begin()`. Used while the assistant is talking. */
  quiet?: boolean;
  /** Whether a voice can be heard right now, when something can tell. The message is not finished while one can. */
  voiced?: () => boolean;
}

const scope = window as unknown as Record<string, (new () => Recognition) | undefined>;
const Engine = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;

export const canListen = Engine !== undefined;

/** On phones the recogniser repeats itself when left running, so there it hears one stretch at a time. */
const PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
/** A message ending on one of these has more coming: the speaker is thinking, not finished. */
const UNFINISHED = /(?:,|\b(?:and|but|or|so|because|then|that|which|who|to|of|for|with|the|a|an|my|your|is|are|was|if|when|while|like|um|uh|er)|(?:\s|^)(?:و|ثم|لكن|أو|لأن|في|من|على|إلى|يعني))$/i;
/**
 * So has one whose last stretch only sets a scene, with no stop after it:
 * "and suppose that I can start right away". The point of it, usually a
 * question, is still to come. A whole sentence built that way ("if it rains,
 * remind me") waits the same extra moment, which is the smaller harm.
 */
const SETTING_UP =
  /(?:^|[.;!?]\s*|\b(?:and|but|so|then|now|okay|ok|well)\s+)(?:so\s+)?(?:even if|if|suppose|supposing|let'?s say|let us say|say that|assuming|imagine|unless|given that|in case)\b[^.;!?]*$/i;
/** Whether what has been said so far sounds as if more is coming. */
export const moreComing = (said: string) => UNFINISHED.test(said) || SETTING_UP.test(said);
/** How much longer to wait after such an ending. */
const UNFINISHED_FACTOR = 1.6;
/** While a voice can still be heard, the wait is extended in steps of this, up to the limit. */
const VOICED_STEP_MS = 300;
const VOICED_LIMIT_MS = 6000;
/** After `begin()`, how long to wait for a first word before giving up. */
const FIRST_WORD_MS = 4500;
/** Words heard this recently before `begin()` belong to the voice that caused it; older ones are the assistant's own, from the speakers. */
const OWN_WORDS_MS = 1500;
/** While quiet, a recogniser that has picked up words is started afresh this often, so they do not pile up. */
const QUIET_REFRESH_MS = 4000;
const MAX_RESTARTS = 40;
const RESTART_GAP_MS = 250;

/**
 * Start listening. `onInterim` gets the words as they are recognised and
 * `onEnd` gets the outcome, exactly once.
 */
export function listen(options: ListenOptions): Listening {
  if (!Engine) {
    options.onEnd({ problem: 'error' });
    return { stop() {}, cancel() {}, begin() {} };
  }

  let engine: Recognition | null = null;
  /** Words from the recogniser's earlier runs, and from its present one. */
  let earlier = '';
  let now = '';
  let quiet = options.quiet === true;
  /** When the present run first heard a word. */
  let firstWordAt = 0;
  let lastWordAt = 0;
  let over = false;
  let closing = false;
  let fatal = false;
  let problem: 'silence' | 'blocked' | 'error' = 'silence';
  let restarts = 0;
  let startedAt = 0;
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let startTimer: ReturnType<typeof setTimeout> | undefined;

  /* Only what this one call has heard. Each message gets a listener of its own, so nothing from the message before can be in it. */
  const said = () => [earlier, now].filter(Boolean).join(' ');

  const clearTimers = () => {
    clearTimeout(pauseTimer);
    clearTimeout(closeTimer);
    clearTimeout(startTimer);
  };

  const deliver = () => {
    if (over) return;
    over = true;
    clearTimers();
    options.onEnd(said() ? { text: said() } : { problem });
  };

  /** Ask the recogniser for its last word on what it heard, then report. */
  const finish = () => {
    if (over || closing) return;
    closing = true;
    clearTimers();
    if (!engine) return deliver();
    try {
      engine.stop();
    } catch {
      return deliver();
    }
    /* It normally answers at once; if it never does, what is known already will do. */
    closeTimer = setTimeout(deliver, 1200);
  };

  /** (Re)start the wait for the end of the message. */
  const expect = () => {
    clearTimeout(pauseTimer);
    if (quiet || over || closing || !options.pause) return;
    if (!said()) {
      /* Nothing yet. The recogniser gives up on silence by itself, except after `begin()`, which sets its own limit. */
      return;
    }
    const patience = options.pause * (moreComing(said()) ? UNFINISHED_FACTOR : 1);
    const check = () => {
      const quietFor = Date.now() - lastWordAt;
      /* Still making sound, with the words not there yet: give it longer, within reason. */
      if (options.voiced?.() && quietFor < patience + VOICED_LIMIT_MS) pauseTimer = setTimeout(check, VOICED_STEP_MS);
      else finish();
    };
    pauseTimer = setTimeout(check, patience);
  };

  const start = () => {
    if (over) return;
    const recognition = new Engine();
    recognition.lang = navigator.language || 'en-US';
    recognition.interimResults = true;
    recognition.continuous = !PHONE;

    recognition.onresult = (event) => {
      if (recognition !== engine || over) return;
      const heard = Array.from(event.results, (result) => result[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
      if (heard === now) return;
      now = heard;
      lastWordAt = Date.now();
      if (!firstWordAt) firstWordAt = lastWordAt;
      if (quiet) {
        /* Nobody has been told there is a voice, so these are the assistant's words from the speakers, or noise. */
        if (lastWordAt - firstWordAt > QUIET_REFRESH_MS) refresh();
        return;
      }
      options.onInterim(said());
      expect();
    };
    recognition.onerror = ({ error }) => {
      if (recognition !== engine) return;
      if (error === 'not-allowed' || error === 'service-not-allowed') {
        problem = 'blocked';
        fatal = true;
      } else if (error !== 'no-speech' && error !== 'aborted') {
        problem = 'error';
        fatal = true;
      }
    };
    recognition.onend = () => {
      if (recognition !== engine || over) return;
      engine = null;
      if (closing || fatal) return deliver();
      /*
       * It stops by itself at a pause, or after a while of silence. Whether
       * the message is over is decided here, so it is started again: always
       * while quiet or while the button is held, and otherwise for as long
       * as the wait for the last word is still running.
       */
      const carryOn = quiet || !options.pause || said() !== '';
      if (!carryOn || restarts >= MAX_RESTARTS) return deliver();
      if (!quiet) restarts++;
      earlier = quiet ? '' : said();
      now = '';
      firstWordAt = 0;
      startTimer = setTimeout(start, Math.max(0, RESTART_GAP_MS - (Date.now() - startedAt)));
    };

    engine = recognition;
    startedAt = Date.now();
    try {
      recognition.start();
    } catch {
      engine = null;
      problem = 'error';
      deliver();
    }
  };

  /** Drop what the present run has heard and start a clean one. */
  const refresh = () => {
    const old = engine;
    engine = null;
    earlier = '';
    now = '';
    firstWordAt = 0;
    try {
      old?.abort();
    } catch {
      /* Already stopped. */
    }
    clearTimeout(startTimer);
    startTimer = setTimeout(start, RESTART_GAP_MS);
  };

  start();

  return {
    stop: finish,

    cancel() {
      if (over) return;
      over = true;
      clearTimers();
      const old = engine;
      engine = null;
      try {
        old?.abort();
      } catch {
        /* Already stopped. */
      }
    },

    begin() {
      if (!quiet || over) return;
      quiet = false;
      /* Words from longer ago than the voice that set this off are not the user's. */
      if (said() && (earlier || Date.now() - firstWordAt > OWN_WORDS_MS)) refresh();
      options.onInterim(said());
      if (said()) return expect();
      if (!options.pause) return;
      const giveUp = () => {
        if (said()) return;
        if (options.voiced?.() && Date.now() - begunAt < FIRST_WORD_MS + VOICED_LIMIT_MS) pauseTimer = setTimeout(giveUp, VOICED_STEP_MS);
        else finish();
      };
      const begunAt = Date.now();
      pauseTimer = setTimeout(giveUp, Math.max(FIRST_WORD_MS, options.pause));
    },
  };
}
