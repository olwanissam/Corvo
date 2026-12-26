/* The coach's rules, on made-up drills: what it says, when, and how seldom. No browser, no server. */
const APP = process.env.APP ?? new URL('./app', import.meta.url).pathname;
const { TunerCoach, PlayCoach, aimReached, endLine, freshMemory, stringWords } = await import(APP + '/src/guitar/coach.ts');
const { chordOf, hzOf, guitarNow } = await import(APP + '/src/core/guitar.ts');

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail === '' ? '' : `  (${typeof detail === 'string' ? detail : JSON.stringify(detail)})`}`);
};

console.log('== the tuner');
const OPEN = [40, 45, 50, 55, 59, 64];
/* What the tuner shows for a string so many cents off, held from one time to another; what the coach said, with when. */
const tune = (coach, string, cents, from, to, said = []) => {
  for (let at = from; at < to; at += 0.05) {
    const line = coach.hear({ note: '', cents: 0, hz: hzOf(OPEN[string] + cents / 100), string, fresh: true }, at);
    if (line) said.push([Math.round(at * 10) / 10, line]);
  }
  return said;
};
let coach = new TunerCoach();
let said = tune(coach, 1, -30, 0, 4);
check('a string held flat for a second and a half is told so, once', said.length === 1 && said[0][1] === 'The A string is flat. Tighten it.' && said[0][0] >= 1.5 && said[0][0] < 1.8, said);
said = tune(coach, 1, -30, 4, 9);
check('and not again while it stays flat, for ten seconds', said.length === 0, said);
said = tune(coach, 1, -30, 9, 13);
check('then once more', said.length === 1 && said[0][1] === 'The A string is flat. Tighten it.', said);
said = tune(coach, 1, 2, 13, 16);
check('brought into tune and held there, it is said to be in tune, once', said.length === 1 && said[0][1] === 'The A string is in tune.' && said[0][0] < 15.2, said);
said = tune(coach, 1, 25, 16, 19);
check('gone sharp after that, it is told to loosen', said.length === 1 && said[0][1] === 'The A string is sharp. Loosen it.', said);
coach = new TunerCoach();
said = tune(coach, 0, -100, 0, 3);
check('a string a whole semitone flat is well flat, though it sits right on another note', said.length === 1 && said[0][1] === 'The low E string is well flat. Tighten it.', said);
coach = new TunerCoach();
said = tune(coach, 3, 8, 0, 6);
check('eight cents out is left to the needle', said.length === 0, said);
coach = new TunerCoach();
said = [];
for (let i = 0; i < 60; i++) tune(coach, 2, i % 2 ? -30 : 30, i * 0.5, i * 0.5 + 0.5, said);
check('a string still being turned, now flat now sharp, is not spoken of', said.length === 0, said);
coach = new TunerCoach();
said = [];
for (let string = 0; string < 6; string++) tune(coach, string, 1, string * 4, string * 4 + 3, said);
check('each string is said to be in tune as it gets there, and the sixth of them completes the set', said.length === 6 && said[0][1] === 'The low E string is in tune.' && said[4][1] === 'The B string is in tune.' && said[5][1] === 'The high E string is in tune. That is all six.', said.map((s) => s[1]));
coach = new TunerCoach();
check('nothing is said of a note that is no string, of an old reading, or of silence', coach.hear(null, 0) === null && [0, 1, 2, 3].every((at) => coach.hear({ note: 'C', cents: 0, hz: 1046, string: null, fresh: true }, at) === null && coach.hear({ note: 'A', cents: -30, hz: hzOf(44.7), string: 1, fresh: false }, at) === null));

console.log('\n== play along');
/* A made-up session: each bar is [chord, heard or null, the four strums' offsets in ms]. What the coach said, with the bar it said it after. */
const play = (bars, measured = true) => {
  const coach = new PlayCoach();
  const said = [];
  const done = [];
  let strums = 0;
  let last = null;
  for (const [chord, heard, offsets] of bars) {
    for (const offset of offsets) {
      strums++;
      last = offset;
      const line = coach.hear({ bars: done.slice(-8), of: done.length, clean: 0, last, strums }, measured);
      if (line) said.push([done.length, line]);
    }
    done.push({ chord, heard, ok: heard === chord });
    const line = coach.hear({ bars: done.slice(-8), of: done.length, clean: 0, last, strums }, measured);
    if (line) said.push([done.length, line]);
  }
  return said;
};
const on = [3, -4, 6, -2];
const good = (chord) => [chord, chord, on];
said = play([good('Em'), good('G'), good('C'), good('Em'), good('G'), good('C')]);
check('six clean bars on the click: nothing to say', said.length === 0, said);
said = play([good('Em'), good('C'), good('Em'), ['G', 'Em', on], good('C'), ['G', 'Em', on], good('C'), good('Em')]);
check('a chord that comes out as another twice is spoken of the second time', said.length === 1 && said[0][0] === 6 && said[0][1] === 'G came out as E minor again. Check your fingers.', said);
said = play([good('Em'), good('C'), good('Em'), ['G', 'Em', on], good('C'), good('Em'), good('C')]);
check('once is let pass', said.length === 0, said);
said = play([good('Em'), good('C'), good('Em'), ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on], ['G', 'Em', on]]);
check('a chord wrong bar after bar is spoken of again only eight bars on', said.map((s) => s[0]).join() === '5,13' && said.every((s) => /^G came out as E minor again/.test(s[1])), said);
said = play([good('Em'), good('C'), good('Em'), ['G', null, []], good('C'), ['G', null, []], good('C')]);
check('a chord not strummed at all twice is told as that', said.length === 1 && said[0][1] === 'No strum heard on G again.', said);
const early = [-72, -65, -80, -70];
said = play([['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], ['C', 'C', early]]);
check('eight strums ahead of the click: rushing, with by how much', said.length === 1 && said[0][0] === 2 && said[0][1] === 'You are rushing: about 70 milliseconds ahead of the click.', said);
const lateBy = [58, 66, 49, 71];
said = play([['Em', 'Em', lateBy], ['C', 'C', lateBy], ['Em', 'Em', lateBy]]);
check('behind it: dragging', said.length === 1 && said[0][1] === 'You are dragging: about 60 milliseconds behind the click.', said);
said = play([['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early]]);
check('still rushing: said again only after another 24 strums', said.map((s) => s[0]).join() === '2,8', said);
said = play([['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], good('C'), good('Em'), good('C'), good('Em')]);
check('back on the click after being told: that is said too', said.length === 2 && said[1][1] === 'That is on the click now.' && said[1][0] === 5, said);
said = play([['Em', 'Em', early], ['C', 'C', early], ['Em', 'Em', early], ['C', 'C', early]], false);
check('where the delay is only estimated, nothing is said of the timing', said.length === 0, said);
said = play([['Em', 'Em', [70, -75, 68, -72]], ['C', 'C', [-70, 75, -68, 72]], ['Em', 'Em', [70, -75, 68, -72]], ['C', 'C', [-70, 75, -68, 72]]]);
check('ragged but on neither side is not called rushing or dragging', said.length === 0, said);
said = play(Array.from({ length: 17 }, (_, i) => good(i % 2 ? 'C' : 'Em')));
check('eight bars clean and sixteen are marked, and nothing between', said.map((s) => s.join(' ')).join(' | ') === '8 Eight bars clean. | 16 Sixteen bars clean.', said);
said = play([good('Em'), good('C'), good('Em'), ['G', 'Em', early], good('C'), ['G', 'Em', early], good('C'), good('Em'), good('C')]);
check('two things to say come one at a time, three bars apart at the least', said.length >= 1 && said.every((s, i) => i === 0 || s[0] - said[i - 1][0] >= 3), said);

console.log('\n== when a drill ends');
const day = '2026-12-14';
const session = (more) => ({ id: 'x', at: day + 'T10:00:00Z', day, seconds: 60, chords: ['Em', 'Am'], ...more });
const logOf = (sessions, aim = 15) => guitarNow({ aim, sessions }, day);
let memory = freshMemory();
const changes = (count, chords = ['Em', 'Am']) => ({ kind: 'changes', seconds: 60, chords, changes: count });
check('a first minute of changes sets the mark', endLine(changes(18), logOf([]), memory, day) === '18 changes. That is your mark to beat for E minor and A minor.', endLine(changes(18), logOf([]), freshMemory(), day));
const past = logOf([session({ kind: 'changes', changes: 18 }), session({ kind: 'changes', changes: 24 })]);
check('a best beaten is said, with by how many', endLine(changes(27), past, memory, day) === '27 changes: a new best, 3 more than before.');
check('the pair is the same whichever chord is named first', endLine(changes(27, ['Am', 'Em']), past, memory, day) === '27 changes: a new best, 3 more than before.');
check('level with it', endLine(changes(24), past, memory, day) === '24 changes: level with your best.');
check('short of it', endLine(changes(20), past, memory, day) === '20 changes. Your best is 24.');
const C = chordOf('C');
const checkOf = (states) => ({ chord: C, next: null, hearing: false, strings: C.frets.map((fret, string) => (fret < 0 ? 'skip' : states[string])) });
const rings = { state: 'rings', cents: 0 };
const result = (ring) => ({ kind: 'check', seconds: 12, chords: ['C'], strings: { ring, of: 5 } });
memory = freshMemory();
let line = endLine(result(4), logOf([]), memory, day, checkOf([null, rings, rings, rings, { state: 'muffled' }, rings]));
check('a chord with one muffled string: which, and what usually cures it', line === '4 of 5 ring. The B string is muffled. Press closer to the fret, and arch the finger beside it.', line);
line = endLine(result(4), logOf([]), memory, day, checkOf([null, rings, rings, rings, { state: 'muffled' }, rings]));
line = endLine(result(4), logOf([]), memory, day, checkOf([null, rings, rings, rings, { state: 'muffled' }, rings]));
check('the same string a third time is said to be the third', line === '4 of 5 ring. The B string is muffled, 3 times running. Press closer to the fret, and arch the finger beside it.', line);
line = endLine(result(5), logOf([]), memory, day, checkOf([null, rings, rings, rings, rings, rings]));
check('and when it rings at last, that is marked', line === 'All 5 strings of C ring. That fixed it.', line);
line = endLine(result(5), logOf([]), memory, day, checkOf([null, rings, rings, rings, rings, rings]));
check('a clean chord with nothing before it is simply clean', line === 'All 5 strings of C ring.', line);
line = endLine(result(4), logOf([]), freshMemory(), day, checkOf([null, rings, { state: 'wrong', heard: 'F' }, rings, rings, rings]));
check('a wrong note: what sounds, what should, and where to look', line === '4 of 5 ring. The D string is sounding F, not E. Check which fret that finger is on.', line);
line = endLine(result(3), logOf([]), freshMemory(), day, checkOf([null, rings, rings, rings, { state: 'muffled' }, { state: 'muffled' }]));
check('two strings at fault are named without the lecture', line === '3 of 5 ring. Not ringing: the B string and the high E string.', line);
const played = (mean, measured = true) => ({ kind: 'play', seconds: 96, chords: ['Em', 'G'], bpm: 60, bars: { clean: 5, of: 6 }, timing: { mean, spread: 30, on: 20, of: 24, measured } });
check('play along ends with the chords right and the lean', endLine(played(-62), logOf([]), freshMemory(), day) === '5 of 6 chords right, rushing by about 60 milliseconds.' && endLine(played(4), logOf([]), freshMemory(), day) === '5 of 6 chords right, and on the click.');
check('and with the chords alone where the timing is an estimate', endLine(played(-62, false), logOf([]), freshMemory(), day) === '5 of 6 chords right.');
check('freestyle, and a drill that kept nothing, end without a word', endLine({ kind: 'freestyle', seconds: 100, chords: [] }, logOf([]), freshMemory(), day) === null && endLine(null, logOf([]), freshMemory(), day) === null);

console.log('\n== the aim for the day');
const nearly = logOf([session({ kind: 'freestyle', seconds: 280, chords: [] })], 5);
memory = freshMemory();
check('short of the aim, nothing', aimReached(nearly, 10, memory, day) === null);
check('at the moment it is reached, it is said', aimReached(nearly, 20, memory, day) === 'That is your 5 minutes for today.');
check('and only the once that day', aimReached(nearly, 30, memory, day) === null && aimReached(nearly, 400, memory, day) === null);
check('reached by the drill that just ended, it follows what that drill came to', endLine(changes(20), logOf([session({ kind: 'changes', changes: 24 }), session({ kind: 'freestyle', seconds: 200, chords: [] })], 5), freshMemory(), day) === '20 changes. Your best is 24. That is your 5 minutes for today.');
check('a day already past its aim is not congratulated again', aimReached(logOf([session({ kind: 'freestyle', seconds: 400, chords: [] })], 5), 60, freshMemory(), day) === null);
check('the strings are spoken of by name', [0, 1, 4, 5].map(stringWords).join() === 'the low E string,the A string,the B string,the high E string');

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
