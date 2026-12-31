/*
 * One part of a screen shown by itself when it is pointed at, and scrolling that keeps to the screen in front.
 * In the browser, with a pretend model. PART=desk or phone. COPY names a fresh copy of the app.
 */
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
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };

const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
const ago = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return key(d); };
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
/* Enough medications that their card on the day's board has more than it can show, as on the day this went wrong. */
const items = [
  ...Array.from({ length: 14 }, (_, i) => ({ id: 'aaaa00' + pad(i), kind: 'medication', text: 'Medication number ' + (i + 1), time: pad(7 + i) + ':00' })),
  ...Array.from({ length: 4 }, (_, i) => ({ id: 'bbbb000' + i, kind: 'task', text: 'Task number ' + (i + 1) })),
  ...Array.from({ length: 3 }, (_, i) => ({ id: 'cccc000' + i, kind: 'reminder', text: 'Reminder number ' + (i + 1) })),
];
const entries = [];
for (let d = 12; d >= 0; d -= 2) entries.push({ id: 'w' + d, day: ago(d), kind: 'workout', muscles: d % 4 ? ['chest', 'triceps'] : ['quads', 'glutes'] });
[[9, 10, 8.5], [5, 12, 8.5], [1, 14, 9]].forEach(([d, minutes, speed]) => entries.push({ id: 'c' + d, day: ago(d), kind: 'cardio', minutes, speed }));
[[10, 81], [2, 80.4]].forEach(([d, kg]) => entries.push({ id: 'k' + d, day: ago(d), kind: 'weight', kg }));
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify(items));
writeFileSync(V + '/' + COPY + '/data/health.json', JSON.stringify({ profile: { heightCm: 180, conditions: ['Asthma'], gymTarget: 4, cardioTarget: 2 }, entries: entries.sort((a, b) => a.day.localeCompare(b.day)), taken: {}, since: Object.fromEntries(items.filter((i) => i.kind === 'medication').map((i) => [i.id, ago(9)])) }));
const spend = [];
for (let d = 3; d >= 0; d--) spend.push({ at: new Date(Date.now() - d * 86_400_000).toISOString(), purpose: 'chat', model: 'm', fresh: 100, written5m: 0, written1h: 0, read: 900, output: 50, searches: 0, cost: 0.1 });
writeFileSync(V + '/' + COPY + '/data/usage.jsonl', spend.map((e) => JSON.stringify(e)).join('\n') + '\n');
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-focus.sh ' + COPY);
await sleep(2500);

