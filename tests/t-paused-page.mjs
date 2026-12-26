/* Pausing an idea on the To consider board, in the browser, with made-up ideas. PART=desk or phone. COPY names a fresh copy of the app. */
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
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };

const blank = { what: '', why: '', questions: [], decisions: [], notes: [], phases: [], tasks: [], links: [] };
const ACCOUNT = 'aaaa0001';
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'ab000001', kind: 'task', text: 'Pick a name for the account' },
    { id: 'ab000002', kind: 'task', text: 'Film the first three clips', important: true },
    { id: 'ab000003', kind: 'task', text: 'Post daily for a week' },
    { id: 'ab000009', kind: 'task', text: 'Buy milk' },
  ]),
);
writeFileSync(
  V + '/' + COPY + '/data/thoughts.json',
  JSON.stringify([
    { ...blank, id: ACCOUNT, title: 'A short video account', stage: 'project', what: 'Short clips, one a day.', phases: ['Setup', 'Launch'], tasks: [{ id: 'ab000001', text: 'Pick a name for the account', phase: 'Setup' }, { id: 'ab000002', text: 'Film the first three clips', phase: 'Setup' }, { id: 'ab000003', text: 'Post daily for a week', phase: 'Launch' }], savedAt: iso(20), touchedAt: iso(2) },
    { ...blank, id: 'aaaa0002', title: 'A paid newsletter', stage: 'exploring', what: 'A weekly letter.', savedAt: iso(40), touchedAt: iso(3) },
    { ...blank, id: 'aaaa0003', title: 'A trip to the coast', stage: 'seed', savedAt: iso(25), touchedAt: iso(5) },
    { ...blank, id: 'aaaa0005', title: 'A podcast about small trades', stage: 'dropped', dropped: 'No time for it this year.', savedAt: iso(90), touchedAt: iso(50) },
  ]),
);
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-consider.sh ' + COPY);
await sleep(2500);
const idea = async (id) => (await api('/api/thoughts')).find((t) => t.id === id);
const taskTexts = async () => (await api('/api/items')).filter((i) => i.kind === 'task').map((i) => i.text).sort().join(' | ');

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9821, motion: false }) : await browser({ port: 9822, width: 500, height: 800, motion: false });
  await b.open();
  const board = () =>
    b.q(`(() => { const d = $('.consider:not([data-leaving])'); if (!d) return null; return { count: d.querySelector('header .spacer').textContent, groups: [...d.querySelectorAll('.history-body > section')].map((s) => ({ stage: s.dataset.stage, title: s.querySelector('h3').childNodes[0].textContent.trim(), hint: s.querySelector('h3 small').textContent, colour: getComputedStyle(s.querySelector('h3')).color, ideas: [...s.querySelectorAll(':scope > details:not([data-leaving])')].map((x) => ({ id: x.dataset.id, stage: x.dataset.stage, paused: x.dataset.paused === 'true', open: x.open, line: x.querySelector('summary span').textContent.trim(), faint: Number(getComputedStyle(x.querySelector('summary')).opacity) })) })), wide: document.documentElement.scrollWidth - innerWidth }; })()`);
  const tap = async (selector, text) => {
    await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => ${text ? 'e.textContent.trim().startsWith(' + JSON.stringify(text) + ')' : 'true'})?.scrollIntoView({ block: 'center' })`);
    await sleep(300);
    await b.press(selector, text);
  };
  const openBoard = async () => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', 'To consider'); await sleep(700); };
  const group = (view, stage) => view.groups.find((g) => g.stage === stage);
  const page = `.consider details[data-id="${ACCOUNT}"]`;
  const cardTasks = () => b.q("$$('.card[data-kind=task] li:not([data-leaving]) label span').map((e) => (e.firstChild?.textContent ?? '').trim())");
  const pageOf = () =>
    b.q(`(() => { const d = document.querySelector('${page}'); if (!d) return null; const p = d.querySelector('.paused'); const box = d.querySelector('.page').getBoundingClientRect(); const r = p?.getBoundingClientRect(); return { open: d.open, paused: p ? { label: p.querySelector('label span').textContent, why: p.querySelector('input').value, hint: p.querySelector('input').placeholder, button: p.querySelector('button').textContent.trim(), inside: r.left >= box.left - 1 && r.right <= box.right + 1 } : null, ends: [...d.querySelectorAll('.ends button')].map((e) => e.textContent.trim()), planNote: d.querySelector('.plan > p.none')?.textContent ?? null, planForm: !!d.querySelector('.plan > form'), ticks: [...d.querySelectorAll('.plan li input')].map((i) => (i.disabled ? 'off' : 'on')).join() }; })()`);

  console.log('== before');
  await openBoard();
  let view = await until(board, (v) => v?.groups.length >= 4);
  check('the board lists its stages, with no Paused part while nothing is paused', view.groups.map((g) => g.title).join() === 'Projects,Exploring,Seeds,Dropped' && view.count === '3 ideas', view.groups.map((g) => g.title).join() + ' ' + view.count);
  await b.evaluate(`(() => { const d = document.querySelector('${page}'); d.open = true; d.scrollIntoView({ block: 'start' }); })()`);
  await sleep(400);
  let p = await pageOf();
  check('an idea\'s page has a Pause button beside Remove', p.ends.join() === 'Pause,Remove,Discuss' && p.paused === null && p.planForm && p.ticks === 'on,on,on', p);
  check('a dropped idea has none', (await b.q("(() => { const d = document.querySelector('.consider details[data-id=aaaa0005]'); return [...d.querySelectorAll('.ends button')].map((e) => e.textContent.trim()).join(); })()")) === 'Remove,Discuss');

  console.log('\n== pausing');
  await tap(page + ' .ends button', 'Pause');
  view = await until(board, (v) => !!group(v, 'paused')?.ideas.length);
  check('it moves to a Paused part, above the dropped ones', view.groups.map((g) => g.title).join() === 'Exploring,Seeds,Paused,Dropped' && group(view, 'paused').ideas.map((i) => i.id).join() === ACCOUNT && group(view, 'paused').hint === 'Set aside for now, to pick up later', view.groups.map((g) => g.title + ':' + g.ideas.length).join());
  const row = group(view, 'paused').ideas[0];
  check('it keeps its stage, and its line says since when', row.stage === 'project' && row.paused && /^0 of 3 tasks done · Setup · paused since \d+ \w+$/.test(row.line), row);
  check('its line is fainter, and it stays open where it now is', row.faint < 1 && row.open, row);
  check('the count at the top is of the ideas still in play', view.count === '2 ideas', view.count);
  check('the heading has a colour of its own', group(view, 'paused').colour !== group(view, 'dropped').colour && group(view, 'paused').colour !== group(view, 'seed').colour, group(view, 'paused').colour);
  p = await until(pageOf, (v) => !!v?.paused);
  check('its page says since when, asks what it is waiting for, and offers the way back', /^Paused since \d+ \w+$/.test(p.paused.label) && p.paused.why === '' && p.paused.hint === 'Why, or what it is waiting for' && p.paused.button === 'Pick up again' && p.paused.inside, p.paused);
  check('Pause is gone from the foot of the page while it is paused', p.ends.join() === 'Remove,Discuss', p.ends);
  check('its plan shows the tasks, unticked and not to be ticked, and takes no new step', p.ticks === 'off,off,off' && !p.planForm && /^Paused: its open tasks are off your Tasks card/.test(p.planNote ?? ''), p);
  const held = await idea(ACCOUNT);
  check('the server has it paused with its three tasks kept', held.paused?.held?.length === 3 && held.stage === 'project' && held.tasks.length === 3, held.paused);
  check('and they are off the list of tasks, which keeps the rest', (await taskTexts()) === 'Buy milk', await taskTexts());
  check('nothing is wider than the screen', view.wide <= 0, view.wide);
  await b.evaluate(`document.querySelector('${page}').scrollIntoView({ block: 'start' })`);
  await sleep(300);
  await b.shot('paused-1-page-' + PART);

  console.log('\n== why');
  await b.evaluate(`(() => { const i = document.querySelector('${page} .paused input'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Studying for the exam first'); i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()`);
  await until(() => idea(ACCOUNT), (t) => t.paused?.why === 'Studying for the exam first');
  check('the reason written there is kept', (await idea(ACCOUNT)).paused.why === 'Studying for the exam first' && (await idea(ACCOUNT)).paused.held.length === 3);
  p = await until(pageOf, (v) => v?.paused?.why === 'Studying for the exam first');
  check('and shown', p.paused.why === 'Studying for the exam first');

  console.log('\n== elsewhere');
  await tap('.consider .views button', 'Map');
  const dots = await until(() => b.q("$$('.consider .map .dot').map((d) => ({ id: d.dataset.idea, paused: d.dataset.paused === 'true', faint: Number(getComputedStyle(d).opacity) }))"), (v) => v.length === 3);
  check('on the map it is still there, fainter than the others', dots.length === 3 && dots.find((d) => d.id === ACCOUNT)?.paused && dots.find((d) => d.id === ACCOUNT).faint < 1 && dots.filter((d) => d.id !== ACCOUNT).every((d) => !d.paused && d.faint === 1), dots);
  await b.shot('paused-2-map-' + PART);
  await tap('.consider .views button', 'List');
  await sleep(300);
  await b.key('Escape');
  await sleep(600);
  if (PART === 'desk') {
    await b.press('.toggles button', 'Today');
    const card = await until(cardTasks, (v) => v.length > 0);
    check('the Tasks card on the Today board no longer has its tasks', card.join() === 'Buy milk', card);
    await b.shot('paused-3-today-' + PART);
  }

  console.log('\n== picking it up again');
  await openBoard();
  await until(board, (v) => !!group(v ?? { groups: [] }, 'paused'));
  await b.evaluate(`(() => { const d = document.querySelector('${page}'); d.open = true; d.scrollIntoView({ block: 'start' }); })()`);
  await sleep(400);
  await tap(page + ' .paused button', 'Pick up again');
  view = await until(board, (v) => !group(v, 'paused'));
  check('it is back among the projects, and the Paused part is gone', view.groups.map((g) => g.title).join() === 'Projects,Exploring,Seeds,Dropped' && group(view, 'project').ideas[0].id === ACCOUNT && !group(view, 'project').ideas[0].paused && view.count === '3 ideas', view.groups.map((g) => g.title + ':' + g.ideas.length).join());
  check('its line says when it was touched again', /touched today$/.test(group(view, 'project').ideas[0].line), group(view, 'project').ideas[0].line);
  p = await until(pageOf, (v) => v && !v.paused && v.ticks === 'on,on,on');
  check('its page is as it was, with Pause back and the plan open to new steps', p.paused === null && p.ends.join() === 'Pause,Remove,Discuss' && p.planForm && p.ticks === 'on,on,on', p);
  const items = await api('/api/items');
  check('its tasks are back on the list as they were, the star on one of them kept', (await taskTexts()) === 'Buy milk | Film the first three clips | Pick a name for the account | Post daily for a week' && items.find((i) => i.id === 'ab000002')?.important === true, await taskTexts());
  check('the server no longer has it paused', (await idea(ACCOUNT)).paused === undefined);
  const log = readFileSync(V + '/' + COPY + '/data/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line).text);
  check('the activity log has the three things that happened, a line each', log.join(' / ') === 'Paused the idea "A short video account". Its 3 open tasks are off the Tasks card until it is picked up again / The idea "A short video account": wrote why it is paused: Studying for the exam first / Picked the idea "A short video account" up again. Its 3 tasks are back on the Tasks card', log.join(' / '));

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
