/* The features in the browser: each has a switch on the Settings screen, one switched off leaves the Menu and takes what belongs to it out of view, and switching it on brings all of it back. PART=desk or phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 800) + ')' : ''));
};
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

const asked = async (b, expression) => JSON.parse(await b.evaluate(`${expression}.then((value) => JSON.stringify(value))`));
const server = (b) => asked(b, `fetch('/api/settings').then((r) => r.json())`);
const items = async (b) => (await asked(b, `fetch('/api/items').then((r) => r.json())`)).map((item) => item.text);
const post = (b, body) => asked(b, `fetch('/api/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`);
const view = (b) =>
  b.q(`(() => {
    const s = $('.settings:not([data-leaving])');
    const part = s?.querySelector('[data-id=settings-features]');
    if (!part) return null;
    const body = s.querySelector('.history-body');
    return {
      over: body.scrollWidth > body.clientWidth + 1,
      title: part.querySelector('h3').textContent,
      hint: part.querySelector('.hint').textContent.replace(/\\s+/g, ' ').trim(),
      titles: [...s.querySelectorAll('section h3')].map((h) => h.textContent),
      rows: [...part.querySelectorAll('.row')].map((r) => ({ id: r.dataset.setting, name: r.querySelector('strong').textContent, on: r.querySelector('button[role=switch]').getAttribute('aria-checked') === 'true', tied: r.querySelector('.tied')?.textContent.trim() ?? '', wide: r.getBoundingClientRect().right <= innerWidth + 1 })),
    };
  })()`);
const until = async (b, ready, tries = 60) => {
  let v = null;
  for (let i = 0; i < tries; i++) {
    v = await view(b);
    if (v && ready(v)) return v;
    await sleep(150);
  }
  return v;
};
const row = (v, id) => v.rows.find((r) => r.id === 'feature-' + id);
const menu = async (b) => {
  await b.press('[data-control=menu]');
  await sleep(500);
  const names = await b.q("$$('.menu [role=menuitem]').map((e) => e.querySelector('strong')?.textContent ?? e.textContent.trim())");
  const heads = await b.q("$$('.menu [role=group]').map((g) => g.getAttribute('aria-label'))");
  return { names, heads };
};
const openSettings = async (b) => {
  await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Settings')).scrollIntoView({ block: 'center' })");
  await sleep(300);
  await b.press('.menu button', 'Settings');
  const v = await until(b, (now) => now.rows.length === 13);
  await b.evaluate("document.querySelector('.settings [data-id=settings-features]').scrollIntoView({ block: 'start' })");
  await sleep(300);
  return v;
};
const flip = async (b, id, to) => {
  await b.evaluate(`document.querySelector('.settings .row[data-setting=feature-${id}]').scrollIntoView({ block: 'center' })`);
  await sleep(200);
  await b.press(`.settings .row[data-setting=feature-${id}] button[role=switch]`);
  return until(b, (now) => row(now, id).on === to);
};
const has = (list, word) => list.some((name) => name.startsWith(word));

let b;
try {
  b = PART === 'phone' ? await browser({ port: 9872, width: 390, height: 844 }) : await browser({ port: 9871 });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voice': 'off' });
  await sleep(1200);
  await post(b, { kind: 'reminder', text: 'Practise guitar for 20 minutes', time: '18:00' });
  await post(b, { kind: 'task', text: 'Buy milk' });

  /* The day's cards, to see which of them are there. */
  const board = () => b.q("({ cards: $$('.card[data-kind]').map((e) => e.dataset.kind), switches: $$('.switches button').map((e) => e.textContent.trim()), words: $$('.card[data-kind]').map((e) => e.innerText).join(' ') })");
  await b.press('.toggles button', 'Today');
  await sleep(900);
  let day = await board();
  check('with everything on, Calendar is among the cards to show, and the reminder is on its card', day.switches.includes('Calendar') && day.words.includes('Practise guitar for 20 minutes'), day);

  let m = await menu(b);
  check('with everything on, the Menu has every screen', ['Jobs', 'Documents', 'To consider', 'Health', 'Habits', 'Guitar', 'Gallery', 'Balances', 'Memory', 'Settings'].every((name) => has(m.names, name)), m.names);
  let v = await openSettings(b);
  check('Settings has a Features part, before Background work', v.title === 'Features' && v.titles.indexOf('Features') === v.titles.indexOf('Background work') - 1, v.titles);
  check('which says what switching one off does, and that nothing is deleted', /put away whole/.test(v.hint) && /Nothing is deleted/.test(v.hint), v.hint);
  check('a switch for each of the thirteen, all on', v.rows.length === 13 && v.rows.every((r) => r.on) && v.rows.map((r) => r.name).join(', ') === 'Calendar, Weather, Web search, Finances, Jobs, Documents, To consider, Health, Habits, Guitar, Language coach, Gallery, Morning briefing', v.rows.map((r) => r.name));
  check('Guitar says what belongs to it', /would be put away with it: the reminder “Practise guitar for 20 minutes”/.test(row(v, 'guitar').tied) && row(v, 'finances').tied === '', row(v, 'guitar').tied);
  check('and the part fits the screen', !v.over && v.rows.every((r) => r.wide));
  await b.shot('features-' + PART + '-on');

  v = await flip(b, 'guitar', false);
  let kept = await server(b);
  check('Guitar switched off: the server keeps it', kept.features.guitar === false && kept.features.health === true, kept.features);
  check('the row says what was put away with it', /^Put away with it: the reminder “Practise guitar for 20 minutes”/.test(row(v, 'guitar').tied), row(v, 'guitar').tied);
  let now = await items(b);
  check('the reminder about the guitar is out of view, the task is not', !now.includes('Practise guitar for 20 minutes') && now.includes('Buy milk'), now);
  await b.shot('features-' + PART + '-off');
  v = await flip(b, 'jobs', false);
  v = await flip(b, 'documents', false);
  v = await flip(b, 'consider', false);
  await b.key('Escape');
  await sleep(600);
  m = await menu(b);
  check('the Menu no longer has Guitar, nor the three screens of work', !has(m.names, 'Guitar') && !has(m.names, 'Jobs') && !has(m.names, 'Documents') && !has(m.names, 'To consider') && has(m.names, 'Health') && has(m.names, 'Settings'), m.names);
  check('and a heading with nothing left under it is gone', !m.heads.includes('Work and ideas') && m.heads.includes('Life and practice'), m.heads);
  await b.shot('features-' + PART + '-menu');
  await b.key('Escape');
  await sleep(400);
  day = await board();
  check('and the reminder about the guitar is off its card, while the task stays', !day.words.includes('Practise guitar') && day.words.includes('Buy milk'), day.words);
  m = await menu(b);

  v = await openSettings(b);
  check('opened again, the switches stand as they were left', !row(v, 'guitar').on && !row(v, 'jobs').on && row(v, 'health').on);
  v = await flip(b, 'guitar', true);
  v = await flip(b, 'jobs', true);
  v = await flip(b, 'documents', true);
  v = await flip(b, 'consider', true);
  now = await items(b);
  check('Guitar on again: the reminder is back', now.includes('Practise guitar for 20 minutes') && now.includes('Buy milk'), now);
  v = await flip(b, 'calendar', false);
  await b.key('Escape');
  await sleep(600);
  m = await menu(b);
  check('and the Menu has its screens back', has(m.names, 'Guitar') && has(m.names, 'Jobs') && m.heads.includes('Work and ideas'), m.names);
  await b.key('Escape');
  await sleep(400);
  day = await board();
  check('with Calendar off, its card is not on the board, nor among the cards to show', !day.cards.includes('calendar') && !day.switches.includes('Calendar') && day.switches.includes('Reminders') && day.cards.includes('reminder'), day);
  /* He can work the switches himself: asked to, he opens Settings and presses one, as he presses any control. */
  const waitFor = async (id, to) => { let now; for (let i = 0; i < 60; i++) { now = (await server(b)).features; if (now[id] === to) break; await sleep(200); } return now; };
  await b.type('press feature-guitar=off on settings');
  let after = await waitFor('guitar', false);
  check('asked to, he switches a feature off himself on the Settings screen', after.guitar === false && after.health === true, readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
  await sleep(3000);
  await b.key('Escape');
  await sleep(1200);
  await b.type('press feature-guitar=on on settings');
  after = await waitFor('guitar', true);
  check('and on again', after.guitar === true, readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
  console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
} catch (error) {
  failed++;
  console.log('FAIL  the run itself  (' + (error?.stack ?? error) + ')');
} finally {
  await b?.close();
  try { process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim())); } catch { /* gone */ }
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
