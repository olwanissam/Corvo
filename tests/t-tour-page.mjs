/*
 * Tours in the browser, with a pretend model. PART=a: a narrated tour and the bar's controls. PART=b: a tour nobody narrates,
 * with spoken commands, and scrolling. PART=c1 / c2: speaking over a narrated tour (the real voice detector, a recorded voice
 * twelve seconds in), with a word for the tour and with a message. PART=d: the bar on a phone.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'a';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + detail + ')' : ''));
};
const seen = () => (existsSync(V + '/seen-' + COPY + '.json') ? JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')) : { count: 0 });
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());

execSync('bash ' + V + '/start-tour.sh ' + COPY);
await sleep(2500);
for (let i = 1; i <= 14; i++) {
  const n = String(i).padStart(2, '0');
  await api('/api/memories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'feature', text: 'Idea' + n + ' about something worth building one day, written out at enough length to take up a couple of lines on the screen so that the list has to scroll.' }) });
}
const ideas = (await api('/api/memories')).filter((m) => m.kind === 'feature').reverse();
const ids = ideas.map((m) => m.id);
const numberOf = (id) => Number(ideas.find((m) => m.id === id).text.slice(4, 6));
const idOfNumber = (n) => ideas.find((m) => Number(m.text.slice(4, 6)) === n)?.id;

const SCROLLER = "[...document.querySelectorAll('.history.ideas, .history.ideas *')].find((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY))";
const snap = (b) => b.q("({ lit: document.querySelector('[data-spot=tour]')?.dataset.id ?? null, place: document.querySelector('.tour-bar:not([data-leaving]) .tour-place')?.innerText ?? null, top: Math.round((" + SCROLLER + ")?.scrollTop ?? -1), caption: document.querySelector('.bubble') && !document.querySelector('.bubble').hidden ? (document.querySelector('.bubble').textContent || null) : null, screens: document.querySelectorAll('.history.ideas:not([data-leaving])').length })");
const captionNumber = (caption) => (caption && /Idea(\d\d)/.test(caption) ? Number(/Idea(\d\d)/.exec(caption)[1]) : null);
/** Watch until `until(sample)` or the time is up, sampling every 30 ms. */
async function watch(b, until, ms) {
  const samples = [];
  const began = Date.now();
  while (Date.now() - began < ms) {
    const s = { t: Date.now() - began, ...(await snap(b)) };
    samples.push(s);
    if (until(s, samples)) break;
    await sleep(30);
  }
  return samples;
}
const say = (b, words) => b.t('__t.say(' + JSON.stringify(words) + ')');
const live = async (b, ms = 8000) => {
  for (let i = 0; i < ms / 100 && !(await b.view()).live; i++) await sleep(100);
  return (await b.view()).live;
};
const settings = (interrupt) => ({ 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt, delay: 0, wake: false }) });

