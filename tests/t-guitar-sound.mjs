/* The guitar coach's hearing, on made-up sound: pitch, chords, strums, the click's delay, and each drill. No browser, no server. */
import { RATE, rng, hz, OPEN, SHAPES, Guitar, pluck, strum, click, mix, hiss, feed } from './guitar-synth.mjs';
const APP = process.env.APP ?? new URL('./app', import.meta.url).pathname;
const { detectPitch } = await import(APP + '/src/guitar/pitch.ts');
const { magnitudes, chromaOf, guessChord, blend } = await import(APP + '/src/guitar/spectrum.ts');
const { Onsets, ClickEar, Delay, ClickTrack, tempoOf, CLICK_HZ } = await import(APP + '/src/guitar/beat.ts');
const { Analyser } = await import(APP + '/src/guitar/analyser.ts');
const { Tuner, StringCheck, Changes, PlayAlong, Freestyle } = await import(APP + '/src/guitar/drills.ts');
const { chordOf } = await import(APP + '/src/core/guitar.ts');

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail === '' ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`);
};
const cents = (heard, note) => 1200 * Math.log2(heard / hz(note));
const quiet = (seconds) => new Float32Array(Math.round(seconds * RATE));
const only = process.env.ONLY?.split(',');
const part = (name) => !only || only.includes(name);

/* ---- pitch */
if (part('pitch')) {
  const rand = rng(1);
  const worst = { full: 0, thin: 0, sharp: 0 };
  for (const note of OPEN) {
    for (const [kind, off, thin] of [['full', 0, false], ['thin', 0, true], ['sharp', 0.17, false]]) {
      const pitch = detectPitch(pluck(note + off, 0.5, { rand, thin }).subarray(4800, 4800 + 4096), RATE);
      worst[kind] = Math.max(worst[kind], pitch ? Math.abs(cents(pitch.hz, note + off)) : 999);
    }
  }
  check('each open string is heard within two cents', worst.full < 2, worst.full.toFixed(2));
  check('and through a small microphone that hears little of the low notes', worst.thin < 3, worst.thin.toFixed(2));
  check('a string 17 cents sharp is heard as that', worst.sharp < 2, worst.sharp.toFixed(2));
  check('silence and hiss have no pitch', detectPitch(quiet(0.1).subarray(0, 4096), RATE) === null && (detectPitch(hiss(quiet(0.1), 0.01, rand).subarray(0, 4096), RATE)?.clarity ?? 0) < 0.5);
  let fretted = 0;
  for (let note = 40; note <= 76; note++) fretted = Math.max(fretted, Math.abs(cents(detectPitch(pluck(note, 0.4, { rand }).subarray(4000, 8096), RATE)?.hz ?? 1, note)));
  check('every note up to the twelfth fret of the first string', fretted < 3, fretted.toFixed(2));
}

/* ---- the tuner */
if (part('tuner')) {
  const rand = rng(2);
  const tuner = new Tuner();
  const analyser = new Analyser(RATE);
  analyser.listener = tuner;
  feed(analyser, hiss(pluck(45 - 0.2, 1.2, { rand }), 0.0005, rand));
  const view = tuner.view();
  check('the tuner says A, twenty cents flat, the fifth string', view?.note === 'A' && Math.abs(view.cents + 20) <= 2 && view.string === 1 && view.fresh, view);
  feed(analyser, quiet(1.5), { from: Math.round(1.2 * RATE) });
  check('and keeps the last note, marked as no longer sounding, when the string has died', tuner.view()?.note === 'A' && tuner.view()?.fresh === false, tuner.view());
  feed(analyser, pluck(64 + 0.08, 1, { rand }), { from: Math.round(2.7 * RATE) });
  check('a new string takes over at once', tuner.view()?.note === 'E' && tuner.view()?.string === 5 && Math.abs(tuner.view().cents - 8) <= 2, tuner.view());
}

/* ---- chords */
const heardChord = (sound, among, any) => {
  const frames = [];
  const analyser = new Analyser(RATE);
  analyser.listener = { wants: { pitch: false, chroma: true }, onset() {}, frame: (frame) => frame.time >= 0.2 && frame.time <= 0.45 && frame.chroma && frames.push(frame.chroma) };
  feed(analyser, sound);
  return guessChord(blend(frames), among, any);
};
if (part('chords')) {
  const rand = rng(3);
  const names = Object.keys(SHAPES);
  const wrong = { full: [], thin: [], up: [], noisy: [] };
  let margin = 1;
  for (let round = 0; round < 6; round++) {
    for (const name of names) {
      for (const [kind, options, noise] of [['full', {}, 0.0005], ['thin', { thin: true }, 0.0005], ['up', { up: true }, 0.0005], ['noisy', {}, 0.006]]) {
        const guesses = heardChord(hiss(strum(name, 0.6, { rand, ...options }), noise, rand));
        if (guesses[0].id !== name) wrong[kind].push(`${name}->${guesses[0].id}`);
        else if (kind === 'full') margin = Math.min(margin, guesses[0].score - guesses[1].score);
      }
    }
  }
  check('each of the eight open chords is recognised, strummed down', wrong.full.length === 0, wrong.full.join(' ') || `closest call ${margin.toFixed(3)}`);
  check('and strummed up', wrong.up.length === 0, wrong.up.join(' '));
  check('and through a small microphone', wrong.thin.length === 0, wrong.thin.join(' '));
  check('and with the room hissing', wrong.noisy.length === 0, wrong.noisy.join(' '));
  const pairs = [['E', 'Em'], ['A', 'Am'], ['D', 'Dm'], ['C', 'Am'], ['G', 'Em']];
  const mixed = pairs.filter(([a, b]) => heardChord(strum(a, 0.6, { rand }), [a, b])[0].id !== a || heardChord(strum(b, 0.6, { rand }), [a, b])[0].id !== b);
  check('a major chord is told from its minor, and from the chords that share two notes with it', mixed.length === 0, mixed);
  check('any chord can be named in freestyle, an open one by its shape', heardChord(strum('G', 0.6, { rand }), undefined, true)[0].id === 'G' && heardChord(strum('Dm', 0.6, { rand }), undefined, true)[0].id === 'Dm');
  check('silence is no chord', chromaOf(magnitudes(quiet(0.2).subarray(0, 8192)), RATE) === null);
}

/* ---- strums */
if (part('strums')) {
  const rand = rng(4);
  const all = [];
  const run = (gap, count, options = {}) => {
    const guitar = new Guitar(2.5 + gap * count, { rand, ...options });
    const at = Array.from({ length: count }, (_, i) => 1 + i * gap);
    at.forEach((time, i) => guitar.strum(options.same ?? ['G', 'C', 'Em', 'D'][i % 4], time, { up: i % 3 === 2 }));
    const found = new Onsets(RATE).push(guitar.sound(options.noise), 0);
    const errors = at.map((time) => found.find((f) => Math.abs(f - time) < 0.045)).filter((f) => f !== undefined).map((f, i) => f - at.find((time) => Math.abs(f - time) < 0.045));
    return { hit: errors.length, extra: found.length - errors.length, errors, worst: Math.max(...errors.map(Math.abs)) * 1000 };
  };
  for (const [gap, label, options] of [[1, 'a second apart', {}], [0.5, 'half a second apart', {}], [0.5, 'played softly', { loud: 0.02 }], [0.5, 'through a small microphone', { thin: true }], [0.5, 'in a hissing room', { noise: 0.004 }], [0.6, 'of the same chord over and over', { same: 'Em' }]]) {
    const result = run(gap, 16, options);
    all.push(...result.errors);
    check(`strums ${label}: each found once, within 35 ms`, result.hit === 16 && result.extra === 0 && result.worst < 35, `${result.hit} of 16, ${result.extra} extra, worst ${result.worst.toFixed(0)} ms`);
  }
  const mean = (all.reduce((a, b) => a + b, 0) / all.length) * 1000;
  check('and on average at the moment they were struck, to within 4 ms', Math.abs(mean) < 4, `${mean.toFixed(1)} ms`);
  const fast = run(0.3, 16);
  check('two hundred strums a minute: nearly all found', fast.hit >= 14 && fast.extra <= 1, `${fast.hit} of 16, ${fast.extra} extra`);
  const ringing = new Guitar(7, { rand }).strum('Em', 0.5);
  check('a chord left to ring for six seconds is one strum', new Onsets(RATE).push(ringing.sound(), 0).length === 1);
  check('a microphone opened on a chord that is already ringing does not take its arrival for a strum', new Onsets(RATE).push(ringing.sound().subarray(Math.round(0.9 * RATE)), 0).length === 0);
  /* After true silence, as a noise gate leaves, wherever the pluck falls against the detector's own steps. */
  let found = 0, tried = 0;
  for (let lead = 0; lead < 2048; lead += 37) {
    const sound = new Float32Array(RATE + lead + RATE);
    sound.set(pluck(48, 1, { rand }), RATE + lead);
    tried++;
    if (new Onsets(RATE).push(sound, 0).length === 1) found++;
  }
  check('a string picked out of dead silence is found, wherever it falls', found === tried, `${found} of ${tried}`);
  check('hiss alone is none, soft or loud', new Onsets(RATE).push(hiss(quiet(3), 0.0005, rand), 0).length === 0 && new Onsets(RATE).push(hiss(quiet(3), 0.004, rand), 0).length === 0);
  const clicks = hiss(quiet(6), 0.0005, rand);
  for (let i = 0; i < 9; i++) mix(clicks, click(RATE, 0.2), 0.5 + i * 0.5);
  check('the click alone is not taken for a strum', new Onsets(RATE).push(clicks, 0).length === 0, new Onsets(RATE).push(clicks, 0).length);
  const soft = new Guitar(3, { rand }).pluck(4, 0, 1, { loud: 0.02 });
  check('one soft string picked is found', new Onsets(RATE).push(soft.sound(), 0).length === 1);
  check('the pace of strums is told', tempoOf([0, 0.5, 1.0, 1.51, 2.0, 2.5]) === 120 && tempoOf([0, 0.75, 1.5, 2.25]) === 80 && tempoOf([0, 1]) === null);
}

/* ---- the click's delay */
if (part('click')) {
  const rand = rng(5);
  const scene = (heard) => {
    const guitar = new Guitar(11, { rand });
    for (let i = 0; i < 9; i++) guitar.strum(i % 2 ? 'D' : 'A', 1 + i + 0.083 + (rand() - 0.5) * 0.12);
    const sound = guitar.sound();
    if (heard) for (let i = 0; i < 9; i++) mix(sound, click(RATE, 0.03), 1 + i + 0.083);
    return sound;
  };
  const sound = scene(true);
  const ear = new ClickEar(RATE);
  ear.push(sound, 0);
  const delays = [8, 9].map((time) => ear.delayOf(time));
  check('the click is heard 83 ms after it was sent, to within 4 ms, with strums on top of it', delays.every((delay) => delay !== null && Math.abs(delay - 0.083) < 0.004), delays.map((d) => d && Math.round(d * 1000)));
  const analyser = new Analyser(RATE);
  const track = new ClickTrack(1, 1, analyser.clicks, 0.03);
  const seen = [];
  feed(analyser, sound, { each: (time) => seen.push([time, track.upTo(time)]) });
  const early = seen.find(([time]) => time >= 2.6)[1];
  const later = seen.at(-1)[1];
  check('before enough clicks have gone by, the delay is what the browser reports', early.measured === false && early.seconds === 0.03, early);
  check('after four it is the delay measured', later.measured && Math.abs(later.seconds - 0.083) < 0.004, later);
  const deaf = new Analyser(RATE);
  const deafTrack = new ClickTrack(1, 1, deaf.clicks, 0.03);
  let guess;
  feed(deaf, scene(false), { each: (time) => (guess = deafTrack.upTo(time)) });
  check('with headphones on, strums alone are not taken for the click', guess.measured === false && guess.seconds === 0.03, guess);
  const delay = new Delay(0.02);
  [0.08, 0.31, 0.081, 0.079, 0.082].forEach((value) => delay.add(value));
  check('one stray reading among the clicks does not move it', delay.get().measured && Math.abs(delay.get().seconds - 0.081) < 0.002, delay.get());
  check('the click is at the pitch the listener expects', CLICK_HZ === 5000);
}

/* ---- a chord, string by string */
if (part('check')) {
  const rand = rng(6);
  const run = (name, alter = {}) => {
    const chord = chordOf(name);
    const drill = new StringCheck(chord);
    const analyser = new Analyser(RATE);
    analyser.listener = drill;
    const strings = chord.frets.map((fret, string) => ({ fret, string })).filter(({ fret }) => fret >= 0);
    /* Each string is picked once when it is played right. Played wrong it is asked for again: `then` is how the later picks go, and without it they all go the same wrong way. */
    const wrong = (how) => how && (how.muted || how.fret !== undefined);
    const picks = strings.flatMap(({ fret, string }) => {
      const how = alter[string];
      const goes = !wrong(how) ? [how ?? {}] : how.then ? [how, ...how.then] : [how, how, how];
      return goes.map((go) => ({ string, fret: go.fret ?? fret, muted: go.muted, off: go.off, soon: go.soon }));
    });
    /* The chord is held: every string picked keeps ringing while the next ones are. */
    const guitar = new Guitar(1.5 + picks.length * 1.5 + 1, { rand, thin: alter.thin });
    let at = 1;
    for (const pick of picks) {
      at += pick.soon ?? 1.5;
      guitar.pluck(pick.string, pick.fret, at - 1.5, { muted: pick.muted, off: pick.off, ring: 4 });
    }
    const seen = [];
    const tried = [];
    feed(analyser, guitar.sound(), { each: () => { const view = drill.view(); seen.push(view.next); tried.push(view.trying ? view.next + ':' + view.trying.verdict.state + ':' + view.trying.left : '-'); } });
    return { drill, view: drill.view(), order: seen.filter((next, i) => i === 0 || next !== seen[i - 1]), tried: tried.filter((one, i) => i === 0 || one !== tried[i - 1]) };
  };
  const clean = run('C');
  check('a C held and picked string by string: five strings ring, the sixth is left out', clean.drill.done && clean.view.strings[0] === 'skip' && clean.view.strings.slice(1).every((s) => s.state === 'rings') && JSON.stringify(clean.drill.result().strings) === '{"ring":5,"of":5}', clean.view.strings);
  check('it asks for the strings from the thickest to the thinnest', JSON.stringify(clean.order) === '[1,2,3,4,5,null]', clean.order);
  const dead = run('C', { 2: { muted: true } });
  check('a string stopped dead by a finger is muffled, the others still ring', dead.view.strings[2].state === 'muffled' && dead.view.strings.filter((s) => s !== 'skip' && s.state === 'rings').length === 4, dead.view.strings);
  const deadOctave = run('C', { 4: { muted: true } });
  check('even when its note is already ringing an octave lower on another string', deadOctave.view.strings[4].state === 'muffled' && deadOctave.view.strings.filter((s) => s !== 'skip' && s.state === 'rings').length === 4, deadOctave.view.strings);
  const open = run('C', { 4: { fret: 0 } });
  check('the second string left open is the wrong note, and it says which was heard', open.view.strings[4].state === 'wrong' && open.view.strings[4].heard === 'B' && open.drill.result().strings.ring === 4, open.view.strings[4]);
  const flat = run('G', { 5: { off: -0.3 } });
  check('a string a little flat still rings, with how flat', flat.view.strings[5].state === 'rings' && Math.abs(flat.view.strings[5].cents + 30) <= 6, flat.view.strings[5]);
  const all = ['Em', 'Am', 'G', 'D', 'A', 'E', 'Dm'].map((name) => [name, run(name).view.strings.filter((s) => s !== 'skip').map((s) => s.state)]);
  check('every string of the other seven chords rings when played right', all.every(([, states]) => states.every((state) => state === 'rings')), all.filter(([, states]) => states.some((state) => state !== 'rings')));
  const thin = run('Em', { thin: true });
  check('through a small microphone every string of E minor is still heard', thin.view.strings.every((s) => s.state === 'rings'), thin.view.strings.map((s) => s.state));
  clean.drill.again(3);
  check('one string can be heard again', clean.drill.view().next === 3 && clean.drill.view().strings[3] === null && !clean.drill.done);

  /* A string that does not ring is not left at once. */
  check('a string left muffled is asked for three times before the check moves on', JSON.stringify(dead.order) === '[1,2,3,4,5,null]' && dead.tried.join() === '-,2:muffled:2,2:muffled:1,-', dead.tried.join());
  const fixed = run('C', { 2: { muted: true, then: [{}] } });
  check('muffled, then put right and picked again, it rings: five of five', fixed.drill.done && fixed.view.strings.slice(1).every((s) => s.state === 'rings') && JSON.stringify(fixed.drill.result().strings) === '{"ring":5,"of":5}' && fixed.tried.join() === '-,2:muffled:2,-', JSON.stringify({ strings: fixed.view.strings, tried: fixed.tried }));
  const second = run('C', { 4: { fret: 0, then: [{ muted: true }, {}] } });
  check('the wrong note, then muffled, then right on the last go: it rings', second.view.strings[4].state === 'rings' && second.tried.join() === '-,4:wrong:2,4:muffled:1,-', second.tried.join());
  /* The same string picked twice in quick succession, as a strum across it or a pick that catches it on the way back does. */
  const echo = (() => {
    const chord = chordOf('C');
    const drill = new StringCheck(chord);
    const analyser = new Analyser(RATE);
    analyser.listener = drill;
    const guitar = new Guitar(10, { rand });
    guitar.pluck(1, 3, 1, { ring: 4 });
    guitar.pluck(1, 3, 1.55, { ring: 4 });
    [2, 3, 4, 5].forEach((string, i) => guitar.pluck(string, chord.frets[string], 3 + i * 1.5, { ring: 4 }));
    feed(analyser, guitar.sound());
    return drill.view();
  })();
  check('a string caught twice in half a second is one pick, not that string and the next', echo.next === null && echo.strings.slice(1).every((s) => s.state === 'rings'), echo.strings);
  const view0 = new StringCheck(chordOf('C')).view();
  check('before anything is picked it is ready for the first string', view0.ready === true && view0.trying === null && view0.next === 1);
}

/* ---- a minute of changes */
if (part('changes')) {
  const rand = rng(7);
  const run = (plan, seconds = 60) => {
    const drill = new Changes('G', 'C', 3, seconds);
    const analyser = new Analyser(RATE);
    analyser.listener = drill;
    const guitar = new Guitar(3 + seconds + 2.5, { rand });
    for (const [at, name, options] of plan) guitar.strum(name, at, { ring: 2, ...options });
    const phases = [];
    feed(analyser, guitar.sound(), { each: () => phases.push(drill.view().phase) });
    return { drill, phases: [...new Set(phases)] };
  };
  const steady = run(Array.from({ length: 40 }, (_, i) => [3.2 + i * 1.5, i % 2 ? 'C' : 'G']).filter(([at]) => at < 63));
  check('G and C in turn every second and a half for a minute: 39 changes', steady.drill.view().changes === 39 && steady.drill.done, steady.drill.view().changes);
  check('it counts in, runs and ends', JSON.stringify(steady.phases) === '["ready","going","done"]', steady.phases);
  const fours = run(Array.from({ length: 108 }, (_, i) => [3.2 + i * 0.55, Math.floor(i / 4) % 2 ? 'C' : 'G', { up: i % 2 === 1 }]).filter(([at]) => at < 62.5));
  check('four strums on each chord count one change, not four', fours.drill.view().changes === 26, fours.drill.view().changes);
  const early = run([[1, 'G'], [2, 'C'], [3.5, 'G'], [5, 'C'], [63.5, 'G'], [64.5, 'C']], 60);
  check('strums before the count-in ends and after the minute do not count', early.drill.view().changes === 1, early.drill.view().changes);
  const fast = run(Array.from({ length: 70 }, (_, i) => [3.2 + i * 0.85, i % 2 ? 'C' : 'G']).filter(([at]) => at < 62.5));
  check('seventy changes a minute are kept up with', fast.drill.view().changes >= 67, fast.drill.view().changes);
  check('what is saved is the count and the pair', JSON.stringify(steady.drill.result()) === '{"kind":"changes","seconds":60,"chords":["G","C"],"changes":39}', steady.drill.result());
}

/* ---- playing along with the click */
if (part('play')) {
  const play = ({ bpm = 60, bars = 9, late = 0, loop = 0.09, heard = true, wrongBar = -1, skipBar = -1, jitter = 0.008, seed = 8, calls = false } = {}) => {
    const rand = rng(seed);
    const period = 60 / bpm;
    const first = 1;
    const drill = new PlayAlong(['G', 'C', 'D'], bpm, rng(99));
    const analyser = new Analyser(RATE);
    analyser.listener = drill;
    drill.begin(first);
    const guitar = new Guitar(first + bars * 4 * period + 1, { rand });
    const voice = [];
    for (let beat = 4; beat < bars * 4; beat++) {
      const at = first + beat * period;
      const bar = Math.floor(beat / 4);
      /* The player hears the click some of the way round the loop and strums `late` after it; the microphone adds the rest. */
      if (bar !== skipBar) guitar.strum(bar === wrongBar ? 'Em' : drill.chordOfBar(bar), at + loop + late + (rand() - 0.5) * 2 * jitter, { ring: 2 });
      if (calls && beat % 4 === 3) {
        drill.hush(at, at + 0.5);
        voice.push(at);
      }
    }
    const sound = guitar.sound();
    if (heard) for (let beat = 0; beat < bars * 4; beat++) mix(sound, click(RATE, 0.03), first + beat * period + loop);
    /* The voice, in the microphone: a burst of low sound that is not the guitar. */
    for (const at of voice) mix(sound, pluck(47.3, 0.45, { rand, loud: 0.2 }), at + loop + 0.02);
    const track = new ClickTrack(first, period, analyser.clicks, 0.03);
    feed(analyser, sound, { each: (time) => (drill.delay = track.upTo(time)) });
    return { drill, view: drill.view(), result: drill.result() };
  };
  const onTime = play();
  check('strums on the click read as on it, once the click has been heard', onTime.result.timing.measured && Math.abs(onTime.result.timing.mean) <= 12 && onTime.result.timing.on >= onTime.result.timing.of - 1, onTime.result.timing);
  check('every chord called was the chord heard', onTime.result.bars.clean === onTime.result.bars.of && onTime.result.bars.of >= 7, onTime.result.bars);
  const behind = play({ late: 0.07 });
  check('strums 70 ms behind read as dragging by about that', behind.result.timing.mean > 55 && behind.result.timing.mean < 88, behind.result.timing);
  const ahead = play({ late: -0.06 });
  check('strums 60 ms ahead read as rushing by about that', ahead.result.timing.mean < -45 && ahead.result.timing.mean > -75, ahead.result.timing);
  const farLoop = play({ loop: 0.21, late: 0.03 });
  check('a slow sound chain (210 ms) is taken off, not blamed on the player', farLoop.result.timing.measured && Math.abs(farLoop.result.timing.mean - 30) <= 14, farLoop.result.timing);
  const quick = play({ bpm: 100, bars: 12, late: -0.04 });
  check('at 100 beats a minute too', quick.result.timing.mean < -25 && quick.result.timing.mean > -58 && quick.result.bars.clean === quick.result.bars.of, [quick.result.timing, quick.result.bars]);
  const wrong = play({ wrongBar: 3 });
  check('a different chord played in one bar is caught, with what was heard', wrong.result.bars.clean === wrong.result.bars.of - 1 && wrong.view.bars.find((bar) => !bar.ok)?.heard === 'Em', wrong.view.bars);
  const skipped = play({ skipBar: 4 });
  check('a bar with nothing played is not a right chord', skipped.result.bars.clean === skipped.result.bars.of - 1 && skipped.view.bars.find((bar) => !bar.ok)?.heard === null, skipped.view.bars);
  const phones = play({ heard: false, loop: 0.03 });
  check('with headphones the delay is the browser\'s own figure, and the result says so', phones.result.timing.measured === false && Math.abs(phones.result.timing.mean) <= 12, phones.result.timing);
  const called = play({ calls: true, late: 0.02 });
  check('the voice calling the next chord is not taken for strums or for a chord', called.result.bars.clean === called.result.bars.of && Math.abs(called.result.timing.mean - 20) <= 14 && called.result.timing.of <= called.result.bars.of * 3 + 1, [called.result.timing, called.result.bars]);
  check('the chord to come is known a bar ahead and never the same twice running', onTime.view.next && Array.from({ length: 30 }, (_, i) => onTime.drill.chordOfBar(i + 1)).every((id, i, all) => i === 0 || id !== all[i - 1]));
  const none = new PlayAlong(['G', 'C'], 60);
  none.begin(1);
  check('stopped during the count-in there is nothing to save', none.result() === null && none.view().countingIn && none.view().chord === null);
  check('what is saved', onTime.result.kind === 'play' && onTime.result.bpm === 60 && onTime.result.seconds === onTime.result.bars.of * 4 && JSON.stringify(onTime.result.chords) === '["G","C","D"]', onTime.result);
}

/* ---- freestyle */
if (part('freestyle')) {
  const rand = rng(9);
  const drill = new Freestyle();
  const analyser = new Analyser(RATE);
  analyser.listener = drill;
  const guitar = new Guitar(50, { rand });
  /* A tune on the third string, then strumming at two paces. */
  for (let i = 0; i < 6; i++) guitar.pluck(3, i * 2, 1 + i * 0.5);
  for (let i = 0; i < 16; i++) guitar.strum(i < 8 ? 'Am' : 'E', 5 + i * 0.5, { up: i % 2 === 1, ring: 2 });
  for (let i = 0; i < 40; i++) guitar.strum(['G', 'D', 'Em', 'C'][Math.floor(i / 4) % 4], 14 + i * 0.75, { ring: 2 });
  const seen = [];
  const pace = {};
  feed(analyser, guitar.sound(), {
    each: (time) => {
      const view = drill.view();
      if (view.label) seen.push(`${view.kind}:${view.label}`);
      if (Math.abs(time - 12.5) < 0.006) pace.fast = view.bpm;
      if (Math.abs(time - 40) < 0.006) pace.slow = view.bpm;
      if (Math.abs(time - 49.9) < 0.006) pace.end = view;
    },
  });
  const names = [...new Set(seen)];
  check('single notes are named as notes', ['note:G', 'note:A', 'note:B', 'note:C♯'].every((name) => names.includes(name)), names.filter((n) => n.startsWith('note')));
  check('chords are named as chords', ['chord:Am', 'chord:E', 'chord:G', 'chord:D', 'chord:Em', 'chord:C'].every((name) => names.includes(name)), names.filter((n) => n.startsWith('chord')));
  check('the pace of the strumming is shown', pace.fast === 120 && pace.slow === 80, pace);
  check('in silence the name and the pace go, and the time played stops', pace.end.label === null && pace.end.bpm === null && pace.end.seconds > 40 && pace.end.seconds < 49, pace.end);
  check('what is saved is how long was played and the open chords heard', drill.result().kind === 'freestyle' && ['Am', 'E', 'G', 'D', 'Em', 'C'].every((id) => drill.result().chords.includes(id)), drill.result());
  check('half a minute or less is not kept', new Freestyle().result() === null);
}

console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
