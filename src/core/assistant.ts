/**
 * The assistant's observable state. Everything that wants the character to
 * do something (modules, the brain, the UI) goes through this object; the
 * character only ever reads from it.
 */

export type Mood =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'happy'
  | 'surprised'
  | 'sleepy';

export interface AssistantState {
  /** What the assistant is doing right now. */
  mood: Mood;
  /** A short-lived expression layered over the mood (a poke, a smile). */
  reaction: Mood | null;
  /** Everything said in the current utterance so far, or null when silent. */
  speech: string | null;
  /** The phrase being spoken right now, shown as a subtitle; null between utterances. */
  caption: string | null;
  /** What the user last said, kept on screen with the answer; null when the assistant spoke unprompted. */
  heard: string | null;
  /** What is taking the time while there is nothing to say yet, such as writing a résumé; null otherwise. */
  working: string | null;
  /** The whole of the last thing said, left on screen to reread once the subtitles end; null while speaking, and once cleared. */
  said: string | null;
  /** A point on screen (client pixels) the character is looking at instead of the user. */
  lookAt: { x: number; y: number } | null;
  /** One of the things he does on standby, asked for by name (see `character/acts.ts`); `n` tells one asking from the next. */
  asked: { act: string; n: number } | null;
}

/** Something that can say sentences out loud. See `voice/speaker.ts`. */
export interface VoiceOutput {
  /**
   * Queue a sentence. `onStart` is called at the moment it begins, with how
   * long it will take in seconds. A muted voice still calls it, at reading
   * pace, so the voice is the clock for the subtitles either way.
   */
  speak(sentence: string, onStart?: (seconds: number) => void, before?: () => void): void;
  stop(): void;
  /** Fall silent and wait; `resume` carries on from the start of the sentence cut off. */
  hold?(): void;
  resume?(): void;
  /** Say the previous marked part again; leave the rest of this one and go to the next. */
  back?(): void;
  skip?(): void;
  /** Resolves once everything queued has been spoken, or was stopped. */
  idle(): Promise<void>;
  /** Get the audio output ready ahead of a reply, where that takes a moment. */
  wake?(): void;
  /**
   * An answer to `heard` is on its way and may take a while: fill the wait
   * with a sound or two of his own ("hmm", "let me see"). `onSound` is called
   * as each begins, with its length in seconds. Returns how to call the rest
   * off once the answer is here; a sound already begun ends by itself.
   */
  waiting?(heard: string, onSound: (seconds: number) => void): () => void;
}

export type Assistant = typeof assistant;

