import { conversation } from '../voice/conversation';

/**
 * Reading the language aloud: a word, or a sentence of a passage. The
 * device's own voice for the language does it, which costs nothing and
 * works with no connection. A device that has no voice for the language
 * borrows the assistant's hosted one, if there is one; failing both, the
 * device's usual voice is given the text with the language named, which is
 * the best that can be done there.
 *
 * While anything is read, a spoken conversation's microphone is closed, so
 * that the assistant does not take the reading for the user talking, and is
 * opened again after.
 */

const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

/** The device's voice for a language: one of the very region asked for, or else any of the language. */
export function deviceVoice(lang: string): SpeechSynthesisVoice | null {
  const all = synth?.getVoices() ?? [];
  const tag = (voice: SpeechSynthesisVoice) => voice.lang.replace('_', '-').toLowerCase();
  const voices = all.filter((voice) => tag(voice).startsWith(lang.slice(0, 2).toLowerCase()));
  return voices.find((voice) => tag(voice) === lang.toLowerCase()) ?? voices[0] ?? null;
}

/** Tell when the device's list of voices arrives or changes: it is empty until the browser has loaded it. */
export function onVoices(listener: () => void) {
  synth?.addEventListener?.('voiceschanged', listener);
  return () => synth?.removeEventListener?.('voiceschanged', listener);
}

let hosted: Promise<boolean> | null = null;
/** Whether the assistant speaks with a hosted voice, which can read any language. */
export const hasHosted = () =>
  (hosted ??= fetch('/api/voice')
    .then(async (response) => response.ok && ((await response.json()) as { hosted?: boolean }).hosted === true)
    .catch(() => false));

let held = 0;
let resume = false;

/** Close a spoken conversation's microphone until what is returned is called. Held more than once, it opens again at the last release. */
export function holdTalk() {
  if (held++ === 0) {
    const talk = conversation.getState();
    resume = talk.live || talk.armed;
    if (resume) conversation.end();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--held === 0 && resume) {
      resume = false;
      conversation.start();
    }
  };
}

export interface Saying {
  /** Settles when it has been read, or was stopped, or could not be read. */
  done: Promise<void>;
  stop(): void;
}

let current: Saying | null = null;

/** Read a text aloud in a language. Anything still being read is cut off first. */
export function say(text: string, lang: string, slow = false): Saying {
  current?.stop();
  const release = holdTalk();
  let over = false;
  let cancel = () => {};
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = () => {
      if (over) return;
      over = true;
      cancel();
      release();
      resolve();
    };
  });

  const byDevice = (voice: SpeechSynthesisVoice | null) => {
    if (!synth || over) return finish();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    try {
      if (voice) utterance.voice = voice;
    } catch {
      /* The language named is enough for the device to choose by. */
    }
    utterance.rate = slow ? 0.7 : 0.92;
    utterance.onend = finish;
    utterance.onerror = finish;
    /* Some browsers never say that they have finished: the reading is taken as over after the time it would fairly take. */
    const timer = window.setTimeout(finish, 2500 + text.length * (slow ? 170 : 120));
    cancel = () => {
      window.clearTimeout(timer);
      synth.cancel();
    };
    synth.cancel();
    synth.speak(utterance);
  };

  const byHosted = async () => {
    const stopped = new AbortController();
    cancel = () => stopped.abort();
    try {
      const response = await fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }), signal: stopped.signal });
      if (!response.ok) throw new Error('no audio');
      const url = URL.createObjectURL(await response.blob());
      if (over) return URL.revokeObjectURL(url);
      const audio = new Audio(url);
      audio.playbackRate = slow ? 0.8 : 1;
      const end = () => {
        URL.revokeObjectURL(url);
        finish();
      };
      audio.onended = end;
      audio.onerror = end;
      cancel = () => {
        audio.pause();
        URL.revokeObjectURL(url);
      };
      await audio.play();
    } catch {
      if (!over) byDevice(null);
    }
  };

  const voice = deviceVoice(lang);
  if (voice) byDevice(voice);
  else void hasHosted().then((can) => (over ? undefined : can ? byHosted() : byDevice(null)));

  const saying: Saying = { done, stop: finish };
  current = saying;
  void done.then(() => {
    if (current === saying) current = null;
  });
  return saying;
}

/** Stop whatever is being read. */
export const hush = () => current?.stop();
