/* Toasts: how long each stays, and the Skip all button, in the browser with a pretend model. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const api = (path) => fetch('http://localhost:5199' + path).then((r) => r.json());
execSync('bash ' + V + '/start-toast.sh ' + COPY);
await sleep(2500);

const toasts = (b) => b.q(`$$('.toast:not([data-leaving])').map((t) => ({ lines: [...t.querySelectorAll('.toast-body span')].map((s) => s.textContent), top: Math.round(t.getBoundingClientRect().top), left: Math.round(t.getBoundingClientRect().left), right: Math.round(t.getBoundingClientRect().right) }))`);
const skip = (b) => b.q(`(() => { const s = $('.toast-skip'); if (!s) return null; const r = s.getBoundingClientRect(); return { text: s.textContent.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), wide: innerWidth }; })()`);
const answered = async (b, words) => { for (let i = 0; i < 100; i++) { await sleep(100); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const about = (words) => words.replace(/^remember \w+ /, '');
/** Say it, and wait for a toast with that many lines to be up. Returns when it was first seen. */
const raise = async (b, words, lines) => {
  await b.type(words);
  for (let i = 0; i < 150; i++) {
    await sleep(50);
    if ((await toasts(b)).some((t) => t.lines.length === lines && t.lines[0].includes(about(words)))) return Date.now();
  }
  return null;
};
/** How long after `since` the toast about `words` went. */
const gone = async (b, words, since, most = 14000) => {
  while (Date.now() - since < most) {
    await sleep(100);
    if (!(await toasts(b)).some((t) => t.lines[0].includes(words))) return Date.now() - since;
  }
  return null;
};

let b;
try {
  b = await browser({ port: 9743, motion: false });
  await b.open();

  console.log('== one toast');
  let up = await raise(b, 'remember one likes tea', 1);
  let t = await toasts(b);
  check('a change made out of sight raises a toast', up !== null && t.length === 1 && /likes tea/.test(t[0].lines[0]), JSON.stringify(t));
  check('with one toast there is no Skip all', (await skip(b)) === null);
  let life = await gone(b, 'likes tea', up);
  check('a one-line toast stays about six seconds', life !== null && life >= 5000 && life <= 7500, life);

  console.log('== more to read stays longer');
  up = await raise(b, 'remember two plays chess', 2);
  life = await gone(b, 'plays chess', up);
  check('a two-line toast stays about seven and a half seconds', life !== null && life >= 6500 && life <= 9000, life);
  up = await raise(b, 'remember four keeps bees', 4);
  t = await toasts(b);
  check('a toast with more than three changes spells out three and counts the rest', t[0]?.lines.length === 4 && /and 1 more/.test(t[0].lines[3]), JSON.stringify(t[0]?.lines));
  life = await gone(b, 'keeps bees', up);
  check('and stays ten seconds, the longest any does', life !== null && life >= 9000 && life <= 11500, life);

  console.log('== several at once');
  await raise(b, 'remember one grows basil', 1);
  await answered(b, 'remember one grows basil');
  await raise(b, 'remember one owns a canoe', 1);
  await answered(b, 'remember one owns a canoe');
  await raise(b, 'remember one reads maps', 1);
  t = await toasts(b);
  let s = await skip(b);
  check('several toasts are up together', t.length >= 2, JSON.stringify(t.map((x) => x.lines[0])));
  check('and a Skip all button sits above them, inside the page', s?.text === 'Skip all' && s.bottom <= t[0].top && s.right <= s.wide && s.left >= t[0].left, JSON.stringify([s, t.map((x) => x.top)]));
  await b.shot('toast-desk-skip');
  const before = (await api('/api/memories')).length;
  await b.press('.toast-skip');
  await sleep(700);
  check('Skip all clears every toast at once, and itself', (await toasts(b)).length === 0 && (await skip(b)) === null && (await b.q("$$('.toast').length")) === 0, JSON.stringify(await toasts(b)));
  check('it takes nothing back: what was saved is still saved', (await api('/api/memories')).length === before && before >= 10, before);
  up = await raise(b, 'remember one likes rain', 1);
  check('a toast raised afterwards shows as usual, alone and without the button', up !== null && (await toasts(b)).length === 1 && (await skip(b)) === null);
  life = await gone(b, 'likes rain', up);
  check('and goes after its own six seconds', life !== null && life >= 5000 && life <= 7500, life);

  console.log('== the pointer on a toast holds it');
  await raise(b, 'remember one bakes rye', 1);
  await answered(b, 'remember one bakes rye');
  up = await raise(b, 'remember one mends clocks', 1);
  t = await toasts(b);
  /* The upper one: it stays under the pointer when the lower one goes. */
  const held = t.find((x) => /bakes rye/.test(x.lines[0]));
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: held.left + 60, y: held.top + 20 });
  check('with two up the button is there', (await skip(b))?.text === 'Skip all');
  await sleep(8500);
  t = await toasts(b);
  check('the toast under the pointer outlasts its time, and the other has gone', t.length === 1 && /bakes rye/.test(t[0].lines[0]), JSON.stringify(t.map((x) => x.lines[0])));
  check('with one left the button has gone too', (await skip(b)) === null);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 600 });
  const left = Date.now();
  life = await gone(b, 'bakes rye', left);
  check('once the pointer leaves it has its six seconds again', life !== null && life >= 5000 && life <= 7500, life);

  console.log('== by keyboard, and on a phone');
  await raise(b, 'remember one skis', 1);
  await answered(b, 'remember one skis');
  await raise(b, 'remember one sails', 1);
  await b.evaluate("document.querySelector('.toast-skip').focus()");
  await b.key('Enter');
  await sleep(700);
  check('Enter on Skip all clears them', (await toasts(b)).length === 0);
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(500);
  await raise(b, 'remember one hums', 1);
  await answered(b, 'remember one hums');
  await raise(b, 'remember one whistles', 1);
  t = await toasts(b);
  s = await skip(b);
  check('on a phone the toasts and the button fit the width', t.length === 2 && s !== null && s.right <= s.wide && s.left >= 0 && t.every((x) => x.left >= 0 && x.right <= s.wide) && s.bottom <= t[0].top, JSON.stringify([s, t.map((x) => [x.left, x.right, x.top])]));
  await b.shot('toast-phone-skip');
  await b.press('.toast-skip');
  await sleep(700);
  check('and a press on Skip all clears them there too', (await toasts(b)).length === 0);
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
