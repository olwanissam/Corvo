/* In the browser: the assistant speaks first when the user comes back after hours away, unless that is switched off; and a spoken sentence that is still setting something up is waited for. A pretend model. */
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const DATA = V + '/' + COPY + '/data';
mkdirSync(DATA, { recursive: true });
/* The last thing said was five hours ago. */
writeFileSync(DATA + '/transcript.jsonl', JSON.stringify({ at: new Date(Date.now() - 5 * 3_600_000).toISOString(), channel: 'chat', heard: 'I will do my legs session today', said: 'Good. It is on your list.', did: [] }) + '\n');
execSync('bash ' + V + '/start-first.sh ' + COPY);
await sleep(2500);
const hour = new Date().getHours();
const waking = hour >= 7 && hour < 23;
const state = () => (existsSync(DATA + '/opener.json') ? JSON.parse(readFileSync(DATA + '/opener.json', 'utf8')) : null);
const record = () => readFileSync(DATA + '/transcript.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const settings = (more = {}) => ({ 'companion.voice': 'off', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 1000, interrupt: false, delay: 0, wake: false, ...more }) });

let b;
try {
  b = await browser({ port: 9748 });

  console.log('== switched off');
  await b.open(settings({ first: false }));
  await sleep(4500);
  check('with speaking first switched off, coming back asks nothing of the server', state() === null && record().length === 1, JSON.stringify(state()));

  console.log('\n== coming back after hours');
  await b.open(settings());
  let spoken = null;
  for (let i = 0; i < 60 && !spoken; i++) { await sleep(200); const v = await b.q("document.body.innerText.includes('How did the legs session go?')"); if (v) spoken = true; }
  if (waking) {
    check('he says his line without being spoken to', spoken === true);
    check('the server counted it and put it in the record', state()?.spoke === 1 && record().length === 2 && /spoke first, when the user came back to the screen/.test(record()[1].heard) && record()[1].said === 'How did the legs session go?', JSON.stringify(state()) + ' ' + JSON.stringify(record().at(-1)));
    await b.shot('first-1-spoke');
  } else {
    check('at night he says nothing', spoken === null && state() === null);
    console.log('note  run outside waking hours (' + hour + ':00 here), so the speaking itself was not exercised');
  }
  await sleep(1500);
  await b.open(settings());
  await sleep(4500);
  check('opening the page again straight after does not get a second line', record().length === (waking ? 2 : 1) && (state()?.spoke ?? 0) === (waking ? 1 : 0), JSON.stringify(state()));

  console.log('\n== the setting');
  await b.press('.more > button');
  await sleep(350);
  await b.press('.menu button', 'Settings');
  await sleep(800);
  const toggle = await b.q("(() => { const l = $$('.history:not([data-leaving]) label').find((x) => /Say something when I come back/.test(x.textContent)); return l ? { checked: l.querySelector('input').checked } : null; })()");
  check('the Voice settings have a switch for it, on by default', toggle?.checked === true, JSON.stringify(toggle));
  await b.evaluate("(() => { const l = [...document.querySelectorAll('.history:not([data-leaving]) label')].find((x) => /Say something when I come back/.test(x.textContent)); l.querySelector('input').click(); })()");
  await sleep(300);
  check('switching it off is kept in this browser', JSON.parse(await b.evaluate("localStorage.getItem('companion.voiceSettings')")).first === false);
  check('and the pause setting says what he waits for', /still setting something up/.test(await b.q("$('.history:not([data-leaving])').innerText")));
  await b.key('Escape');
  await sleep(700);

  console.log('\n== waiting for a sentence to end');
  const timeTo = async (words) => {
    for (let i = 0; i < 200 && !(await b.view()).live; i++) await sleep(100);
    if (!(await b.t(`__t.say(${JSON.stringify(words)})`))) throw new Error('not listening for: ' + words);
    const began = Date.now();
    for (let i = 0; i < 200; i++) { await sleep(40); if ((await b.view()).heard === words) return Date.now() - began; }
    return -1;
  };
  await b.press('.composer .mic');
  const plain = await timeTo('add milk to my list');
  for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.said && !v.caption) break; }
  const hanging = await timeTo('and suppose that I can start right away');
  check('a finished sentence is sent after the pause', plain >= 900 && plain < 1700, plain + ' ms');
  check('one that is still setting something up is waited for longer', hanging >= plain + 350 && hanging < 2600, hanging + ' ms against ' + plain + ' ms');

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
