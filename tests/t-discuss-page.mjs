/* In the browser: a discussion that turns out to be about an idea loads that idea beside the character, and what is looked up for it is listed with it. A pretend model and made-up ideas. */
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
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-discuss.sh ' + COPY);
await sleep(2500);

const side = (b) => b.q("(() => { const p = $('.side .discussing:not([data-leaving])'); return p ? { title: p.querySelector('h3').textContent, text: p.innerText.replace(/\\s+/g, ' ') } : null; })()");
const saved = (b) => b.q("$$('.side .findings.saved details[data-id]').map((d) => ({ id: d.dataset.id, open: d.open, spot: d.dataset.spot ?? null, text: d.innerText.replace(/\\s+/g, ' '), tied: d.querySelector('.note.for')?.textContent ?? null }))");
const answered = async (b, words) => { for (let i = 0; i < 100; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
const tell = async (b, words) => { await b.type(words); const v = await answered(b, words); for (let i = 0; i < 40 && seen().said !== words; i++) await sleep(100); await sleep(500); return v; };
const idea = async (title) => (await api('/api/thoughts')).find((t) => t.title === title);

let b;
try {
  b = await browser({ port: 9746 });
  await b.open();
  await b.press('.toggles button', 'Discuss');
  await sleep(600);
  check('discussion mode is on, with no idea beside him', (await b.q("$$('.toggles button').find((x) => x.textContent.trim() === 'Discuss')?.getAttribute('aria-pressed')")) === 'true' && (await side(b)) === null);

  console.log('\n== an idea said in the middle of a discussion');
  let v = await tell(b, 'I want to build a channel of short videos');
  const made = await idea('A channel of short videos');
  check('it is noted as a seed', made?.stage === 'seed' && /It is on your board as a seed/.test(v.said), JSON.stringify(v).slice(0, 200));
  let p = await side(b);
  check('and its page appears beside him, without being asked for', p?.title === 'A channel of short videos' && /Seed/.test(p.text) && /Not written yet/.test(p.text), JSON.stringify(p).slice(0, 300));
  check('the box to type in says what is being discussed', /Discussing “A channel of short videos”/.test((await b.q("document.querySelector('.composer').innerText + ' ' + document.querySelector('.composer textarea').placeholder")) ?? ''), await b.q("document.querySelector('.composer').innerText + ' | ' + document.querySelector('.composer textarea').placeholder"));
  check('he was told the discussion is now about it', /The talk is now about this idea/.test(seen().given) && seen().messages === 3, seen().given.slice(-200) + ' ' + seen().messages);
  check('no other screen opened over the talk', (await b.q("$$('.history:not([data-leaving])').length")) === 0);
  await b.shot('discuss-1-loaded');

  console.log('\n== talking it through');
  v = await tell(b, 'it is about short clips for Cairo');
  check('the next message names the idea and carries on the same conversation', /discussion mode, about the idea "A channel of short videos"/.test(seen().stamp) && seen().loaded === made.id && seen().messages === 7, seen().stamp + ' ' + seen().loaded + ' ' + seen().messages);
  p = await side(b);
  check('what he writes shows on the page beside him as he writes it', /It is about short clips for Cairo\./.test(p?.text ?? '') && /To find out what works\./.test(p.text) && /Which comes first\?/.test(p.text) && /Exploring/.test(p.text), JSON.stringify(p).slice(0, 400));

  console.log('\n== looking something up for it');
  v = await tell(b, 'search what is trending in Cairo');
  const topic = (await api('/api/topics'))[0];
  const now = await idea('A channel of short videos');
  check('what he found is saved and tied to the idea', topic?.title === 'Findings on trends' && JSON.stringify(now.reading) === JSON.stringify([topic.id]) && /tied to the idea "A channel of short videos"/.test(seen().given), JSON.stringify(now.reading) + ' ' + seen().given);
  p = await side(b);
  check('the idea beside him lists it under Reading', /Reading Findings on trends · 2 pages · not read yet/i.test(p?.text ?? ''), p?.text.slice(-200));
  let rows = await saved(b);
  check('and the saved topic says which idea it is for', rows.length === 1 && rows[0].tied === 'For your idea “A channel of short videos”, and listed on its page.', JSON.stringify(rows));
  await b.evaluate("document.querySelector('.side .discussing .reading button').scrollIntoView({ block: 'center' })");
  await sleep(250);
  await b.press('.side .discussing .reading button');
  await sleep(1200);
  rows = await saved(b);
  check('pressing it there opens the saved topic below', rows[0].open === true && rows[0].spot !== null, JSON.stringify(rows));
  await b.shot('discuss-2-reading');

  console.log('\n== on the idea\'s own page');
  await b.press('.more > button');
  await sleep(350);
  await b.press('.menu button', 'To consider');
  await sleep(800);
  await b.evaluate(`(() => { const d = document.querySelector('.consider [data-id="${made.id}"]'); d.open = true; d.scrollIntoView({ block: 'start' }); })()`);
  await sleep(500);
  let listed = await b.q(`$$('.consider [data-id="${made.id}"] .reading li').map((li) => li.innerText.replace(/\\s+/g, ' '))`);
  check('the board lists the reading on the idea\'s page', listed.length === 1 && /Findings on trends 2 pages · not read yet/.test(listed[0]), JSON.stringify(listed));
  await b.evaluate(`document.querySelector('.consider [data-id="${made.id}"] .reading').scrollIntoView({ block: 'center' })`);
  await sleep(300);
  await b.shot('discuss-3-board');
  await b.press(`.consider [data-id="${made.id}"] .reading li button[aria-label^="Untie"]`);
  await sleep(900);
  check('it can be untied there, and the topic itself stays saved', (await idea('A channel of short videos')).reading === undefined && (await api('/api/topics')).length === 1 && (await b.q(`$$('.consider [data-id="${made.id}"] .reading').length`)) === 0);
  await api('/api/thoughts/' + made.id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reading: [topic.id] }) });
  await sleep(900);
  await b.evaluate(`document.querySelector('.consider [data-id="${made.id}"] .reading').scrollIntoView({ block: 'center' })`);
  await sleep(300);
  await b.press(`.consider [data-id="${made.id}"] .reading .chip`);
  await sleep(1500);
  rows = await saved(b);
  check('tied again, its name there leads to the topic in the Discuss view', (await b.q("$$('.consider:not([data-leaving])').length")) === 0 && rows[0]?.spot !== null && rows[0]?.tied !== null, JSON.stringify(rows));

  console.log('\n== putting it away, and picking one up by reading it');
  await b.evaluate("document.querySelector('.side .discussing h2 button').scrollIntoView({ block: 'center' })");
  await sleep(250);
  await b.press('.side .discussing h2 button');
  await sleep(900);
  check('the idea can be put away', (await side(b)) === null);
  await tell(b, 'and then');
  check('and the talk goes on without it', !/about the idea/.test(seen().stamp) && seen().messages > 9, seen().stamp + ' ' + seen().messages);
  v = await tell(b, 'read bbbb0001');
  p = await side(b);
  check('reading another idea makes it the one in discussion', p?.title === 'A weekend bread stall' && /The talk is now about this idea/.test(seen().given), JSON.stringify(p).slice(0, 200));
  await tell(b, 'it is about selling loaves');
  check('and he keeps that one from then on', seen().loaded === 'bbbb0001' && /It is about selling loaves\./.test((await idea('A weekend bread stall')).what), seen().loaded);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
