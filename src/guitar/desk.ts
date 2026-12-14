import { assistant } from '../core/assistant';
import { chordOf, guitarNow, sessionWords, type GuitarNow } from '../core/guitar.ts';
import { guitarLog } from '../core/guitarLog';
import { dayKey } from '../core/items';
import { conversation } from '../voice/conversation';
import { speaker } from '../voice/speaker';
import { Analyser, type Listener } from './analyser.ts';
import { CLICK_HZ, ClickTrack } from './beat.ts';
import { PlayCoach, TunerCoach, aimReached, endLine, freshMemory } from './coach.ts';
import { BEATS, Changes, Freestyle, PlayAlong, StringCheck, Tuner, type ChangesView, type CheckView, type FreestyleView, type PlayView, type Result, type TunerView } from './drills.ts';

/**
 * The Guitar screen's hands: it opens the microphone, runs the click, has
 * the voice call the chords, feeds the sound to whichever drill is going
 * and tells the screen how that drill stands. Everything heard is worked
 * on in this page and dropped; what is kept of a drill is its few numbers.
 *
 * The microphone is opened raw. The echo cancelling and noise removal that
 * help a voice treat a ringing string as noise and wear it away, so they are
 * off here, and the assistant's own listening is closed while this listens:
 * it would take a guitar for someone speaking.
 *
 * It is also where the coach's remarks are said (`coach.ts` decides what
 * and when). One made while a drill listens is played beside the click,
 * and what the microphone hears while it sounds is set aside, as with the
 * chord names; one made when a drill ends is said in the assistant's own
 * voice, before its microphone opens again.
 */

export type Mode = 'tuner' | 'check' | 'changes' | 'play' | 'freestyle';

export interface PlayOptions {
  chords: string[];
  bpm: number;
  /** The voice says each chord a bar ahead. */
  calls: boolean;
}

export interface DeskState {
  /** What is listening now. */
  mode: Mode | null;
  /** The microphone is being opened. */
  opening: boolean;
  /** Why it is not listening, when it was asked to. */
  problem: string | null;
  /** How loud the microphone is, 0 to 1. */
  level: number;
  tuner: TunerView | null;
  check: CheckView | null;
  changes: ChangesView | null;
  play: (PlayView & { bpm: number; delayMeasured: boolean; calls: boolean }) | null;
  freestyle: FreestyleView | null;
  /** What the last drill came to, in a line, once it has been kept. */
  kept: string | null;
  /** The coach's latest remark. */
  remark: string | null;
  /** The coach's remarks are made at all, and aloud when the voice is on. */
  coaching: boolean;
}

