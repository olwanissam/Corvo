/* What is done leaves the Tasks and Reminders cards, and the order of the reminders. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const { sortItems } = await import(V + '/' + COPY + '/src/core/items.ts');
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());

console.log('== the order of the reminders');
{
  /* A Monday. */
  const now = new Date(2026, 11, 14, 10, 0);
  const on = (days) => { const d = new Date(now); d.setDate(d.getDate() + days); return key(d); };
  const r = (id, more) => ({ id, kind: 'reminder', text: id, ...more });
  const order = (list) => sortItems('reminder', list, now).map((i) => i.id).join();
  check('a daily one at 16:00 comes after one dated today at 09:30, not ahead of it for having no date', order([r('daily16', { time: '16:00', repeat: 'daily' }), r('today0930', { time: '09:30', date: on(0) })]) === 'today0930,daily16');
  check('today\'s by the clock whatever kind they are, the ones with no time last', order([r('none', {}), r('plain19', { time: '19:00' }), r('daily16', { time: '16:00', repeat: 'daily' }), r('today0930', { time: '09:30', date: on(0) }), r('weekly07', { time: '07:00', repeat: 'weekly', weekday: 1 })]) === 'weekly07,today0930,daily16,plain19,none');
  check('one left over from an earlier day is among today\'s by its time', order([r('daily16', { time: '16:00', repeat: 'daily' }), r('old12', { time: '12:00', date: on(-3) }), r('today0930', { time: '09:30', date: on(0) })]) === 'today0930,old12,daily16');
  check('what is for later days comes after all of today\'s, each day in turn and by the clock within it', order([r('tomorrow08', { time: '08:00', date: on(1) }), r('weds06', { time: '06:00', repeat: 'weekly', weekday: 3 }), r('plain19', { time: '19:00' }), r('tomorrow07', { time: '07:00', date: on(1) }), r('none', {})]) === 'plain19,none,tomorrow07,tomorrow08,weds06');
  check('at the same time of day the earlier date is first, and otherwise the order they were added in', order([r('b', { time: '10:00' }), r('today10', { time: '10:00', date: on(0) }), r('old10', { time: '10:00', date: on(-1) }), r('a', { time: '10:00' })]) === 'b,a,old10,today10');
  check('medications are by the clock too', sortItems('medication', [{ id: 'm2', kind: 'medication', text: 'x', time: '21:00' }, { id: 'm1', kind: 'medication', text: 'y', time: '08:00' }, r('r1', { time: '01:00' })], now).map((i) => i.id).join() === 'm1,m2');
}