const HEALTH = ['health-vitality', 'health-profile', 'health-medications', 'health-training', 'health-cardio', 'health-muscles', 'health-entries'];
let b;
try {
  b = PART === 'desk' ? await browser({ port: 9831, motion: false }) : await browser({ port: 9832, width: 390, height: 844, motion: false });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voice': 'off' });
  let sent = 0;
  /** Type a message and wait for its reply to be over. */
  const tell = async (words) => {
    sent++;
    /* A screen that is open covers the message box, so the message is sent without the mouse. */
    await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(80);
    await b.evaluate("document.querySelector('.composer button[type=submit]').click()");
    /* The file may be read while it is being written; such a read is simply tried again. */
    await until(async () => { try { return JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')); } catch { return {}; } }, (seen) => seen.said === words, 80, 100);
    await sleep(900);
  };
  /* What can be seen of a screen's parts, and what stands on the page besides. */
  const look = (root) =>
    b.q(`(() => {
      const front = document.querySelector(${JSON.stringify(root)});
      if (!front) return null;
      const seen = (e) => e.getClientRects().length > 0;
      const bar = document.querySelector('.focus-bar:not([data-leaving])');
      const body = front.matches('.board') ? front : front.querySelector('.history-body');
      return {
        parts: [...front.querySelectorAll('[data-region]')].filter(seen).map((e) => e.dataset.id),
        lit: document.querySelector('[data-spot]')?.dataset.id ?? null,
        bar: bar ? bar.querySelector('.tour-place').innerText.replace(/\\s+/g, ' ').trim() : null,
        chip: document.querySelector('.switches button.everything')?.title ?? null,
        tour: Boolean(document.querySelector('.tour-bar:not(.focus-bar):not([data-leaving])')),
        top: Math.round(body.scrollTop),
        others: [...body.children].filter((e) => seen(e) && !e.querySelector('[data-region]') && !e.matches('[data-region]')).length,
        wide: document.documentElement.scrollWidth <= innerWidth + 1,
      };
    })()`);
  const health = () => look('.health:not([data-leaving])');
  /* The medication list on the day's board, behind whatever screen is open. */
  const cardTop = () => b.q("(() => { const list = [...document.querySelectorAll('.card[data-card=medication] *')].find((e) => e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)); return list ? Math.round(list.scrollTop) : null; })()");

  if (PART === 'desk') {
    console.log('== scrolling keeps to the screen in front');
    await b.press('.toggles button', 'Today');
    await sleep(900);
    check('the Medication card on the day\'s board has more than it shows, and stands at its top', (await cardTop()) === 0, await cardTop());
    await tell('show health');
    let h = await until(health, (v) => v?.parts.length === 7);
    check('Health opens with all seven parts to see, and no bar', h?.parts.join() === HEALTH.join() && h.bar === null, h);
    const order = await b.q("(() => { const col = document.querySelector('.board-col'); const screen = document.querySelector('.health'); return Boolean(col && screen && (col.compareDocumentPosition(screen) & Node.DOCUMENT_POSITION_FOLLOWING)); })()");
    check('the day\'s cards are still on the page under it, ahead of the screen', order === true);
    await tell('scroll down');
    h = await until(health, (v) => v?.top > 50);
    check('"scroll down" on Health moves the Health screen', h.top > 50, h.top);
    check('and leaves the Medication card behind it where it was', (await cardTop()) === 0, await cardTop());
    await tell('scroll bottom');
    const low = (await health()).top;
    await tell('scroll top');
    h = await until(health, (v) => v?.top === 0);
    check('"to the bottom" and "to the top" move it too, and still not the card', low > h.top && h.top === 0 && (await cardTop()) === 0, low + ' then ' + h.top + ', card ' + (await cardTop()));

    console.log('\n== a part that is pointed at is shown by itself');
    await tell('point health health-cardio');
    h = await until(health, (v) => v?.parts.length === 1);
    check('"show me the cardio charts" leaves Cardio as the only part to see, lit', h.parts.join() === 'health-cardio' && h.lit === 'health-cardio' && h.others === 0, h);
    check('a bar says which part it is and offers the rest back', h.bar === 'Cardio shown by itself', h.bar);
    await b.shot('focus-cardio');
    await sleep(5200);
    h = await health();
    check('when the light goes out the part is still alone', h.parts.join() === 'health-cardio' && h.lit === null && h.bar !== null, h);
    await tell('scroll down');
    check('scrolling while a part is alone leaves the card behind untouched', (await cardTop()) === 0 && (await health()).parts.length === 1);
    await tell('point health health-medications');
    h = await until(health, (v) => v?.parts.join() === 'health-medications');
    const widths = await b.q("(() => { const p = document.querySelector('[data-id=health-medications]').getBoundingClientRect(); const body = document.querySelector('.health .history-body'); const s = getComputedStyle(body); return { part: Math.round(p.width), room: Math.round(body.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)) }; })()");
    check('pointing at another part goes straight to it, across the whole width', h.parts.join() === 'health-medications' && h.bar === 'Medications shown by itself' && Math.abs(widths.part - widths.room) <= 2, { ...h, ...widths });
    await b.shot('focus-medications');
    await b.press('.focus-bar button', 'Show everything');
    h = await until(health, (v) => v?.parts.length === 7);
    const inView = await b.q("(() => { const r = document.querySelector('[data-id=health-medications]').getBoundingClientRect(); const f = document.querySelector('.health .history-body').getBoundingClientRect(); return r.top >= f.top - 1 && r.bottom <= f.bottom + 1; })()");
    check('Show everything brings all seven back, with the part that was alone still in view', h.parts.join() === HEALTH.join() && h.bar === null && h.others >= 0 && inView, { ...h, inView });
    await tell('point health health-entries');
    await until(health, (v) => v?.parts.length === 1);
    await tell('show health');
    h = await until(health, (v) => v?.parts.length === 7);
    check('asked for the whole screen again, he brings everything back', h.parts.length === 7 && h.bar === null, h);

    console.log('\n== closing the screen');
    await tell('point health health-vitality');
    await until(health, (v) => v?.parts.length === 1);
    await b.key('Escape');
    const gone = await until(() => b.q("({ bar: Boolean(document.querySelector('.focus-bar:not([data-leaving])')), screen: Boolean(document.querySelector('.health')) })"), (v) => !v.bar && !v.screen, 40, 100);
    check('closing the screen takes the bar with it', !gone.bar && !gone.screen, gone);
    await b.press('.more > button');
    await sleep(350);
    await b.press('.menu button', 'Health');
    h = await until(health, (v) => v?.parts.length === 7);
    check('opened by hand afterwards, Health shows all of itself', h?.parts.length === 7 && h.bar === null, h);
    await b.key('Escape');
    await sleep(500);

    console.log('\n== the day\'s cards');
    const today = () => look('.board:not([data-leaving])');
    await tell('point today today-task');
    let t = await until(today, (v) => v?.parts.length === 1);
    check('a card pointed at is the only card left on the board, with the way back among the cards\' switches', t.parts.join() === 'today-task' && t.bar === null && /^Tasks is shown by itself/.test(t.chip ?? ''), t);
    const clear = await b.q("(() => { const box = document.querySelector('.composer').getBoundingClientRect(); return [...document.querySelectorAll('.tour-bar')].every((e) => e.getBoundingClientRect().bottom <= box.top || e.getBoundingClientRect().top >= box.bottom); })()");
    check('nothing lies over the message box meanwhile', clear === true);
    await b.shot('focus-today-tasks');
    await tell('point today aaaa0003');
    t = await until(today, (v) => v?.parts.join() === 'today-medication');
    check('a medication pointed at shows the Medication card by itself, with that row lit', t.parts.join() === 'today-medication' && t.lit === 'aaaa0003' && /^Medication is shown by itself/.test(t.chip ?? ''), t);
    await b.press('.switches button', 'Show everything');
    t = await until(today, (v) => v?.parts.length >= 4);
    check('Show everything brings the cards back, and takes itself away', t.parts.length >= 4 && t.chip === null, t);

    console.log('\n== several cards shown together');
    const seenNow = () => JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
    const board = () => b.q("({ off: JSON.parse(localStorage.getItem('companion.hiddenCards') ?? '[]'), folded: [...document.querySelectorAll('.card[data-folded]')].map((c) => c.dataset.card), rows: Object.fromEntries([...document.querySelectorAll('.board .card[data-kind]')].map((c) => [c.dataset.card, [...c.querySelectorAll('li')].filter((e) => e.getClientRects().length > 0).length])) })");
    await tell('parts today today-task,today-medication');
    t = await until(today, (v) => v?.parts.length === 2);
    check('"just my medications and my tasks" leaves those two cards and puts the others away', t.parts.join() === 'today-medication,today-task' && t.bar === null && /^Medication and Tasks are shown by themselves\. Bring the other cards back\.$/.test(t.chip ?? ''), t);
    check('the two stand side by side, each in its own column', await b.q("(() => { const m = document.querySelector('[data-card=medication]').getBoundingClientRect(); const k = document.querySelector('[data-card=task]').getBoundingClientRect(); return m.right <= k.left + 1 && m.width > 150 && k.width > 150; })()"));
    await b.shot('focus-today-two');
    await tell('hello');
    check('his next message is stamped with which cards are shown by themselves', /on their screen only Medication \(today-medication\) and Tasks \(today-task\) are shown, the rest of that screen put away/.test(seenNow().stamp), seenNow().stamp);
    t = await today();
    check('talking on leaves the two as they are', t.parts.join() === 'today-medication,today-task', t);
    await tell('parts today today-reminder,today-task,today-medication');
    t = await until(today, (v) => v?.parts.length === 3);
    check('asked for the reminders too, he shows the three, with their names on the way back', t.parts.join() === 'today-medication,today-task,today-reminder' && /^Medication, Tasks and Reminders are shown by themselves/.test(t.chip ?? ''), t);
    await b.press('.switches button', 'Tasks');
    /* The page notices within a moment that one of them has gone. */
    t = await until(today, (v) => v?.parts.length === 2 && /^Medication and Reminders/.test(v.chip ?? ''), 40, 150);
    check('a card of them switched off by hand goes, and the other two stay by themselves', t.parts.join() === 'today-medication,today-reminder' && /^Medication and Reminders are shown by themselves/.test(t.chip ?? ''), t);
    const away = () => b.q("[...document.querySelectorAll('.switches button[data-away]')].map((e) => e.textContent.trim())");
    check('the switches of the cards put away are drawn as not showing, and say what a press does', (await away()).includes('Date') && !(await away()).includes('Medication') && !(await away()).includes('Tasks') && /^Put away for now/.test(await b.q("document.querySelector('.switches button[data-away]').title")), await away());
    await b.press('.switches button', 'Date');
    t = await until(today, (v) => v?.parts.length === 3);
    check('pressing the last of those brings its card back and switches nothing off; with no card left put away, the way back goes', t.parts.join() === 'today-date,today-medication,today-reminder' && t.chip === null && (await away()).length === 0 && (await b.q("localStorage.getItem('companion.hiddenCards')")) === '["task"]', { ...t, away: await away() });
    await tell('point today today-task');
    t = await until(today, (v) => v?.parts.join() === 'today-task');
    let s = await board();
    check('a card that was switched off is switched on again when he is asked to show it, and is the only one', t.parts.join() === 'today-task' && s.off.length === 0 && s.rows.task === 4, { ...t, ...s });
    await b.press('.switches button', 'Show everything');
    await until(today, (v) => v?.parts.length >= 4);
    await b.press('[data-card=reminder] .fold');
    await b.press('.switches button', 'Medication');
    s = await until(board, (v) => v.folded.join() === 'reminder' && v.off.join() === 'medication', 30, 100);
    check('(the Reminders card is folded down by hand, and the Medication card switched off)', s.folded.join() === 'reminder' && s.off.join() === 'medication' && s.rows.reminder === 0, s);
    await tell('point today today-reminder');
    t = await until(today, (v) => v?.parts.join() === 'today-reminder');
    s = await until(board, (v) => v.rows.reminder === 3, 30, 100);
    check('a card folded down to its heading is opened when he is asked to show it', t.parts.join() === 'today-reminder' && s.folded.length === 0 && s.rows.reminder === 3, { ...t, ...s });
    await tell('parts today today-medication,today-reminder');
    t = await until(today, (v) => v?.parts.join() === 'today-medication,today-reminder');
    s = await board();
    check('asked for two cards of which one was switched off, he switches it on and shows both', t.parts.join() === 'today-medication,today-reminder' && s.off.length === 0, { ...t, ...s });
    await b.press('.switches button', 'Tasks');
    t = await until(today, (v) => v?.parts.length === 3);
    check('the switch of a card put away brings it back beside the two, and the rest stay away', t.parts.join() === 'today-medication,today-task,today-reminder' && /^Medication, Tasks and Reminders are shown by themselves/.test(t.chip ?? '') && (await away()).includes('Date') && !(await away()).includes('Tasks') && (await board()).off.length === 0, { ...t, away: await away() });
    await tell('show today');
    t = await until(today, (v) => v?.parts.length >= 4);
    check('asked for all the cards again, he brings them back, and the way back goes', t.parts.length === 4 && t.chip === null, t);
    await tell('hello');
    check('and the next message says nothing of cards put away', !/put away/.test(seenNow().stamp), seenNow().stamp);

    console.log('\n== several parts of a screen');
    await tell('parts health health-profile,health-medications');
    h = await until(health, (v) => v?.parts.length === 2);
    const halves = await b.q("(() => { const p = document.querySelector('[data-id=health-profile]').getBoundingClientRect(); const m = document.querySelector('[data-id=health-medications]').getBoundingClientRect(); return { profile: Math.round(p.width), medications: Math.round(m.width), beside: p.right <= m.left + 1 }; })()");
    check('two parts of Health are shown together, and a bar names both', h?.parts.join() === 'health-profile,health-medications' && h.bar === 'Profile and Medications shown by themselves' && h.others === 0, h);
    check('two that share a row keep their halves of it', halves.beside && Math.abs(halves.profile - halves.medications) <= 2, halves);
    await b.shot('focus-health-two');
    await tell('parts health health-vitality,health-cardio,health-entries');
    h = await until(health, (v) => v?.parts.length === 3);
    check('three parts from different rows are shown, in the order of the screen', h?.parts.join() === 'health-vitality,health-cardio,health-entries' && h.bar === 'Vitality, Cardio and Latest entries shown by themselves', h);
    await b.press('.focus-bar button', 'Show everything');
    h = await until(health, (v) => v?.parts.length === 7);
    check('Show everything brings all seven back', h?.parts.join() === HEALTH.join() && h.bar === null, h);
    await b.key('Escape');
    await sleep(500);

    console.log('\n== a tour');
    await tell('tour health');
    const steps = [];
    for (let i = 0; i < 400; i++) {
      const s = await health();
      if (s?.lit && s.tour) steps.push(s);
      if (steps.length > 20 && s && !s.tour) break;
      await sleep(100);
    }
    const visited = [...new Set(steps.map((s) => s.lit))];
    const wrong = steps.filter((s) => s.parts.join() !== s.lit);
    check('on a tour each part is alone while it is spoken of', visited.join() === HEALTH.join() && wrong.length === 0, visited.join(' ') + ' / ' + wrong.length + ' of ' + steps.length + ' out of step' + (wrong[0] ? ' e.g. ' + JSON.stringify(wrong[0]) : ''));
    check('the tour\'s own bar is the only one shown meanwhile', steps.every((s) => s.bar === null), steps.find((s) => s.bar)?.bar);
    /* Without a voice the telling takes as long as the reading does; the tour is ended here the way a user would end it. */
    if ((await health())?.tour) await b.press('.tour-bar:not(.focus-bar) button', 'Stop');
    h = await until(health, (v) => v && !v.tour && v.parts.length === 7, 80, 150);
    check('when the tour is over everything is back', h?.parts.length === 7 && h.bar === null && h.lit === null, h);

    console.log('\n== a screen with one part, and a control that was put away');
    await tell('point usage usage-totals');
    const usage = await until(() => b.q("(() => { const u = document.querySelector('.usage:not([data-leaving])'); return u ? { days: [...u.querySelectorAll('[data-id^=usage-2]')].filter((e) => e.getClientRects().length > 0).length, lit: document.querySelector('[data-spot]')?.dataset.id ?? null, bar: Boolean(document.querySelector('.focus-bar:not([data-leaving])')) } : null; })()"), (v) => v?.lit === 'usage-totals');
    check('where a screen has a single part, nothing is put away for it', usage?.lit === 'usage-totals' && usage.days >= 3 && !usage.bar, usage);
    await tell('point guitar guitar-progress');
    const guitar = () => look('.guitar:not([data-leaving])');
    let g = await until(guitar, (v) => v?.parts.length === 1);
    check('Progress is alone on the Guitar screen', g?.parts.join() === 'guitar-progress', g);
    await tell('press guitar-check-chord Am');
    g = await until(guitar, (v) => v?.parts.length > 1);
    const seen = JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8'));
    const chord = await b.q("(() => { const c = document.querySelector('[data-control=guitar-check-chord]'); return c ? (c.value ?? c.querySelector('[aria-checked=true]')?.textContent ?? null) : null; })()");
    check('a control in a part that was put away can still be worked, and brings the screen back', g?.parts.length === 7 && g.bar === null && /Am/.test(String(chord)) && /Set .*Am/.test(seen.given), { parts: g?.parts.length, chord, given: seen.given });
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }

  if (PART === 'phone') {
    await tell('point health health-cardio');
    let h = await until(health, (v) => v?.parts.length === 1);
    check('phone: Cardio is the only part to see', h?.parts.join() === 'health-cardio' && h.bar === 'Cardio shown by itself', h);
    const bar = await b.q("(() => { const e = document.querySelector('.focus-bar'); const r = e.getBoundingClientRect(); const place = e.querySelector('.tour-place'); return { left: Math.round(r.left), right: Math.round(r.right), w: innerWidth, h: Math.round(r.height), cut: place.scrollWidth > place.clientWidth + 1 }; })()");
    check('phone: the bar fits the screen on one line and nothing spills off the side', h.wide && bar.left >= 0 && bar.right <= bar.w && bar.h < 60 && !bar.cut, bar);
    await b.shot('focus-phone-cardio');
    await b.press('.focus-bar button', 'Show everything');
    h = await until(health, (v) => v?.parts.length === 7);
    check('phone: Show everything brings the rest back', h?.parts.length === 7 && h.bar === null, h);
    await tell('scroll down');
    h = await until(health, (v) => v?.top > 50);
    check('phone: scrolling moves the Health screen', h.top > 50, h.top);
    await b.key('Escape');
    await sleep(500);
    await tell('point today today-task');
    const t = await until(() => look('.board:not([data-leaving])'), (v) => v?.parts.length === 1);
    check('phone: a card pointed at is the only one in the row, with the way back among the switches', t?.parts.join() === 'today-task' && t.wide && t.chip !== null && t.bar === null, t);
    await b.shot('focus-phone-today');
    await tell('parts today today-task,today-reminder');
    const two = await until(() => look('.board:not([data-leaving])'), (v) => v?.parts.length === 2);
    check('phone: two cards asked for are the only two in the row', two?.parts.join() === 'today-task,today-reminder' && two.wide && /^Tasks and Reminders are shown by themselves/.test(two.chip ?? ''), two);
    await b.shot('focus-phone-two');
    await b.key('Escape');
    await tell('parts health health-vitality,health-cardio');
    h = await until(health, (v) => v?.parts.length === 2);
    const strip = await b.q("(() => { const e = document.querySelector('.focus-bar'); const r = e.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), w: innerWidth, h: Math.round(r.height) }; })()");
    check('phone: two parts of Health are shown, and the bar that names both stays on the screen', h?.parts.join() === 'health-vitality,health-cardio' && h.wide && strip.left >= 0 && strip.right <= strip.w && strip.h < 60, { ...h, ...strip });
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
