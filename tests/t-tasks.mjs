/* The task list by day: the ordering rules on made-up tasks, then the board in a browser. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const { sortItems, taskGroup, taskDay, tasksByName, describeItems, TASK_GROUPS } = await import(V + '/' + COPY + '/src/core/items.ts');
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());

console.log('== the rules');
/* A Monday. */
const now = new Date(2026, 11, 14, 10, 0);
const on = (days) => { const d = new Date(now); d.setDate(d.getDate() + days); return key(d); };
let n = 0;
const task = (text, more = {}) => ({ id: 't' + pad(++n), kind: 'task', text, ...more });
const made = [
  task('Call the bank'),
  task('Legs', { repeat: 'weekly', weekday: 4 }),
  task('Renew the passport', { date: on(20) }),
  task('Push', { repeat: 'weekly', weekday: 1 }),
  task('Send the invoice', { date: on(-2) }),
  task('Pull', { repeat: 'weekly', weekday: 2 }),
  task('Buy milk', { date: on(0) }),
  task('Stretch', { repeat: 'daily' }),
  task('Pay the rent', { date: on(0), important: true }),
  task('Book the dentist', { important: true }),
  task('Rest day walk', { repeat: 'weekly', weekday: 0 }),
  task('Tax form', { date: on(-5), doneOn: on(0) }),
  task('Shoulders', { repeat: 'weekly', weekday: 3 }),
  task('File the claim', { date: on(7) }),
  task('Old and urgent', { date: on(-9), important: true }),
];
const groups = Object.fromEntries(made.map((item) => [item.text, taskGroup(item, now)]));
check('the headings, in order', TASK_GROUPS.map((g) => g.title).join() === 'Overdue,Today,Tomorrow,This week,Later,No date');
check('a dated task goes under its day, a daily one under today, a weekly one under its next weekday', groups['Buy milk'] === 'today' && groups['Stretch'] === 'today' && groups['Push'] === 'today' && groups['Pull'] === 'tomorrow' && groups['Shoulders'] === 'week' && groups['Legs'] === 'week' && groups['Renew the passport'] === 'later' && groups['Call the bank'] === 'none', groups);
check('this week runs six days from today, so Sunday\'s is in it on a Monday and a week from today is not', groups['Rest day walk'] === 'week' && taskDay(made.find((t) => t.text === 'Rest day walk'), now) === on(6) && groups['File the claim'] === 'later');
check('a task past its day is overdue, until it is ticked', groups['Send the invoice'] === 'overdue' && groups['Old and urgent'] === 'overdue' && groups['Tax form'] === 'today');
const order = sortItems('task', made, now).map((item) => item.text);
check('the whole list: overdue oldest first, then each day in turn with its important ones first, then the undated', order.join(' | ') === 'Old and urgent | Send the invoice | Pay the rent | Push | Buy milk | Stretch | Tax form | Pull | Shoulders | Legs | Rest day walk | File the claim | Renew the passport | Book the dentist | Call the bank', order.join(' | '));
const friday = new Date(2026, 11, 18, 10, 0);
const split = sortItems('task', made.filter((t) => t.repeat === 'weekly'), friday).map((item) => item.text + ':' + taskGroup(item, friday));
check('read on a Friday, the week\'s split still runs in order from the next session on', split.join() === 'Rest day walk:week,Push:week,Pull:week,Shoulders:week,Legs:week', split.join());
check('by name is A to Z whatever the dates', tasksByName(made).map((t) => t.text).slice(0, 4).join() === 'Book the dentist,Buy milk,Call the bank,File the claim');
check('the other lists keep their order by time', sortItems('reminder', [{ id: 'r1', kind: 'reminder', text: 'b', time: '18:00' }, { id: 'r2', kind: 'reminder', text: 'a', time: '09:00' }], now).map((i) => i.id).join() === 'r2,r1');

