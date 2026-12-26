/*
 * Named parts and tours on every screen, in the browser, with a pretend model.
 * PART=desk: a tour of Health, What's new, Usage, History and Today; pointing at a part by name; listening while the user reads.
 * PART=phone: the Health tour on a phone.
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};

/* Made-up data, written into the fresh copy before its server starts. */
const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
const ago = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return key(d); };
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
const items = [
  { id: 'aaaa0001', kind: 'medication', text: 'Vitamin D', time: '09:00', doneOn: ago(0) },
  { id: 'aaaa0002', kind: 'medication', text: 'Magnesium', time: '21:00' },
  ...Array.from({ length: 9 }, (_, i) => ({ id: 'bbbb000' + i, kind: 'task', text: 'Task number ' + (i + 1) + ' on the list' })),
  ...Array.from({ length: 6 }, (_, i) => ({ id: 'cccc000' + i, kind: 'reminder', text: 'Reminder number ' + (i + 1) })),
];
const entries = [];
for (let d = 12; d >= 0; d -= 2) entries.push({ id: 'w' + d, day: ago(d), kind: 'workout', muscles: d % 4 ? ['chest', 'triceps'] : ['quads', 'glutes'] });
[[9, 10, 8.5], [5, 12, 8.5], [1, 14, 9]].forEach(([d, minutes, speed]) => entries.push({ id: 'c' + d, day: ago(d), kind: 'cardio', minutes, speed }));
[[10, 81], [2, 80.4]].forEach(([d, kg]) => entries.push({ id: 'k' + d, day: ago(d), kind: 'weight', kg }));
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify(items));
writeFileSync(V + '/' + COPY + '/data/health.json', JSON.stringify({ profile: { heightCm: 180, conditions: ['Asthma'], gymTarget: 4, cardioTarget: 2 }, entries: entries.sort((a, b) => a.day.localeCompare(b.day)), taken: { [ago(0)]: ['aaaa0001'] }, since: { aaaa0001: ago(9), aaaa0002: ago(9) } }));
/* Nine conversations, an hour and more apart, and six days of costs. */
const talks = [];
for (let n = 9; n >= 1; n--) for (let k = 0; k < 3; k++) talks.push({ at: new Date(Date.now() - n * 5 * 3_600_000 + k * 60_000).toISOString(), channel: 'chat', heard: 'Conversation ' + n + ', question ' + (k + 1) + ', with enough words to fill a line of the screen', said: 'Answer ' + (k + 1) + ' of conversation ' + n + '.', did: [] });
writeFileSync(V + '/' + COPY + '/data/transcript.jsonl', talks.map((e) => JSON.stringify(e)).join('\n') + '\n');
const spend = [];
for (let d = 5; d >= 0; d--) for (const purpose of ['chat', 'discussion', 'review']) spend.push({ at: new Date(Date.now() - d * 86_400_000).toISOString(), purpose, model: 'm', fresh: 100, written5m: 0, written1h: 0, read: 900, output: 50, searches: 0, cost: 0.1 + d / 100 });
writeFileSync(V + '/' + COPY + '/data/usage.jsonl', spend.map((e) => JSON.stringify(e)).join('\n') + '\n');

execSync('bash ' + V + '/start-parts.sh ' + COPY);
await sleep(2500);

const snap = (b) =>
  b.q(`(() => {
    const lit = document.querySelector('[data-spot=tour]');
    const front = [...document.querySelectorAll('.history:not([data-leaving])')].at(-1);
    let box = lit?.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    const r = lit?.getBoundingClientRect();
    const frame = (box ?? document.documentElement).getBoundingClientRect();
    const bubble = document.querySelector('.bubble');
    return {
      lit: lit?.dataset.id ?? null,
      part: lit ? lit.hasAttribute('data-region') : null,
      /* How much of what is lit can be seen: all of it, or as much as the screen holds. */
      seen: r ? Math.round((Math.min(r.bottom, frame.bottom, innerHeight) - Math.max(r.top, frame.top, 0)) / Math.min(r.height, Math.min(frame.height, innerHeight)) * 100) : null,
      top: r ? Math.round(r.top) : null,
      place: document.querySelector('.tour-bar:not([data-leaving]) .tour-place')?.innerText ?? null,
      caption: bubble && !bubble.hidden ? bubble.textContent || null : null,
      screen: front ? front.className.replace('history', '').trim() || 'history' : document.querySelector('.board:not([data-leaving])') ? 'today' : 'home',
    };
  })()`);
