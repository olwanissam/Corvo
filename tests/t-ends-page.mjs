/* Something that stops by itself, on its card, on the Habits screen, and the hour for the day in Settings. PART=desk or PART=phone. COPY names a fresh copy of the app. */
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
const key = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const away = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d; };
const today = key(new Date());
const short = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/* Everything already spoken of today, so that the page does not speak up in the middle of the check. */
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'ae000001', kind: 'medication', text: 'Course tablets', time: '08:00', doses: [{ time: '08:00', announcedOn: today, doneOn: today }, { time: '14:00', announcedOn: today }, { time: '20:00', announcedOn: today }], ends: { after: 3, done: 1, on: key(away(4)) } },
    { id: 'ae000002', kind: 'medication', text: 'Vitamin D', time: '09:00', announcedOn: today },
    { id: 'ae000003', kind: 'reminder', text: 'Morning stretch', time: '07:30', repeat: 'daily', announcedOn: today },
    { id: 'ae000004', kind: 'task', text: 'A one-off' },
  ]),
);
writeFileSync(V + '/' + COPY + '/data/habits.json', JSON.stringify({ habits: [{ id: 'cold01', name: 'Cold showers', icon: 'star', source: 'own', target: 7, since: key(away(-10)) }], done: { cold01: [key(away(-1))] } }));
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
const item = async (id) => (await api('/api/items')).find((i) => i.id === id);

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9813 }) : await browser({ port: 9814, width: 500, height: 800 });
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  await b.press('.toggles button', 'Today');
  await sleep(900);
  const li = (id) => `.card li[data-id=${id}]`;
  const row = (id) =>
    b.q(`(() => { const li = $(${JSON.stringify(li(id))}); if (!li) return null; const card = li.closest('.card').getBoundingClientRect(); const form = li.querySelector('.ends-set'); const box = form?.getBoundingClientRect(); const button = li.querySelector('button.ends'); return { note: li.querySelector('.ends-note')?.textContent ?? null, button: button ? button.getAttribute('aria-pressed') : null, label: button?.getAttribute('aria-label') ?? null, form: form ? [...form.querySelectorAll('input')].map((i) => i.type + '=' + i.value) : null, inside: box ? box.left >= card.left - 1 && box.right <= card.right + 1 : null, wide: document.documentElement.scrollWidth - window.innerWidth }; })()`);
  const left = (kind) => b.q(`[...$('.card[data-kind=${kind}]').querySelectorAll('h2 span')].map((e) => e.textContent).find((t) => /left|all done/.test(t)) ?? null`);
  const tap = async (selector) => {
    await b.evaluate(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'center', inline: 'center' })`);
    await sleep(350);
    await b.press(selector);
  };
  const type = (selector, value) => b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(value)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

  console.log('== on the cards');
  let course = await until(() => row('ae000001'), (r) => r?.note);
  check('a course says how far along it is and until when, under its name', course.note === `1 of 3, until ${short(away(4))}` && course.button === 'true' && course.label === 'Change when Course tablets ends', course);
  let vitamin = await row('ae000002');
  check('a medication with no end has the button for one, not pressed, and no note', vitamin.note === null && vitamin.button === 'false' && vitamin.label === 'Make Vitamin D end by itself', vitamin);
  check('so has a reminder that repeats, and a one-off task has none', (await row('ae000003')).button === 'false' && (await row('ae000004')).button === null);
  check('what is left counts the two doses of the course and the vitamin', (await left('medication')) === '3 left', await left('medication'));

  console.log('\n== setting an end');
  await tap(li('ae000002') + ' button.ends');
  vitamin = await until(() => row('ae000002'), (r) => r?.form);
  check('pressing it asks for a number of times and a last day, on a line under the row', vitamin.form?.join() === 'number=,date=' && vitamin.inside === true && vitamin.wide <= 0, vitamin);
  await b.shot('ends-1-form-' + PART);
  await type(li('ae000002') + ' .ends-set input[type=number]', '5');
  await sleep(150);
  await tap(li('ae000002') + ' .ends-set button');
  vitamin = await until(() => row('ae000002'), (r) => r?.note);
  check('with a number it ends after that many, none counted yet', vitamin.note === '0 of 5' && vitamin.form === null && vitamin.button === 'true' && (await item('ae000002')).ends.after === 5, vitamin);
  await tap(li('ae000002') + ' label input[type=checkbox]');
  vitamin = await until(() => row('ae000002'), (r) => r?.note === '1 of 5');
  check('ticking it counts one', vitamin.note === '1 of 5' && (await item('ae000002')).ends.done === 1, vitamin);
  await tap(li('ae000002') + ' label input[type=checkbox]');
  vitamin = await until(() => row('ae000002'), (r) => r?.note === '0 of 5');
  check('and unticking takes it back', vitamin.note === '0 of 5', vitamin);
  await tap(li('ae000002') + ' button.ends');
  vitamin = await until(() => row('ae000002'), (r) => r?.form);
  check('the form opens on what is set', vitamin.form?.join() === 'number=5,date=', vitamin.form);
  await type(li('ae000002') + ' .ends-set input[type=number]', '');
  await type(li('ae000002') + ' .ends-set input[type=date]', key(away(6)));
  await sleep(150);
  await tap(li('ae000002') + ' .ends-set button');
  vitamin = await until(() => row('ae000002'), (r) => /^until/.test(r?.note ?? ''));
  check('a last day by itself reads "until" that day', vitamin.note === `until ${short(away(6))}` && (await item('ae000002')).ends.on === key(away(6)) && (await item('ae000002')).ends.after === undefined, vitamin);
  await tap(li('ae000002') + ' button.ends');
  await until(() => row('ae000002'), (r) => r?.form);
  await type(li('ae000002') + ' .ends-set input[type=date]', '');
  await sleep(150);
  await tap(li('ae000002') + ' .ends-set button');
  vitamin = await until(() => row('ae000002'), (r) => r && r.note === null && r.form === null);
  check('with both left empty it goes on until it is removed', vitamin.note === null && vitamin.button === 'false' && (await item('ae000002')).ends === undefined, vitamin);
  await tap(li('ae000003') + ' button.ends');
  await until(() => row('ae000003'), (r) => r?.form);
  await type(li('ae000003') + ' .ends-set input[type=number]', '12');
  await type(li('ae000003') + ' .ends-set input[type=date]', key(away(20)));
  await sleep(150);
  await tap(li('ae000003') + ' .ends-set button');
  const stretch = await until(() => row('ae000003'), (r) => r?.note);
  check('a reminder that repeats takes both', stretch.note === `0 of 12, until ${short(away(20))}`, stretch);

  console.log('\n== the last of a course');
  await tap(li('ae000001') + ' .doses li:nth-child(2) input');
  await until(() => row('ae000001'), (r) => /^2 of 3/.test(r?.note ?? ''));
  await tap(li('ae000001') + ' .doses li:nth-child(3) input');
  course = await until(() => row('ae000001'), (r) => /^3 of 3/.test(r?.note ?? ''));
  check('with every one taken it reads 3 of 3 and stays on the card for the day', course.note === `3 of 3, until ${short(away(4))}` && (await item('ae000001')).ends.done === 3, course);
  await tap(li('ae000001') + ' .doses li:nth-child(3) input');
  course = await until(() => row('ae000001'), (r) => /^2 of 3/.test(r?.note ?? ''));
  check('a tick made by mistake can be taken back', course.note === `2 of 3, until ${short(away(4))}`, course);
  await b.evaluate("document.querySelector('.card[data-kind=medication]').scrollIntoView({ block: 'center', inline: 'center' })");
  await sleep(300);
  await b.shot('ends-2-cards-' + PART);
  const log = readFileSync(V + '/' + COPY + '/data/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line).text);
  check('the activity log says each in words', log.includes('Set the medication "Vitamin D" to end by itself after 5 times') && log.includes('Took the end off the medication "Vitamin D": it goes on until it is removed') && log.some((text) => /^Set the reminder "Morning stretch" to end by itself after 12 times, or after /.test(text)), log.filter((text) => /end/.test(text)));

  console.log('\n== a habit');
  await b.evaluate("document.querySelector('.habit-ring[data-habit=cold01]').scrollIntoView({ block: 'center', inline: 'center' })");
  await sleep(300);
  await b.press('.habit-ring[data-habit="cold01"]');
  await until(() => b.q("Boolean($('[data-id=habit-cold01] details.edit'))"), Boolean);
  await b.evaluate("document.querySelector('[data-id=habit-cold01] details.edit').open = true");
  await sleep(300);
  const habit = () => b.q(`(() => { const h = $('[data-id=habit-cold01]'); if (!h) return null; return { note: h.querySelector('[data-ends]')?.textContent.replace(/\\s+/g, ' ').trim() ?? null, after: h.querySelector('input[type=number]')?.value ?? null, on: h.querySelector('input[type=date]')?.value ?? null, wide: document.documentElement.scrollWidth - window.innerWidth }; })()`);
  let cold = await habit();
  check('a habit has a number of days and a last day to set, both empty', cold.after === '' && cold.on === '' && cold.note === null, cold);
  await b.evaluate(`(() => { const i = document.querySelector('[data-id=habit-cold01] input[type=number]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '10'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`);
  cold = await until(habit, (h) => h?.note);
  check('with a number it says so, counting from now and not the days before', cold.note === 'Stops by itself: 0 of 10 days.' && (await api('/api/habits')).habits[0].ends.after === 10, cold);
  await type('[data-id=habit-cold01] input[type=date]', key(away(30)));
  cold = await until(habit, (h) => /until/.test(h?.note ?? ''));
  check('and with a last day, both', cold.note === `Stops by itself: 0 of 10 days, until ${short(away(30))}.` && cold.wide <= 0, cold);
  await b.evaluate("document.querySelector('[data-id=habit-cold01] [data-ends]').scrollIntoView({ block: 'center' })");
  await sleep(300);
  await b.shot('ends-3-habit-' + PART);

  console.log('\n== the hour for the day');
  /* From a page opened afresh, where the Menu is in reach. */
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  await sleep(900);
  await b.press('[data-control=menu]');
  await sleep(500);
  await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Settings')).scrollIntoView({ block: 'center' })");
  await sleep(300);
  await b.press('.menu button', 'Settings');
  const dayAt = () => b.q(`(() => { const row = $('.settings:not([data-leaving]) .row[data-setting=day-at]'); if (!row) return null; return { name: row.querySelector('strong').textContent, value: row.querySelector('input').value, section: row.closest('section').querySelector('h3').textContent, wide: document.documentElement.scrollWidth - window.innerWidth }; })()`);
  let hour = await until(dayAt, (r) => r?.value);
  check('Settings has it with the quiet hours, at nine in the morning', hour?.name === 'Things for the day' && hour.value === '09:00' && hour.section === 'Reminders and quiet hours', hour);
  await b.evaluate("document.querySelector('.settings .row[data-setting=day-at]').scrollIntoView({ block: 'center' })");
  await sleep(300);
  await type('.settings .row[data-setting=day-at] input', '10:30');
  hour = await until(dayAt, (r) => r?.value === '10:30');
  const kept = await until(() => api('/api/settings'), (s) => s.dayAt === '10:30');
  check('changing it is kept by the server', hour.value === '10:30' && kept.dayAt === '10:30' && hour.wide <= 0, [hour, kept.dayAt]);
  await b.shot('ends-4-settings-' + PART);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
