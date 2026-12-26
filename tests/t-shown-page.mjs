/* In the browser, in everyday talk: an idea the talk turns to goes beside the character without a change of mode, and every change the assistant makes is shown, lit where it stands or as a notice with a Show button. A pretend model and made-up ideas. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const SEEN = V + '/seen-' + COPY + '.json';
const seen = () => JSON.parse(readFileSync(SEEN, 'utf8'));

const blank = { what: '', why: '', questions: [], decisions: [], notes: [], phases: [], tasks: [], links: [] };
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(V + '/' + COPY + '/data/thoughts.json', JSON.stringify([{ ...blank, id: 'bbbb0001', title: 'A weekend bread stall', stage: 'exploring', what: 'A stall selling bread at the market.', savedAt: iso(9), touchedAt: iso(2) }]));
writeFileSync(V + '/' + COPY + '/data/topics.json', JSON.stringify([{ id: 'cccc0001', title: 'Flights in spring', note: 'Nothing to do with any idea.', results: [{ title: 'Fares', url: 'https://example.org/fares' }], savedAt: iso(3) }]));
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-discuss.sh ' + COPY);
await sleep(2500);

const side = (b) => b.q("(() => { const p = $('.side .discussing:not([data-leaving])'); return p ? { title: p.querySelector('h3').textContent, fresh: p.dataset.fresh ?? null, text: p.innerText.replace(/\\s+/g, ' ') } : null; })()");
const saved = (b) => b.q("$$('.side .findings.saved details[data-id]').map((d) => ({ id: d.dataset.id, fresh: d.dataset.fresh ?? null, spot: d.dataset.spot ?? null, text: d.innerText.replace(/\\s+/g, ' ') }))");
const toasts = (b) => b.q("$$('.toasts .toast:not([data-leaving])').map((t) => ({ text: t.querySelector('.toast-body').innerText.replace(/\\s+/g, ' '), buttons: [...t.querySelectorAll('.toast-actions button')].map((x) => x.textContent.trim()) }))");
const mode = (b) => b.q("$$('.toggles button').find((x) => x.textContent.trim().startsWith('Discuss'))?.getAttribute('aria-pressed')");
const screens = (b) => b.q("$$('.history:not([data-leaving])').map((s) => s.getAttribute('aria-label') ?? s.className)");
const answered = async (b, words) => { for (let i = 0; i < 100; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const tell = async (b, words) => { await b.type(words); const v = await answered(b, words); for (let i = 0; i < 40 && seen().said !== words; i++) await sleep(100); await sleep(400); return v; };
/* Ask the page something again and again until the answer is truthy, for what only shows for a few seconds. */
const until = async (b, expression, ms = 6000) => { for (let waited = 0; waited < ms; waited += 120) { const got = await b.q(expression); if (got) return got; await sleep(120); } return null; };
const idea = async (title) => (await api('/api/thoughts')).find((t) => t.title === title);
/* A message sent the way the microphone would send it, for when a screen covers the box to type in. */
const post = async (words, about) => {
  const response = await fetch('http://localhost:5199/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: words, mode: 'assist', page: { voice: true, hears: true, wake: 'off', ...(about && { about }) } }) });
  await response.text();
};
const menu = async (b, name) => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', name); await sleep(800); };

let b;
try {
  b = await browser({ port: 9747 });
  await b.open();
  check('everyday mode, with nothing beside him', (await mode(b)) === 'false' && (await side(b)) === null && (await saved(b)).length === 0, await mode(b));

  console.log('\n== an idea said in everyday talk');
  await b.type('I want to build a jobs newsletter');
  const lit = await until(b, "$('.side .discussing:not([data-leaving])')?.dataset.fresh ?? null");
  check('its page appears beside him and is lit as it arrives', lit === 'true', lit);
  let v = await answered(b, 'I want to build a jobs newsletter');
  await sleep(600);
  const made = await idea('A jobs newsletter');
  let p = await side(b);
  check('the idea is on the board as a seed, and the page beside him is its page', made?.stage === 'seed' && p?.title === 'A jobs newsletter', JSON.stringify(p).slice(0, 200));
  check('the mode was left alone', (await mode(b)) === 'false' && !/discussion mode/.test(seen().stamp), (await mode(b)) + ' ' + seen().stamp);
  check('he was told the talk is about it', /The talk is now about this idea/.test(seen().given), seen().given.slice(-200));
  check('no screen opened over the talk, and no notice was needed', (await screens(b)).length === 0 && (await toasts(b)).length === 0, JSON.stringify(await toasts(b)));
  await b.shot('shown-1-idea');

  console.log('\n== working on it');
  const before = seen().messages;
  await b.type('it is about remote jobs for people here');
  const again = await until(b, "$('.side .discussing:not([data-leaving])')?.dataset.fresh ?? null");
  v = await answered(b, 'it is about remote jobs for people here');
  await sleep(600);
  check('the page is lit again as he writes to it', again === 'true');
  check('the same conversation names the idea, still in everyday talk', /about the idea "A jobs newsletter"/.test(seen().stamp) && !/discussion mode/.test(seen().stamp) && seen().loaded === made.id && seen().messages > before, seen().stamp + ' ' + seen().messages + ' ' + before);
  p = await side(b);
  check('what he wrote is on the page beside him', /It is about remote jobs for people here\./.test(p?.text ?? '') && /Which comes first\?/.test(p.text), p?.text.slice(0, 300));

  console.log('\n== looking something up for it');
  v = await tell(b, 'search what newsletters charge');
  const topic = (await api('/api/topics')).find((t) => t.title === 'Findings on trends');
  check('what he found is saved and tied to the idea', Boolean(topic) && (await idea('A jobs newsletter')).reading?.[0] === topic.id && /tied to the idea "A jobs newsletter"/.test(seen().given), seen().given);
  let rows = await saved(b);
  check('everyday talk lists only the reading of the idea beside him', rows.length === 1 && rows[0].id === topic.id, JSON.stringify(rows));
  check('and no notice was needed for it', (await toasts(b)).length === 0, JSON.stringify(await toasts(b)));
  await b.shot('shown-2-reading');

  console.log('\n== a task, which has a card');
  await b.type('task Water the basil');
  const row = await until(b, "(() => { const r = $$('[data-card=\"task\"] [data-id]').find((x) => /Water the basil/.test(x.textContent)); return r ? { fresh: r.dataset.fresh ?? null } : null; })()");
  check('its card comes up with the new task lit', row?.fresh === 'true', JSON.stringify(row));
  await answered(b, 'task Water the basil');
  check('and there is no notice for what is in plain sight', (await toasts(b)).length === 0, JSON.stringify(await toasts(b)));
  await sleep(5200);
  check('the card goes away again and the idea is back beside him', (await b.q("$$('[data-card]').length")) === 0 && (await side(b))?.title === 'A jobs newsletter');

  console.log('\n== something with no place on the screen in front');
  await b.type('remember likes tea in the morning');
  let notice = await until(b, "(() => { const t = $$('.toasts .toast:not([data-leaving])').find((x) => /Remembered/.test(x.textContent)); return t ? { text: t.querySelector('.toast-body').innerText.replace(/\\s+/g, ' '), buttons: [...t.querySelectorAll('.toast-actions button')].map((x) => x.textContent.trim()) } : null; })()");
  check('a memory raises a notice, with Show and Undo', /Remembered: .*likes tea in the morning/.test(notice?.text ?? '') && notice.buttons[0] === 'Show' && notice.buttons.includes('Undo'), JSON.stringify(notice));
  await answered(b, 'remember likes tea in the morning');
  await b.press('.toasts .toast .toast-actions button', 'Show');
  const memory = await until(b, "(() => { const r = $$('.history:not([data-leaving]) [data-id]').find((x) => /likes tea in the morning/.test(x.textContent)); return r && r.dataset.spot ? { spot: r.dataset.spot } : null; })()");
  check('Show opens the Memory screen with that memory lit', memory?.spot === 'true', JSON.stringify(memory) + ' ' + JSON.stringify(await screens(b)));
  check('and the notice is gone', (await toasts(b)).length === 0);
  await b.shot('shown-3-memory');

  console.log('\n== with that screen in front');
  let sending = post('remember takes coffee after lunch', made.id);
  const there = await until(b, "(() => { const r = $$('.history:not([data-leaving]) [data-id]').find((x) => /takes coffee after lunch/.test(x.textContent)); return r && r.dataset.fresh ? { fresh: r.dataset.fresh } : null; })()");
  check('a memory made while the Memory screen is open is lit there', there?.fresh === 'true', JSON.stringify(there));
  await sending;
  await sleep(1200);
  check('with no notice', (await toasts(b)).length === 0, JSON.stringify(await toasts(b)));
  sending = post('it is about a weekly list', made.id);
  notice = await until(b, "(() => { const t = $$('.toasts .toast:not([data-leaving])').find((x) => /A jobs newsletter/.test(x.textContent)); return t ? { text: t.querySelector('.toast-body').innerText.replace(/\\s+/g, ' '), buttons: [...t.querySelectorAll('.toast-actions button')].map((x) => x.textContent.trim()) } : null; })()");
  check('a change to the idea, now behind that screen, raises a notice', /A jobs newsletter/.test(notice?.text ?? '') && notice.buttons[0] === 'Show', JSON.stringify(notice));
  await sending;
  await b.press('.toasts .toast .toast-actions button', 'Show');
  const onBoard = await until(b, `(() => { const r = $('.consider [data-id="${made.id}"]'); return r && r.dataset.spot ? { spot: r.dataset.spot } : null; })()`);
  check('and Show there opens the To consider board with the idea lit', onBoard?.spot === 'true', JSON.stringify(onBoard) + ' ' + JSON.stringify(await screens(b)));
  await b.shot('shown-4-board');
  await b.press('.consider header button[aria-label^="Close"]');
  await sleep(700);

  console.log('\n== the talk moves to another idea');
  await b.type('on bbbb0001 decide try one Saturday first');
  const moved = await until(b, "(() => { const p = $('.side .discussing:not([data-leaving])'); return p && p.querySelector('h3').textContent === 'A weekend bread stall' ? { fresh: p.dataset.fresh ?? null } : null; })()");
  check('work on a different idea puts that one beside him', moved !== null, JSON.stringify(await side(b)).slice(0, 200));
  await answered(b, 'on bbbb0001 decide try one Saturday first');
  await sleep(600);
  check('he was told the talk has moved', /The talk has moved to this idea/.test(seen().given), seen().given.slice(-260));
  check('the reading of the first idea is no longer listed with it', (await saved(b)).length === 0, JSON.stringify(await saved(b)));
  await tell(b, 'it is about selling loaves');
  check('and from then on he keeps that one, in the same conversation', seen().loaded === 'bbbb0001' && /about the idea "A weekend bread stall"/.test(seen().stamp) && /It is about selling loaves\./.test((await idea('A weekend bread stall')).what), seen().stamp + ' ' + seen().loaded);

  console.log('\n== switching to discussion mode by hand');
  await b.press('.toggles button', 'Discuss');
  await sleep(800);
  rows = await saved(b);
  check('discussion mode keeps the idea beside him and lists every saved topic', (await mode(b)) === 'true' && (await side(b))?.title === 'A weekend bread stall' && rows.length === 2, JSON.stringify(rows.map((r) => r.id)));
  await b.press('.toggles button', 'Discuss');
  await sleep(800);
  check('and leaving it puts the idea away, as before', (await mode(b)) === 'false' && (await side(b)) === null && (await saved(b)).length === 0);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