const COACHING_KEY = 'guitar-coach';
let state: DeskState = { mode: null, opening: false, problem: null, level: 0, tuner: null, check: null, changes: null, play: null, freestyle: null, kept: null, remark: null, coaching: localStorage.getItem(COACHING_KEY) !== 'false' };
const listeners = new Set<() => void>();
function set(patch: Partial<DeskState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/* The small program that runs beside the sound and hands it over in blocks, each with the number of its first sample. */
const TAP = `registerProcessor('guitar-tap', class extends AudioWorkletProcessor {
  constructor() { super(); this.held = new Float32Array(512); this.filled = 0; this.first = 0; }
  process(inputs) {
    const sound = inputs[0] && inputs[0][0];
    if (!sound) return true;
    if (this.filled === 0) this.first = currentFrame;
    this.held.set(sound, this.filled);
    this.filled += sound.length;
    if (this.filled >= 512) { this.port.postMessage({ sound: this.held.slice(0), first: this.first }); this.filled = 0; }
    return true;
  }
});`;

interface Open {
  ctx: AudioContext;
  stream: MediaStream;
  analyser: Analyser;
  /** What the browser says of its own delay, out and in. */
  reported: number;
}

let open: Open | null = null;
let drill: (Listener & { view(): unknown }) | null = null;
/** The chord check that last finished, so that one of its strings can be heard again. */
let lastCheck: StringCheck | null = null;
/** Bumped by every start and stop, so that a start overtaken by a stop cleans up after itself. */
let turn = 0;
let click: { track: ClickTrack; next: number; timer: number; options: PlayOptions; clips: Map<string, AudioBuffer> } | null = null;
let dirty = false;
let resumeTalk = false;
/** When the drill last heard something it could use, and a count that tells one strum from the next. */
let heardAt = 0;
let strumsSeen = 0;
/** A part left listening to nothing stops by itself after this long, so that the microphone goes back to the assistant without a hand on the screen. */
const IDLE_MS = 30_000;
const IDLE_WORDS = 'Stopped listening: nothing was heard for half a minute.';

/* The coach, for the drill that is running. */
const memory = freshMemory();
let tunerCoach: TunerCoach | null = null;
let playCoach: PlayCoach | null = null;
/** How the log stood when the drill began, and when that was. */
let before: GuitarNow | null = null;
let beganAt = 0;
/** What the coach has said during this drill, kept with it for the summing up. */
let notes: string[] = [];
/** While the coach's voice sounds in a tuner or in freestyle, the microphone is taken to hear nothing: from and to, on the sound's own clock. */
let deaf: [number, number] | null = null;
const MOST_NOTES = 6;

async function openMicrophone(): Promise<Open> {
  if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode !== 'function') throw new Error('This browser cannot listen to a microphone from this page. It needs HTTPS, or localhost.');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
  } catch (error) {
    throw new Error((error as DOMException).name === 'NotAllowedError' ? 'Microphone access is blocked for this page. Allow it in the browser and press Start again.' : 'No microphone could be opened.');
  }
  try {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    await ctx.resume();
    const code = URL.createObjectURL(new Blob([TAP], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
    const analyser = new Analyser(ctx.sampleRate);
    const tap = new AudioWorkletNode(ctx, 'guitar-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    const reported = (ctx.outputLatency || 0) + (ctx.baseLatency || 0) + ((stream.getAudioTracks()[0]?.getSettings() as { latency?: number }).latency ?? 0.01);
    const made: Open = { ctx, stream, analyser, reported };
    tap.port.onmessage = (event: MessageEvent<{ sound: Float32Array; first: number }>) => heard(made, event.data.sound, event.data.first);
    ctx.createMediaStreamSource(stream).connect(tap);
    return made;
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error instanceof Error ? error : new Error('The microphone could not be listened to.');
  }
}

/** Let go of a microphone, and of the sound made beside it. */
function close(which: Open | null) {
  which?.stream.getTracks().forEach((track) => track.stop());
  void which?.ctx.close().catch(() => {});
}

/** A block of sound has come in. One from a microphone that is being let go of, whose clock is another's, is not for the drill that has started since. */
function heard(from: Open, sound: Float32Array, first: number) {
  if (from !== open || !drill) return;
  const at = first / open.analyser.rate;
  open.analyser.push(deaf && at >= deaf[0] && at <= deaf[1] ? new Float32Array(sound.length) : sound, first);
  if (click && drill instanceof PlayAlong) drill.delay = click.track.upTo((first + sound.length) / open.analyser.rate);
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(show);
}

/** Tell the screen how the drill stands, and end the drills that end by themselves. */
function show() {
  dirty = false;
  if (!drill || !state.mode || !open) return;
  const level = open.analyser.level;
  const now = performance.now();
  if (drill instanceof Tuner) {
    const view = drill.view();
    if (view?.fresh) heardAt = now;
    set({ level, tuner: view });
    remark(tunerCoach?.hear(view, now / 1000));
  } else if (drill instanceof Freestyle) {
    const view = drill.view();
    if (view.label) heardAt = now;
    set({ level, freestyle: view });
    remark(aimReached(before, view.seconds, memory, dayKey()));
  } else if (drill instanceof PlayAlong) {
    const view = drill.view();
    if (view.strums !== strumsSeen) heardAt = now;
    strumsSeen = view.strums;
    set({ level, play: { ...view, bpm: drill.bpm, delayMeasured: drill.delay.measured, calls: click?.options.calls ?? false } });
    remark(playCoach?.hear(view, drill.delay.measured) ?? aimReached(before, (now - beganAt) / 1000, memory, dayKey()));
  } else if (drill instanceof StringCheck) {
    const view = drill.view();
    if (view.hearing) heardAt = now;
    set({ level, check: view });
    if (drill.done) return finish(drill.result());
  } else if (drill instanceof Changes) {
    heardAt = now;
    set({ level, changes: drill.view() });
    if (drill.done) {
      tick(open.ctx.currentTime + 0.05, true);
      tick(open.ctx.currentTime + 0.25, true);
      return finish(drill.result());
    }
  }
  if (now - heardAt > IDLE_MS) finish(drill instanceof PlayAlong || drill instanceof Freestyle ? drill.result() : null, IDLE_WORDS);
}

/** The coach has something to say while the drill listens: show it, and say it if the voice is on. */
function remark(words: string | null | undefined) {
  if (!words || !state.coaching || !open) return;
  notes.push(words);
  set({ remark: words });
  if (!speaker.isEnabled()) return;
  const from = open;
  const mine = turn;
  void voiceOf(from.ctx, words).then((clip) => {
    if (!clip || mine !== turn || open !== from) return;
    const { ctx } = from;
    let at = ctx.currentTime + 0.05;
    if (drill instanceof PlayAlong && click) {
      /* Just after the first strum of the next bar, and over before that bar's chord is called. Where the tempo leaves no room for both, the remark is only shown. */
      const { track } = click;
      const beat = Math.ceil((ctx.currentTime + 0.1 - track.first) / track.period / BEATS) * BEATS;
      at = track.first + beat * track.period + SAID_AFTER_S;
      const called = track.first + (beat + BEATS - 2) * track.period + SAID_AFTER_S;
      if (click.options.calls && at + clip.duration > called - 0.1) return;
      drill.hush(at, at + clip.duration);
    } else deaf = [at - 0.05, at + clip.duration + 0.3];
    const voice = ctx.createBufferSource();
    voice.buffer = clip;
    voice.connect(ctx.destination);
    voice.start(at);
  });
}

/**
 * Stop listening and keep what the drill measured, if it measured anything.
 * `why`: it stopped by itself, and this says so. `quiet`: nothing is said
 * aloud of how it went, because the user has turned to something else.
 */
function finish(result: Result | null, why?: string, quiet = false) {
  const mine = ++turn;
  const ended = state.coaching ? endLine(result, before, memory, dayKey(), drill instanceof StringCheck ? drill.view() : undefined) : null;
  const said = [...notes, ...(ended ? [ended] : [])].slice(-MOST_NOTES);
  notes = [];
  tunerCoach = null;
  playCoach = null;
  deaf = null;
  /* The microphone is let go of a moment later: the last clicks are still to sound. */
  const closing = open;
  window.setTimeout(() => close(closing), 400);
  if (click) window.clearInterval(click.timer);
  if (drill instanceof StringCheck) lastCheck = drill;
  open = null;
  click = null;
  drill = null;
  set({ mode: null, opening: false, level: 0, remark: ended ?? (why ? null : state.remark), ...(why && { kept: why }) });
  if (result) void guitarLog.add({ ...result, ...(said.length > 0 && { notes: said }) }).then((trouble) => set({ kept: [why, trouble ?? `Kept: ${sessionWords({ ...result, id: '', at: '', day: '' })}.`].filter(Boolean).join(' ') }));
  /* The assistant's microphone opens again once the coach has had its say, so that it does not hear itself. Nothing is owed if another drill has started by then. */
  const back = () => {
    if (mine !== turn) return;
    if (resumeTalk) conversation.start();
    resumeTalk = false;
  };
  const aloud = [ended, why && resumeTalk ? 'I have stopped listening to the guitar.' : null].filter(Boolean).join(' ');
  if (aloud && !quiet && speaker.isEnabled()) void assistant.say(aloud).then(back, back);
  else back();
}

/** One click of the metronome at a moment of the sound's own clock. Only high sound, where no string is, so that it is never taken for a strum. */
function tick(at: number, strong: boolean) {
  if (!open) return;
  const { ctx } = open;
  const tone = ctx.createOscillator();
  const loudness = ctx.createGain();
  tone.frequency.value = CLICK_HZ;
  loudness.gain.setValueAtTime(0, at);
  loudness.gain.linearRampToValueAtTime(strong ? 0.6 : 0.3, at + 0.002);
  loudness.gain.exponentialRampToValueAtTime(0.0001, at + 0.03);
  tone.connect(loudness).connect(ctx.destination);
  tone.start(at);
  tone.stop(at + 0.04);
}

/** How long after the third strum the next chord is said. */
const SAID_AFTER_S = 0.15;

/** The voice saying a sentence, fetched once and kept for this visit: a chord is called many times, and the coach's remarks repeat. */
const clips = new Map<string, Promise<AudioBuffer | null>>();
function voiceOf(ctx: AudioContext, words: string): Promise<AudioBuffer | null> {
  let clip = clips.get(words);
  if (!clip) {
    clip = fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: words }) })
      .then(async (response) => (response.ok ? await ctx.decodeAudioData(await response.arrayBuffer()) : null))
      .catch(() => null);
    clips.set(words, clip);
    /* One that failed is asked for again next time. */
    void clip.then((made) => made || clips.delete(words));
  }
  return clip;
}
const clipOf = (ctx: AudioContext, chord: string) => voiceOf(ctx, `${chordOf(chord)!.name}.`);