const numberSpoken = (caption) => (caption && /Number (\d+) is/.test(caption) ? Number(/Number (\d+) is/.exec(caption)[1]) : null);
async function watch(b, until, ms) {
  const samples = [];
  const began = Date.now();
  while (Date.now() - began < ms) {
    const s = { t: Date.now() - began, ...(await snap(b)) };
    samples.push(s);
    if (until(s, samples)) break;
    await sleep(40);
  }
  return samples;
}
const say = async (b, words) => {
  for (let i = 0; i < 150 && !(await b.view()).live; i++) await sleep(100);
  return b.t('__t.say(' + JSON.stringify(words) + ')');
};
const settings = { 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false }) };

/** Ask for a tour of a screen and follow it to its end. `ids`: what is expected to be lit, in order. */
async function tourOf(b, screen, ids, label) {
  if (!(await say(b, 'tour ' + screen))) return check(label + ': he was listening for it', false);
  const samples = await watch(b, (s, all) => numberSpoken(s.caption) === ids.length && all.filter((x) => numberSpoken(x.caption) === ids.length).length > 6, 12000 + ids.length * 4500);
  const spoken = samples.filter((s) => numberSpoken(s.caption) !== null);
  const outOfStep = spoken.filter((s) => s.lit !== ids[numberSpoken(s.caption) - 1]);
  const order = [...new Set(samples.map((s) => s.lit).filter(Boolean))];
  check(label + ': the ' + ids.length + ' things are lit one after another, in the screen\'s order', order.join() === ids.join(), order.join(' ') + ' / wanted ' + ids.join(' '));
  check(label + ': whatever he is speaking of is the one that is lit', spoken.length > ids.length * 4 && outOfStep.length === 0, spoken.length + ' moments, ' + outOfStep.length + ' out of step' + (outOfStep[0] ? ', e.g. ' + JSON.stringify(outOfStep[0]) : ''));
  const hidden = spoken.filter((s) => s.screen !== screen || s.seen === null || s.seen < 60);
  /* Leaving out the moment the screen is still gliding to it. */
  const settled = ids.map((id) => spoken.filter((s) => s.lit === id).at(-1)).filter(Boolean);
  check(label + ': and it is in view by the time he has spoken of it', settled.length === ids.length && settled.every((s) => s.screen === screen && s.seen >= 90), JSON.stringify(settled.map((s) => s.seen)) + ' ' + hidden.length + ' moments under 60%');
  check(label + ': the bar says where the tour is', samples.some((s) => new RegExp('^' + ids.length + ' of ' + ids.length).test(s.place ?? '')), samples.at(-1).place);
  return samples;
}
const quiet = async (b) => {
  for (let i = 0; i < 100; i++) {
    const s = await snap(b);
    if (s.lit === null && s.place === null && (await b.view()).live) return true;
    await sleep(150);
  }
  return false;
};
const idsOn = (b, selector) => b.q(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.dataset.id)`);

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9721, mic: true, motion: true });
    b.settle = 6000;
    await b.open(settings);
    await b.press('.composer .mic');

    console.log('== health');
    const health = ['health-vitality', 'health-profile', 'health-medications', 'health-training', 'health-cardio', 'health-muscles', 'health-entries'];
    let samples = await tourOf(b, 'health', health, 'health');
    const first = samples.find((s) => s.lit === 'health-vitality');
    check('health: what is lit is a named part, keeping its own surface under the ring', samples.filter((s) => s.lit).every((s) => s.part === true) && !!first);
    const look = await b.q(`(() => { const e = document.querySelector('[data-id="health-entries"]'); const lit = getComputedStyle(e); return { ring: lit.boxShadow, ground: lit.backgroundColor, other: getComputedStyle(document.querySelector('[data-id="health-profile"]')).backgroundColor, corner: lit.borderRadius, name: e.getAttribute('aria-label'), tag: e.tagName }; })()`);
    check('health: the ring is drawn round the panel, whose ground and corners are as they were', /116, 236, 255|srgb 0\.45\d* 0\.92/.test(look.ring) && look.ground === look.other && ['16px', '20px'].includes(look.corner), JSON.stringify(look));
    await b.shot('parts-health-tour');
    check('the tour lets go when it is over, and he is listening again', await quiet(b));
    const landmarks = await b.q(`[...document.querySelectorAll('.health [data-region]')].map((e) => e.dataset.id + '=' + (e.getAttribute('aria-label') ?? document.getElementById(e.getAttribute('aria-labelledby') ?? '')?.textContent) + ':' + (e.tagName === 'SECTION' ? 'region' : e.getAttribute('role')))`);
    check('every part of Health is a named landmark for a screen reader', landmarks.length === 7 && landmarks.every((l) => /^health-\w+=[A-Z][^:]+:(region|group)$/.test(l)), landmarks.join(' | '));

    console.log('\n== listening while the user reads');
    await b.t("__t.engineEnds('no-speech')");
    await sleep(900);
    check('after a reply that put a screen in front of them, a silence does not close the microphone', (await b.view()).live === true, JSON.stringify(await b.view()));
    await say(b, 'hello there');
    for (let i = 0; i < 60 && (await b.view()).said !== 'Okay.'; i++) await sleep(150);
    for (let i = 0; i < 60 && !(await b.view()).live; i++) await sleep(150);
    await b.t("__t.engineEnds('no-speech')");
    await sleep(900);
    check('after an ordinary reply, a silence ends the conversation as before', (await b.view()).live === false, JSON.stringify(await b.view()));
    /* The screen covers the microphone button, so it is closed first. */
    await b.key('Escape');
    await sleep(500);
    await b.press('.composer .mic');

    console.log('\n== pointing at a part by name');
    await say(b, 'point health health-cardio');
    let spot = null;
    for (let i = 0; i < 60 && !spot; i++) {
      await sleep(150);
      spot = await b.q(`(() => { const e = document.querySelector('[data-spot=true]'); if (!e) return null; const r = e.getBoundingClientRect(); return { id: e.dataset.id, top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, name: document.getElementById(e.getAttribute('aria-labelledby'))?.textContent }; })()`);
    }
    await sleep(900);
    spot = await b.q(`(() => { const e = document.querySelector('[data-spot=true]'); if (!e) return null; const r = e.getBoundingClientRect(); return { id: e.dataset.id, top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight, name: document.getElementById(e.getAttribute('aria-labelledby'))?.textContent }; })()`);
    check('"show me the cardio charts" brings that part into view and lights it', spot?.id === 'health-cardio' && spot.name === 'Cardio' && spot.top >= 0 && spot.bottom <= spot.h, JSON.stringify(spot));
    await b.shot('parts-health-cardio');
    for (let i = 0; i < 60 && !(await b.view()).live; i++) await sleep(150);

    console.log('\n== what\'s new');
    await say(b, 'tour news');
    for (let i = 0; i < 60 && (await snap(b)).screen !== 'news'; i++) await sleep(100);
    const notes = (await idsOn(b, '.news section[data-id]')).slice(0, 6);
    samples = await watch(b, (s, all) => numberSpoken(s.caption) === 6 && all.filter((x) => numberSpoken(x.caption) === 6).length > 6, 45000);
    {
      const spoken = samples.filter((s) => numberSpoken(s.caption) !== null);
      const outOfStep = spoken.filter((s) => s.lit !== notes[numberSpoken(s.caption) - 1]);
      const settled = notes.map((id) => spoken.filter((s) => s.lit === id).at(-1)).filter(Boolean);
      check('news: the latest six release notes are lit one after another as he speaks of each', notes.length === 6 && notes.every((id) => /^news-\d{4}-\d\d-\d\d-/.test(id)) && spoken.length > 24 && outOfStep.length === 0 && settled.length === 6, spoken.length + ' moments, ' + outOfStep.length + ' out of step, ' + settled.length + ' reached');
      check('news: each is in view when spoken of, and tinted like a row of a list', settled.every((s) => s.seen >= 90 && s.part === false), JSON.stringify(settled.map((s) => s.seen)));
    }
    await b.shot('parts-news-tour');
    check('news: over, and listening', await quiet(b));

    console.log('\n== usage');
    const dayIds = [0, 1, 2, 3, 4, 5].map((d) => 'usage-' + ago(d));
    await tourOf(b, 'usage', ['usage-totals', ...dayIds], 'usage');
    await b.shot('parts-usage-tour');
    check('usage: over, and listening', await quiet(b));

    console.log('\n== history');
    await say(b, 'tour history');
    for (let i = 0; i < 80 && (await idsOn(b, '.history details[data-id]')).length === 0; i++) await sleep(100);
    const convs = (await idsOn(b, '.history details[data-id]')).slice(0, 6);
    samples = await watch(b, (s, all) => numberSpoken(s.caption) === 6 && all.filter((x) => numberSpoken(x.caption) === 6).length > 6, 45000);
    {
      const spoken = samples.filter((s) => numberSpoken(s.caption) !== null);
      const outOfStep = spoken.filter((s) => s.lit !== convs[numberSpoken(s.caption) - 1]);
      const settled = convs.map((id) => spoken.filter((s) => s.lit === id).at(-1)).filter(Boolean);
      check('history: the latest six conversations are lit one after another as he speaks of each', convs.length === 6 && convs.every((id) => /^talk-\d{14}$/.test(id)) && spoken.length > 24 && outOfStep.length === 0 && settled.length === 6, convs.length + ' on screen, ' + spoken.length + ' moments, ' + outOfStep.length + ' out of step, ' + settled.length + ' reached' + (outOfStep[0] ? ' ' + JSON.stringify(outOfStep[0]) : ''));
      check('history: each is in view when spoken of', settled.every((s) => s.seen >= 90), JSON.stringify(settled.map((s) => s.seen)));
    }
    await b.shot('parts-history-tour');
    check('history: over, and listening', await quiet(b));

    console.log('\n== today');
    samples = await tourOf(b, 'today', ['today-date', 'today-medication', 'today-task', 'today-reminder'], 'today');
    check('today: the screens are closed and the cards are what is toured', samples.filter((s) => s.lit).every((s) => s.screen === 'today' && s.part === true));
    await b.shot('parts-today-tour');
    check('today: over, and listening', await quiet(b));
    await say(b, 'point today today-reminder');
    let card = null;
    for (let i = 0; i < 60 && card?.id !== 'today-reminder'; i++) {
      await sleep(150);
      card = await b.q(`(() => { const e = document.querySelector('[data-spot=true]'); return e ? { id: e.dataset.id, name: e.getAttribute('aria-label') } : null; })()`);
    }
    check('a card is pointed at by name', card?.id === 'today-reminder' && card.name === 'Reminders', JSON.stringify(card));
    const seen = JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500) + ' ' + seen.count + ' requests');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9722, width: 390, height: 844, mic: true, motion: true });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    b.settle = 6000;
    await b.open(settings);
    await b.press('.composer .mic');
    const health = ['health-vitality', 'health-profile', 'health-medications', 'health-training', 'health-cardio', 'health-muscles', 'health-entries'];
    const samples = await tourOf(b, 'health', health, 'phone, health');
    const wide = await b.q('document.documentElement.scrollWidth <= innerWidth + 1');
    check('phone: nothing spills off the side while a part is lit', wide);
    await say(b, 'point health health-cardio');
    await sleep(2500);
    await b.shot('parts-phone-cardio');
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
    void samples;
  }
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
