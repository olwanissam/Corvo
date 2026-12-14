import { chordOf, sessionWords } from '../core/guitar.ts';
import { guitarLog } from '../core/guitarLog';
import { conversation } from '../voice/conversation';
import { speaker } from '../voice/speaker';
import { Analyser, type Listener } from './analyser.ts';
import { CLICK_HZ, ClickTrack } from './beat.ts';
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
}

let state: DeskState = { mode: null, opening: false, problem: null, level: 0, tuner: null, check: null, changes: null, play: null, freestyle: null, kept: null };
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
  open.analyser.push(sound, first);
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
  if (drill instanceof Tuner) set({ level, tuner: drill.view() });
  else if (drill instanceof Freestyle) set({ level, freestyle: drill.view() });
  else if (drill instanceof PlayAlong) set({ level, play: { ...drill.view(), bpm: drill.bpm, delayMeasured: drill.delay.measured, calls: click?.options.calls ?? false } });
  else if (drill instanceof StringCheck) {
    set({ level, check: drill.view() });
    if (drill.done) finish(drill.result());
  } else if (drill instanceof Changes) {
    set({ level, changes: drill.view() });
    if (drill.done) {
      tick(open.ctx.currentTime + 0.05, true);
      tick(open.ctx.currentTime + 0.25, true);
      finish(drill.result());
    }
  }
}

/** Stop listening and keep what the drill measured, if it measured anything. */
function finish(result: Result | null) {
  turn++;
  /* The microphone is let go of a moment later: the last clicks are still to sound. */
  const closing = open;
  window.setTimeout(() => close(closing), 400);
  if (click) window.clearInterval(click.timer);
  if (drill instanceof StringCheck) lastCheck = drill;
  open = null;
  click = null;
  drill = null;
  set({ mode: null, opening: false, level: 0 });
  if (result) void guitarLog.add(result).then((trouble) => set({ kept: trouble ?? `Kept: ${sessionWords({ ...result, id: '', at: '', day: '' })}.` }));
  if (resumeTalk) conversation.start();
  resumeTalk = false;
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

/** The voice saying a chord's name, fetched once and kept for this visit. */
const clips = new Map<string, Promise<AudioBuffer | null>>();
function clipOf(ctx: AudioContext, chord: string): Promise<AudioBuffer | null> {
  let clip = clips.get(chord);
  if (!clip) {
    clip = fetch('/api/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `${chordOf(chord)!.name}.` }) })
      .then(async (response) => (response.ok ? await ctx.decodeAudioData(await response.arrayBuffer()) : null))
      .catch(() => null);
    clips.set(chord, clip);
    /* One that failed is asked for again next time. */
    void clip.then((made) => made || clips.delete(chord));
  }
  return clip;
}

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
    desk.stop();
    const mine = ++turn;
    resumeTalk = wasTalking;
    conversation.end();
    set({ mode, opening: true, problem: null, kept: null, tuner: null, freestyle: null, play: null, ...(mode === 'check' && { check: options.resume?.view() ?? null }), ...(mode === 'changes' && { changes: null }) });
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

  /** Stop listening. A drill that got far enough to say something is kept. */
  stop() {
    if (!state.mode) return;
    const current = drill;
    finish(current instanceof PlayAlong || current instanceof Freestyle ? current.result() : null);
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
    desk.stop();
  }
});
