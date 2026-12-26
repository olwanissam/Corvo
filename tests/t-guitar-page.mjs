/* The Guitar screen in the browser. The microphone is a made-up room: synthesized guitar is played into it, and (when the room has a speaker) the page's own clicks come back to it a little late, as they would through the air. PART=desk, play or phone. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';
import { Guitar, RATE, click, pluck, rng, strum, wav } from './guitar-synth.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
const ago = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return key(d); };
const today = ago(0);

/* Some days of made-up practice, written before the server first starts. Today stands at 4 minutes 10. */
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
let n = 0;
const session = (day, rest) => ({ id: 'seed' + pad(++n) + 'xx', at: day + 'T18:00:00.000Z', day, ...rest });
const sessions = [
  session(ago(9), { kind: 'changes', seconds: 60, chords: ['C', 'G'], changes: 18 }),
  session(ago(9), { kind: 'play', seconds: 420, chords: ['Em', 'Am'], bpm: 60, bars: { clean: 20, of: 26 }, timing: { mean: 48, spread: 70, on: 60, of: 100, measured: true } }),
  session(ago(6), { kind: 'changes', seconds: 60, chords: ['C', 'G'], changes: 24 }),
  session(ago(6), { kind: 'freestyle', seconds: 600, chords: ['G', 'D'] }),
  session(ago(3), { kind: 'changes', seconds: 60, chords: ['Em', 'Am'], changes: 31 }),
  session(ago(3), { kind: 'play', seconds: 900, chords: ['Em', 'Am', 'C'], bpm: 70, bars: { clean: 50, of: 56 }, timing: { mean: 22, spread: 41, on: 170, of: 210, measured: true } }),
  session(ago(1), { kind: 'changes', seconds: 60, chords: ['C', 'G'], changes: 30 }),
  session(ago(1), { kind: 'check', seconds: 40, chords: ['G'], strings: { ring: 5, of: 6 } }),
  session(ago(1), { kind: 'play', seconds: 500, chords: ['Em', 'Am', 'C', 'G'], bpm: 70, bars: { clean: 30, of: 31 }, timing: { mean: 12, spread: 33, on: 110, of: 124, measured: true } }),
  session(today, { kind: 'play', seconds: 190, chords: ['Em', 'Am', 'C', 'G', 'D'], bpm: 70, bars: { clean: 10, of: 11 }, timing: { mean: 9, spread: 30, on: 40, of: 44, measured: true } }),
  session(today, { kind: 'check', seconds: 60, chords: ['D'], strings: { ring: 3, of: 4 } }),
];
writeFileSync(V + '/' + COPY + '/data/guitar.json', JSON.stringify({ aim: 15, sessions }));
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify([{ id: 'tttt0001', kind: 'task', text: 'Stretch for ten minutes', repeat: 'daily' }]));
writeFileSync(
  V + '/' + COPY + '/data/habits.json',
  JSON.stringify({
    habits: [
      { id: 'gtr001', name: 'Guitar', icon: 'guitar', source: 'own', target: 7, practice: 'guitar', since: ago(9) },
      { id: 'read01', name: 'Reading', icon: 'book', source: 'own', target: 3, since: ago(9) },
    ],
    done: { gtr001: [ago(9), ago(6), ago(3), ago(1)] },
  }),
);

execSync('bash ' + V + (PART === 'hands' || PART === 'coach' ? '/start-hands.sh ' : '/start-habits.sh ') + COPY);
await sleep(2500);

/* The sounds the room can play, made here and handed to the page. */
const rand = rng(11);
const SOUNDS = {
  click: click(),
  /* The fifth string, 12 cents flat, and the sixth in tune. */
  flatA: pluck(45 - 0.12, 3, { rand }),
  lowE: pluck(40, 3, { rand }),
  /* The fifth string well flat, and then in tune. */
  flatA30: pluck(45 - 0.3, 4, { rand }),
  tunedA: pluck(45, 4, { rand }),
  /* C held, its five strings picked a second apart, the second string muffled by a finger. */
  /* The second string is muffled each of the three times it is asked for. */
  checkC: (() => { const g = new Guitar(12, { rand }); [1, 2, 3, 4, 4, 4, 5].forEach((string, i) => g.pluck(string, [-1, 3, 2, 0, 1, 0][string], 0.3 + i * 1.5, { muted: string === 4 })); return g.sound(); })(),
  /* Muffled the first time, put right the second. */
  checkCfixed: (() => { const g = new Guitar(10.5, { rand }); [1, 2, 3, 4, 4, 5].forEach((string, i) => g.pluck(string, [-1, 3, 2, 0, 1, 0][string], 0.3 + i * 1.5, { muted: i === 3 })); return g.sound(); })(),
  /* That string alone, pressed properly this time. */
  secondString: (() => { const g = new Guitar(2.5, { rand }); g.pluck(4, 1, 0.2); return g.sound(); })(),
  ...Object.fromEntries(['Em', 'Am', 'C', 'G', 'D'].map((name) => [name, strum(name, 1.6, { rand })])),
};
const base64 = (sound) => { const ints = new Int16Array(sound.length); for (let i = 0; i < sound.length; i++) ints[i] = Math.max(-32767, Math.min(32767, Math.round(sound[i] * 32767))); return Buffer.from(ints.buffer).toString('base64'); };

const ROOM = `(() => {
  const room = new AudioContext();
  const bus = room.createGain();
  const rig = (window.__rig = { room, asked: [], clicks: [], loop: null, sounds: {}, onClick: null, offset: null, desk: null, last: null, played: [], notes: [] });
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    rig.asked.push(constraints);
    await room.resume();
    const out = room.createMediaStreamDestination();
    bus.connect(out);
    window.__t.tracks.push(...out.stream.getTracks());
    return out.stream;
  };
  rig.load = (name, data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const ints = new Int16Array(bytes.buffer);
    const buffer = room.createBuffer(1, ints.length, ${RATE});
    const into = buffer.getChannelData(0);
    for (let i = 0; i < ints.length; i++) into[i] = ints[i] / 32767;
    rig.sounds[name] = buffer;
    return ints.length;
  };
  /* Play a sound into the microphone at a moment of the room's clock. A strum stops the one before it, as the hand does. */
  rig.play = (name, when = room.currentTime + 0.05, isStrum = false) => {
    const source = room.createBufferSource();
    const gain = room.createGain();
    source.buffer = rig.sounds[name];
    source.connect(gain).connect(bus);
    if (isStrum) {
      if (rig.last) { rig.last.gain.setValueAtTime(1, when); rig.last.gain.linearRampToValueAtTime(0, when + 0.004); }
      rig.last = gain;
    }
    source.start(when);
    rig.played.push([name, Math.round(when * 1000)]);
  };
  /* Every click the page sends to its speaker is learnt of here, with its moment on the room's clock. */
  const start = OscillatorNode.prototype.start;
  OscillatorNode.prototype.start = function (when = 0) {
    const desk = this.context;
    if (desk !== room) {
      if (rig.desk !== desk) { rig.desk = desk; rig.offset = room.currentTime - desk.currentTime; rig.clicks = []; }
      const at = when + rig.offset;
      const index = rig.clicks.length;
      rig.clicks.push(when);
      if (rig.loop !== null) rig.play('click', at + rig.loop);
      try { rig.onClick?.(index, at + (rig.loop ?? 0)); } catch (error) { rig.notes.push(String(error)); }
    }
    return start.call(this, when);
  };
})()`;