/** Send to the speaker every click, and every call of a chord, due in the next fifth of a second. */
function schedule() {
  if (!open || !click || !(drill instanceof PlayAlong)) return;
  const { ctx } = open;
  const { track, options } = click;
  while (track.first + click.next * track.period < ctx.currentTime + 0.2) {
    const beat = click.next++;
    const at = track.first + beat * track.period;
    tick(at, beat % BEATS === 0);
    /*
     * The next chord is said just after the third strum of the bar. That leaves a beat and more to get the
     * fingers ready, and at a beginner's tempo the name is over before the fourth strum, so no strum is lost
     * to it: what the microphone hears while the voice sounds is not judged.
     */
    if (!options.calls || beat % BEATS !== BEATS - 2) continue;
    const clip = click.clips.get(drill.chordOfBar(Math.floor(beat / BEATS) + 1));
    if (!clip) continue;
    const voice = ctx.createBufferSource();
    voice.buffer = clip;
    voice.connect(ctx.destination);
    voice.start(at + SAID_AFTER_S);
    drill.hush(at + SAID_AFTER_S, at + SAID_AFTER_S + clip.duration);
  }
}

export const desk = {
  getState: () => state,

  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /** Start listening for one part of the screen. Whatever was listening before is stopped, and kept if it measured anything. */
  async start(mode: Mode, options: { chord?: string; pair?: [string, string]; play?: PlayOptions; resume?: StringCheck } = {}) {
    /* The assistant's own microphone would hear the guitar as speech. It is closed for as long as this listens, and opened again after if it was open. */
    const wasTalking = resumeTalk || conversation.getState().live || conversation.getState().armed;
    resumeTalk = false;
    desk.stop(true);
    const mine = ++turn;
    resumeTalk = wasTalking;
    conversation.end();
    /* Whatever the coach was still saying of the last drill would be heard as the guitar. */
    assistant.hush();
    set({ mode, opening: true, problem: null, kept: null, remark: null, tuner: null, freestyle: null, play: null, ...(mode === 'check' && { check: options.resume?.view() ?? null }), ...(mode === 'changes' && { changes: null }) });
    try {
      const made = await openMicrophone();
      if (mine !== turn) return close(made);
      open = made;
      const { ctx, analyser } = made;
      if (mode === 'tuner') drill = new Tuner();
      else if (mode === 'freestyle') drill = new Freestyle();
      else if (mode === 'check') drill = options.resume ?? new StringCheck(chordOf(options.chord ?? 'Em')!);
      else if (mode === 'changes') {
        const from = ctx.currentTime + 3.2;
        [3, 2, 1, 0].forEach((left) => tick(from - left, left === 0));
        drill = new Changes(options.pair![0], options.pair![1], from);
      } else {
        const play = options.play!;
        const calls = play.calls && speaker.isEnabled();
        const names = new Map<string, AudioBuffer>();
        if (calls) {
          /* The names are fetched before the click starts; one that cannot be had is simply not said. */
          const fetched = await Promise.race([Promise.all(play.chords.map(async (chord) => [chord, await clipOf(ctx, chord)] as const)), new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000))]);
          if (mine !== turn) return;
          for (const [chord, clip] of fetched ?? []) if (clip) names.set(chord, clip);
        }
        const along = new PlayAlong(play.chords, play.bpm);
        const first = ctx.currentTime + 0.4;
        along.begin(first);
        along.delay = { seconds: open.reported, measured: false };
        drill = along;
        click = { track: new ClickTrack(first, 60 / play.bpm, analyser.clicks, open.reported), next: 0, timer: window.setInterval(schedule, 25), options: { ...play, calls: names.size > 0 }, clips: names };
        schedule();
      }
      analyser.listener = drill;
      heardAt = performance.now();
      strumsSeen = 0;
      beganAt = heardAt;
      notes = [];
      const log = guitarLog.get();
      before = log ? guitarNow(log) : null;
      tunerCoach = mode === 'tuner' ? new TunerCoach() : null;
      playCoach = mode === 'play' ? new PlayCoach() : null;
      set({ opening: false });
    } catch (error) {
      if (mine !== turn) return;
      close(open);
      open = null;
      drill = null;
      set({ mode: null, opening: false, problem: (error as Error).message });
      if (resumeTalk) conversation.start();
      resumeTalk = false;
    }
  },

  /** Whether the coach remarks on the playing. Remembered in this browser. */
  setCoaching(on: boolean) {
    localStorage.setItem(COACHING_KEY, JSON.stringify(on));
    set({ coaching: on, ...(!on && { remark: null }) });
  },

  /** Stop listening. A drill that got far enough to say something is kept. `quiet`: without a word from the coach, as when the screen is closed or the user starts talking. */
  stop(quiet = false) {
    if (!state.mode) return;
    const current = drill;
    finish(current instanceof PlayAlong || current instanceof Freestyle ? current.result() : null, undefined, quiet);
  },

  /** In the chord check, hear one string again. */
  again(string: number) {
    if (drill instanceof StringCheck) return drill.again(string);
    if (!lastCheck) return;
    lastCheck.resume();
    lastCheck.again(string);
    void desk.start('check', { resume: lastCheck });
  },

  /** Forget what the last drill showed, as when another chord is chosen. */
  clear(what: 'check' | 'changes') {
    if (state.mode === what) return;
    if (what === 'check') lastCheck = null;
    set({ [what]: null, kept: null });
  },
};

/* The user has started talking to the assistant: the guitar gives the microphone back. */
conversation.subscribe(() => {
  if (state.mode && conversation.getState().live) {
    resumeTalk = false;
    desk.stop(true);
  }
});
