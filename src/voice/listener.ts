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

import { hearing } from '../core/hearing';

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onstart: (() => void) | null;
  onaudiostart: (() => void) | null;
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
  /** Give up when no word has been heard this many milliseconds after starting. Used where a reply waits, paused, to learn whether anything is being said. */
  within?: number;
  /** Whether a voice can be heard right now, when something can tell. The message is not finished while one can. */
  voiced?: () => boolean;
  /** How the message came to its end, in numbers only, for finding out why one was cut short. */
  onTrace?(trace: ListenTrace): void;
}

export interface ListenTrace {
  /** pause: no new word for the wait. limit: a voice went on but no words came. stop: ended by hand. engine: the recogniser gave up. first: no first word came. hidden: the page went out of sight. */
  why: 'pause' | 'limit' | 'stop' | 'engine' | 'first' | 'hidden';
  /** Milliseconds since the last word and since a voice was last heard (-1: never, or nothing can tell), and the wait that was being kept. */
  sinceWord: number;
  sinceVoice: number;
  patience: number;
  /** Times the recogniser stopped by itself and was started again, and times it was started afresh because it had stalled. */
  restarts: number;
  revived: number;
  /** Characters heard, and whether this is a phone, where the recogniser hears one stretch at a time. */
  length: number;
  phone: boolean;
  /** The recogniser's last error by its code ('' when there was none), how many times one was started in all, and how long the listening lasted. */
  error: string;
  runs: number;
  lasted: number;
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
/** A voice heard this recently is still talking: between two words it drops out for a moment. */
const VOICE_TAIL_MS = 700;
/** A voice going on this long with no word from the recogniser means it has stalled, and it is started afresh. */
const STALL_MS = 3000;
/** A recogniser started again is given this long to say it is listening before the wait for the last word resumes anyway. */
const LISTENING_BY_MS = 1500;
/** Once it is listening again, the message cannot end before it has listened for this long. */
const RELISTEN_MS = 1200;
/** After `begin()`, how long to wait for a first word before giving up. */
const FIRST_WORD_MS = 4500;
/** Words heard this recently before `begin()` belong to the voice that caused it; older ones are the assistant's own, from the speakers. */
const OWN_WORDS_MS = 1500;
/** While quiet, a recogniser that has picked up words is started afresh this often, so they do not pile up. */
const QUIET_REFRESH_MS = 4000;
const MAX_RESTARTS = 40;
/**
 * On a phone the recogniser hears one stretch and stops, and now and then it
 * stops at once with nothing, most of all the first time after the page has
 * opened, while the phone is still handing the microphone over. For this long
 * after the listening begins, one that stops with nothing heard is started
 * again, so that a first try is not lost.
 */
const FIRST_WINDOW_MS = 8000;
/** In that time, this many errors that are not a refusal are passed over and the recogniser tried again. */
const MOST_FAULTS = 2;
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
  /** The quiet before this moment does not count towards the pause: the recogniser was starting again and could not hear. */
  let quietFrom = 0;
  let over = false;
  let closing = false;
  let fatal = false;
  let problem: 'silence' | 'blocked' | 'error' = 'silence';
  let restarts = 0;
  let startedAt = 0;
  /** When this listening began to count (at once, or at `begin()`), the recognisers started for it, and the last error one gave. */
  let listeningFrom = Date.now();
  const calledAt = listeningFrom;
  let runs = 0;
  let faults = 0;
  let lastError = '';
  let pauseTimer: ReturnType<typeof setTimeout> | undefined;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  let withinTimer: ReturnType<typeof setTimeout> | undefined;
  /** When a voice was last heard, for as long as something can tell. */
  let lastVoiceAt = 0;
  const sampling = options.voiced ? setInterval(() => options.voiced!() && (lastVoiceAt = Date.now()), 150) : undefined;
  /** Whether the recogniser has been started afresh for the stall it is in, and how often that was done. */
  let stalled = false;
  let revived = 0;
  let patienceNow = options.pause;
  let why: ListenTrace['why'] = 'engine';

  /* Only what this one call has heard. Each message gets a listener of its own, so nothing from the message before can be in it. */
  const said = () => [earlier, now].filter(Boolean).join(' ');

  const clearTimers = () => {
    clearTimeout(pauseTimer);
    clearTimeout(closeTimer);
    clearTimeout(startTimer);
    clearTimeout(withinTimer);
  };

  const deliver = () => {
    if (over) return;
    over = true;
    clearTimers();
    clearInterval(sampling);
    document.removeEventListener('visibilitychange', outOfSight);
    const at = Date.now();
    options.onTrace?.({ why, sinceWord: lastWordAt ? at - lastWordAt : -1, sinceVoice: lastVoiceAt ? at - lastVoiceAt : -1, patience: Math.round(patienceNow), restarts, revived, length: said().length, phone: PHONE, error: lastError, runs, lasted: at - calledAt });
    options.onEnd(said() ? { text: said() } : { problem });
  };