/** How long a subtitle stays after the last word. */
const CAPTION_LINGER_MS = 1400;
/** Subtitles are shown a phrase at a time, about this many characters at most. */
const PHRASE_CHARS = 62;
const SENTENCE = /^[\s\S]*?[.!?؟。\n]+["')\]]*\s/;
/**
 * A marker in a reply, `[[id]]`, written by the model at the start of what
 * it says about one thing on the screen during a tour. It is never spoken
 * or shown: it tells the page what the words that follow are about.
 */
const MARK = /\[\[([\w-]+)\]\]\s*/g;
/** A reply as it is shown: without its markers, or the start of one still arriving. */
const unmarked = (text: string) => text.replace(MARK, '').replace(/\[\[?[\w-]*\]?$/, '');

let state: AssistantState = { mood: 'idle', reaction: null, speech: null, caption: null, heard: null, working: null, said: null, lookAt: null, asked: null };
const listeners = new Set<() => void>();
/** Told which marked thing is about to be spoken of, and null when the speaking is cut off. */
const pointers = new Set<(id: string | null) => void>();
const point = (id: string | null) => pointers.forEach((pointer) => pointer(id));

/**
 * The conversation as it happens, for whatever keeps it to be read (the text
 * chat): what the user said, a reply from its first word (`saying`, with all
 * of it so far) to its last (`said`), and `cut` when one is broken off.
 */
export type Turn = { kind: 'heard'; words: string } | { kind: 'saying'; id: number; text: string } | { kind: 'said'; id: number; text: string } | { kind: 'cut' };
const followers = new Set<(turn: Turn) => void>();
const follow = (turn: Turn) => followers.forEach((follower) => follower(turn));

/** Bumped whenever a new utterance starts, so an older one stops. */
let utterance = 0;
let reactionTimer: ReturnType<typeof setTimeout> | undefined;
let lingerTimer: ReturnType<typeof setTimeout> | undefined;
let captionTimers: ReturnType<typeof setTimeout>[] = [];
/** Ends the look of speaking that goes with a sound made while thinking. */
let murmurTimer: ReturnType<typeof setTimeout> | undefined;
let voice: VoiceOutput | null = null;
/** The next utterance answers something the user said. */
let answering = false;
/** How to stop whatever is producing the words being said, when they are cut short. */
let stopSource: (() => void) | null = null;

function cutSource() {
  const stop = stopSource;
  stopSource = null;
  stop?.();
}

function set(patch: Partial<AssistantState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/**
 * Break a sentence into subtitle phrases: at commas and other pauses first,
 * joining short neighbours, then by words where a stretch is still too long.
 */
export function phrases(sentence: string): string[] {
  const joined: string[] = [];
  for (const piece of sentence.trim().split(/(?<=[,;:،؛—–])\s+/)) {
    const last = joined.at(-1);
    /* A few words on their own ("Over the long run,") read badly, so they join their neighbour even past the limit. */
    const fits = last !== undefined && (last.length + 1 + piece.length <= PHRASE_CHARS || Math.min(last.length, piece.length) < 22);
    if (fits) joined[joined.length - 1] = `${last} ${piece}`;
    else joined.push(piece);
  }
  return joined.flatMap((phrase) => {
    if (phrase.length <= PHRASE_CHARS * 1.3) return [phrase];
    const parts = Math.ceil(phrase.length / PHRASE_CHARS);
    const target = phrase.length / parts;
    const lines: string[] = [];
    let line = '';
    for (const word of phrase.split(/\s+/)) {
      if (line && line.length + word.length / 2 > target && lines.length < parts - 1) {
        lines.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    return [...lines, line];
  });
}

/** Show a sentence's phrases one after another across the time it takes to say it. */
function caption(sentence: string, seconds: number) {
  captionTimers.forEach(clearTimeout);
  const parts = phrases(sentence);
  const total = parts.reduce((sum, part) => sum + part.length, 0) || 1;
  let at = 0;
  captionTimers = parts.map((part) => {
    const timer = setTimeout(() => set({ mood: 'speaking', caption: part }), at);
    at += (seconds * 1000 * part.length) / total;
    return timer;
  });
}

function clearCaptions() {
  captionTimers.forEach(clearTimeout);
  captionTimers = [];
}

async function* once(text: string) {
  yield text;
}

export const assistant = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  setMood(mood: Mood) {
    if (state.mood !== mood) set({ mood });
  },

  /** Turn the eyes to a point on screen; null returns them to the user. */
  lookAt(point: { x: number; y: number } | null) {
    set({ lookAt: point });
  },

  /** Have him do one of his standby acts now, if he is doing nothing else. */
  perform(act: string) {
    set({ asked: { act, n: (state.asked?.n ?? 0) + 1 } });
  },

  setVoice(output: VoiceOutput | null) {
    voice = output;
  },

  /** Show an expression for a moment, then fall back to the current mood. */
  react(mood: Mood, ms = 900) {
    clearTimeout(reactionTimer);
    set({ reaction: mood });
    reactionTimer = setTimeout(() => set({ reaction: null }), ms);
  },

  /**
   * Speak: read the text aloud sentence by sentence, showing each phrase as
   * a subtitle while it is being said. Accepts a full string or a stream of chunks, so a streaming
   * language model can be passed straight in. A new call interrupts the
   * previous one. Resolves true once it has finished speaking, false if it
   * was interrupted. `stop` is called if it is interrupted, so that whatever
   * is writing the words can give up.
   */
  async say(source: string | AsyncIterable<string>, stop?: () => void) {
    const id = ++utterance;
    clearTimeout(lingerTimer);
    clearCaptions();
    voice?.stop();
    cutSource();
    point(null);
    follow({ kind: 'cut' });
    stopSource = stop ?? null;
    /* Something said unprompted, such as a reminder, is not an answer to the last message. */
    set({ said: null, ...(answering ? {} : { heard: null }) });
    /*
     * An answer that is still being written leaves a silence before its first
     * word. The voice may fill it; while it does he is seen to speak, and then
     * goes back to thinking.
     */
    clearTimeout(murmurTimer);
    const filled =
      answering && typeof source !== 'string'
        ? voice?.waiting?.(state.heard ?? '', (seconds) => {
            if (id !== utterance || state.mood !== 'thinking') return;
            set({ mood: 'speaking' });
            murmurTimer = setTimeout(() => id === utterance && state.mood === 'speaking' && state.caption === null && set({ mood: 'thinking' }), seconds * 1000);
          })
        : undefined;
    answering = false;
    /* Markers met with no words of their own yet: they belong to the sentence that follows. */
    const pending: string[] = [];
    const speak = (marked: string) => {
      pending.push(...[...marked.matchAll(MARK)].map((match) => match[1]));
      const sentence = marked.replace(MARK, '');
      if (!sentence.trim()) return;
      const [about] = pending.splice(0);
      const before = about === undefined ? undefined : () => id === utterance && point(about);
      if (voice) voice.speak(sentence, (seconds) => id === utterance && caption(sentence, seconds), before);
      else {
        before?.();
        caption(sentence, 0);
      }
    };
    const chunks = typeof source === 'string' ? once(source) : source;
    let text = '';
    let unspoken = '';

    try {
      for await (const chunk of chunks) {
        if (id !== utterance) return false;
        if (chunk.trim()) filled?.();
        unspoken += chunk;
        for (let match = SENTENCE.exec(unspoken); match; match = SENTENCE.exec(unspoken)) {
          speak(match[0]);
          unspoken = unspoken.slice(match[0].length);
        }
        text += chunk;
        set({ speech: unmarked(text), working: null });
        follow({ kind: 'saying', id, text: unmarked(text) });
      }
    } finally {
      filled?.();
    }
    if (id !== utterance) return false;

    /* The words are all here; there is nothing left to stop but the voice. */
    stopSource = null;
    follow({ kind: 'said', id, text: unmarked(text).trim() });
    speak(unspoken);
    await voice?.idle();
    if (id !== utterance) return false;

    set({ mood: 'idle', working: null, said: unmarked(text).trim() || null });
    lingerTimer = setTimeout(() => id === utterance && set({ speech: null, caption: null }), CAPTION_LINGER_MS);
    return true;
  },

  /** Stop talking, clear the subtitles and look back at the user. What was said so far stays to be read. */
  hush() {
    utterance++;
    clearTimeout(lingerTimer);
    clearTimeout(murmurTimer);
    clearCaptions();
    voice?.stop();
    cutSource();
    point(null);
    follow({ kind: 'cut' });
    set({ speech: null, caption: null, working: null, said: state.speech?.trim() || state.said, lookAt: null, mood: state.mood === 'speaking' ? 'idle' : state.mood });
  },

  /** Be told of the conversation as it happens: see `Turn`. */
  onTurn(follower: (turn: Turn) => void) {
    followers.add(follower);
    return () => {
      followers.delete(follower);
    };
  },

  /** Be told what is about to be spoken of, by its marker, and (with null) that the speaking was cut off. */
  onPoint(pointer: (id: string | null) => void) {
    pointers.add(pointer);
    return () => {
      pointers.delete(pointer);
    };
  },

  /** Fall silent in the middle of a reply and wait. The reply is not over: `resume` carries on with the sentence cut off. */
  pause() {
    voice?.hold?.();
    clearCaptions();
    set({ caption: null, mood: state.mood === 'speaking' ? 'idle' : state.mood });
  },

  resume() {
    voice?.resume?.();
  },

  /** Say again what was said about the marked thing before this one. */
  back() {
    clearCaptions();
    voice?.back?.();
  },

  /** Leave the rest of what is being said about this marked thing and go on to the next. */
  skip() {
    clearCaptions();
    voice?.skip?.();
  },

  /** Note what the user just said; the next thing spoken is the answer to it. */
  hear(words: string) {
    answering = true;
    /* The reply is a second or more away, which is the time headphones need to wake up. */
    voice?.wake?.();
    follow({ kind: 'heard', words });
    set({ heard: words, said: null });
  },

  /** Say on screen what is taking the time; null once it is over. Words arriving clear it too. */
  work(what: string | null) {
    if (state.working !== what) set({ working: what });
  },

  /** Clear the last exchange off the screen. */
  dismiss() {
    set({ heard: null, said: null });
  },
};
