/* The clock in the browser: picked under Look on the Settings screen, it changes how every time on the page is written, at once and on other open pages, and the assistant can press it himself. PART=desk or phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 800) + ')' : ''));
};
const DATA = V + '/' + COPY + '/data';
mkdirSync(DATA, { recursive: true });
writeFileSync(
  DATA + '/knowledge.json',
  JSON.stringify([
    { id: 'mmmm0001', kind: 'medication', text: 'Nasal spray', doses: [{ time: '08:00' }, { time: '22:00' }] },
    { id: 'mmmm0002', kind: 'medication', text: 'Magnesium', time: '21:00' },
    { id: 'rrrr0001', kind: 'reminder', text: 'Call the landlord', time: '17:00' },
    { id: 'rrrr0002', kind: 'reminder', text: 'Stretch', time: '00:30' },
  ]),
);
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const kept = () => (existsSync(DATA + '/settings.json') ? JSON.parse(readFileSync(DATA + '/settings.json', 'utf8')) : {});

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9875 }) : await browser({ port: 9877, width: 390, height: 844 });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voice': 'off' });
  await sleep(800);
  await b.press('.toggles button', 'Today');
  await sleep(900);
  const board = () =>
    b.q(`({ now: $('.card time')?.textContent ?? null, times: $$('.board .card[data-kind] time').map((e) => e.textContent.trim()), labels: $$('.board .doses input').map((e) => e.getAttribute('aria-label')), kept: localStorage.getItem('companion.hours') })`);
  const settingsRow = () =>
    b.q(`(() => { const row = $('.settings:not([data-leaving]) .row[data-setting=hours]'); if (!row) return null; return { name: row.querySelector('strong').textContent, hint: row.querySelector('small').textContent.replace(/\\s+/g, ' ').trim(), buttons: [...row.querySelectorAll('button')].map((e) => ({ id: e.dataset.control, name: e.textContent.trim(), on: e.getAttribute('aria-pressed') })), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, over: row.scrollWidth > row.clientWidth + 1 }; })()`);
  const openSettings = async () => {
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Settings')).scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.press('.menu button', 'Settings');
    for (let i = 0; i < 40 && !(await settingsRow())?.buttons.some((button) => button.on === 'true'); i++) await sleep(150);
    await b.evaluate("document.querySelector('.settings .row[data-setting=hours]').scrollIntoView({ block: 'center' })");
    await sleep(300);
  };
  const until = async (test) => { let now; for (let i = 0; i < 60; i++) { now = await board(); if (test(now)) break; await sleep(150); } return now; };

  console.log('== as it comes');
  let day = await board();
  check('the board writes its times on the 24-hour clock', /^\d\d:\d\d$/.test(day.now) && ['08:00', '22:00', '21:00', '17:00', '00:30'].every((time) => day.times.some((shown) => shown.endsWith(time))), day);
  check('a dose is named by its time for a screen reader', day.labels.includes('Nasal spray, the 08:00 dose') && day.labels.includes('Nasal spray, the 22:00 dose'), day.labels);

  console.log('\n== picking the other');
  await openSettings();
  let row = await settingsRow();
  check('Settings has the clock under Look, two choices, the 24-hour one picked', row?.name === 'Clock' && row.buttons.map((button) => `${button.id}:${button.name}:${button.on}`).join() === 'clock-24:24-hour:true,clock-12:12-hour:false', row);
  check('it says what the choice touches, with an example of each', /16:30 or 4:30 pm/.test(row.hint) && /every screen/.test(row.hint) && /Telegram/.test(row.hint) && /starts a new conversation/.test(row.hint), row.hint);
  check('and fits the screen', row.wide <= 1 && !row.over, row);
  await b.press('.settings [data-control=clock-12]');
  for (let i = 0; i < 40 && kept().hours !== '12'; i++) await sleep(150);
  await sleep(300);
  row = await settingsRow();
  check('pressing 12-hour keeps it on the server and shows it picked', kept().hours === '12' && row.buttons.map((button) => button.on).join() === 'false,true', [kept(), row.buttons]);
  await b.shot(`hours-${PART}-1-settings`);
  await b.key('Escape');
  await sleep(700);
  day = await board();
  check('the board follows at once: the time now, the doses, the reminders, midnight and noon read rightly', /^\d{1,2}:\d\d [ap]m$/.test(day.now) && ['8:00 am', '10:00 pm', '9:00 pm', '5:00 pm', '12:30 am'].every((time) => day.times.some((shown) => shown.endsWith(time))) && !day.times.some((shown) => /\b\d\d:\d\d$/.test(shown) && !/[ap]m$/.test(shown)), day);
  check('the names for a screen reader too, and the browser remembers it for the next opening', day.labels.includes('Nasal spray, the 8:00 am dose') && day.kept === '12', day);
  await b.shot(`hours-${PART}-2-board`);

  console.log('\n== from elsewhere');
  await b.evaluate(`fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours: '24' }) }).then((r) => r.status)`, true);
  day = await until((now) => now.times.some((shown) => shown.endsWith('17:00')));
  check('changed from another device, an open page follows without being reloaded', /^\d\d:\d\d$/.test(day.now) && day.times.some((shown) => shown.endsWith('17:00')) && day.times.some((shown) => shown.endsWith('00:30')) && day.kept === '24', day);
  const refused = await b.evaluate(`fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hours: 'am' }) }).then(async (r) => r.status + ' ' + (await r.json()).error)`, true);
  check('a clock there is none of is refused in words', /^400 The clock must be one of: 24, 12\.$/.test(refused) && kept().hours === '24', refused);

  console.log('\n== by the assistant');
  await b.type('press clock-12 on settings');
  for (let i = 0; i < 60 && kept().hours !== '12'; i++) await sleep(200);
  check('asked to, he opens Settings and presses the clock himself', kept().hours === '12', readFileSync(V + '/seen-' + COPY + '.json', 'utf8').slice(0, 300));
  await sleep(2500);
  await b.key('Escape');
  await sleep(900);
  day = await until((now) => now.times.some((shown) => shown.endsWith('5:00 pm')));
  check('and the board is on the 12-hour clock again', day.times.some((shown) => shown.endsWith('5:00 pm')) && /[ap]m$/.test(day.now), day);
  check('nothing on the page is wider than the screen', (await b.q('document.documentElement.scrollWidth - document.documentElement.clientWidth')) <= 1);
  console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(`${V}/server-${COPY}.pid`, 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