console.log('\n== on the board');
const d = new Date();
const day = (days) => { const x = new Date(d); x.setHours(12); x.setDate(x.getDate() + days); return key(x); };
const weekday = (days) => (d.getDay() + days + 7) % 7;
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'tk000001', kind: 'task', text: 'Send the invoice', date: day(-2) },
    { id: 'tk000002', kind: 'task', text: 'Pay the rent', date: day(0), important: true },
    { id: 'tk000003', kind: 'task', text: 'Buy milk', date: day(0) },
    { id: 'tk000004', kind: 'task', text: 'Stretch', repeat: 'daily' },
    { id: 'tk000005', kind: 'task', text: 'Call the bank' },
    { id: 'tk000006', kind: 'task', text: 'Tax form', date: day(0), doneOn: day(0) },
    { id: 'rm000001', kind: 'reminder', text: 'Take the bins out', time: '19:00' },
    { id: 'rm000002', kind: 'reminder', text: 'Afternoon dose', time: '16:00', repeat: 'daily' },
    { id: 'rm000003', kind: 'reminder', text: 'Call the clinic', time: '09:30', date: day(0) },
    { id: 'rm000004', kind: 'reminder', text: 'Renew the card', time: '08:00', date: day(1) },
    { id: 'rm000005', kind: 'reminder', text: 'Water the plants' },
    { id: 'rm000006', kind: 'reminder', text: 'Left from yesterday', time: '12:00', date: day(-1), announcedOn: day(0) },
    { id: 'rm000007', kind: 'reminder', text: 'Morning check', time: '07:00', doneOn: day(0) },
    { id: 'rm000008', kind: 'reminder', text: 'Gym bag', time: '06:00', repeat: 'weekly', weekday: weekday(2) },
    { id: 'md000001', kind: 'medication', text: 'Vitamin D', time: '08:00', doneOn: day(0) },
    { id: 'md000002', kind: 'medication', text: 'Magnesium', time: '23:59' },
  ].map((item) => (item.time && item.kind !== 'task' ? { announcedOn: day(0), ...item } : item))),
);
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const until = async (probe, ok, tries = 80, gap = 100) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
let b;
try {
  b = await browser({ port: 9791 });
  const start = async () => {
    await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
    await b.press('.toggles button', 'Today');
    await until(() => b.q("!!$('.card[data-kind=task] li')"), Boolean);
    await sleep(700);
  };
  await start();
  /* One card as it reads: the rows still there (not those on their way out), under their headings, with what is ticked marked. */
  const card = (kind) =>
    b.q(`(() => { const c = $('.card[data-kind=${kind}]'); const name = (li) => li.querySelector('label span').childNodes[0].textContent + (li.dataset.done === 'true' ? '*' : '') + (li.querySelector('input').checked !== (li.dataset.done === 'true') ? '?' : '');
      const f = c.querySelector('button.finished');
      return { heads: [...c.querySelectorAll('h3')].map((e) => e.textContent), lists: [...c.querySelectorAll('ul')].map((u) => (u.dataset.group ?? '-') + ': ' + [...u.querySelectorAll('li:not([data-leaving])')].map(name).join(', ')), going: [...c.querySelectorAll('li[data-leaving]')].map(name), left: c.querySelector('h2 span:not(.grip)')?.textContent ?? null, empty: c.querySelector('.empty')?.textContent ?? null, finished: f ? [f.textContent, f.getAttribute('aria-pressed'), getComputedStyle(f, '::after').content] : null, h: Math.round(c.getBoundingClientRect().height) }; })()`);
  const tick = (id) => b.evaluate(`document.querySelector('.card li[data-id=${id}] input').click()`);
  const rows = (view) => view.lists.join(' / ');

  let t = await card('task');
  let r = await card('reminder');
  const m = await card('medication');
  await b.shot('done-1-open');
  check('a task done today is not on the card when it opens', !/Tax form/.test(rows(t)) && rows(t) === 'overdue: Send the invoice / today: Pay the rent, Buy milk, Stretch / none: Call the bank', rows(t));
  check('nor is a reminder that is done', !/Morning check/.test(rows(r)), rows(r));
  check('the reminders are by time for today, then the later days', rows(r) === '-: Call the clinic, Left from yesterday, Afternoon dose, Take the bins out, Water the plants, Renew the card, Gym bag', rows(r));
  check('the headings still count what is left', t.left === '5 left' && r.left === '5 left', [t.left, r.left]);
  const clear = await b.q("$$('.card button.finished').map((f) => { const c = f.closest('.card'); const rows = c.querySelector('.rows').getBoundingClientRect(); const box = f.getBoundingClientRect(); return [Math.round(box.top - rows.bottom), Math.round(box.left - c.getBoundingClientRect().left), Math.round(box.width)]; })");
  check('the button is under the list, not over its last row, at the left', clear.length === 2 && clear.every((one) => one[0] >= 0 && one[1] < 30 && one[2] < 110), clear);
  check('each card says how many are done, on a button that is not pressed', t.finished?.[0] === '1 done' && t.finished[1] === 'false' && r.finished?.[0] === '1 done' && r.finished[1] === 'false', [t.finished, r.finished]);
  check('the medication card keeps what has been taken, ticked, and has no such button', rows(m) === '-: Vitamin D*, Magnesium' && m.finished === null && m.left === '1 left', [rows(m), m.finished, m.left]);

  console.log('\n== ticking');
  await tick('tk000003');
  await sleep(150);
  t = await card('task');
  check('a task just ticked stays a moment where it was, ticked', rows(t) === 'overdue: Send the invoice / today: Pay the rent, Buy milk*, Stretch / none: Call the bank' && t.left === '4 left', [rows(t), t.left]);
  t = await until(() => card('task'), (v) => !/Buy milk/.test(rows(v)) && v.going.length === 0);
  check('and then leaves the card', rows(t) === 'overdue: Send the invoice / today: Pay the rent, Stretch / none: Call the bank' && t.finished?.[0] === '2 done', [rows(t), t.finished]);
  await tick('tk000001');
  await sleep(150);
  t = await card('task');
  check('an overdue one ticked goes from under Overdue, not by way of Today', /^overdue: Send the invoice\*$/.test(t.lists[0]) && t.heads[0] === 'Overdue', rows(t));
  t = await until(() => card('task'), (v) => v.heads[0] !== 'Overdue' && v.going.length === 0);
  check('and its heading goes with it', t.heads.join() === 'Today,No date' && rows(t) === 'today: Pay the rent, Stretch / none: Call the bank' && t.left === '3 left' && t.finished?.[0] === '3 done', [t.heads, rows(t), t.left, t.finished]);
  await tick('rm000003');
  r = await until(() => card('reminder'), (v) => !/Call the clinic/.test(rows(v)) && v.going.length === 0);
  check('a reminder ticked leaves its card the same way', rows(r) === '-: Left from yesterday, Afternoon dose, Take the bins out, Water the plants, Renew the card, Gym bag' && r.left === '4 left' && r.finished?.[0] === '2 done', [rows(r), r.left, r.finished]);
  await tick('md000002');
  await sleep(1200);
  const med = await card('medication');
  check('a medication ticked stays on its card', rows(med) === '-: Vitamin D*, Magnesium*' && med.left === 'all done', [rows(med), med.left]);
  const kept = await api('/api/items');
  const today = day(0);
  check('what is done is still in the record, marked done today', ['tk000001', 'tk000003', 'tk000006', 'rm000003', 'rm000007'].every((id) => kept.find((i) => i.id === id)?.doneOn === today), kept.filter((i) => i.doneOn).map((i) => i.id).join());
  await b.shot('done-2-ticked');

  console.log('\n== looking at what is done');
  await b.press('.card[data-kind=task] button.finished');
  t = await until(() => card('task'), (v) => /Buy milk\*/.test(rows(v)));
  check('pressing the button brings the done tasks back, ticked, in their places', rows(t) === 'today: Pay the rent, Send the invoice*, Buy milk*, Stretch, Tax form* / none: Call the bank' && t.finished?.[1] === 'true' && t.finished[0] === '3 done', [rows(t), t.finished]);
  r = await card('reminder');
  check('only on that card', !/\*/.test(rows(r)) && r.finished?.[1] === 'false', rows(r));
  await b.shot('done-3-shown');
  await tick('tk000003');
  t = await until(() => card('task'), (v) => /Buy milk(,| \/)/.test(rows(v)));
  check('unticked there, a task is open again and stays', /Buy milk,/.test(rows(t)) && t.left === '4 left' && t.finished?.[0] === '2 done', [rows(t), t.left, t.finished]);
  await tick('tk000002');
  await sleep(1200);
  t = await card('task');
  check('with the done ones showing, one ticked stays in view', /Pay the rent\*/.test(rows(t)) && t.going.length === 0, rows(t));
  await tick('tk000002');
  await b.press('.card[data-kind=task] button.finished');
  t = await until(() => card('task'), (v) => !/\*/.test(rows(v)) && v.going.length === 0);
  check('pressed again, only what is left shows', rows(t) === 'today: Pay the rent, Buy milk, Stretch / none: Call the bank' && t.finished?.[1] === 'false', [rows(t), t.finished]);

  console.log('\n== done by someone else');
  await api('/api/items/tk000004', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doneOn: today }) });
  t = await until(() => card('task'), (v) => !/Stretch/.test(rows(v)) && v.going.length === 0);
  check('a task marked done away from the card leaves it too', rows(t) === 'today: Pay the rent, Buy milk / none: Call the bank' && t.finished?.[0] === '3 done', [rows(t), t.finished]);
  const say = async (words) => { await b.type(words); for (let i = 0; i < 60; i++) { await sleep(200); const v = await b.view(); if (v.heard === words && v.said && !v.caption) break; } await sleep(500); };
  await say('see task-finished');
  const seen = JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')).given;
  check('the assistant is told of the button as a switch he can work', /task-finished: toggle "Show the tasks done today", set to "off"/.test(seen), seen);
  await say('point today tk000004');
  await sleep(900);
  t = await card('task');
  const lit = await b.q("$$('[data-spot=true]').map((e) => [e.dataset.id, e.getClientRects().length])");
  check('when he points out a task that is done, the done ones come back and it is lit', t.finished?.[1] === 'true' && /Stretch\*/.test(rows(t)) && lit.length === 1 && lit[0][0] === 'tk000004' && lit[0][1] > 0, [t.finished, rows(t), lit]);
  await say('press task-finished=off');
  t = await until(() => card('task'), (v) => !/\*/.test(rows(v)) && v.going.length === 0);
  check('asked to put them away, he does', t.finished?.[1] === 'false' && rows(t) === 'today: Pay the rent, Buy milk / none: Call the bank', [t.finished, rows(t)]);
  /* A card he points into is shown by itself; the other cards are asked back for what follows. */
  check('the Tasks card was alone while he pointed, with a switch to bring the others back', await b.q("!!$('.switches button.everything') && $('.card[data-kind=reminder]').getClientRects().length === 0"));
  await b.evaluate("document.querySelector('.switches button.everything').click()");
  await sleep(400);

  console.log('\n== nothing left, and nothing done');
  for (const id of ['rm000006', 'rm000002', 'rm000001', 'rm000005', 'rm000004', 'rm000008']) await tick(id);
  r = await until(() => card('reminder'), (v) => v.empty !== null);
  check('with every reminder done the card says so, and still offers them', r.empty === 'All done for today.' && r.left === 'all done' && r.finished?.[0] === '8 done' && r.lists.length === 0, r);
  await b.shot('done-4-all');
  await b.press('.card[data-kind=reminder] button.finished');
  r = await until(() => card('reminder'), (v) => v.lists.length === 1);
  check('shown, they are in the same order as when they were open', rows(r) === '-: Morning check*, Call the clinic*, Left from yesterday*, Afternoon dose*, Take the bins out*, Water the plants*, Renew the card*, Gym bag*', rows(r));
  for (const id of ['rm000007', 'rm000003', 'rm000006', 'rm000002', 'rm000001', 'rm000005', 'rm000004', 'rm000008']) await tick(id);
  r = await until(() => card('reminder'), (v) => v.finished === null);
  check('all unticked, the button goes', r.finished === null && r.left === '6 left' && !/\*/.test(rows(r)), [r.finished, r.left, rows(r)]);
  await tick('rm000005');
  r = await until(() => card('reminder'), (v) => !/Water the plants/.test(rows(v)) && v.going.length === 0);
  check('and the next one ticked leaves like any other', !/Water the plants/.test(rows(r)) && r.finished?.[0] === '1 done' && r.finished[1] === 'false', [rows(r), r.finished]);

  console.log('\n== folded, and opened again');
  await b.press('[data-card=task] .fold');
  await sleep(500);
  t = await card('task');
  check('a folded card still says how many are left and hides the button with the rest', t.left === '3 left' && t.h < 60 && (await b.q("$('.card[data-kind=task] button.finished').getClientRects().length")) === 0, [t.left, t.h]);
  await b.press('[data-card=task] .fold');
  await api('/api/items/tk000002', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doneOn: today }) });
  await b.press('.card[data-kind=task] button.finished');
  await until(() => card('task'), (v) => v.finished?.[1] === 'true');
  await start();
  t = await card('task');
  check('opened afresh, the done ones are off the card again', t.finished?.[1] === 'false' && !/\*/.test(rows(t)) && rows(t) === 'today: Buy milk / none: Call the bank' && t.finished[0] === '4 done', [t.finished, rows(t)]);
  const box = await b.q("(() => { const c = $('.card[data-kind=task]').getBoundingClientRect(); const f = $('.card[data-kind=task] button.finished').getBoundingClientRect(); const rows = $('.card[data-kind=task] .rows').getBoundingClientRect(); const form = $('.card[data-kind=task] form').getBoundingClientRect(); return [Math.round(f.left - c.left), Math.round(c.right - f.right), Math.round(f.height), Math.round(f.top - rows.bottom), Math.round(form.top - f.bottom), Math.round(f.width)]; })()");
  check('the button sits inside the card, small and to the left, clear of the list above and the form below', box[0] >= 0 && box[0] < 30 && box[1] > 100 && box[2] < 36 && box[3] >= 0 && box[4] >= 0 && box[5] < 110, box);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
