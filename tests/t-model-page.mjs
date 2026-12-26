/* The switch between the two models on the Usage screen, in the browser with a pretend model. */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const api = (path, init) => fetch('http://localhost:5199' + path, init).then(async (r) => ({ status: r.status, body: await r.json() }));
const SEEN = V + '/seen-' + COPY + '.json';
const seen = () => JSON.parse(readFileSync(SEEN, 'utf8'));
const kept = () => (existsSync(V + '/' + COPY + '/data/model.json') ? JSON.parse(readFileSync(V + '/' + COPY + '/data/model.json', 'utf8')) : null);
const stop = () => process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
const OPUS = 'claude-opus-5-5';
const HAIKU = 'claude-haiku-5-5';

writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-consider.sh ' + COPY);
await sleep(2500);

const openUsage = async (b) => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', 'Usage'); await sleep(900); };
const closeUsage = async (b) => { await b.press('.usage header button'); await sleep(600); };
const panel = (b) =>
  b.q(`(() => { const d = $('.usage:not([data-leaving])'); if (!d) return null; const m = d.querySelector('.model'); return { has: Boolean(m), buttons: [...d.querySelectorAll('.model .choice button')].map((e) => ({ which: e.dataset.model, pressed: e.getAttribute('aria-pressed'), name: e.querySelector('strong').textContent, small: e.querySelector('small').textContent, label: e.getAttribute('aria-label'), left: Math.round(e.getBoundingClientRect().left), right: Math.round(e.getBoundingClientRect().right), top: Math.round(e.getBoundingClientRect().top) })), hint: m?.querySelector('.hint')?.textContent ?? null, body: d.querySelector('.history-body').innerText.replace(/\\s+/g, ' ').slice(0, 400), totalsTop: d.querySelector('.totals') ? Math.round(d.querySelector('.totals').getBoundingClientRect().top) : null, wide: innerWidth, panelRight: Math.round(d.querySelector('.history-panel').getBoundingClientRect().right), overflow: d.querySelector('.history-body').scrollWidth - d.querySelector('.history-body').clientWidth }; })()`);
const answered = async (b, words) => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };

let b;
try {
  b = await browser({ port: 9742, motion: false });
  await b.open();

  console.log('== before anything is picked');
  let m = await api('/api/model');
  check('the server names the two models, their prices and the one in use', m.status === 200 && m.body.use === 'main' && m.body.main.id === OPUS && m.body.main.input === 4 && m.body.main.output === 20 && m.body.cheaper.id === HAIKU && m.body.cheaper.input === 0.1 && m.body.cheaper.output === 0.5, JSON.stringify(m.body));
  await openUsage(b);
  let p = await panel(b);
  check('the Usage screen has the switch, with nothing recorded yet too', p?.has && p.buttons.length === 2 && /Nothing recorded yet/.test(p.body), p?.body);
  check('Opus 5.5 is the main one and is in use', p.buttons[0].which === 'main' && p.buttons[0].name === 'Opus 5.5' && p.buttons[0].pressed === 'true' && /^Main · \$4 in, \$20 out per million tokens$/.test(p.buttons[0].small), JSON.stringify(p.buttons[0]));
  check('Haiku 5.5 is the cheaper one, with its price', p.buttons[1].which === 'cheaper' && p.buttons[1].name === 'Haiku 5.5' && p.buttons[1].pressed === 'false' && /^Cheaper · \$0\.10 in, \$0\.50 out per million tokens$/.test(p.buttons[1].small), JSON.stringify(p.buttons[1]));
  check('each button says what it does, for a press by voice', p.buttons[0].label === 'Use Opus 5.5, the main model' && p.buttons[1].label === 'Use Haiku 5.5, the cheaper model');
  check('a line says what picking one means', /from your next message on/.test(p.hint ?? '') && /starts a new conversation/.test(p.hint ?? ''), p.hint);
  check('the two sit side by side inside the panel', p.buttons[0].top === p.buttons[1].top && p.buttons[1].right <= p.panelRight && p.overflow <= 0, JSON.stringify(p.buttons.map((x) => [x.left, x.right, x.top])));
  await b.shot('model-desk-main');
  await closeUsage(b);
  await b.type('hello');
  await answered(b, 'hello');
  check('a message goes to Opus 5.5', seen().model === OPUS && seen().said === 'hello', JSON.stringify([seen().model, seen().said]));
  await b.type('and more');
  await answered(b, 'and more');
  const long = seen().messages;

  console.log('== picking the cheaper one');
  await openUsage(b);
  await b.press('.usage .model button[data-model=cheaper]');
  await sleep(700);
  p = await panel(b);
  check('pressing Haiku marks it as the one in use', p.buttons[1].pressed === 'true' && p.buttons[0].pressed === 'false', JSON.stringify(p.buttons.map((x) => x.pressed)));
  m = await api('/api/model');
  check('the server has it, and keeps it in its data folder', m.body.use === 'cheaper' && kept()?.use === 'cheaper', JSON.stringify([m.body.use, kept()]));
  check('the totals are shown under the switch once something is recorded', p.totalsTop !== null && p.totalsTop > p.buttons[0].top, JSON.stringify([p.totalsTop, p.buttons[0].top]));
  await b.shot('model-desk-cheaper');
  await closeUsage(b);
  await b.type('hello again');
  await answered(b, 'hello again');
  check('the next message goes to Haiku 5.5, in a new conversation', seen().model === HAIKU && long === 3 && seen().messages === 1, JSON.stringify([seen().model, long, seen().messages]));
  await b.type('go on');
  await answered(b, 'go on');
  check('which then carries on, on Haiku', seen().model === HAIKU && seen().messages === 3, JSON.stringify([seen().model, seen().messages]));

  console.log('== it is kept');
  await openUsage(b);
  p = await panel(b);
  check('opening the screen again shows Haiku in use', p.buttons[1].pressed === 'true');
  await b.evaluate("document.querySelector('.usage .model button[data-model=cheaper]').focus()");
  await b.key('Enter');
  await sleep(500);
  check('pressing the one in use changes nothing', (await api('/api/model')).body.use === 'cheaper');
  let bad = await api('/api/model', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ use: 'claude-opus-5-5' }) });
  check('anything but "main" or "cheaper" is refused', bad.status === 400 && (await api('/api/model')).body.use === 'cheaper', JSON.stringify(bad));
  stop();
  await sleep(1200);
  execSync('bash ' + V + '/start-consider.sh ' + COPY);
  await sleep(2500);
  m = await api('/api/model');
  check('after the server restarts, Haiku is still the one in use', m.body.use === 'cheaper', JSON.stringify(m.body));
  await closeUsage(b);
  await b.type('after the restart');
  await answered(b, 'after the restart');
  check('and a message after the restart goes to it', seen().model === HAIKU, seen().model);

  console.log('== back to the main one, with the keyboard');
  await openUsage(b);
  await b.evaluate("document.querySelector('.usage .model button[data-model=main]').focus()");
  await b.key('Enter');
  await sleep(700);
  p = await panel(b);
  check('Enter on Opus picks it', p.buttons[0].pressed === 'true' && (await api('/api/model')).body.use === 'main' && kept()?.use === 'main');
  await closeUsage(b);
  await b.type('main again');
  await answered(b, 'main again');
  check('the next message goes to Opus 5.5, in a new conversation', seen().model === OPUS && seen().messages === 1, JSON.stringify([seen().model, seen().messages]));

  console.log('== on a phone');
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(500);
  await openUsage(b);
  p = await panel(b);
  check('both buttons fit the width of a phone', p?.buttons.length === 2 && p.buttons.every((x) => x.left >= 0 && x.right <= p.wide) && p.overflow <= 0, JSON.stringify([p?.buttons.map((x) => [x.left, x.right]), p?.wide, p?.overflow]));
  await b.shot('model-phone');
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  try { stop(); } catch {}
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
