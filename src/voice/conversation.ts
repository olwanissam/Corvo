import { assistant } from '../core/assistant';
import { ask } from '../core/brain';
import { tour, tourCommand } from '../core/tour';
import { ears } from './ears';
import { listen, type Heard, type Listening } from './listener';
import { beforeListening } from './microphone';
import { voiceSettings } from './settings';
import { speaker } from './speaker';

/**
 * A spoken conversation: who is talking, and whose turn is next.
 *
 * Tap to talk (the default) is hands free. One press of the microphone
 * starts it; after each reply it listens again, and it ends when nothing is
 * said. While the assistant is answering, the microphone stays open, and
 * the moment a voice is heard the assistant stops, the rest of its reply is
 * cancelled, and what the user says is taken down as the next message.
 *
 * Hold to talk listens only while the button is held and sends on release.
 * Nothing is open in between, so there the assistant is interrupted by
 * pressing the button.
 *
 * A phone gives its microphone to one listener at a time, so there speaking
 * over the assistant is an experiment the user switches on. While it
 * answers, only the voice detector has the microphone. When a voice is
 * heard the reply is paused, not dropped, the detector lets go, and the
 * recogniser takes what is said. If that turns out to be nothing (the
 * assistant's own voice from the loudspeaker, a noise), the reply carries
 * on from where it stopped.
 */

export interface ConversationState {
  /** The user's words are being taken down right now. */
  live: boolean;
  /** What has been heard of the message so far. */
  interim: string;
  /** The assistant is answering with the microphone open, so that speaking will stop it. */
  armed: boolean;
}

/** One go at listening. */
interface Ear {
  handle: Listening | null;
  /** It began by cutting a reply off before any of that reply was heard, so the user is still owed an answer to what they said before. */
  unheard: boolean;
  /**
   * It began during a tour, which is only waiting: what is heard may be a
   * word for the tour ("slower", "go back") and not a message. This is the
   * last the user heard of the reply, should it turn out to be a message.
   */
  aside?: { heard: string; paused: boolean; tour: boolean };
}

/**
 * For this long after the assistant's voice starts, a voice heard is
 * checked again before it counts. Echo cancellation needs a moment to learn
 * what the speakers sound like, and until then may let the assistant's own
 * first words through.
 */
const SETTLE_MS = 400;
/** On a phone, how long a paused reply waits for a first word before it carries on. */
const PHONE_WORD_MS = 4500;

let state: ConversationState = { live: false, interim: '', armed: false };
const listeners = new Set<() => void>();
/** The listener taking the user's words down. */
let taking: Ear | null = null;
/** The listener kept running, quiet, while the assistant answers. */
let standby: Ear | null = null;
/** Bumped whenever the conversation moves on, so that a step overtaken by events knows to stand down. */
let turn = 0;
/** The message being answered. */
let lastSaid = '';
/**
 * How far the assistant had got when it was last spoken over, sent along
 * with the next message: the last phrase heard, or an empty string when the
 * reply was stopped before any of it was heard. Null when there is nothing to tell.
 */
let spokenOver: string | null = null;
let speakingSince = 0;

