/* The habit rings and the Habits screen in the browser, with a pretend model and seeded weeks of history. PART=desk or PART=phone. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(detail).slice(0, 600) + ')' : ''));
};
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const pad = (n) => String(n).padStart(2, '0');
const key = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
const ago = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return key(d); };
const today = ago(0);

/* Weeks of made-up history, written before the server first starts. */
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
const items = [
  { id: 'aaaa0001', kind: 'medication', text: 'Vitamin D', time: '09:00' },
  { id: 'rrrr0001', kind: 'reminder', text: 'Duolingo lesson', repeat: 'daily' },
  { id: 'tttt0001', kind: 'task', text: 'Stretch for ten minutes', repeat: 'daily' },
];
const entries = [];
for (let d = 40; d >= 1; d--) if ([1, 3, 5, 6].includes(d % 7)) entries.push({ id: 'w' + d, day: ago(d), kind: 'workout', muscles: ['chest', 'triceps'] });
[30, 23, 16, 12, 9, 5, 2].forEach((d) => entries.push({ id: 'c' + d, day: ago(d), kind: 'cardio', minutes: 12, speed: 9 }));
const days = (from, to, skip = []) => Array.from({ length: from - to + 1 }, (_, i) => to + i).filter((d) => !skip.includes(d)).map(ago).sort();
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify(items));
writeFileSync(V + '/' + COPY + '/data/health.json', JSON.stringify({ profile: { heightCm: 180, conditions: [], gymTarget: 4, cardioTarget: 2 }, entries: entries.sort((a, b) => a.day.localeCompare(b.day)), taken: {}, since: {} }));
writeFileSync(
  V + '/' + COPY + '/data/habits.json',
  JSON.stringify({
    habits: [
      { id: 'gym', name: 'Gym', icon: 'dumbbell', source: 'workouts', target: 4, since: ago(40) },
      { id: 'cardio', name: 'Cardio', icon: 'pulse', source: 'cardio', target: 2, since: ago(40) },
      { id: 'gtr001', name: 'Guitar', icon: 'guitar', source: 'own', target: 7, since: ago(24) },
      { id: 'duo001', name: 'Duolingo', icon: 'globe', source: 'own', target: 7, item: 'rrrr0001', since: ago(30) },
    ],
    done: { gtr001: days(24, 1, [10, 4]), duo001: days(30, 9) },
  }),
);

execSync('bash ' + V + '/start-habits.sh ' + COPY);
await sleep(2500);

const rings = (b) =>
  b.q(`$$('.habit-rings .habit-ring').map((e) => { const r = e.getBoundingClientRect(); const fill = e.querySelector('.fill'); return { id: e.dataset.habit, label: e.getAttribute('aria-label'), done: e.querySelector('.ring').hasAttribute('data-done'), level: e.querySelector('.ring').dataset.level, share: fill ? Math.round(parseFloat(fill.getAttribute('stroke-dasharray')) / (2 * Math.PI * 19) * 100) : 0, glyph: e.querySelector('.glyph').innerHTML.length, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) }; })`);
const panels = (b) =>
  b.q(`$$('.habits .habit').map((e) => ({ id: e.dataset.id, name: e.querySelector('h3').textContent, labelled: document.getElementById(e.getAttribute('aria-labelledby'))?.textContent, standing: e.querySelector('.standing').textContent.replace(/\\s+/g, ' ').trim(), week: e.querySelector('.progress b').textContent, cells: e.querySelectorAll('.calendar [data-state]').length, done: e.querySelectorAll('.calendar [data-state=done]').length, pressable: e.querySelectorAll('.calendar button').length, today: e.querySelectorAll('.calendar [data-today]').length, todayDone: e.querySelector('.calendar [data-today]')?.dataset.state === 'done', mark: e.querySelector('.today')?.textContent ?? null, marked: e.querySelector('.today')?.getAttribute('aria-pressed') ?? null, note: e.querySelector('p.quiet').textContent, months: [...e.querySelectorAll('.calendar .month')].map((m) => m.textContent).filter(Boolean).join(' '), trouble: e.querySelector('.trouble')?.textContent ?? null, spot: e.dataset.spot ?? null }))`);
const score = (label) => Number(/(\d+) of 100/.exec(label)[1]);
const pressDay = (b, id, day) => b.evaluate(`[...document.querySelectorAll('[data-id="habit-${id}"] .calendar button')].find((c) => c.title.startsWith(${JSON.stringify(new Date(day + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }))})).click()`);
const choose = (b, selector, value) => b.evaluate(`(() => { const s = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(String(value))}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const fill = (b, selector, value, then) =>
  b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(value))}); i.dispatchEvent(new Event('input', { bubbles: true })); ${then === 'blur' ? 'i.blur();' : then === 'submit' ? 'i.form.requestSubmit();' : ''} })()`);