console.log('\n== on the board');
const d = new Date();
const day = (days) => { const x = new Date(d); x.setHours(12); x.setDate(x.getDate() + days); return key(x); };
const weekday = (days) => (d.getDay() + days + 7) % 7;
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'tk000001', kind: 'task', text: 'Call the bank' },
    { id: 'tk000002', kind: 'task', text: 'Legs', repeat: 'weekly', weekday: weekday(3) },
    { id: 'tk000003', kind: 'task', text: 'Renew the passport', date: day(20) },
    { id: 'tk000004', kind: 'task', text: 'Push', repeat: 'weekly', weekday: weekday(0) },
    { id: 'tk000005', kind: 'task', text: 'Send the invoice', date: day(-2) },
    { id: 'tk000006', kind: 'task', text: 'Pull', repeat: 'weekly', weekday: weekday(1) },
    { id: 'tk000007', kind: 'task', text: 'Pay the rent', date: day(0), important: true },
    { id: 'tk000008', kind: 'task', text: 'Buy milk', date: day(0) },
    { id: 'rm000001', kind: 'reminder', text: 'Take the bins out', time: '19:00' },
  ]),
);
const found = (id, company, lines, savedDays = 0) => ({ id, company, role: 'Backend Engineer', url: 'https://jobs.example.com/' + id, posting: ['Found by the job search on ' + day(-savedDays) + '.', ...lines, 'Where: Remote', 'Why it fits: Node.js.'].join('\n'), resume: '', note: '', status: 'found', savedAt: new Date(Date.now() - savedDays * 86_400_000).toISOString(), updatedAt: new Date().toISOString() });
writeFileSync(
  V + '/' + COPY + '/data/applications.json',
  JSON.stringify([found('job00001', 'Kite', ['Posted: ' + day(-3)]), found('job00002', 'Nodate', ['Posted: the page did not say when.']), found('job00003', 'Stale', ['Posted: ' + day(-10)], 4), found('job00004', 'Before', [], 2)]),
);
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const until = async (probe, ok, tries = 80, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
const answered = async (b, words) => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };
/* The last exchange in the copy's record, once it is the one for these words. */
const lastExchange = () => { try { return JSON.parse(readFileSync(V + '/' + COPY + '/data/transcript.jsonl', 'utf8').trim().split('\n').at(-1)); } catch { return null; } };
const recorded = (words) => until(lastExchange, (e) => e?.heard === words, 100, 150);
let b;
try {
  b = await browser({ port: 9747, motion: false });
  await b.open({ 'companion.voice': 'off' });
  await b.press('.toggles .tabs button', 'Today');
  await until(() => b.q("!!$('.card[data-kind=task] li')"), Boolean);
  const card = () => b.q("({ heads: $$('.card[data-kind=task] h3').map((e) => e.textContent), lists: $$('.card[data-kind=task] ul').map((u) => (u.dataset.group ?? '-') + ': ' + [...u.querySelectorAll('li')].map((li) => li.querySelector('label span').childNodes[0].textContent + (li.querySelector('time') ? ' [' + li.querySelector('time').textContent + ']' : '')).join(', ')), left: $('.card[data-kind=task] h2 span').textContent, order: $('[data-control=tasks-order]')?.getAttribute('aria-pressed') ?? null })");
  let view = await card();
  check('the tasks stand under their headings, overdue first', view.heads.join() === 'Overdue,Today,Tomorrow,This week,Later,No date', view.heads.join());
  check('each heading has its tasks, the important one first within the day', view.lists[1] === 'today: Pay the rent, Push, Buy milk' && view.lists[2].startsWith('tomorrow: Pull') && view.lists[5] === 'none: Call the bank', view.lists);
  check('what is overdue says when it was due, and what is further off says its day', /^overdue: Send the invoice \[was due \w{3} \d+ \w{3}\]$/.test(view.lists[0]) && /^week: Legs \[\w{3}\]$/.test(view.lists[3]) && /^later: Renew the passport \[\w{3} \d+ \w{3}\]$/.test(view.lists[4]) && !/\[/.test(view.lists[1]) && !/\[/.test(view.lists[2]), view.lists);
  check('the count of what is left is as before: today\'s, the overdue and the undated', view.left === '5 left', view.left);
  check('the reminders are one list with no headings', (await b.q("$$('.card[data-kind=reminder] h3').length")) === 0 && (await b.q("$$('.card[data-kind=reminder] ul').length")) === 1);
  await b.shot('tasks-by-day');

  await b.evaluate("document.querySelector('.card[data-kind=task] li[data-id=tk000005] input').click()");
  view = await until(card, (v) => v.heads[0] !== 'Overdue');
  check('ticked, the overdue one leaves the card and its heading goes', view.heads.join() === 'Today,Tomorrow,This week,Later,No date' && !/Send the invoice/.test(view.lists.join()) && view.left === '4 left' && (await b.q("$('.card[data-kind=task] button.finished')?.textContent")) === '1 done', view.lists[0]);

  await b.evaluate("document.querySelector('[data-control=tasks-order]').click()");
  view = await until(card, (v) => v.order === 'true');
  check('by name: one list, A to Z, each still saying its day', view.heads.length === 0 && view.lists.length === 1 && /^-: Buy milk, Call the bank, Legs \[\w{3}\], Pay the rent, Pull \[\w{3}\], Push, Renew the passport \[\w{3} \d+ \w{3}\]$/.test(view.lists[0]), view.lists);
  check('the choice is kept in this browser', (await b.t("localStorage.getItem('companion.taskOrder')")) === 'name');

  /* Added from the card: an undated task lands under No date, without the list jumping to one run. */
  await b.evaluate("document.querySelector('[data-control=tasks-order]').click()");
  await until(card, (v) => v.order === 'false');
  await api('/api/items', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'task', text: 'Water the plants' }) });
  view = await until(card, (v) => /Water the plants/.test(v.lists.join()));
  check('a task added with no date goes under No date', view.lists.at(-1) === 'none: Call the bank, Water the plants', view.lists.at(-1));

  /* Corvo is told the tasks in the same order, and can flip the order by voice. */
  await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, 'press tasks-order=on'); i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.composer button[type=submit]').click(); })()`);
  await answered(b, 'press tasks-order=on');
  view = await until(card, (v) => v.order === 'true');
  check('asked by voice to sort by name, the assistant presses the switch', view.order === 'true' && view.heads.length === 0, view);
  const told = describeItems(await api('/api/items')).split('\n\n').find((part) => part.startsWith('Tasks:')).split('\n').slice(1).map((line) => /\] ([^(:]+?)(?: \(| on |:)/.exec(line)?.[1]);
  check('what the assistant is told of the tasks is in the day order', told.slice(0, 3).join() === 'Pay the rent,Push,Send the invoice' && told.at(-1) === 'Water the plants', told);
  /* The reply is on the page before the server has finished with it: wait for that, so the next message does not cut it short. */
  await recorded('press tasks-order=on');
  console.log('\n== found jobs');
  await b.evaluate("document.querySelector('[data-control=menu]').click()");
  await until(() => b.q("!!$('.menu button')"), Boolean);
  await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Jobs')).click()");
  await until(() => b.q("$$('.jobs details.find').length"), (v) => v === 4);
  const ages = await b.q("Object.fromEntries($$('.jobs details.find').map((e) => [e.querySelector('strong').textContent.split(' at ')[1], e.querySelector('.posted').textContent + (e.querySelector('.posted').dataset.old ? ' !' : '')]))");
  check('each found job says how old its posting is', ages.Kite === 'posted 3 days ago' && ages.Nodate === 'posting date not given' && ages.Before === 'posting date not given', ages);
  check('one that has gone past a week while it waited is marked', ages.Stale === 'posted 10 days ago, may have closed !', ages.Stale);
  await b.shot('jobs-posted');
  await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, 'press job00003/not-for-me'); i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('.composer button[type=submit]').click(); })()`);
  await answered(b, 'press job00003/not-for-me');
  const refused = (await recorded('press job00003/not-for-me')).did[0];
  check('dropping a found job by voice waits for a yes', refused.failed === true && /so it was not pressed/.test(refused.result) && (await api('/api/applications')).applications.length === 4, refused.result.slice(0, 160));
  console.log('failed requests: ' + JSON.stringify(b.requests.filter((r) => r.startsWith('FAILED') || /^5\d\d /.test(r))));
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed === 0 ? '\nALL PASS' : '\n' + failed + ' FAILED');
process.exit(failed === 0 ? 0 : 1);