let b;
try {
  if (PART === 'a') {
    b = await browser({ port: 9701, mic: true, motion: true });
    await b.open(settings(false));
    await b.press('.composer .mic');
    await live(b);
    await say(b, 'walk me through my ideas');
    let samples = await watch(b, (s) => s.place !== null && s.lit !== null, 8000);
    let first = samples.at(-1);
    check('the Ideas screen opens with the first idea lit and the bar showing where it is', first.screens === 1 && first.lit === ids[0] && /^1 of 14/.test(first.place ?? ''), JSON.stringify(first));

    samples = await watch(b, (s) => s.lit === ids[4] && captionNumber(s.caption) === numberOf(ids[4]), 40000);
    const spoken = samples.filter((s) => captionNumber(s.caption) !== null);
    const outOfStep = spoken.filter((s) => idOfNumber(captionNumber(s.caption)) !== s.lit);
    check('whatever is being spoken of is the one that is lit', spoken.length > 20 && outOfStep.length === 0, spoken.length + ' moments, ' + outOfStep.length + ' out of step');
    const reached = [0, 1, 2, 3, 4].every((k) => samples.some((s) => s.lit === ids[k] && captionNumber(s.caption) === numberOf(ids[k])));
    check('each idea had its turn, in order', reached);
    /* From the screen moving to an idea until he begins on it. */
    const gapFor = (list, id) => {
      const moved = list.find((s) => s.lit === id);
      const begun = list.find((s) => s.lit === id && captionNumber(s.caption) === numberOf(id));
      return moved && begun ? begun.t - moved.t : null;
    };
    const gap0 = gapFor(samples, ids[3]);
    check('the screen moves first and he begins a moment later', gap0 !== null && gap0 > 500 && gap0 < 1900, gap0 + ' ms');
    /* The scrolling between two ideas: many small steps, not a jump. */
    const from = samples.findIndex((s) => s.lit === ids[3]);
    const move = samples.slice(Math.max(0, from - 1)).filter((s, i, all) => i === 0 || s.t - all[0].t < 1500);
    const tops = [...new Set(move.map((s) => s.top))];
    const rising = tops.every((top, i) => i === 0 || top >= tops[i - 1]);
    const settledAt = move.find((s) => s.top === tops.at(-1)).t - move[0].t;
    check('the list glides to it: many small steps, taking most of a second', tops.length >= 6 && rising && settledAt > 300 && settledAt < 1200, tops.length + ' positions over ' + settledAt + ' ms, ' + tops[0] + ' to ' + tops.at(-1));
    check('the model was asked twice: for the tour, and for the telling', seen().count === 2, String(seen().count));

    await b.press('.tour-bar button', 'Pause');
    await sleep(400);
    const paused = await snap(b);
    samples = await watch(b, () => false, 1800);
    check('Pause: he falls silent, the bar says so, and the idea stays lit', /Paused/.test(paused.place ?? '') && samples.every((s) => s.caption === null && s.lit === paused.lit), JSON.stringify(paused));
    await b.press('.tour-bar button', 'Continue');
    samples = await watch(b, (s) => captionNumber(s.caption) !== null, 5000);
    check('Continue: he takes up the same idea again from its start', captionNumber(samples.at(-1).caption) === numberOf(paused.lit) && samples.at(-1).lit === paused.lit, String(samples.at(-1).caption));

    const before = (await snap(b)).lit;
    await b.press('.tour-bar button', 'Back');
    samples = await watch(b, (s) => captionNumber(s.caption) === numberOf(ids[ids.indexOf(before) - 1]), 6000);
    check('Back: the one before is lit and spoken of again', samples.at(-1).lit === ids[ids.indexOf(before) - 1] && samples.find((s) => s.lit === ids[ids.indexOf(before) - 1]).t < 400, JSON.stringify({ lit: samples.at(-1).lit, caption: samples.at(-1).caption }));
    const back = samples.at(-1).lit;
    await b.press('.tour-bar button', 'Next');
    samples = await watch(b, (s) => captionNumber(s.caption) === numberOf(ids[ids.indexOf(back) + 1]), 6000);
    check('Next: the rest of this one is left and the next begins', samples.at(-1).lit === ids[ids.indexOf(back) + 1], JSON.stringify({ lit: samples.at(-1).lit, caption: samples.at(-1).caption }));

    await b.press('.tour-bar button', 'Slower');
    await sleep(200);
    const slow = await snap(b);
    const now = ids.indexOf(slow.lit);
    samples = await watch(b, (s) => s.lit === ids[now + 2] && captionNumber(s.caption) === numberOf(ids[now + 2]), 30000);
    const gap1 = gapFor(samples, ids[now + 2]);
    check('Slower: the bar says Slow, it is remembered, and the pause before each idea is longer', /Slow/.test(slow.place ?? '') && (await b.q("localStorage.getItem('companion.tourPace')")) === '1' && gap1 !== null && gap1 > gap0 + 250, gap0 + ' ms before, ' + gap1 + ' ms now');

    await b.press('.tour-bar button', 'Stop');
    await sleep(500);
    const sources = await b.t('__t.sources.filter((s) => !s.loop && s.start !== null).length');
    samples = await watch(b, () => false, 1800);
    const end = samples.at(-1);
    check('Stop: nothing is lit, the bar goes, he is silent, and the screen stays open', end.lit === null && end.place === null && end.caption === null && end.screens === 1 && (await b.t('__t.sources.filter((s) => !s.loop && s.start !== null).length')) === sources, JSON.stringify(end));
    check('none of that asked anything of the model', seen().count === 2, String(seen().count));
  }

  if (PART === 'b') {
    b = await browser({ port: 9702, mic: true, motion: true });
    await b.open({ ...settings(false), 'companion.tourPace': '1' });
    await b.press('.composer .mic');
    await live(b);
    await say(b, 'show them without talking');
    let samples = await watch(b, (s) => s.lit === ids[1], 12000);
    check('with nothing said about them, the tour walks on by itself', samples.at(-1).lit === ids[1] && /^2 of 14/.test(samples.at(-1).place ?? ''), JSON.stringify(samples.at(-1)));
    const asked = seen().count;
    check('he is listening meanwhile', await live(b));
    await say(b, 'faster');
    let got = await watch(b, (s) => /Normal pace/.test(s.place ?? ''), 5000);
    check('"faster" is taken by the tour itself', /Normal pace/.test(got.at(-1).place ?? '') && seen().count === asked, JSON.stringify(got.at(-1)));
    await live(b);
    const at = ids.indexOf((await snap(b)).lit);
    await say(b, 'go back');
    got = await watch(b, (s) => s.lit === ids[at - 1], 5000);
    check('"go back" goes to the one before', got.at(-1).lit === ids[at - 1] && seen().count === asked, at + ' -> ' + ids.indexOf(got.at(-1).lit));
    await live(b);
    await say(b, 'pause');
    got = await watch(b, (s) => /Paused/.test(s.place ?? ''), 5000);
    const held = got.at(-1);
    samples = await watch(b, () => false, 4500);
    check('"pause" holds it where it is', /Paused/.test(held.place ?? '') && samples.every((s) => s.lit === held.lit), JSON.stringify(held));
    await live(b);
    await say(b, 'continue');
    samples = await watch(b, (s) => s.lit !== held.lit, 9000);
    check('"continue" sets it going again', samples.at(-1).lit === ids[ids.indexOf(held.lit) + 1] && !/Paused/.test(samples.at(-1).place ?? ''));
    await live(b);
    await say(b, 'stop');
    got = await watch(b, (s) => s.place === null && s.lit === null, 5000);
    const end = got.at(-1);
    check('"stop" ends the tour, and none of these words went to the model', end.lit === null && end.place === null && end.screens === 1 && seen().count === asked, JSON.stringify(end) + ' requests ' + seen().count);
    check('and he is still listening', await live(b));

    await b.q('(' + SCROLLER + ').scrollTop = 0');
    await say(b, 'scroll down');
    samples = await watch(b, (s, all) => all.length > 30 && s.top > 0 && all.slice(-12).every((x) => x.top === s.top), 9000);
    const page = await b.q('(' + SCROLLER + ').clientHeight');
    const tops = [...new Set(samples.map((s) => s.top))];
    check('"scroll down" moves the list most of a page, gliding', Math.abs(samples.at(-1).top - page * 0.85) < page * 0.1 && tops.length >= 6, tops.length + ' positions, ' + samples.at(-1).top + ' of a ' + page + ' px page');
    check('in one request', seen().count === asked + 1 && seen().said === 'scroll down', JSON.stringify(seen()));
    await live(b, 12000);
    await say(b, 'scroll to the top');
    samples = await watch(b, (s, all) => all.length > 30 && s.top === 0, 9000);
    check('"scroll to the top" goes back up', samples.at(-1).top === 0);
  }

  if (PART === 'c1' || PART === 'c2') {
    b = await browser({ port: PART === 'c1' ? 9703 : 9704, mic: V + '/mic.wav', motion: false });
    await b.open(settings(true));
    const t0 = await b.now();
    await b.press('.composer .mic');
    await sleep(Math.max(0, 6500 - ((await b.now()) - t0)));
    await say(b, 'walk me through my ideas');
    let samples = await watch(b, (s) => captionNumber(s.caption) !== null, 8000);
    check('(the telling has begun before the voice on the recording)', captionNumber(samples.at(-1).caption) !== null && (await b.now()) - t0 < 11800, ((await b.now()) - t0) + ' ms in');
    const asked = seen().count;
    const heardVoice = await live(b, 9000);
    const waiting = await snap(b);
    check('a voice during the tour makes him wait: silent, the tour still there', heardVoice && waiting.caption === null && waiting.place !== null && waiting.lit !== null, JSON.stringify(waiting));
    if (PART === 'c1') {
      await say(b, 'slower');
      samples = await watch(b, (s) => /Slow/.test(s.place ?? ''), 12000);
      check('"slower" spoken over him is taken by the tour', /Slow/.test(samples.at(-1).place ?? '') && seen().count === asked, JSON.stringify(samples.at(-1)) + ' view ' + JSON.stringify(await b.view()) + ' log ' + JSON.stringify((await b.t('__t.sr.log')).slice(-5)));
      samples = await watch(b, (s) => ids.indexOf(s.lit) > ids.indexOf(waiting.lit) && captionNumber(s.caption) !== null, 30000);
      check('and he carries on with the tour where it was', ids.indexOf(samples.at(-1).lit) > ids.indexOf(waiting.lit) && samples.some((s) => s.lit === waiting.lit && captionNumber(s.caption) === numberOf(waiting.lit)), 'from ' + ids.indexOf(waiting.lit) + ' to ' + ids.indexOf(samples.at(-1).lit));
      check('with nothing asked of the model', seen().count === asked, String(seen().count));
    } else {
      await say(b, 'what time is it');
      samples = await watch(b, (s) => s.place === null && s.lit === null, 9500); // a voice still on the recording holds the message for up to its pause and six seconds more
      check('anything else is a message: the tour ends', samples.at(-1).place === null && samples.at(-1).lit === null, JSON.stringify(samples.at(-1)));
      for (let i = 0; i < 60 && seen().count === asked; i++) await sleep(100);
      check('and it goes to the model', seen().count === asked + 1 && seen().said === 'what time is it', JSON.stringify(seen()));
    }
  }

  if (PART === 'd') {
    b = await browser({ port: 9705, width: 390, height: 844, motion: false });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open({ 'companion.voice': 'off' });
    await b.type('walk me through my ideas');
    const samples = await watch(b, (s) => s.lit === ids[1], 15000);
    const shape = await b.q("(() => { const r = document.querySelector('.tour-bar').getBoundingClientRect(); const row = document.querySelector('[data-spot=tour]').getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), buttons: document.querySelectorAll('.tour-bar button').length, rowTop: Math.round(row.top), rowBottom: Math.round(row.bottom) }; })()");
    check('on a phone the tour runs and the bar fits the screen', samples.at(-1).lit === ids[1] && shape.left >= 0 && shape.right <= 390 && shape.bottom <= 844 && shape.buttons === 6, JSON.stringify(shape));
    check('with the lit idea in view above it', shape.rowTop >= 0 && shape.rowBottom <= 844, JSON.stringify(shape));
    await b.shot('tour-phone');
    await b.press('.tour-bar button', 'Stop');
    await sleep(600);
    check('Stop ends it', (await snap(b)).place === null);
  }
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