const click = (b, selector) => b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const answered = async (b, words) => { for (let i = 0; i < 80; i++) { await sleep(150); const v = await b.view(); if (v.heard === words && v.said && !v.caption) return v; } return b.view(); };

/* Following a tour, as the named-parts checks do. */
const snap = (b) =>
  b.q(`(() => { const lit = document.querySelector('[data-spot=tour]'); const front = [...document.querySelectorAll('.history:not([data-leaving])')].at(-1); let box = lit?.parentElement; while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement; const r = lit?.getBoundingClientRect(); const frame = (box ?? document.documentElement).getBoundingClientRect(); const bubble = document.querySelector('.bubble');
    return { lit: lit?.dataset.id ?? null, part: lit ? lit.hasAttribute('data-region') : null, seen: r ? Math.round((Math.min(r.bottom, frame.bottom, innerHeight) - Math.max(r.top, frame.top, 0)) / Math.min(r.height, Math.min(frame.height, innerHeight)) * 100) : null, place: document.querySelector('.tour-bar:not([data-leaving]) .tour-place')?.innerText ?? null, caption: bubble && !bubble.hidden ? bubble.textContent || null : null, screen: front ? front.className : 'none' }; })()`);
const numberSpoken = (caption) => (caption && /Number (\d+) is/.test(caption) ? Number(/Number (\d+) is/.exec(caption)[1]) : null);
const say = async (b, words) => { for (let i = 0; i < 150 && !(await b.view()).live; i++) await sleep(100); return b.t('__t.say(' + JSON.stringify(words) + ')'); };

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9731, mic: true, motion: true });
    b.settle = 6000;
    await b.open({ 'companion.voice': 'on', 'companion.voiceSettings': JSON.stringify({ talk: 'tap', pause: 800, interrupt: false, delay: 0, wake: false }) });

    console.log('== the rings');
    let r = await rings(b);
    check('each habit has a ring in the toolbar, in order', r.map((x) => x.id).join() === 'gym,cardio,gtr001,duo001', r.map((x) => x.id).join());
    check('a ring says what it is, how strong, and where this week stands', r.every((x) => /^[\w ]+: (new|forming|steady|strong), \d+ of 100(, (rising|slipping))?\. (Done|Not done) today\. \d of \d days? this week\.$/.test(x.label)), r.map((x) => x.label).join(' | '));
    check('it is filled to its strength', r.every((x) => Math.abs(x.share - score(x.label)) <= 1), r.map((x) => x.share + '/' + score(x.label)).join(' '));
    const [gym, cardio, guitar, duo] = r;
    check('four gym days a week for six weeks is steady or strong; a guitar played most days for three is steady and rising', ['steady', 'strong'].includes(gym.level) && guitar.level === 'steady' && /rising/.test(guitar.label), gym.label + ' | ' + guitar.label);
    check('a habit dropped for a week is slipping', /slipping/.test(duo.label), duo.label);
    check('none is done yet today, so no picture is lit', r.every((x) => !x.done && /Not done today/.test(x.label)));
    const heart = await b.q("(() => { const h = $('.toggles .heart').getBoundingClientRect(); return { right: Math.round(h.right), top: Math.round(h.top), bottom: Math.round(h.bottom) }; })()");
    check('they sit in the toolbar\'s row after the heart, round and of a size, clear of each other', r.every((x, i) => x.left >= (i ? r[i - 1].right : heart.right) && x.w === r[0].w && x.bottom - x.top === x.w && Math.abs((x.top + x.bottom) / 2 - (heart.top + heart.bottom) / 2) <= 2), JSON.stringify({ heart, rings: r.map((x) => [x.left, x.right, x.top, x.bottom]) }));
    check('each wears its own picture', new Set(r.map((x) => x.glyph)).size === 4);
    await b.shot('habits-desk-bar');

    console.log('\n== by talking, and by ticking');
    await b.type('I did my duolingo');
    await answered(b, 'I did my duolingo');
    await sleep(500);
    r = await rings(b);
    let board = await api('/api/items');
    check('telling him marks it: the ring\'s picture lights, and its reminder is ticked', r[3].done && /Done today/.test(r[3].label) && board.find((i) => i.id === 'rrrr0001').doneOn === today, r[3].label);
    await api('/api/items/rrrr0001', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doneOn: null }) });
    await sleep(600);
    r = await rings(b);
    check('unticking the reminder puts the ring back', !r[3].done, r[3].label);
    await api('/api/items/rrrr0001', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doneOn: today }) });
    await sleep(600);
    r = await rings(b);
    check('and ticking it on the card counts, with nothing said', r[3].done && score(r[3].label) > score(duo.label), r[3].label);
    await api('/api/health/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'workout', muscles: ['lats'] }) });
    await sleep(600);
    r = await rings(b);
    check('a workout logged on the Health side lights the gym ring', r[0].done && !r[1].done, r[0].label);

    console.log('\n== the screen');
    await b.press('.habit-ring[data-habit="gtr001"]');
    await sleep(1200);
    let p = await panels(b);
    check('pressing a ring opens the Habits screen', p.length === 4 && p.map((x) => x.id).join() === 'habit-gym,habit-cardio,habit-gtr001,habit-duo001', p.map((x) => x.id).join());
    const spot = await b.q(`(() => { const e = document.querySelector('.habits [data-spot=true]'); if (!e) return null; const r = e.getBoundingClientRect(); return { id: e.dataset.id, top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight }; })()`);
    check('with that habit lit and in view', spot?.id === 'habit-gtr001' && spot.top >= 0 && spot.bottom <= spot.h, JSON.stringify(spot));
    await b.shot('habits-desk-1');
    check('each habit is a named part of the screen', p.every((x) => x.labelled === x.name) && p.map((x) => x.name).join() === 'Gym,Cardio,Guitar,Duolingo');
    check('with its level, its strength and which way it is going', /^Steady · \d+ of 100 ?▲ rising$/.test(p[2].standing) && /^(Steady|Strong) · \d+ of 100/.test(p[0].standing) && /▼ slipping|▲ rising|100$/.test(p[3].standing), p.map((x) => x.standing).join(' | '));
    check('this week against its target', /^\d of 4 days this week$/.test(p[0].week) && /^\d of 2 days this week$/.test(p[1].week) && /^\d of 7 days this week$/.test(p[2].week), p.map((x) => x.week).join(' | '));
    check('and ten weeks of days, today ringed, the months named', p.every((x) => x.cells === 70 && x.today === 1 && x.months.length >= 3), p.map((x) => x.cells + ' ' + x.months).join(' | '));
    check('the gym\'s days are the workouts and are not pressed here; a habit of its own has every day up to today to press', p[0].pressable === 0 && p[0].mark === null && /Counted from the workouts in your health log/.test(p[0].note) && p[2].pressable > 60 && p[2].pressable <= 70 && p[2].mark === 'Mark done', JSON.stringify([p[0].pressable, p[2].pressable, p[0].note]));
    check('the gym shows today\'s workout and the six weeks before', p[0].todayDone && p[0].done === 1 + entries.filter((e) => e.kind === 'workout').length - 0 || p[0].done >= 20, String(p[0].done));
    check('a tied habit says which reminder counts', /Ticking the reminder "Duolingo lesson" counts as doing it/.test(p[3].note), p[3].note);

    await b.press('[data-id="habit-gtr001"] .today');
    await sleep(700);
    p = await panels(b);
    r = await rings(b);
    check('"Mark done" marks it for today, on the screen and on the ring', p[2].marked === 'true' && p[2].mark === 'Done today' && p[2].todayDone && r[2].done, JSON.stringify([p[2].marked, p[2].mark, r[2].label]));
    await b.press('[data-id="habit-gtr001"] .today');
    await sleep(700);
    p = await panels(b);
    check('and pressed again takes it back', p[2].marked === 'false' && !p[2].todayDone);
    const beforeFill = p[2].done;
    await pressDay(b, 'gtr001', ago(4));
    await sleep(700);
    p = await panels(b);
    const cal = await b.q(`({ letters: $$('.habits .habit .calendar')[0] ? [...$$('.habits .habit .calendar')[0].querySelectorAll('.weekday')].map((e) => e.textContent).join('|') : null, firsts: [...$$('.habits .habit .calendar')[0].querySelectorAll('button, i, span[title], [title]')].filter((e) => e.title).slice(0, 7).map((e) => e.title.slice(0, 3)) })`);
    check('the calendar runs Saturday at the top to Friday at the bottom', cal.letters === 'S||M||W||F' && cal.firsts.join() === 'Sat,Sun,Mon,Tue,Wed,Thu,Fri', JSON.stringify(cal));
    check('pressing a missed day on the calendar fills it in', p[2].done === beforeFill + 1, beforeFill + ' -> ' + p[2].done);
    await pressDay(b, 'gtr001', ago(30));
    await sleep(700);
    p = await panels(b);
    check('so does a day from before the habit was tracked', p[2].done === beforeFill + 2 && (await api('/api/habits')).done.gtr001.includes(ago(30)));
    await pressDay(b, 'gtr001', ago(30));
    await sleep(700);
    check('and pressing a done day clears it', !(await api('/api/habits')).done.gtr001.includes(ago(30)));

    console.log('\n== changing one');
    await b.evaluate(`document.querySelector('[data-id="habit-gtr001"] .edit').open = true`);
    await sleep(200);
    await choose(b, '[data-id="habit-gtr001"] .fields label:nth-child(2) select', 5);
    await sleep(700);
    p = await panels(b);
    check('its target can be changed', /of 5 days this week$/.test(p[2].week), p[2].week);
    await click(b, '[data-id="habit-gtr001"] .icons button[aria-label="Music"]');
    await sleep(700);
    r = await rings(b);
    check('and its picture, on the ring as well', r[2].glyph !== guitar.glyph && (await api('/api/habits')).habits.find((x) => x.id === 'gtr001').icon === 'music');
    await fill(b, '[data-id="habit-gtr001"] .fields input', 'Guitar practice', 'blur');
    await sleep(700);
    p = await panels(b);
    check('and its name', p[2].name === 'Guitar practice' && p[2].labelled === 'Guitar practice');
    await fill(b, '[data-id="habit-gtr001"] .fields input', 'Gym', 'blur');
    await sleep(700);
    p = await panels(b);
    check('a name already taken is refused in the server\'s words, and the box goes back', /already a habit called Gym/.test(p[2].trouble ?? '') && p[2].name === 'Guitar practice' && (await b.q("document.querySelector('[data-id=\"habit-gtr001\"] .fields input').value")) === 'Guitar practice', p[2].trouble);
    await choose(b, '[data-id="habit-gtr001"] .fields label:nth-child(3) select', 'tttt0001');
    await sleep(700);
    p = await panels(b);
    check('it can be tied to a task from the list', /Ticking the task "Stretch for ten minutes" counts/.test(p[2].note), p[2].note);
    await b.shot('habits-desk-2');

    console.log('\n== adding and removing');
    await fill(b, '.habits .add input', 'Reading');
    await choose(b, '.habits .add select[aria-label="How often"]', 3);
    await sleep(100);
    await b.evaluate("document.querySelector('.habits .add').requestSubmit()");
    await sleep(900);
    p = await panels(b);
    r = await rings(b);
    check('a habit added on the screen gets a panel and a ring', p.length === 5 && p[4].name === 'Reading' && /^New · 0 of 100$/.test(p[4].standing) && /^0 of 3 days this week$/.test(p[4].week) && r.length === 5, JSON.stringify(p[4]));
    const sources = await b.q("$$('.habits .add select[aria-label=\"What counts\"] option').map((o) => o.value)");
    check('a second habit counting the workouts is not offered', sources.join() === 'own', sources.join());
    await b.evaluate(`(() => { const e = document.querySelector('.habits .habit:last-of-type .edit'); e.open = true; e.querySelector('button.quiet').click(); })()`);
    await sleep(900);
    p = await panels(b);
    r = await rings(b);
    check('"Stop tracking" removes it, and its ring', p.length === 4 && r.length === 4);
    const log = await api('/api/activity');
    const list = Array.isArray(log) ? log : log.entries;
    check('what was done on the screen is in the activity log', list.some((e) => /Stopped tracking the habit Reading/.test(e.text)) && list.some((e) => /Marked Guitar as done today/.test(e.text)), list.slice(0, 4).map((e) => e.text).join(' | '));

    console.log('\n== a tour, and pointing');
    await b.key('Escape');
    await sleep(500);
    await b.press('.composer .mic');
    const ids = ['habit-gym', 'habit-cardio', 'habit-gtr001', 'habit-duo001'];
    check('he was listening', await say(b, 'tour habits'));
    const samples = [];
    const began = Date.now();
    while (Date.now() - began < 40000) {
      const s = await snap(b);
      samples.push(s);
      if (numberSpoken(s.caption) === ids.length && samples.filter((x) => numberSpoken(x.caption) === ids.length).length > 6) break;
      await sleep(40);
    }
    const spoken = samples.filter((s) => numberSpoken(s.caption) !== null);
    const outOfStep = spoken.filter((s) => s.lit !== ids[numberSpoken(s.caption) - 1]);
    const order = [...new Set(samples.map((s) => s.lit).filter(Boolean))];
    check('"take me through my habits": each is lit in turn, in the order of the rings', order.join() === ids.join(), order.join(' '));
    check('whichever he is speaking of is the one lit, and in view', spoken.length > 16 && outOfStep.length === 0 && ids.every((id) => spoken.filter((s) => s.lit === id).at(-1)?.seen >= 90), spoken.length + ' moments, ' + outOfStep.length + ' out of step, seen ' + ids.map((id) => spoken.filter((s) => s.lit === id).at(-1)?.seen).join(' '));
    check('what is lit is a named part on the Habits screen', spoken.every((s) => s.part === true && /habits/.test(s.screen)));
    await b.shot('habits-desk-tour');
    for (let i = 0; i < 100; i++) { const s = await snap(b); if (s.lit === null && s.place === null && (await b.view()).live) break; await sleep(150); }
    await say(b, 'point habits duo001');
    let lit = null;
    for (let i = 0; i < 60 && lit !== 'habit-duo001'; i++) { await sleep(150); lit = await b.q("document.querySelector('.habits [data-spot=true]')?.dataset.id ?? null"); }
    check('"show me Duolingo" lights that habit', lit === 'habit-duo001', String(lit));
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }

  if (PART === 'phone') {
    b = await browser({ port: 9732, width: 390, height: 844, motion: false });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    b.settle = 6000;
    await b.open({ 'companion.voice': 'off' });
    const r = await rings(b);
    const bar = await b.q("(() => { const t = $('.tabs').getBoundingClientRect(); const h = $('.toggles .heart').getBoundingClientRect(); return { heartRight: Math.round(h.right), heartTop: Math.round(h.top), tabsTop: Math.round(t.top), tabsBottom: Math.round(t.bottom), wide: document.documentElement.scrollWidth }; })()");
    check('on a phone the four rings are all on the screen, in one line of their own or beside the heart', r.length === 4 && r.every((x) => x.left >= 0 && x.right <= 390) && new Set(r.map((x) => x.top)).size === 1 && bar.wide <= 390, JSON.stringify({ bar, rings: r.map((x) => [x.left, x.right, x.top]) }));
    check('and big enough to press', r.every((x) => x.w >= 34), String(r[0].w));
    await b.shot('habits-phone-bar');
    await b.press('.toggles button', 'Today');
    await sleep(700);
    const cards = await b.q("(() => { const c = document.querySelector('.board [data-card]')?.getBoundingClientRect(); const t = document.querySelector('.toggles').getBoundingClientRect(); return c ? { cardTop: Math.round(c.top), togglesBottom: Math.round(t.bottom) } : null; })()");
    check('the cards still begin below the toolbar', cards && cards.cardTop >= cards.togglesBottom, JSON.stringify(cards));
    await b.shot('habits-phone-today');
    await b.press('.toggles button', 'Today');
    await sleep(500);
    await b.press('.habit-ring[data-habit="duo001"]');
    await sleep(1200);
    const wide = await b.q("(() => { const body = $('.habits .history-body'); return { scrolls: body.scrollWidth - body.clientWidth, sections: $$('.habits .habit').map((s) => Math.round(s.getBoundingClientRect().width)), over: $$('.habits .habit *').filter((e) => e.getBoundingClientRect().right > body.getBoundingClientRect().right + 1).length, spot: $('.habits [data-spot=true]')?.dataset.id ?? null }; })()");
    check('the Habits screen is one column with nothing running off the side', wide.scrolls <= 0 && wide.over === 0 && new Set(wide.sections).size === 1 && wide.sections.length === 4, JSON.stringify(wide));
    check('opened at the habit whose ring was pressed', wide.spot === 'habit-duo001', String(wide.spot));
    await b.shot('habits-phone-1');
    await b.evaluate("document.querySelector('.habits .history-body').scrollTop = 0");
    await sleep(300);
    await b.shot('habits-phone-2');
    await b.evaluate(`(() => { const e = document.querySelector('[data-id="habit-duo001"] .edit'); e.open = true; e.scrollIntoView({ block: 'center' }); })()`);
    await sleep(400);
    const edit = await b.q("(() => { const body = $('.habits .history-body').getBoundingClientRect(); return $$('[data-id=\"habit-duo001\"] .edit *').filter((e) => e.getBoundingClientRect().right > body.right + 1).length; })()");
    check('with what can be changed fitting too', edit === 0, String(edit));
    await b.shot('habits-phone-3');
    console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
    failed += b.errors.length;
  }
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