  /** Ask the recogniser for its last word on what it heard, then report. */
  const finish = (reason: ListenTrace['why'] = 'stop') => {
    if (over || closing) return;
    closing = true;
    why = reason;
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

  /*
   * A phone takes the microphone away when the page goes out of sight (the
   * lock screen, another app in front), often without a word to the
   * recogniser. The message ends there with what was heard, so that nothing
   * is left on the screen listening that cannot hear.
   */
  function outOfSight() {
    if (PHONE && document.hidden) finish('hidden');
  }
  document.addEventListener('visibilitychange', outOfSight);

  /** (Re)start the wait for the end of the message. */
  const expect = () => {
    clearTimeout(pauseTimer);
    if (quiet || over || closing || !options.pause) return;
    if (!said()) {
      /* Nothing yet. The recogniser gives up on silence by itself, except after `begin()`, which sets its own limit. */
      return;
    }
    const patience = options.pause * (moreComing(said()) ? UNFINISHED_FACTOR : 1);
    patienceNow = patience;
    const check = () => {
      const at = Date.now();
      const quietFor = at - Math.max(lastWordAt, quietFrom);
      /* The wait may have been moved on since this was set, by a recogniser that had to start again. */
      if (quietFor < patience) return void (pauseTimer = setTimeout(check, patience - quietFor));
      const talking = options.voiced?.() || (lastVoiceAt > 0 && at - lastVoiceAt < VOICE_TAIL_MS);
      /* How long since a word really came: the limit on waiting for a voice runs from there, whatever restarts there were. */
      const sinceWord = at - lastWordAt;
      /* Still making sound, with the words not there yet: give it longer, within reason. */
      if (talking && sinceWord < patience + VOICED_LIMIT_MS) {
        /* A voice going on and on with no words: the recogniser has stopped answering, and a new one may hear the rest. */
        if (sinceWord > STALL_MS && !stalled) {
          stalled = true;
          revive();
        }
        pauseTimer = setTimeout(check, VOICED_STEP_MS);
      } else finish(talking ? 'limit' : 'pause');
    };
    pauseTimer = setTimeout(check, Math.max(0, patience - (Date.now() - Math.max(lastWordAt, quietFrom))));
  };

  /** Start the recogniser afresh in the middle of a message, keeping the words it has given so far. */
  const revive = () => {
    const old = engine;
    if (!old || quiet || over || closing) return;
    revived++;
    engine = null;
    earlier = said();
    now = '';
    firstWordAt = 0;
    try {
      old.abort();
    } catch {
      /* Already stopped. */
    }
    clearTimeout(startTimer);
    startTimer = setTimeout(start, RESTART_GAP_MS);
  };

  const start = () => {
    if (over) return;
    const recognition = new Engine();
    /* The language being practised, while a practice is on; otherwise the user's own. */
    recognition.lang = hearing.get() ?? (navigator.language || 'en-US');
    recognition.interimResults = true;
    recognition.continuous = !PHONE;

    /*
     * A recogniser started in the middle of a message is deaf until it says
     * it is listening, which on a phone can take a second. That time is not
     * the speaker's silence, so the wait for the last word starts over from
     * the moment it can hear again.
     */
    let listening = restarts === 0 && revived === 0;
    const heardFrom = () => {
      if (listening || recognition !== engine || over) return;
      listening = true;
      if (quiet || closing || !said()) return;
      /* Some of the wait may have passed while it was deaf; this much of it is always spent listening. */
      quietFrom = Date.now() - Math.max(0, options.pause - RELISTEN_MS);
      expect();
    };
    recognition.onaudiostart = heardFrom;
    recognition.onstart = heardFrom;
    if (!listening) setTimeout(heardFrom, LISTENING_BY_MS);

    recognition.onresult = (event) => {
      if (recognition !== engine || over) return;
      const heard = Array.from(event.results, (result) => result[0].transcript).join(' ').replace(/\s+/g, ' ').trim();
      if (heard === now) return;
      now = heard;
      stalled = false;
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
      if (error !== 'no-speech' && error !== 'aborted') lastError = String(error).slice(0, 40);
      if (error === 'not-allowed' || error === 'service-not-allowed') {
        problem = 'blocked';
        fatal = true;
      } else if (error !== 'no-speech' && error !== 'aborted') {
        /* A first try on a phone can fail for a moment (the microphone still held elsewhere, the service not up yet): it is tried again. */
        if (PHONE && !quiet && !said() && faults < MOST_FAULTS && Date.now() - listeningFrom < FIRST_WINDOW_MS) return void faults++;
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
      /* On a phone, one that stopped with nothing heard so soon after the listening began has not been given its chance. */
      const stillFirst = PHONE && !quiet && !said() && Date.now() - listeningFrom < FIRST_WINDOW_MS;
      const carryOn = quiet || !options.pause || said() !== '' || stillFirst;
      if (!carryOn || restarts >= MAX_RESTARTS) return deliver();
      if (!quiet) restarts++;
      earlier = quiet ? '' : said();
      now = '';
      firstWordAt = 0;
      /* Until the next one is listening, nothing can be heard, so no quiet is counted. */
      if (!quiet && said()) clearTimeout(pauseTimer);
      startTimer = setTimeout(start, Math.max(0, RESTART_GAP_MS - (Date.now() - startedAt)));
    };

    engine = recognition;
    startedAt = Date.now();
    runs++;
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
  /* Nothing may be being said at all: whoever asked is waiting to find out, and not for long. */
  if (options.within && !quiet) withinTimer = setTimeout(() => !said() && finish('first'), options.within);

  return {
    stop: () => finish('stop'),

    cancel() {
      if (over) return;
      over = true;
      clearTimers();
      clearInterval(sampling);
      document.removeEventListener('visibilitychange', outOfSight);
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
      listeningFrom = Date.now();
      /* Words from longer ago than the voice that set this off are not the user's. */
      if (said() && (earlier || Date.now() - firstWordAt > OWN_WORDS_MS)) refresh();
      options.onInterim(said());
      if (said()) return expect();
      if (!options.pause) return;
      const giveUp = () => {
        if (said()) return;
        if (options.voiced?.() && Date.now() - begunAt < FIRST_WORD_MS + VOICED_LIMIT_MS) pauseTimer = setTimeout(giveUp, VOICED_STEP_MS);
        else finish('first');
      };
      const begunAt = Date.now();
      pauseTimer = setTimeout(giveUp, Math.max(FIRST_WORD_MS, options.pause));
    },
  };
}