function set(patch: Partial<ConversationState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/* Note when the assistant's voice starts, for the settling time above. */
let wasSpeaking = false;
assistant.subscribe(() => {
  const speaking = assistant.getState().mood === 'speaking';
  if (speaking && !wasSpeaking) speakingSince = Date.now();
  wasSpeaking = speaking;
});

/** For the server's log: numbers and a few fixed words about how the listening went, never what was said. */
const note = (trace: object) => void fetch('/api/voice/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(trace), keepalive: true }).catch(() => {});

/** Why a reply could not be spoken over is told once for each reason, not at every reply. */
const told = new Set<string>();
function cannotBeSpokenOver(why: 'off' | 'browser' | 'voice' | 'detector') {
  if (told.has(why)) return;
  told.add(why);
  note({ kind: 'over', what: why, detector: ears.report() });
}

/** Start the recogniser for `ear`. It must already be in its place (`taking` or `standby`), as the outcome can come at once. */
function attend(ear: Ear, quiet: boolean, hold = false, within = 0) {
  beforeListening.forEach((act) => act());
  ear.handle = listen({
    pause: hold ? 0 : voiceSettings.get().pause,
    quiet,
    within,
    voiced: ears.voiced,
    onInterim: (text) => taking === ear && set({ interim: text }),
    /* Numbers only, never the words: how each spoken message ended, for the server's log. */
    onTrace: (trace) => note({ ...trace, detector: voiceSettings.get().interrupt ? ears.report() : 'switched off' }),
    onEnd: (heard) => ended(ear, heard),
  });
}

/** Until when a silence leaves the conversation open, because the user is reading what was just shown. */
let readingUntil = 0;

/** Take down what the user says next. Every message starts from nothing: what was said before has gone, and is not said again. */
function hear(hold = false) {
  turn++;
  const ear: Ear = { handle: null, unheard: false };
  taking = ear;
  set({ live: true, interim: '', armed: false });
  assistant.setMood('listening');
  attend(ear, false, hold);
}

function disarm() {
  standby?.handle?.cancel();
  standby = null;
  if (state.armed) set({ armed: false });
}

/** Keep listening, quietly, while the assistant answers. */
function arm() {
  const { interrupt } = voiceSettings.get();
  /*
   * Only when the assistant's voice is sound this page plays, which echo
   * cancellation can take back out of the microphone, or when there is no
   * voice at all. The browser's own synthesiser would be heard as the user.
   */
  if (!interrupt) return cannotBeSpokenOver('off');
  if (!ears.available) return cannotBeSpokenOver('browser');
  if (!(speaker.isHosted() || !speaker.isEnabled())) return cannotBeSpokenOver('voice');
  const ear: Ear = { handle: null, unheard: false };
  standby = ear;
  set({ armed: true });
  /* On a phone the recogniser cannot run beside the detector: it is started when a voice is heard (see `aside`). */
  if (!ears.phone) attend(ear, true);
  /* Usually open since the conversation began. Without it nothing can tell a voice has started, so the reply is left alone. */
  void ears.open().then((open) => {
    if (open || standby !== ear) return;
    cannotBeSpokenOver('detector');
    disarm();
  });
}

/** The user has started speaking over the assistant. */
function bargeIn() {
  const ear = standby;
  if (!ear) return;
  standby = null;
  const { caption, said } = assistant.getState();
  const heardSome = caption !== null || said !== null;
  /*
   * What is said now is a message of its own. It used to be joined on to the
   * one before whenever the reply had not started yet, so that a thought cut
   * short could be carried on; but then every message repeated the last, the
   * old sentences were answered again, and anything already done for them
   * was done twice. The server is told what went unheard instead (see
   * `think` in server/mind.ts), and the model takes the two together.
   */
  ear.unheard = !heardSome;
  spokenOver = heardSome ? caption : '';
  note({ kind: 'over', what: 'spoken', since: assistant.getState().mood === 'speaking' ? Date.now() - speakingSince : -1, detector: ears.report() });
  turn++;
  /* Stops the voice, empties its queue and, by ending the reply's stream, tells the server to stop writing it. */
  assistant.hush();
  taking = ear;
  set({ live: true, interim: '', armed: false });
  assistant.setMood('listening');
  if (ear.handle) ear.handle.begin();
  else attend(ear, false);
}

/** Stop listening in every way. The microphone is closed too, unless the conversation is carrying straight on. */
function quit(keepMicrophone = false) {
  turn++;
  readingUntil = 0;
  taking?.handle?.cancel();
  taking = null;
  disarm();
  spokenOver = null;
  if (!keepMicrophone) ears.close();
  if (state.live || state.interim) set({ live: false, interim: '' });
  if (assistant.getState().mood === 'listening') assistant.setMood('idle');
}

/**
 * The user has started speaking during a tour. The assistant falls silent
 * but its reply is kept, until it is known whether this is a word for the
 * tour, which the page carries out itself, or a message, which ends it.
 *
 * On a phone every reply is spoken over this way: what set it off may have
 * been the assistant's own voice, so the reply is kept until a word is heard.
 */
function aside() {
  const ear = standby;
  if (!ear) return;
  standby = null;
  const { caption, said, mood } = assistant.getState();
  const told = tour.isBeingTold();
  ear.aside = { heard: caption ?? '', paused: tour.getState()?.paused ?? false, tour: told };
  /* Stopped before any of the reply was heard: should it be a message, the server is told that nothing was. */
  ear.unheard = caption === null && said === null;
  if (ears.phone) note({ kind: 'over', what: 'paused', since: mood === 'speaking' ? Date.now() - speakingSince : -1, detector: ears.report() });
  assistant.pause();
  taking = ear;
  set({ live: true, interim: '', armed: false });
  assistant.setMood('listening');
  if (ear.handle) ear.handle.begin();
  else attend(ear, false, false, ears.phone ? PHONE_WORD_MS : 0);
}

/** What was said during a tour has been heard, or nothing was. */
function afterAside(ear: Ear, said: string | null) {
  /* "Stop" and "slower" are words for a tour only while there is one. */
  const command = said === null || !ear.aside?.tour ? null : tourCommand(said);
  if (said !== null && !command) {
    /* A message after all: the reply is stopped as it would have been at the first sound. */
    spokenOver = ear.unheard ? '' : (ear.aside?.heard ?? '');
    turn++;
    assistant.hush();
    return void answer(said);
  }
  if (command === 'stop') {
    spokenOver = ear.aside?.heard ?? '';
    turn++;
    tour.act('stop');
    return void hear();
  }
  if (command) tour.act(command);
  /* A noise, or a word that leaves the tour going: the reply carries on, unless it is paused. */
  const paused = command ? (tour.getState()?.paused ?? false) : (ear.aside?.paused ?? false);
  if (ears.phone && !ear.aside?.tour) note({ kind: 'over', what: 'carried', detector: 'closed' });
  assistant.setMood('idle');
  if (!paused) assistant.resume();
  if (tour.isBeingTold() || (ears.phone && voiceSettings.get().talk === 'tap')) arm();
}

/* On a phone the detector lets go of the microphone before the recogniser asks for it. */
beforeListening.add(() => ears.phone && ears.close());

ears.onVoice(() => {
  if (!standby) return;
  const interrupt = tour.isBeingTold() || ears.phone ? aside : bargeIn;
  const since = Date.now() - speakingSince;
  if (assistant.getState().mood === 'speaking' && since < SETTLE_MS) {
    setTimeout(() => ears.voiced() && interrupt(), SETTLE_MS - since);
    return;
  }
  interrupt();
});

/**
 * Send what was said and speak the answer, with the microphone open if the
 * user may speak over it. `again`: the same message once more, because its
 * reply was cut off by a sound that turned out to be nothing.
 */
async function answer(text: string, again = false) {
  const mine = ++turn;
  lastSaid = text;
  const over = spokenOver;
  spokenOver = null;
  const handsFree = voiceSettings.get().talk === 'tap';
  if (handsFree) arm();
  const answered = await ask(text, undefined, over ?? undefined, again);
  /* Spoken over, or the conversation went another way. */
  if (mine !== turn) return;
  /* The whole reply went by with the detector listening: what it made of the sound in that time. */
  if (standby) note({ kind: 'over', what: 'unused', detector: ears.report() });
  disarm();
  /* A spoken turn keeps a hands-free conversation open: listen again after answering. */
  if (answered && handsFree) hear();
  else conversation.end();
}

function ended(ear: Ear, heard: Heard) {
  if (standby === ear) {
    /* The quiet listener gave up (no recogniser, or no permission). The reply carries on; it just cannot be spoken over. */
    standby = null;
    set({ armed: false });
    return;
  }
  if (taking !== ear) return;
  taking = null;
  set({ live: false, interim: '' });
  if (ear.aside) return afterAside(ear, 'text' in heard ? heard.text : null);
  if ('text' in heard) {
    /* A tour walking through a list by itself takes "slower", "go back" and the rest without a word to the model. */
    const command = tour.getState() ? tourCommand(heard.text) : null;
    if (!command) return void answer(heard.text);
    tour.act(command);
    return void hear();
  }
  /* Nothing was said after all: a cough, or a noise. The reply it cut off had not been heard, so it is asked for again. */
  if (ear.unheard && lastSaid) return void answer(lastSaid, true);
  /* The last reply put a screen in front of them. They are reading it, not finished, so the listening goes on a while longer. */
  if ('problem' in heard && heard.problem === 'silence' && Date.now() < readingUntil && voiceSettings.get().talk === 'tap') return void hear();
  conversation.end();
  if (heard.problem === 'blocked') void assistant.say("I can't hear you. Microphone access is blocked for this page.");
  else if (heard.problem === 'error') void assistant.say("I couldn't reach the speech recognition service.");
}

export const conversation = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Tap to talk: start a conversation, or speak over the assistant by hand. */
  start() {
    /* Kept open for the whole conversation on a computer; on a phone it is opened for each reply by itself. */
    const wanted = voiceSettings.get().interrupt && ears.available && !ears.phone;
    quit(wanted);
    assistant.hush();
    if (wanted) void ears.open();
    hear();
  },

  /** Stop listening now and send what was heard. */
  stop() {
    readingUntil = 0;
    taking?.handle?.stop();
  },

  /**
   * The user has been given something to read. For this long, a silence does
   * not end a hands-free conversation as it otherwise would. Zero takes it back.
   */
  reading(ms: number) {
    readingUntil = ms > 0 ? Date.now() + ms : 0;
  },

  /** Hold to talk: the button went down. */
  press() {
    if (taking) return;
    quit();
    assistant.hush();
    hear(true);
  },

  /** Hold to talk: the button came up. */
  release() {
    taking?.handle?.stop();
  },

  /** End the conversation and close the microphone, as when the user types instead. */
  end() {
    quit();
  },
};
