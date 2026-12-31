/* The Menu in groups, in the browser. PART=desk or PART=phone. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 700) + ')' : ''));
};
execSync('bash ' + V + '/start-habits.sh ' + COPY);
await sleep(2500);

const WANT = { 'Work and ideas': ['Jobs', 'Documents', 'To consider'], 'Life and practice': ['Health', 'Habits', 'Guitar', 'Language', 'Gallery', 'Balances'], Corvo: ['Memory', 'History', 'Activity', 'Recycle bin', 'Visitors', "Corvo's ideas"], 'The app': ['Usage', 'Settings', "What's new"] };
const menu = (b) =>
  b.q(`(() => { const m = $('.menu'); if (!m) return null; const box = (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
    return { box: box(m), win: { w: innerWidth, h: innerHeight }, scrolls: m.scrollHeight - m.clientHeight, groups: $$('.menu [role=group]').map((g) => ({ label: g.getAttribute('aria-label'), head: g.querySelector('.menu-head').textContent.trim(), hidden: g.querySelector('.menu-head').getAttribute('aria-hidden'), items: [...g.querySelectorAll('[role=menuitem]')].map((i) => i.firstChild.textContent.trim()), box: box(g) })), split: $$('.menu [role=menuitem]').filter((i) => i.getBoundingClientRect().height > 50).length }; })()`);

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9781 }) : await browser({ port: 9782, width: 500, height: 760 });
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  await b.press('[data-control=menu]');
  await sleep(400);
  const m = await menu(b);
  await b.shot('menu-' + PART);
  check('the menu has four groups, each with its heading', m.groups.length === 4 && m.groups.every((g) => g.head === g.label && g.hidden === 'true'), JSON.stringify(m.groups.map((g) => [g.label, g.head])));
  check('each screen is under the heading it belongs to, and none is missing', JSON.stringify(Object.fromEntries(m.groups.map((g) => [g.label, g.items]))) === JSON.stringify(WANT), JSON.stringify(m.groups.map((g) => [g.label, g.items])));
  check('the whole menu is on the screen', m.box.x >= 0 && m.box.r <= m.win.w && m.box.b <= m.win.h && (PART === 'phone' || m.scrolls <= 0), JSON.stringify([m.box, m.win, m.scrolls]));
  check('no group is cut in two, and no name wraps', m.groups.every((g) => g.box.h < 300) && m.split === 0, JSON.stringify(m.groups.map((g) => g.box)));
  if (PART === 'desk') {
    const cols = [...new Set(m.groups.map((g) => g.box.x))];
    check('on a wide screen the groups stand two abreast, in reading order', cols.length === 2 && m.groups[0].box.x === m.groups[2].box.x && m.groups[1].box.x === m.groups[3].box.x && m.groups[1].box.x > m.groups[0].box.r - 2 && m.groups[0].box.y === m.groups[1].box.y && m.groups[2].box.y === m.groups[3].box.y && m.groups[2].box.y >= m.groups[0].box.b, JSON.stringify(m.groups.map((g) => g.box)));
  } else {
    check('on a narrow screen they are one column', new Set(m.groups.map((g) => g.box.x)).size === 1 && m.groups.every((g, i) => i === 0 || g.box.y >= m.groups[i - 1].box.b), JSON.stringify(m.groups.map((g) => g.box)));
  }
  await b.press('.menu button', 'Habits');
  await sleep(600);
  check('an entry still opens its screen and closes the menu', (await b.q("[!!$('.habits'), !$('.menu') || $('.menu').dataset.leaving === 'true']")).every(Boolean));
  if (PART === 'desk') {
    /* What's new, opened for the first time in this browser: the latest release is marked as new, and only that one is lit. */
    await b.key('Escape');
    await sleep(600);
    await b.press('[data-control=menu]');
    await sleep(400);
    await b.press('.menu button', "What's new");
    await sleep(900);
    const news = await b.q("({ all: $$('.news section').length, lit: $$('.news section[data-fresh]').length, first: $('.news section')?.hasAttribute('data-fresh'), chips: $$('.news h3 span').length, room: parseFloat(getComputedStyle($('.news section')).paddingLeft) })");
    check("in What's new only the release that is new is lit, with room around its words", news.all > 20 && news.lit === 1 && news.first === true && news.chips === 1 && news.room >= 10, JSON.stringify(news));
    await b.shot('menu-desk-news');
    await b.key('Escape');
    await sleep(500);
  }
  if (PART === 'phone') {
    /* A short screen: the menu scrolls rather than running off the bottom. */
    await b.key('Escape');
    await b.send('Emulation.setDeviceMetricsOverride', { width: 500, height: 420, deviceScaleFactor: 1, mobile: false });
    await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
    await b.press('[data-control=menu]');
    await sleep(400);
    const s = await menu(b);
    await b.shot('menu-short');
    check('on a short screen the menu stays on the screen and scrolls', s.box.b <= s.win.h && s.scrolls > 0, JSON.stringify([s.box, s.win, s.scrolls]));
  }
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