const choose = (b, selector, value) => b.evaluate(`(() => { const s = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(String(value))}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const click_ = (b, selector) => b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const pressText = (b, selector, text) => b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim() === ${JSON.stringify(text)}).click()`);
const answered = async (b, words) => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const pressIn = async (b, selector) => { await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`); await sleep(200); await b.press(selector); };
const text = (b, selector) => b.q(`$(${JSON.stringify(selector)})?.textContent.replace(/\\s+/g, ' ').trim() ?? null`);
const until = async (probe, ok, tries = 80, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
const log = () => api('/api/guitar');
const tracksLive = (b) => b.t("__t.tracks.filter((t) => t.readyState === 'live').length");
const setup = async (b) => {
  await b.evaluate(ROOM);
  for (const [name, sound] of Object.entries(SOUNDS)) await b.evaluate(`__rig.load(${JSON.stringify(name)}, ${JSON.stringify(base64(sound))})`);
};
const openGuitar = async (b, part = 'guitar-tuner') => {
  await b.type('point guitar ' + part);
  await answered(b, 'point guitar ' + part);
  await until(() => b.q("!!$('.guitar .history-body section')"), Boolean);
  /* A part that is pointed at is shown by itself. These checks are of the whole screen, so the rest is asked back. */
  for (let i = 0; i < 30 && !(await b.q("!!$('.focus-bar:not([data-leaving]) button')")); i++) await sleep(100);
  await b.evaluate("document.querySelector('.focus-bar:not([data-leaving]) button')?.click()");
  await sleep(300);
};

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9741, mic: true, motion: false });
    b.settle = 6000;
    await b.open({ 'guitar-coach': 'false', 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false, fill: false }) });
    await setup(b);

    console.log('== opening it');
    await b.press('.more > button');
    await sleep(400);
    check('the menu has a Guitar entry', await b.q("$$('.menu button').some((e) => e.textContent.trim().startsWith('Guitar'))"));
    await b.press('.menu button', 'Guitar');
    await until(() => b.q("!!$('.guitar .history-body section')"), Boolean);
    const parts = await b.q("$$('.guitar section[data-region]').map((e) => e.dataset.id + ':' + e.getAttribute('aria-label'))");
    check('the screen has its seven named parts', parts.join() === 'guitar-today:Practice today,guitar-tuner:Tuner,guitar-check:Chord check,guitar-changes:One-minute changes,guitar-freestyle:Freestyle,guitar-play:Play along,guitar-progress:Progress', parts.join());
    await b.shot('guitar-desk-1');
    await b.key('Escape');
    await sleep(300);
    check('Escape closes it', !(await b.q("!!$('.guitar')")));
    await openGuitar(b, 'guitar-play');
    const lit = await b.q("$('.guitar [data-spot=true]')?.dataset.id ?? null");
    check('asked for by voice, it opens with the part that was named lit', lit === 'guitar-play', String(lit));

    console.log('\n== today, and progress');
    check('today stands at the minutes practised, against the aim', (await text(b, '.guitar .today strong')) === '4 of 15 minutes today', await text(b, '.guitar .today strong'));
    check('with the days of the week practised', /^3 of the last 7 days practised\. A day counts from 5 minutes/.test(await text(b, '.guitar .today .quiet')), await text(b, '.guitar .today .quiet'));
    await choose(b, '.guitar .today select', 20);
    check('the aim can be changed', (await until(() => text(b, '.guitar .today strong'), (v) => /of 20/.test(v))) === '4 of 20 minutes today' && (await log()).aim === 20);
    await choose(b, '.guitar .today select', 15);
    await until(() => text(b, '.guitar .today strong'), (v) => /of 15/.test(v));
    const days = await b.q("({ bars: $$('.guitar .days .day').length, today: $$('.guitar .days .day[data-today]').length, label: $('.guitar .days').getAttribute('aria-label'), aim: $('.guitar .days .aim-label').textContent })");
    check('a bar for each day practised in the last fourteen, today marked, the aim drawn across', days.bars === 5 && days.today === 1 && days.aim === 'aim 15 min' && / 8, /.test(days.label) && / 11, /.test(days.label), days);
    const table = await b.q("$$('.guitar .progress tbody tr').map((r) => [...r.children].map((c) => c.textContent).join(' '))");
    check('each pair of chords with its first, best and latest count', table.join(' | ') === 'C ↔ G 18 30 30 3 | Em ↔ Am 31 31 31 1', table.join(' | '));
    let latest = await b.q("$$('.guitar .sessions li').map((e) => e.querySelector('small').textContent + ': ' + e.querySelector('span').textContent)");
    check('and the latest sessions in words, newest first', latest.length === 8 && latest[0] === 'Today: String check of D: 3 of 4 strings ring' && latest[1] === 'Today: Played along at 70 bpm for 3 min (E minor, A minor, C, G, D): 10 of 11 chords right, 40 of 44 strums on the beat, neither rushing nor dragging', latest.slice(0, 3).join(' | '));
    await click_(b, '.guitar .sessions li:nth-child(8) button');
    latest = await until(() => b.q("$$('.guitar .sessions li').map((e) => e.dataset.id)"), (v) => !v.includes('seed04xx'));
    check('one can be removed', !latest.includes('seed04xx') && (await log()).sessions.length === 10, latest.join());

    console.log('\n== the tuner');
    await pressIn(b, '.guitar .tuner .go');
    await until(() => text(b, '.guitar .tuner .go'), (v) => v === 'Stop');
    const asked = await b.t('__rig.asked.at(-1)');
    check('the microphone is asked for raw: no echo cancelling, noise removal or automatic gain', asked.audio.echoCancellation === false && asked.audio.noiseSuppression === false && asked.audio.autoGainControl === false, asked);
    check('before a string is picked it says what to do', /Pick one string/.test(await text(b, '.guitar .tuner .cents')), await text(b, '.guitar .tuner .cents'));
    await b.evaluate("__rig.play('flatA')");
    let tuner = await until(() => b.q("({ note: $('.guitar .tuner .note').textContent, cents: $('.guitar .tuner .cents').textContent, string: $('.guitar .tuner .strings li[data-on] b')?.textContent ?? null, hand: $('.guitar .tuner .needle .hand')?.style.left ?? null, level: parseInt($('.guitar .tuner .level i')?.style.width ?? '0') })"), (v) => v.note === 'A' && /flat/.test(v.cents));
    const cents = Number(/(\d+) cents/.exec(tuner.cents)?.[1]);
    check('a fifth string 12 cents flat reads as A, flat by about that, and says which way to turn', tuner.note === 'A' && cents >= 9 && cents <= 15 && /flat: tighten/.test(tuner.cents) && tuner.string === 'A', tuner);
    check('the needle sits left of the middle and the level shows sound', parseFloat(tuner.hand) > 33 && parseFloat(tuner.hand) < 43 && tuner.level > 0, tuner);
    await b.shot('guitar-desk-tuner');
    await sleep(3200);
    await b.evaluate("__rig.play('lowE')");
    tuner = await until(() => b.q("({ note: $('.guitar .tuner .note').textContent, cents: $('.guitar .tuner .cents').textContent, string: $('.guitar .tuner .strings li[data-on] small')?.textContent ?? null, tuned: $('.guitar .tuner .reading').hasAttribute('data-tuned') })"), (v) => v.note === 'E' && v.tuned);
    check('the sixth string in tune reads as E, in tune', tuner.note === 'E' && tuner.cents === 'in tune' && tuner.string === '6' && tuner.tuned, tuner);
    check('one microphone is open while it listens', (await tracksLive(b)) === 1, await tracksLive(b));
    await pressIn(b, '.guitar .tuner .go');
    await sleep(900);
    check('Stop lets go of the microphone, and the tuner keeps nothing', (await text(b, '.guitar .tuner .go')) === 'Start' && (await tracksLive(b)) === 0 && (await log()).sessions.length === 10 && !(await b.q("!!$('.guitar .kept')")));

    console.log('\n== the chord check');
    await pressText(b, '.guitar .check .chords button', 'C');
    const shape = await b.q("({ label: $('.guitar .diagram').getAttribute('aria-label'), fingers: $$('.guitar .diagram .finger').length, rows: $$('.guitar .shape li').length, hint: $('.guitar .check > .quiet').textContent })");
    check('choosing C draws its shape and lists the five strings it uses', shape.fingers === 3 && shape.rows === 5 && /^C: 6th string \(low E\) not played, 5th string \(A\) fret 3, .*1st string \(high E\) open$/.test(shape.label) && /^Hold C and pick its strings one at a time/.test(shape.hint), shape);
    await pressIn(b, '.guitar .check .go');
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now');
    check('it asks for the thickest string first', (await b.q("$('.guitar .shape li[data-state=next] button').textContent")) === '5th string (A)' && (await b.q("$('.guitar .diagram [data-state=next]')?.dataset.string")) === '1');
    await b.evaluate("__rig.play('checkC')");
    const rowFour = "(() => { const li = $$('.guitar .shape li')[3]; return { state: li.dataset.state ?? '-', trying: li.dataset.trying ?? null, words: li.querySelector('span').textContent }; })()";
    const trying = await until(() => b.q(rowFour), (v) => v.trying === 'muffled' && /Pick it again/.test(v.words), 160, 50);
    check('a muffled string stays the one asked for, with what was heard and a call to pick it again', trying.state === 'next' && trying.trying === 'muffled' && /^muffled: .*\. Pick it again$/.test(trying.words), trying);
    const lastGo = await until(() => b.q(rowFour), (v) => /one last time/.test(v.words), 160, 50);
    check('the third pick is announced as the last', lastGo.state === 'next' && /Pick it again, one last time$/.test(lastGo.words), lastGo.words);
    const done = await until(() => b.q("({ rows: $$('.guitar .shape li').map((e) => (e.dataset.state ?? '-') + ':' + e.querySelector('span').textContent), marks: $$('.guitar .diagram g').map((e) => e.dataset.state ?? '-').join(), button: $('.guitar .check .go').textContent, sum: $('.guitar .check > .quiet').textContent, kept: $('.guitar .kept')?.textContent ?? null })"), (v) => v.button === 'Check it again' && v.kept, 90);
    check('four strings ring and the muffled one is named as muffled', done.rows.filter((r) => /^rings:rings/.test(r)).length === 4 && /^muffled:muffled: a finger is touching it, or it is not pressed hard enough$/.test(done.rows[3]), done.rows);
    check('the shape is coloured string by string', done.marks === '-,rings,rings,rings,muffled,rings', done.marks);
    check('it stops by itself, sums up and is kept', done.sum.startsWith('4 of 5 strings ring.') && done.kept === 'Kept: String check of C: 4 of 5 strings ring.' && (await log()).sessions.at(-1).strings.ring === 4, done.sum + ' | ' + done.kept);
    await b.shot('guitar-desk-check');
    await sleep(600);
    check('and the microphone is let go of', (await tracksLive(b)) === 0);
    await pressText(b, '.guitar .shape li button', '2nd string (B)');
    const one = await until(() => b.q("({ rows: $$('.guitar .shape li').map((e) => (e.dataset.state ?? '-')), listening: $('.guitar .check .go').textContent })"), (v) => v.listening === 'Stop' && v.rows[3] === 'next');
    check('pressing a string asks for that one again and keeps the others', one.rows.join() === 'rings,rings,rings,next,rings', one.rows.join());
    await b.evaluate("__rig.play('secondString')");
    const fixed = await until(() => b.q("({ rows: $$('.guitar .shape li').map((e) => (e.dataset.state ?? '-')).join(), sum: $('.guitar .check > .quiet').textContent, button: $('.guitar .check .go').textContent })"), (v) => v.button === 'Check it again', 60);
    check('pressed properly, it now rings: five of five', fixed.rows === 'rings,rings,rings,rings,rings' && fixed.sum.startsWith('5 of 5 strings ring.') && (await log()).sessions.at(-1).strings.ring === 5, fixed);
    /* The whole chord again, the second string muffled at first and put right when it is asked for again. */
    await sleep(600);
    await pressIn(b, '.guitar .check .go');
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now');
    const keptCount = (await log()).sessions.length;
    await b.evaluate("__rig.play('checkCfixed')");
    const againRow = await until(() => b.q(rowFour), (v) => v.trying === 'muffled', 160, 50);
    const put = await until(() => b.q("({ rows: $$('.guitar .shape li').map((e) => (e.dataset.state ?? '-')).join(), sum: $('.guitar .check > .quiet').textContent, button: $('.guitar .check .go').textContent })"), (v) => v.button === 'Check it again', 90);
    await until(async () => (await log()).sessions.length, (v) => v === keptCount + 1);
    check('muffled, then put right when asked again: it rings, and the check goes on to five of five', againRow.trying === 'muffled' && put.rows === 'rings,rings,rings,rings,rings' && put.sum.startsWith('5 of 5 strings ring.') && (await log()).sessions.at(-1).strings.ring === 5, { againRow, put });
    await sleep(600);
    await pressText(b, '.guitar .check .chords button', 'Em');
    check('choosing another chord clears the verdicts', (await b.q("$$('.guitar .shape li').map((e) => e.dataset.state ?? '-').join()")) === '-,-,-,-,-,-' && (await text(b, '.guitar .check .go')) === 'Start');

    console.log('\n== one-minute changes');
    await choose(b, '.guitar .changes select[aria-label="The first chord"]', 'G');
    await choose(b, '.guitar .changes select[aria-label="The second chord"]', 'C');
    check('the pair shows what it has reached before', (await text(b, '.guitar .changes .best')) === 'Best 30, last time 30', await text(b, '.guitar .changes .best'));
    await choose(b, '.guitar .changes select[aria-label="The second chord"]', 'G');
    check('choosing the same chord twice swaps the two', (await b.q("$$('.guitar .changes select').map((s) => s.value).join()")) === 'C,G');
    /* Forty strums, G and C in turn, one every second and a half from the moment it says go. */
    await b.evaluate("__rig.onClick = (index, at) => { if (index !== 3) return; for (let i = 0; i < 40; i++) __rig.play(i % 2 ? 'C' : 'G', at + 0.3 + i * 1.5, true); }");
    await pressIn(b, '.guitar .changes .go');
    const ready = await until(() => b.q("({ phase: $('.guitar .count').dataset.phase ?? null, n: $('.guitar .count b').textContent, words: $('.guitar .count span').textContent })"), (v) => v.phase === 'ready');
    check('it counts in before it starts', ready.phase === 'ready' && ['3', '2', '1'].includes(ready.n) && ready.words === 'Get ready…' && (await b.t('__rig.clicks.length')) === 4, ready);
    await sleep(14000);
    const going = await b.q("({ phase: $('.guitar .count').dataset.phase, n: Number($('.guitar .count b').textContent), words: $('.guitar .count span').textContent })");
    check('ten seconds in, it has counted the changes so far and shows the time left', going.phase === 'going' && going.n >= 6 && going.n <= 8 && /^changes · (4\d|50) s left · heard (G|C)$/.test(going.words), going);
    await b.shot('guitar-desk-changes');
    const over = await until(() => b.q("({ phase: $('.guitar .count').dataset.phase, n: Number($('.guitar .count b').textContent), words: $('.guitar .count span').textContent, kept: $('.guitar .kept')?.textContent ?? null })"), (v) => v.phase === 'done' && v.kept, 140, 500);
    check('after the minute: 39 changes from 40 strums, a new best', over.phase === 'done' && over.n === 39 && over.words === 'changes in the minute, your best yet', over);
    check('it ends with two clicks and is kept', (await b.t('__rig.clicks.length')) === 6 && over.kept === 'Kept: One-minute changes, C and G: 39.' && (await log()).sessions.at(-1).changes === 39, over.kept);
    const after = await b.q("({ row: [...$$('.guitar .progress tbody tr')].map((r) => [...r.children].map((c) => c.textContent).join(' ')).find((r) => r.startsWith('C ↔ G')), today: $('.guitar .today strong').textContent, best: $('.guitar .changes .best').textContent })");
    check('progress and today move with it', after.row === 'C ↔ G 18 39 39 4' && after.today === '5 of 15 minutes today' && after.best === 'Best 39, last time 39', after);
    const ring = await until(() => b.q("$('.habit-rings .habit-ring[data-habit=gtr001]')?.getAttribute('aria-label') ?? null"), (v) => /Done today/.test(v ?? ''));
    check('five minutes practised today: the Guitar habit is marked done, and the other is not', /Done today/.test(ring) && /Not done today/.test(await b.q("$('.habit-rings .habit-ring[data-habit=read01]').getAttribute('aria-label')")), ring);
    await b.evaluate('__rig.onClick = null');

    console.log('\n== freestyle');
    /* The last chord of the minute is left to die away in the room first, or freestyle would rightly hear it. */
    await sleep(2500);
    await pressIn(b, '.guitar .freestyle .go');
    await until(() => text(b, '.guitar .freestyle .go'), (v) => v === 'Stop');
    /* Two strums a second: sixteen of G, sixteen of D, and round again. */
    await b.evaluate("(() => { const from = __rig.room.currentTime + 0.4; for (let i = 0; i < 66; i++) __rig.play(Math.floor(i / 16) % 2 ? 'D' : 'G', from + i * 0.5, true); })()");
    await sleep(6000);
    let free = await b.q("({ label: $('.guitar .freestyle .note').textContent, words: $('.guitar .freestyle .cents').textContent })");
    check('it names the chord being strummed and the pace', free.label === 'G' && /^a chord · (11[7-9]|12[0-3]) strums a minute · 0:0\d played$/.test(free.words), free);
    await sleep(6000);
    free = await b.q("({ label: $('.guitar .freestyle .note').textContent, words: $('.guitar .freestyle .cents').textContent })");
    check('and follows a change of chord', free.label === 'D', free);
    await b.shot('guitar-desk-freestyle');
    await sleep(21500);
    await pressIn(b, '.guitar .freestyle .go');
    const kept = await until(() => text(b, '.guitar .kept'), Boolean);
    const saved = (await log()).sessions.at(-1);
    check('half a minute of it is kept as time practised, with the chords heard and no marks', saved.kind === 'freestyle' && saved.seconds >= 30 && saved.seconds <= 36 && saved.chords.join() === 'G,D' && /^Kept: Freestyle, 1 min\.$/.test(kept), kept + ' ' + JSON.stringify(saved));

    console.log('\n== the assistant and the microphone');
    await b.key('Escape');
    await sleep(400);
    await b.press('.composer .mic');
    await until(() => b.view(), (v) => v.live);
    await b.t("__t.say('point guitar guitar-tuner')");
    await until(() => b.q("!!$('.guitar .history-body section')"), Boolean);
    const talking = await until(() => b.view(), (v) => v.live && v.said === 'Here it is.', 100);
    check('asked for by voice in a hands-free conversation, the screen opens and the conversation goes on listening', talking.live && (await b.q("$('.guitar [data-spot=true]')?.dataset.id")) === 'guitar-tuner', talking);
    await pressIn(b, '.guitar .tuner .go');
    await until(() => text(b, '.guitar .tuner .go'), (v) => v === 'Stop');
    check('starting the tuner closes the assistant\'s microphone', !(await b.view()).live && !(await b.view()).armed, await b.view());
    await b.evaluate("__rig.play('lowE')");
    const heardE = await until(() => text(b, '.guitar .tuner .note'), (v) => v === 'E');
    check('so a string is heard by the tuner and not taken for speech', heardE === 'E' && (await b.view()).box === '', heardE);
    await pressIn(b, '.guitar .tuner .go');
    const back = await until(() => b.view(), (v) => v.live);
    check('and stopping it opens it again', back.live && (await text(b, '.guitar .tuner .go')) === 'Start');
    await b.key('Escape');
    await sleep(300);
    await b.press('.composer .mic');
    await until(() => b.view(), (v) => !v.live);
    await openGuitar(b, 'guitar-freestyle');
    await pressIn(b, '.guitar .freestyle .go');
    await until(() => text(b, '.guitar .freestyle .go'), (v) => v === 'Stop');
    await b.key('Escape');
    await sleep(1000);
    check('closing the screen stops whatever was listening', !(await b.q("!!$('.guitar')")) && (await tracksLive(b)) === 0, await tracksLive(b));

    console.log('\n== the habit that counts it');
    await b.type('point habits habit-gtr001');
    await answered(b, 'point habits habit-gtr001');
    await until(() => b.q("!!$('.habits [data-id=habit-gtr001] details.edit')"), Boolean);
    await click_(b, '.habits [data-id=habit-gtr001] details.edit summary');
    const box = await b.q("({ own: $('.habits [data-id=habit-gtr001] .tick input').checked, label: $('.habits [data-id=habit-gtr001] .tick').textContent.trim(), other: $('.habits [data-id=habit-read01] .tick input')?.checked ?? null })");
    check('the Habits screen shows which habit counts practice', box.own === true && box.label === 'Counts practice on the Guitar screen' && box.other === false, box);
    await click_(b, '.habits [data-id=habit-gtr001] .tick input');
    const untied = await until(() => api('/api/habits').then((h) => h.habits.find((x) => x.id === 'gtr001').practice ?? null), (v) => v === null);
    check('and it can be unticked there', untied === null, String(untied));
    await b.shot('guitar-desk-habit');
  }

  if (PART === 'play') {
    b = await browser({ port: 9742, mic: true, motion: false });
    b.settle = 6000;
    await b.open({ 'guitar-coach': 'false', 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false, fill: false }) });
    await setup(b);
    await openGuitar(b, 'guitar-play');
    /* The player: four strums on each chord called, each `offset` seconds from the click as it is heard in the room. */
    const player = (offset, wrongBar = -1, skipBar = -1) =>
      b.evaluate(`(() => { const called = {}; __rig.strummed = []; __rig.onClick = (index, at) => {
        const bar = Math.floor(index / 4), beat = index % 4;
        if (beat === 2) { const next = document.querySelector('.guitar .play .bar .next b')?.textContent; if (next) called[bar + 1] = next; }
        if (bar === 0 || !called[bar] || bar === ${skipBar}) return;
        const chord = bar === ${wrongBar} ? (called[bar] === 'D' ? 'Em' : 'D') : called[bar];
        __rig.play(chord, at + ${offset}, true);
        __rig.strummed.push([bar, beat, chord, called[bar]]);
      }; })()`);
    const playing = () => b.q("({ now: $('.guitar .bar .now')?.textContent ?? null, next: $('.guitar .bar .next')?.textContent ?? null, dots: $$('.guitar .beats i[data-on]').length, last: $('.guitar .timing p')?.textContent ?? null, tally: $('.guitar .tally')?.textContent ?? null, bars: $$('.guitar .bars li').map((e) => e.dataset.ok + ':' + e.textContent), note: $('.guitar .play > .quiet')?.textContent ?? null, hand: $('.guitar .strip .hand')?.style.left ?? null })");
    const barsDone = (v) => Number(/^(\d+) of (\d+) chords right/.exec(v.tally ?? '')?.[2] ?? 0);

    console.log('== play along, with the click heard in the room');
    check('before it starts it says what it will do', /^A click at the tempo you choose/.test(await text(b, '.guitar .play > .quiet')));
    await choose(b, '.guitar .play label select', 80);
    await b.evaluate('__rig.loop = 0.083');
    await player(0, 3);
    const said = () => b.t('__t.sources.filter((s) => s.start !== null && Math.abs(s.seconds - 1) < 0.05 && !s.loop).length');
    const saidBefore = await said();
    await pressIn(b, '.guitar .play .go');
    const opening = await text(b, '.guitar .play .go');
    const counting = await until(playing, (v) => v.now === '…', 60, 100);
    check('the chord names are fetched from the voice first, once each', opening === 'Opening the microphone…' && (await b.t("__t.speak.map((s) => s.text).filter((t) => t !== 'Here it is.').sort().join()")) === 'A minor.,C.,D.,E minor.,G.', await b.t('__t.speak.map((s) => s.text)'));
    check('a bar counts in, with the first chord shown ahead', counting.now === '…' && /^First: (Em|Am|C|G|D)$/.test(counting.next) && counting.tally === 'Four strums on each chord, one on every click.', counting);
    let view = await until(playing, (v) => barsDone(v) >= 2, 120, 150);
    check('while playing: the chord, the next one, one beat lit, and where the last strum fell', /^(Em|Am|C|G|D)$/.test(view.now) && /^Next: (Em|Am|C|G|D)$/.test(view.next) && view.dots === 1 && /on the click|\d+ ms (ahead|behind)/.test(view.last) && view.hand !== null, view);
    await b.shot('guitar-desk-play');
    view = await until(playing, (v) => barsDone(v) >= 6, 160, 150);
    const strummed = await b.t('__rig.strummed');
    const wrong = strummed.find((s) => s[0] === 3);
    check('each chord played as called is marked right, and the one bar played wrong is caught, with what was heard', view.bars.length >= 6 && view.bars.filter((x) => x.startsWith('true:')).length === view.bars.length - 1 && view.bars[2] === 'false:' + wrong[3] + wrong[2], view.bars.join(' ') + ' wrong ' + JSON.stringify(wrong));
    const on = /(\d+) of (\d+) strums on the beat/.exec(view.tally);
    check('strums played on the click are on the beat, neither rushing nor dragging', on && Number(on[1]) >= Number(on[2]) - 1 && Number(on[2]) >= 16 && !/rushing|dragging/.test(view.tally), view.tally);
    check('the timing is measured against the click as heard', /^The timing is measured against the click as the microphone hears it\.$/.test(view.note), view.note);
    const calls = (await said()) - saidBefore;
    check('the voice calls a chord for every bar', calls >= 7 && calls <= 9 && !/not being said/.test(view.note), calls);
    await pressIn(b, '.guitar .play .go');
    let kept = await until(() => text(b, '.guitar .kept'), Boolean);
    let saved = (await log()).sessions.at(-1);
    check('stopped, it is kept with its chords right and its timing', saved.kind === 'play' && saved.bpm === 80 && saved.bars.of >= 6 && saved.bars.clean === saved.bars.of - 1 && saved.timing.measured && Math.abs(saved.timing.mean) <= 15 && /^Kept: Played along at 80 bpm for 1 min/.test(kept), kept + ' ' + JSON.stringify(saved.timing));

    console.log('\n== dragging');
    await sleep(800);
    await player(0.07);
    await pressIn(b, '.guitar .play .go');
    view = await until(playing, (v) => barsDone(v) >= 5, 200, 150);
    const drag = /dragging by (\d+) ms/.exec(view.tally);
    check('every strum 70 ms late is seen as dragging by about that', drag && Number(drag[1]) >= 55 && Number(drag[1]) <= 85, view.tally);
    check('the marker sits to the right, and the chords are still right', parseFloat(view.hand) > 60 && view.bars.every((x) => x.startsWith('true:')) && /\d+ ms behind/.test(view.last), view);
    check('the names are not fetched a second time', (await b.t('__t.speak.length')) === 6, await b.t('__t.speak.length'));
    await b.shot('guitar-desk-drag');
    await pressIn(b, '.guitar .play .go');
    await until(() => text(b, '.guitar .kept'), Boolean);
    saved = (await log()).sessions.at(-1);
    check('and kept so', saved.timing.mean >= 55 && saved.timing.mean <= 85 && saved.timing.measured, saved.timing);
    const told = (await api('/api/guitar')) && (await text(b, '.guitar .sessions li span'));
    check('the latest session says it in words', /dragging by \d+ ms on average/.test(told), told);

    console.log('\n== with headphones, and a bar missed');
    await sleep(800);
    await b.evaluate('__rig.loop = null');
    await click_(b, '.guitar .play .tick input');
    await player(0, -1, 2);
    const before = await said();
    await pressIn(b, '.guitar .play .go');
    view = await until(playing, (v) => barsDone(v) >= 3, 200, 150);
    check('when the click is not heard in the microphone it says the timing is approximate', /^The click cannot be heard in the microphone yet/.test(view.note), view.note);
    check('a bar with nothing played is marked as not heard', view.bars[1].startsWith('false:') && view.bars[1].endsWith('–') && view.bars[0].startsWith('true:') && view.bars[2].startsWith('true:'), view.bars.join(' '));
    check('with "Say the next chord" off, the voice is silent', (await said()) === before, (await said()) + ' from ' + before);
    await pressIn(b, '.guitar .play .go');
    await until(() => text(b, '.guitar .kept'), Boolean);
    saved = (await log()).sessions.at(-1);
    check('and the session is kept as approximate', saved.timing.measured === false && /\(timing approximate\)$/.test(await text(b, '.guitar .sessions li span')), await text(b, '.guitar .sessions li span'));
    check('the room played without a hitch', (await b.t('__rig.notes')).length === 0, await b.t('__rig.notes'));

    console.log('\n== a tour of it');
    await b.evaluate('__rig.onClick = null');
    await b.key('Escape');
    await sleep(400);
    await b.type('tour guitar');
    const order = [];
    const began = Date.now();
    while (Date.now() - began < 60000) {
      const lit = await b.q("(() => { const e = document.querySelector('.guitar [data-spot=tour]'); if (!e) return null; const r = e.getBoundingClientRect(); const f = document.querySelector('.guitar .history-body').getBoundingClientRect(); return { id: e.dataset.id, seen: Math.round(((Math.min(r.bottom, f.bottom) - Math.max(r.top, f.top)) / Math.min(r.height, f.height)) * 100) }; })()");
      if (lit && order.at(-1)?.id !== lit.id) order.push(lit);
      else if (lit) order[order.length - 1] = lit;
      if (order.length === 7 && !lit) break;
      await sleep(100);
    }
    check('"take me through the guitar screen": the seven parts are lit in turn, in the order they are on the screen', order.map((o) => o.id).join() === 'guitar-today,guitar-tuner,guitar-check,guitar-changes,guitar-freestyle,guitar-play,guitar-progress', order.map((o) => o.id).join());
    check('and each is brought into view', order.length === 7 && order.every((o) => o.seen >= 90), order.map((o) => o.seen).join());
  }

  if (PART === 'hands') {
    b = await browser({ port: 9745, mic: true, motion: false });
    b.settle = 6000;
    await b.open({ 'guitar-coach': 'false', 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false, fill: false }) });
    await setup(b);
    await b.press('.composer textarea');
    /* A typed message, sent whatever screen is in front of the message box. */
    let lastSent = '';
    const send = async (words) => {
      lastSent = words;
      await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.composer button[type=submit]').click(); })()`);
      return answered(b, words);
    };
    /* What the tools of the latest exchange were given and gave back. */
    const did = async () => {
      for (let i = 0; i < 40; i++) {
        const last = readFileSync(V + '/' + COPY + '/data/transcript.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
        if (last && last.heard === lastSent) return last.did;
        await sleep(100);
      }
      return [];
    };
    const modelCalls = () => JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')).count;

    console.log('== what is in front of him');
    await send('see');
    let seen = (await did())[0];
    check('on the main page he is told of the toolbar and the message box', !seen.failed && /^On the main page, \d+ controls:/.test(seen.result) && /\ntoolbar\//.test(seen.result) && /\nmessage\//.test(seen.result), seen.result.slice(0, 300));
    await send('see on guitar');
    seen = (await did())[0];
    const lines = seen.result.split('\n');
    const lineOf = (id) => lines.find((l) => l.startsWith(id + ':')) ?? null;
    check('asked for the controls of a screen, he opens it and is told them', (await b.q("!!$('.guitar')")) && /^On the Guitar screen, \d+ controls:/.test(lines[0]), lines[0]);
    check('a part that listens is a toggle that says whether it is', lineOf('guitar-tuner-go') === 'guitar-tuner-go: toggle "Tuner: start listening", set to "off"', lineOf('guitar-tuner-go'));
    check('a group of choices is one picker, with what it is set to and can be', lineOf('guitar-check-chord') === 'guitar-check-chord: picker "The chord to check", set to "Em" (can be: Em | Am | C | G | D | A | E | Dm)', lineOf('guitar-check-chord'));
    check('so is a drop-down, and a tick box is a toggle', lineOf('guitar-play-tempo')?.startsWith('guitar-play-tempo: picker "Tempo", set to "60 a minute" (can be: 40 a minute | 50 a minute') && lineOf('guitar-play-calls') === 'guitar-play-calls: toggle "Say the next chord", set to "on"', lineOf('guitar-play-tempo') + ' / ' + lineOf('guitar-play-calls'));
    check('a control given no id of its own is named after the part it is in and what it says', lineOf('top/close-guitar') === 'top/close-guitar: button "Close guitar"' && /^guitar-check\/6th-string-low-e: button "6th string \(low E\)" \[cannot be used just now\]$/.test(lineOf('guitar-check/6th-string-low-e') ?? ''), lineOf('top/close-guitar') + ' / ' + lineOf('guitar-check/6th-string-low-e'));
    const removal = lines.find((l) => /button "Remove: /.test(l));
    check('and one that removes something is marked as needing a yes', /\[needs the user's yes\]$/.test(removal ?? ''), removal);
    await send('see guitar-play');
    seen = (await did())[0];
    check('the list can be narrowed to one part', /^On the Guitar screen, within guitar-play, 11 controls:/.test(seen.result) && seen.result.split('\n').slice(1).every((l) => l.startsWith('guitar-play-')), seen.result.slice(0, 200));

    console.log('\n== working them');
    let before = modelCalls();
    await send('press guitar-play-tempo=80; guitar-play-calls=off; guitar-play-chord-D=off');
    let set = await b.q("({ tempo: $('[data-control=guitar-play-tempo]').value, calls: $('[data-control=guitar-play-calls]').checked, d: $('[data-control=guitar-play-chord-D]').getAttribute('aria-pressed'), g: $('[data-control=guitar-play-chord-G]').getAttribute('aria-pressed') })");
    let results = (await did()).map((d) => d.result);
    check('"tempo 80, no calls, without D": a picker, a tick box and a toggle are set, in one request', set.tempo === '80' && set.calls === false && set.d === 'false' && set.g === 'true' && modelCalls() === before + 1, JSON.stringify(set) + ' requests ' + (modelCalls() - before));
    check('and he is told what each press did', /^Set "Tempo" \(guitar-play-tempo\) to "80 a minute"\./.test(results[0]) && /^Switched "Say the next chord" \(guitar-play-calls\) off\./.test(results[1]) && /^Switched "Use D" \(guitar-play-chord-D\) off\./.test(results[2]) && /Beside it now:\nguitar-play-go: toggle/.test(results[0]), results.map((r) => r.split('\n')[0]).join(' | '));
    await send('press guitar-play-calls=off');
    check('setting something to what it already is changes nothing and says so', /was already off\. Nothing was changed\.$/.test((await did())[0].result) && (await b.q("$('[data-control=guitar-play-calls]').checked")) === false, (await did())[0].result);
    before = modelCalls();
    let view = await send('press guitar-play-tempo=75');
    let failure = (await did())[0];
    check('a choice that is not there fails, he is told what the choices are, and is asked again so that he can say so', failure.failed && /has no choice like "75"\. It can be: 40 a minute \| 50 a minute/.test(failure.result) && modelCalls() === before + 2 && /It did not work\.$/.test(view.said) && (await b.q("$('[data-control=guitar-play-tempo]').value")) === '80', failure.result);
    await send('press guitar-play-speed=90');
    failure = (await did())[0];
    check('an id that is not there fails, with the ones in that part', failure.failed && /^No control with the id guitar-play-speed is on the Guitar screen\./.test(failure.result) && /guitar-tuner|guitar-play/.test(failure.result), failure.result.slice(0, 260));
    await send('press guitar-changes-first=G; guitar-changes-second=c');
    check('a chord can be chosen by its letter, in either case', (await b.q("$$('.guitar .changes select').map((s) => s.value).join()")) === 'G,C', await b.q("$$('.guitar .changes select').map((s) => s.value).join()"));
    await send('press guitar-aim=20');
    check('and a number of minutes by the number', (await until(() => text(b, '.guitar .today strong'), (v) => /of 20/.test(v))) === '4 of 20 minutes today' && (await log()).aim === 20);

    console.log('\n== what takes a yes');
    const removeId = removal.split(':')[0];
    const count = (await log()).sessions.length;
    await send('press ' + removeId);
    failure = (await did())[0];
    check('a removal is not carried out without the user\'s yes', failure.failed && /removes, sends or undoes something, so it was not pressed/.test(failure.result) && (await log()).sessions.length === count, failure.result);
    await send('press! ' + removeId);
    await until(async () => (await log()).sessions.length, (v) => v === count - 1);
    check('and is with it', (await log()).sessions.length === count - 1 && !(await did())[0].failed, (await did())[0].result.slice(0, 160));

    console.log('\n== a drill started by voice');
    before = modelCalls();
    const sayAt = await b.now();
    await send('press guitar-check-chord=C; guitar-check-go=on');
    results = (await did()).map((d) => d.result);
    check('"check my C chord": the chord is chosen at once, and the listening is put off until he has finished speaking', /^Set "The chord to check" \(guitar-check-chord\) to "C"\./.test(results[0]) && /will start listening the moment you stop speaking/.test(results[1]) && modelCalls() === before + 1, results.map((r) => r.slice(0, 110)).join(' | '));
    const listening = await until(() => b.q("({ button: $('.guitar .check .go').textContent, next: $('.guitar .shape li[data-state=next] span')?.textContent ?? null, chord: $('.guitar .check .chords [aria-checked=true]').textContent })"), (v) => v.button === 'Stop' && v.next === 'pick it now', 80);
    const spoken = await b.t("__t.sources.filter((s) => s.start !== null && !s.loop).map((s) => [s.start, s.ended]).at(-1)");
    const startedAt = await b.now();
    check('then the chord check is listening, for C', listening.button === 'Stop' && listening.chord === 'C' && listening.next === 'pick it now', listening);
    check('and it began only after his voice had stopped', spoken && spoken[1] !== null && spoken[1] > sayAt && spoken[1] <= startedAt, JSON.stringify({ sayAt, spoken, startedAt, sources: await b.t('__t.sources.slice(-4)'), speak: await b.t('__t.speak.length') }));
    await b.evaluate("__rig.play('checkC')");
    const done = await until(() => b.q("({ rows: $$('.guitar .shape li').map((e) => e.dataset.state ?? '-').join(), kept: $('.guitar .kept')?.textContent ?? null })"), (v) => v.kept, 90);
    check('the strings are heard and judged, with no hand on the screen', done.rows === 'rings,rings,rings,muffled,rings' && done.kept === 'Kept: String check of C: 4 of 5 strings ring.', done);
    await send('press guitar-check/2nd-string-b');
    const states = [];
    const again = await until(async () => { const v = await b.q("$$('.guitar .shape li').map((e) => e.dataset.state ?? '-').join() + ' ' + $('.guitar .check .go').textContent"); if (states.at(-1) !== v) states.push(v); return v.split(' ')[0]; }, (v) => v === 'rings,rings,rings,next,rings', 60);
    check('"let me try the B string again": a button with no id of its own is pressed by its place and name', again === 'rings,rings,rings,next,rings' && /"2nd string \(B\)" \(guitar-check\/2nd-string-b\) will start listening/.test((await did())[0].result), states.join(' > ') + ' ' + (await did())[0].result.slice(0, 80));
    await send('press guitar-check-go=off');
    check('and he can stop it', (await until(() => text(b, '.guitar .check .go'), (v) => v !== 'Stop')) !== 'Stop' && /^Switched "Chord check: st[a-z]+ listening" \(guitar-check-go\) off\./.test((await did())[0].result), (await did())[0].result.slice(0, 90));

    console.log('\n== hands-free, and the silence that ends it');
    await b.key('Escape');
    await sleep(400);
    await b.press('.composer .mic');
    await until(() => b.view(), (v) => v.live);
    await b.t("__t.say('press guitar-tuner-go=on on guitar')");
    const tuning = await until(() => b.q("({ button: $('.guitar .tuner .go')?.textContent ?? null })"), (v) => v.button === 'Stop', 120);
    check('said aloud in a conversation: the screen opens and the tuner starts once he has answered', tuning.button === 'Stop', tuning);
    await sleep(400);
    check('with his own microphone closed while it listens', !(await b.view()).live && !(await b.view()).armed, await b.view());
    await b.evaluate("__rig.play('flatA')");
    check('so the string is heard by the tuner', (await until(() => text(b, '.guitar .tuner .note'), (v) => v === 'A')) === 'A');
    const startedIdle = Date.now();
    const stopped = await until(() => b.q("({ button: $('.guitar .tuner .go').textContent, kept: $('.guitar .kept')?.textContent ?? null })"), (v) => v.button === 'Start', 90, 500);
    const waited = (Date.now() - startedIdle) / 1000;
    check('left with nothing to hear, it stops by itself after half a minute and says so', stopped.button === 'Start' && stopped.kept === 'Stopped listening: nothing was heard for half a minute.' && waited > 25 && waited < 40, JSON.stringify(stopped) + ' after ' + waited.toFixed(0) + ' s');
    const back = await until(() => b.view(), (v) => v.live, 30);
    check('and his microphone opens again, so the next thing can be said without touching anything', back.live && (await tracksLive(b)) <= 1, back);

    console.log('\n== on another screen');
    /* Still hands-free, so these are said: the Send button of a live conversation sends what was heard, not what is in the box. */
    const say = async (words) => {
      lastSent = words;
      await until(() => b.view(), (v) => v.live, 60);
      await b.t(`__t.say(${JSON.stringify(words)})`);
      return answered(b, words);
    };
    await say('see on habits');
    await until(() => b.q("!!$('.habits .habit')"), Boolean);
    seen = (await did())[0];
    const field = seen.result.split('\n').find((l) => /: field "Its name"/.test(l));
    const addButton = seen.result.split('\n').find((l) => /: button "(Add|Track)[^"]*"/.test(l));
    const row = seen.result.split('\n').find((l) => l.startsWith('habit-gtr001: '));
    check('the Habits screen, which was given no ids for this, tells its controls too: each habit as one line, the rest in full', Boolean(field) && Boolean(addButton) && /^habit-gtr001: \d+ controls, among them .* List them with within "habit-gtr001"\.$/.test(row ?? '') && seen.result.split('\n').length < 60, [seen.result.split('\n')[0], field ?? 'no field', addButton ?? 'no add button', row ?? 'no row'].join(' / '));
    await say('press ' + field.split(':')[0] + '=Chess; ' + addButton.split(':')[0]);
    const added = await until(() => api('/api/habits').then((h) => h.habits.map((x) => x.name).join()), (v) => /Chess/.test(v));
    check('"track chess": a field is filled in and its button pressed', /Chess/.test(added), added + ' ' + (await did()).map((d) => d.result.slice(0, 70)).join(' | '));
    await say('see habit-read01');
    const inRow = (await did())[0].result.split('\n');
    const folded = inRow.find((l) => l.startsWith('habit-read01/') && /picker/.test(l) && /folded away/.test(l) && /\b5\b/.test(l));
    check('one habit\'s controls are listed when asked for, with those folded away under "Change"', /^On the Habits screen, within habit-read01, \d+ controls:$/.test(inRow[0]) && Boolean(folded), inRow[0] + ' / ' + (folded ?? inRow.filter((l) => /picker|folded/.test(l)).join(' ; ')).slice(0, 300));
    await say('press ' + folded.split(':')[0] + '=5');
    const target = await until(() => api('/api/habits').then((h) => h.habits.find((x) => x.id === 'read01').target), (v) => v === 5);
    check('a picker folded away under "Change" is unfolded and set', target === 5 && (await b.q("$('.habits [data-id=habit-read01] details.edit').open")) === true, target + ' ' + (await did())[0].result.slice(0, 120));
    await b.shot('hands-habits');
    check('the room played without a hitch', (await b.t('__rig.notes')).length === 0, await b.t('__rig.notes'));
  }

  if (PART === 'coach') {
    b = await browser({ port: 9746, mic: true, motion: false });
    b.settle = 6000;
    await b.open({ 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false, fill: false }) });
    await setup(b);
    await openGuitar(b, 'guitar-tuner');
    const remark = () => b.q("$('.guitar p.coach')?.textContent ?? null");
    const spoken = () => b.t("__t.speak.map((s) => s.text).filter((t) => t !== 'Here it is.' && t !== 'On it.')");
    /* The stand-in voice makes a clip a twentieth of a second long for each letter. */
    const clips = () => b.t('__t.sources.filter((s) => s.start !== null && !s.loop && Math.abs(s.seconds - 33 * 0.05) < 0.03).length');

    console.log('== the tuner, spoken');
    check('the coach is on unless switched off', (await b.q("$('[data-control=guitar-coach]').checked")) === true && (await remark()) === null);
    await pressIn(b, '.guitar .tuner .go');
    await until(() => text(b, '.guitar .tuner .go'), (v) => v === 'Stop');
    let before = await clips();
    await b.evaluate("__rig.play('flatA30')");
    let line = await until(remark, (v) => v !== null, 60, 100);
    check('a string held flat is told so aloud, and the words are shown', line === 'CoachThe A string is flat. Tighten it.' && (await spoken()).join('|') === 'The A string is flat. Tighten it.', line + ' / ' + (await spoken()).join('|'));
    await until(clips, (v) => v > before, 40, 100);
    check('in the voice, played beside the tuner', (await clips()) === before + 1);
    await sleep(4500);
    check('and the tuner goes on listening through it', (await text(b, '.guitar .tuner .go')) === 'Stop');
    await b.evaluate("__rig.play('tunedA')");
    line = await until(remark, (v) => /in tune/.test(v ?? ''), 60, 100);
    check('brought into tune, it is told that too', line === 'CoachThe A string is in tune.', line);
    await sleep(1500);
    await pressIn(b, '.guitar .tuner .go');
    await until(() => text(b, '.guitar .tuner .go'), (v) => v === 'Start');
    check('the tuner keeps nothing, and says nothing on stopping', (await spoken()).length === 2 && (await b.q("$('.guitar .kept')")) === null, (await spoken()).join('|'));

    console.log('\n== a chord check');
    await sleep(3000);
    await b.evaluate("[...document.querySelectorAll('.guitar .check .chords button')].find((e) => e.textContent === 'C').click()");
    const sessions = (await log()).sessions.length;
    await pressIn(b, '.guitar .check .go');
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now');
    await b.evaluate("__rig.play('checkC')");
    await until(() => b.q("$('.guitar .kept')?.textContent ?? null"), (v) => v, 90);
    const muffled = '4 of 5 ring. The B string is muffled. Press closer to the fret, and arch the finger beside it.';
    line = await until(remark, (v) => v !== null, 30, 100);
    check('when the last string has been heard, it says which did not ring and what to try', line === 'Coach' + muffled && (await spoken()).at(-1) === muffled.split('. ').slice(0, 1) + '.' || (await spoken()).slice(-3).join(' ') === muffled, line + ' / ' + (await spoken()).slice(-3).join(' | '));
    const kept = await until(async () => (await log()).sessions, (v) => v.length === sessions + 1);
    check('and what it said is kept with the check, for the summing up', kept.at(-1).kind === 'check' && JSON.stringify(kept.at(-1).notes) === JSON.stringify([muffled]), kept.at(-1));
    await until(() => b.view(), (v) => v.said && !v.caption, 60);
    await sleep(2500);
    await b.evaluate("[...document.querySelectorAll('.guitar .shape li button')].find((e) => /2nd string/.test(e.textContent)).click()");
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now');
    await b.evaluate("__rig.play('secondString')");
    line = await until(remark, (v) => /All 5/.test(v ?? ''), 80, 100);
    check('the string tried again and ringing: it says so', line === 'CoachAll 5 strings of C ring. That fixed it.', line);
    await until(() => b.view(), (v) => v.said && !v.caption, 60);

    console.log('\n== play along');
    await sleep(2500);
    await choose(b, '.guitar .play label select', 80);
    await b.evaluate('__rig.loop = 0.083');
    /* Every chord as called, each strum 70 ms ahead of its click. */
    await b.evaluate(`(() => { const called = {}; __rig.onClick = (index, at) => {
      const bar = Math.floor(index / 4), beat = index % 4;
      if (beat === 2) { const next = document.querySelector('.guitar .play .bar .next b')?.textContent; if (next) called[bar + 1] = next; }
      if (bar === 0 || !called[bar]) return;
      __rig.play(called[bar], at + 0.75 - 0.07, true);
    }; })()`);
    const said0 = (await spoken()).length;
    await pressIn(b, '.guitar .play .go');
    line = await until(remark, (v) => /rushing/.test(v ?? ''), 200, 150);
    check('eight strums ahead of the click: it says so while the drill runs', /^CoachYou are rushing: about (60|70|80) milliseconds ahead of the click\.$/.test(line ?? ''), line);
    const tally = () => text(b, '.guitar .tally');
    const barsAt = Number(/of (\d+) chords/.exec((await tally()) ?? '')?.[1] ?? 0);
    const later = await until(tally, (v) => Number(/of (\d+) chords/.exec(v ?? '')?.[1] ?? 0) >= barsAt + 3, 160, 150);
    const names = (await spoken()).slice(said0);
    check('in the voice, once, among the chord names', names.filter((t) => /rushing/.test(t)).length === 1 && names.filter((t) => !/rushing/.test(t)).every((t) => /^(E minor|A minor|C|G|D)\.$/.test(t)), names.join('|'));
    const right = /^(\d+) of (\d+) chords right/.exec(later ?? '');
    check('and the bars it spoke over are still judged right', right && Number(right[2]) >= barsAt + 3 && Number(right[1]) >= Number(right[2]) - 1, later);
    await pressIn(b, '.guitar .play .go');
    line = await until(remark, (v) => /chords right/.test(v ?? ''), 60, 100);
    check('stopped, it says how it came out', /^Coach\d+ of \d+ chords right, rushing by about (60|70|80) milliseconds\.$/.test(line ?? ''), line);
    const playedNow = await until(async () => (await log()).sessions.at(-1), (v) => v.kind === 'play');
    check('both remarks are kept with it', playedNow.notes?.length === 2 && /^You are rushing/.test(playedNow.notes[0]) && /chords right/.test(playedNow.notes[1]), playedNow.notes);
    await until(() => b.view(), (v) => v.said && !v.caption, 60);
    await sleep(2500);
    /* The same again, cut short by closing the screen. */
    const saidBeforeClose = (await spoken()).length;
    const keptBefore = (await log()).sessions.length;
    await pressIn(b, '.guitar .play .go');
    await until(tally, (v) => Number(/of (\d+) chords/.exec(v ?? '')?.[1] ?? 0) >= 2, 200, 150);
    await b.key('Escape');
    await until(async () => (await log()).sessions.length, (v) => v === keptBefore + 1);
    await sleep(2500);
    const afterClose = (await spoken()).slice(saidBeforeClose);
    check('closing the screen in the middle of a drill keeps it and says nothing about it', !(await b.q("!!$('.guitar')")) && afterClose.every((t) => !/chords right/.test(t)) && (await log()).sessions.at(-1).kind === 'play', afterClose.join('|'));
    await b.evaluate('__rig.onClick = null; __rig.loop = null');

    console.log('\n== hands-free: the coach first, then the microphone');
    await sleep(1000);
    await b.press('.composer .mic');
    await until(() => b.view(), (v) => v.live);
    await b.t("__t.say('press guitar-check-go=on on guitar')");
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now', 120);
    await b.evaluate("__rig.play('checkC')");
    await until(() => b.q("$('.guitar .kept')?.textContent ?? null"), (v) => v, 90);
    const endedAt = await b.now();
    const back = await until(() => b.view(), (v) => v.live, 80, 100);
    const backAt = await b.now();
    const lastClip = await b.t('__t.sources.filter((s) => s.start !== null && !s.loop).at(-1)');
    check('after a drill started by voice, the coach has its say before the microphone opens again', back.live && lastClip.ended !== null && lastClip.start >= endedAt - 500 && lastClip.ended <= backAt && /The B string is muffled\./.test((await remark()) ?? ''), JSON.stringify({ endedAt, backAt, lastClip, remark: await remark() }));

    console.log('\n== switched off');
    await b.t("__t.say('press guitar-coach=off')");
    await until(() => b.q("$('[data-control=guitar-coach]').checked"), (v) => v === false, 80);
    check('he can switch the coach off by voice, and the last remark goes', (await b.q("$('[data-control=guitar-coach]').checked")) === false && (await remark()) === null && (await b.t("localStorage.getItem('guitar-coach')")) === 'false');
    await until(() => b.view(), (v) => v.live, 80, 100);
    const quietFrom = (await spoken()).length;
    await b.t("__t.say('press guitar-check-go=on')");
    await until(() => b.q("$('.guitar .shape li[data-state=next] span')?.textContent ?? null"), (v) => v === 'pick it now', 120);
    await b.evaluate("__rig.play('checkC')");
    await until(() => b.q("$('.guitar .kept')?.textContent ?? null"), (v) => v, 90);
    await until(() => b.view(), (v) => v.live, 80, 100);
    const lastKept = (await log()).sessions.at(-1);
    check('then a drill ends without a word, and nothing is kept as said', (await remark()) === null && (await spoken()).length === quietFrom && lastKept.kind === 'check' && lastKept.notes === undefined, JSON.stringify({ remark: await remark(), spoken: (await spoken()).slice(quietFrom), notes: lastKept.notes }));
    check('the "how did it go" button is there once something was practised today', /^Ask \w+ how it went$/.test((await text(b, '[data-control=guitar-sum-up]')) ?? ''), await text(b, '[data-control=guitar-sum-up]'));
    await b.shot('guitar-coach');
    check('the room played without a hitch', (await b.t('__rig.notes')).length === 0, await b.t('__rig.notes'));
  }

  if (PART === 'phone') {
    /* Here the microphone is the browser's own pretend one, playing a recording of the flat fifth string over and over. */
    const recording = V + '/flat-a.wav';
    const once = pluck(45 - 0.12, 3, { rand: rng(5) });
    const long = new Float32Array(once.length + RATE);
    long.set(once, RATE / 2);
    writeFileSync(recording, wav(long));
    b = await browser({ port: 9743, width: 390, height: 844, mic: recording, motion: false });
    b.settle = 6000;
    await b.open({ 'companion.voice': 'off' });
    await openGuitar(b, 'guitar-tuner');
    console.log('== on a phone');
    const wide = await b.q("(() => { const body = $('.guitar .history-body'); const edge = body.getBoundingClientRect().right; return { scrolls: body.scrollWidth - body.clientWidth, page: document.documentElement.scrollWidth - innerWidth, sections: $$('.guitar section').map((s) => Math.round(s.getBoundingClientRect().width)), over: $$('.guitar section *').filter((e) => e.getBoundingClientRect().right > edge + 1).map((e) => e.className || e.tagName).slice(0, 6) }; })()");
    check('nothing is wider than the screen', wide.scrolls <= 0 && wide.page <= 0 && wide.over.length === 0, wide);
    check('the parts stack one under another at full width', wide.sections.length === 7 && wide.sections.every((w) => Math.abs(w - wide.sections[0]) <= 1) && wide.sections[0] > 330, wide.sections.join());
    await b.shot('guitar-phone-1');
    await pressIn(b, '.guitar .tuner .go');
    const tuner = await until(() => b.q("({ note: $('.guitar .tuner .note').textContent, cents: $('.guitar .tuner .cents').textContent, button: $('.guitar .tuner .go').textContent })"), (v) => v.note === 'A' && /flat/.test(v.cents), 100);
    const cents = Number(/(\d+) cents/.exec(tuner.cents)?.[1]);
    check('through the browser\'s own microphone path the tuner reads the recording: A, about 12 cents flat', tuner.note === 'A' && cents >= 8 && cents <= 16 && tuner.button === 'Stop', tuner);
    await b.shot('guitar-phone-tuner');
    await pressIn(b, '.guitar .tuner .go');
    await sleep(800);
    check('and Stop lets go of that microphone', (await tracksLive(b)) === 0, await tracksLive(b));
    for (const part of ['guitar-check', 'guitar-play', 'guitar-progress']) {
      await b.evaluate(`document.querySelector('[data-id=${part}]').scrollIntoView()`);
      await sleep(300);
      await b.shot('guitar-phone-' + part.slice(7));
    }
    const shape = await b.q("(() => { const d = $('.guitar .diagram').getBoundingClientRect(); const l = $('.guitar .shape ol').getBoundingClientRect(); return { diagram: Math.round(d.width), listBelow: l.top >= d.bottom - 1 }; })()");
    check('the chord shape sits above its list of strings', shape.listBelow && shape.diagram > 100 && shape.diagram < 180, shape);
  }
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
