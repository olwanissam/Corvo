/* A medication taken more than once a day, on its card: one row, a tick for each dose. PART=desk or PART=phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const pad = (n) => String(n).padStart(2, '0');
const d = new Date();
const today = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

/* Every dose already spoken of today, so that the page does not speak up in the middle of the check. */
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'ad000001', kind: 'medication', text: 'Nasal spray', time: '08:00', doses: [{ time: '08:00', announcedOn: today }, { time: '22:00', announcedOn: today }] },
    { id: 'ad000002', kind: 'medication', text: 'Vitamin D', time: '09:00', announcedOn: today },
    { id: 'ad000003', kind: 'medication', text: 'Magnesium', time: '23:00', announcedOn: today, doneOn: today },
  ]),
);
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
const item = async (id) => (await api('/api/items')).find((i) => i.id === id);
const ticks = async (id) => ((await item(id)).doses ?? []).map((dose) => dose.time + (dose.doneOn === today ? ' x' : ' .')).join(', ');

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9811 }) : await browser({ port: 9812, width: 500, height: 800 });
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  await b.press('.toggles button', 'Today');
  await sleep(900);
  const card = () =>
    b.q(`(() => { const c = $('.card[data-kind=medication]'); if (!c) return null; const box = c.getBoundingClientRect(); return { left: [...c.querySelectorAll('h2 span')].map((e) => e.textContent).find((t) => /left|all done/.test(t)) ?? null, rows: [...c.querySelectorAll('.rows > ul > li:not([data-leaving])')].map((li) => { const r = li.getBoundingClientRect(); const name = li.querySelector('.dosed > span') ?? li.querySelector('label span'); return { id: li.dataset.id, done: li.dataset.done === 'true', name: (name.firstChild?.textContent ?? '').trim(), struck: getComputedStyle(name).textDecorationColor !== 'rgba(0, 0, 0, 0)' && getComputedStyle(name).textDecorationLine.includes('line-through'), time: li.querySelector(':scope > label time')?.textContent ?? null, doses: [...li.querySelectorAll('.doses > li')].map((x) => x.querySelector('time').textContent + (x.querySelector('input').checked ? ' x' : ' .')), ticks: li.querySelectorAll(':scope > label input, .doses input').length, more: !!li.querySelector('.dose-more'), adding: !!li.querySelector('.dose-add'), inside: r.left >= box.left - 1 && r.right <= box.right + 1, dosesInside: [...li.querySelectorAll('.doses > li')].every((x) => { const q = x.getBoundingClientRect(); return q.left >= r.left - 1 && q.right <= r.right + 1; }), h: Math.round(r.height) }; }), wide: document.documentElement.scrollWidth - innerWidth }; })()`);
  const tap = async (selector) => {
    await b.evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center', inline: 'center' })`);
    await sleep(350);
    await b.press(selector);
  };
  const setTime = (selector, value) => b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const row = (view, id) => view.rows.find((r) => r.id === id);

  let view = await until(card, (v) => v?.rows.length === 3);
  const spray = row(view, 'ad000001');
  check('a medication taken twice a day is one row, with its name once', view.rows.length === 3 && view.rows.filter((r) => r.name === 'Nasal spray').length === 1, view.rows.map((r) => r.name));
  check('and a tick for each dose at its time, none taken yet', spray.doses.join() === '08:00 .,22:00 .' && spray.ticks === 2 && spray.time === null && !spray.done, spray);
  check('a once-a-day medication is as it was: one tick, its time under its name', row(view, 'ad000002').ticks === 1 && row(view, 'ad000002').time === '09:00' && row(view, 'ad000002').doses.length === 0, row(view, 'ad000002'));
  check('what is left is counted in doses: two of the spray and one other', view.left === '3 left', view.left);
  check('the row and its doses stay inside the card', view.rows.every((r) => r.inside && r.dosesInside) && view.wide <= 0, view.rows.map((r) => [r.inside, r.dosesInside]));
  await b.evaluate("document.querySelector('.card[data-kind=medication]').scrollIntoView({ block: 'center', inline: 'center' })");
  await sleep(300);
  await b.shot('doses-1-card-' + PART);

  console.log('\n== ticking a dose');
  await tap('.card[data-kind=medication] li[data-id=ad000001] .doses li:nth-child(1) input');
  view = await until(card, (v) => row(v, 'ad000001').doses[0] === '08:00 x');
  check('the morning dose is ticked and the night one is not', row(view, 'ad000001').doses.join() === '08:00 x,22:00 .' && (await ticks('ad000001')) === '08:00 x, 22:00 .', row(view, 'ad000001').doses);
  check('the medication is not done for the day, and its name is not struck', !row(view, 'ad000001').done && !row(view, 'ad000001').struck && !(await item('ad000001')).doneOn);
  check('one fewer is left', view.left === '2 left', view.left);
  await tap('.card[data-kind=medication] li[data-id=ad000001] .doses li:nth-child(2) input');
  view = await until(card, (v) => row(v, 'ad000001').done);
  await sleep(500);
  view = await card();
  check('with the night dose too, the medication is done and its name struck through', row(view, 'ad000001').done && row(view, 'ad000001').struck && row(view, 'ad000001').doses.join() === '08:00 x,22:00 x' && (await item('ad000001')).doneOn === today, row(view, 'ad000001'));
  check('it stays on the card, which is the day\'s checklist', view.rows.length === 3 && view.left === '1 left', view.left);
  await b.shot('doses-2-taken-' + PART);
  await tap('.card[data-kind=medication] li[data-id=ad000001] .doses li:nth-child(1) input');
  view = await until(card, (v) => row(v, 'ad000001').doses[0] === '08:00 .');
  check('a dose can be unticked, and the day is open again', row(view, 'ad000001').doses.join() === '08:00 .,22:00 x' && !row(view, 'ad000001').done && !(await item('ad000001')).doneOn && view.left === '2 left', [row(view, 'ad000001').doses, view.left]);

  console.log('\n== adding and removing a dose');
  check('every medication has a button for another dose', view.rows.every((r) => r.more));
  await tap('.card[data-kind=medication] li[data-id=ad000002] .dose-more');
  view = await until(card, (v) => row(v, 'ad000002').adding);
  check('pressing it asks for the time, in the row', row(view, 'ad000002').adding && (await b.q("document.activeElement === $('.card[data-kind=medication] li[data-id=ad000002] .dose-add input')")) === true);
  check('with no time yet it cannot be added', (await b.q("$('.card[data-kind=medication] li[data-id=ad000002] .dose-add button').disabled")) === true);
  await setTime('.card[data-kind=medication] li[data-id=ad000002] .dose-add input', '21:30');
  await sleep(150);
  await tap('.card[data-kind=medication] li[data-id=ad000002] .dose-add button');
  view = await until(card, (v) => row(v, 'ad000002').doses.length === 2);
  check('with a time, Vitamin D becomes one row with two doses', row(view, 'ad000002').doses.join() === '09:00 .,21:30 .' && !row(view, 'ad000002').adding && (await ticks('ad000002')) === '09:00 ., 21:30 .' && view.rows.length === 3, row(view, 'ad000002'));
  check('and the count of what is left goes up by its new dose', view.left === '3 left', view.left);
  check('a medication already taken keeps that as its first dose when a second is added', await (async () => {
    await tap('.card[data-kind=medication] li[data-id=ad000003] .dose-more');
    await until(card, (v) => row(v, 'ad000003').adding);
    await setTime('.card[data-kind=medication] li[data-id=ad000003] .dose-add input', '11:00');
    await sleep(150);
    await tap('.card[data-kind=medication] li[data-id=ad000003] .dose-add button');
    const v = await until(card, (x) => row(x, 'ad000003').doses.length === 2);
    return row(v, 'ad000003').doses.join() === '11:00 .,23:00 x' && !row(v, 'ad000003').done;
  })());
  await b.evaluate("document.querySelector('.card[data-kind=medication]').scrollIntoView({ block: 'center', inline: 'center' })");
  await sleep(300);
  await b.shot('doses-3-added-' + PART);
  view = await card();
  check('three rows with doses still fit the card', view.rows.every((r) => r.inside && r.dosesInside) && view.wide <= 0, view.rows.map((r) => [r.id, r.inside, r.dosesInside, r.h]));
  /* The button that takes a dose off is shown on pointing at it; here it is pressed where it stands. */
  await b.evaluate("document.querySelector('.card[data-kind=medication] li[data-id=ad000002] .doses li:nth-child(2) .drop').click()");
  view = await until(card, (v) => row(v, 'ad000002').doses.length === 0);
  check('taking the second dose off makes it once a day again', row(view, 'ad000002').doses.length === 0 && row(view, 'ad000002').time === '09:00' && row(view, 'ad000002').ticks === 1 && (await item('ad000002')).doses === undefined, row(view, 'ad000002'));
  const log = readFileSync(V + '/' + COPY + '/data/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line).text);
  check('each of these is in the activity log in words', log.includes('Marked as taken the 08:00 dose of the medication "Nasal spray"') && log.includes('Marked as not taken the 08:00 dose of the medication "Nasal spray"') && log.includes('Changed the medication "Vitamin D": now at 09:00 and 21:30') && log.includes('Changed the medication "Vitamin D": now at 09:00'), log);

  console.log('\n== the whole row');
  await tap('.card[data-kind=medication] li[data-id=ad000001] > button[aria-label^="Remove Nasal spray"]');
  view = await until(card, (v) => v.rows.filter((r) => r.id === 'ad000001').length === 0 || v.rows.length === 2, 40);
  check('removing the medication removes it with all its doses', !(await api('/api/items')).some((i) => i.id === 'ad000001'));
  await b.press('.card[data-kind=medication] .undo button');
  view = await until(card, (v) => !!row(v, 'ad000001'));
  await until(() => item('ad000001'), Boolean);
  check('and Undo puts it back with its doses and their ticks', row(view, 'ad000001')?.doses.join() === '08:00 .,22:00 x' && (await ticks('ad000001')) === '08:00 ., 22:00 x', row(view, 'ad000001'));

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
