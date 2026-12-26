/* The Health screen in the browser, with a pretend model and a seeded month of training. PART=desk or PART=phone. */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + detail + ')' : ''));
};
const seen = () => (existsSync(V + '/seen-' + COPY + '.json') ? JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')) : { count: 0 });
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const key = (date) => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
const ago = (n) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - n); return key(d); };

/* A month of made-up history, written before the server first starts. */
const meds = [
  { id: 'aaaa0001', kind: 'medication', text: 'Vitamin D', time: '09:00', doneOn: ago(0) },
  { id: 'aaaa0002', kind: 'medication', text: 'Magnesium', time: '21:00' },
  { id: 'aaaa0003', kind: 'medication', text: 'Fish oil', doneOn: ago(0) },
];
const entries = [];
const splits = [['chest', 'triceps'], ['lats', 'biceps', 'traps'], ['quads', 'hamstrings', 'glutes', 'calves'], ['shoulders', 'abs']];
let n = 0;
for (let d = 26; d >= 1; d--) if (d % 2 === 1 || d % 7 === 0) entries.push({ id: 'w' + d, day: ago(d), kind: 'workout', muscles: splits[n++ % 4] });
[[24, 10, 8.5], [20, 11, 8.5], [17, 12, 8.5], [13, 12, 9], [9, 14, 9], [6, 15, 9], [2, 16, 9.5]].forEach(([d, minutes, speed]) => entries.push({ id: 'c' + d, day: ago(d), kind: 'cardio', minutes, speed }));
[[25, 83.4], [18, 83], [11, 82.6], [4, 82.1]].forEach(([d, kg]) => entries.push({ id: 'k' + d, day: ago(d), kind: 'weight', kg }));
const taken = {};
for (let d = 13; d >= 0; d--) taken[ago(d)] = ['aaaa0001', ...(d % 3 ? ['aaaa0002'] : []), ...(d % 5 ? ['aaaa0003'] : [])].filter((id) => d > 0 || id !== 'aaaa0002');
writeFileSync(V + '/' + COPY + '/data/knowledge.json', JSON.stringify(meds));
writeFileSync(V + '/' + COPY + '/data/health.json', JSON.stringify({ profile: { heightCm: 180, conditions: ['Asthma'], gymTarget: 4, cardioTarget: 2 }, entries: entries.sort((a, b) => a.day.localeCompare(b.day)), taken, since: { aaaa0001: ago(30), aaaa0002: ago(30), aaaa0003: ago(9) } }));

execSync('bash ' + V + '/start-health.sh ' + COPY);
await sleep(2500);

const fill = (b, selector, value, then) =>
  b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, ${JSON.stringify(String(value))}); i.dispatchEvent(new Event('input', { bubbles: true })); ${then === 'blur' ? 'i.blur();' : then === 'submit' ? 'i.form.requestSubmit();' : ''} })()`);
const screen = (b) =>
  b.q(`(() => { const h = $('.history.health:not([data-leaving])'); if (!h) return null; return {
    score: $('.vitality .score strong')?.textContent, word: $('.vitality .score em')?.textContent,
    parts: $$('.vitality li').map((li) => li.dataset.part + ' ' + li.querySelector('b').textContent),
    weight: $('.profile .weight strong')?.textContent, change: $$('.profile .weight > div:first-child small').map((x) => x.textContent).join(' · '), bmi: $$('.profile .weight strong')[1]?.textContent, bmiWord: $('.profile .weight > div:last-child small')?.textContent,
    spark: !!$('.spark polyline'), height: $('.profile .figures input')?.value, chips: $$('.chip').map((c) => c.firstChild.textContent),
    meds: $$('.medications li').map((li) => li.firstChild.textContent + ': ' + li.querySelector('b').textContent + ' ' + [...li.querySelectorAll('.days i')].map((i) => i.dataset.day[0]).join('')),
    week: $('.training .progress b')?.textContent, names: $$('.training .week li').map((li) => li.title.split(':')[0]), days: $$('.training .week li').map((li) => (li.dataset.trained ? 'x' : '.') + (li.dataset.today ? '*' : '')).join(''),
    charts: $$('.chart').map((c) => c.querySelector('figcaption').textContent.trim() + ': ' + c.querySelectorAll('.mark, .dot').length + ' marks, ' + (c.querySelector('.reference') ? 'start line' : 'no start line') + ', latest ' + c.querySelector('.value')?.textContent),
    lit: Object.fromEntries($$('.muscle[data-lit]').map((m) => [m.dataset.muscle, m.dataset.lit])), muscles: $$('.muscle').length,
    log: $$('.health .log li').map((li) => li.querySelector('time').textContent + ' | ' + li.querySelector('span').textContent),
    legend: $('.health .legend')?.textContent.replace(/\\s+/g, ' ').trim() ?? null, rest: $$('.chart .mark.rest').length,
    trouble: $('.health .trouble')?.textContent ?? null }; })()`);

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9711, motion: false });
    await b.open({ 'companion.voice': 'off' });
    const heart = await b.q("({ text: $('.toggles .heart')?.textContent, label: $('.toggles .heart')?.getAttribute('aria-label') })");
    check('the heart in the toolbar carries the score', /^\d+$/.test(heart.text ?? '') && /^Health: vitality \d+ of 100$/.test(heart.label ?? ''), JSON.stringify(heart));
    await b.press('.toggles .heart');
    await sleep(500);
    let s = await screen(b);
    check('pressing it opens the Health screen', s !== null);
    check('the score with a word for it, and its four parts', s.score === heart.text + ' of 100' && ['Strong', 'Steady', 'Slipping', 'Low'].includes(s.word) && s.parts.length === 4 && s.parts.every((p) => /^(training|medication|cardio|weight) \d+$/.test(p)), s.score + ' ' + s.word + ' ' + s.parts.join(', '));
    check('the profile: weight with its change, BMI with what it means, the line of weights, height and conditions', s.weight === '82.1 kg' && /▼ 1\.3 kg in 21 days/.test(s.change) && s.bmi === '25.3' && /a little over the healthy range/.test(s.bmiWord) && s.spark && s.height === '180' && s.chips.join() === 'Asthma', JSON.stringify({ weight: s.weight, change: s.change, bmi: s.bmi, bmiWord: s.bmiWord, height: s.height, chips: s.chips }));
    check('each medication with its fourteen days: taken, missed, and not counted', s.meds.length === 3 && /^Vitamin D09:00: 14 of 14 t{14}$|^Vitamin D: 14 of 14 t{14}$/.test(s.meds.find((m) => m.startsWith('Vitamin'))) && /Magnesium.*: 9 of 13 .{13}n$/.test(s.meds.find((m) => m.startsWith('Magnesium'))) && /Fish oil.*: \d+ of 10 n{4}/.test(s.meds.find((m) => m.startsWith('Fish'))), s.meds.join(' | '));
    check('the week runs Saturday to Friday, and the day marked as today is today', s.names.join() === 'Saturday,Sunday,Monday,Tuesday,Wednesday,Thursday,Friday' && s.days.replace(/[x.]/g, ' ').indexOf('*') - 1 === (new Date().getDay() + 1) % 7, s.names.join() + ' ' + s.days);
    check('this week against the target, day by day', /^\d of 4 days$/.test(s.week) && s.days.replace(/[^*]/g, '').length === 1 && s.days.replace('*', '').length === 7, s.week + ' ' + s.days);
    check('cardio as two charts, minutes and speed, each with the first session marked and the latest written out', s.charts.length === 2 && s.charts[0] === 'Minutes a day: 7 marks, start line, latest 16' && s.charts[1] === 'Speed km/h, running: 7 marks, start line, latest 9.5' && !s.legend, s.charts.join(' | '));
    check('the body map lights what was trained in the last five days, the latest brightest', s.muscles === 17 && Object.keys(s.lit).length >= 4 && Object.values(s.lit).some((v) => v === '0.8') && !Object.values(s.lit).some((v) => Number(v) <= 0), JSON.stringify(s.lit));
    check('the latest entries are listed, newest first', s.log.length === 12 && /^Yesterday \| Trained /.test(s.log[0]), s.log.slice(0, 3).join(' / '));
    await b.shot('health-desk');
    await b.evaluate("document.querySelector('.health .history-body').scrollTop = 99999");
    await sleep(200);
    await b.shot('health-desk-2');
    await b.evaluate("document.querySelector('.health .training').scrollIntoView({ block: 'start' })");
    await sleep(200);
    await b.shot('health-desk-mid');

    await b.evaluate("document.querySelector('.health .charts').scrollIntoView({ block: 'center' })");
    await sleep(200);
    const hit = await b.q("(() => { const r = $$('.chart')[0].querySelectorAll('.hit')[2].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hit.x, y: hit.y });
    await sleep(300);
    const pointed = await b.q("({ words: $('.training p.quiet[aria-live]')?.textContent, values: $$('.chart .value').map((v) => v.textContent), on: $$('.chart [data-on]').length })");
    check('pointing at a session shows its figures, in both charts at once', /12 minutes of running at 8\.5 km\/h, 1\.7 km/.test(pointed.words) && pointed.values.join() === '12,8.5' && pointed.on === 2, JSON.stringify(pointed));

    await b.evaluate("document.querySelector('.health .history-body').scrollTop = 0");
    await fill(b, '.log-weight input', '81.8', 'submit');
    await sleep(700);
    s = await screen(b);
    check('a weight typed in is logged for today', s.weight === '81.8 kg' && /^Today \| Weighed 81\.8 kg$/.test(s.log[0]) && s.trouble === null, s.weight + ' / ' + s.log[0]);
    await fill(b, '.profile .figures input', '182', 'blur');
    await sleep(700);
    s = await screen(b);
    check('changing the height changes the BMI', s.height === '182' && s.bmi === '24.7' && /in the healthy range/.test(s.bmiWord), s.height + ' ' + s.bmi + ' ' + s.bmiWord);
    await fill(b, '.profile .conditions input', 'Hay fever', 'submit');
    await sleep(700);
    check('a condition is added', (await screen(b)).chips.join() === 'Asthma,Hay fever');
    await b.press('.chip button');
    await sleep(700);
    check('and removed', (await screen(b)).chips.join() === 'Hay fever');
    await fill(b, '.log-weight input', '900', 'submit');
    await sleep(500);
    check('a weight that cannot be is not accepted by the box', (await b.q("$('.log-weight input').validity.rangeOverflow")) === true && (await screen(b)).weight === '81.8 kg');
    const refused = await fetch('http://localhost:5199/api/health/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'weight', kg: 900 }) });
    check('nor by the server, which says why', refused.status === 400 && /between 20 and 400/.test((await refused.json()).error));
    await fill(b, '.log-weight input', '', null);
    await b.evaluate("document.querySelector('.health .log button').scrollIntoView({ block: 'center' })");
    await sleep(200);
    await b.press('.health .log button', 'Remove');
    await sleep(700);
    s = await screen(b);
    check('Remove takes the latest entry out', s.weight === '82.1 kg' && !/Weighed 81\.8/.test(s.log[0]), s.log[0]);

    await api('/api/health/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'workout', muscles: ['abs', 'obliques'] }) });
    for (let i = 0; i < 30 && !/^Today \|/.test((await screen(b))?.log[0] ?? ''); i++) await sleep(100);
    s = await screen(b);
    check('something logged elsewhere shows on the open screen without a reload', /^Today \| Trained abs and obliques$/.test(s.log[0]) && s.lit.abs === '1.0' && /x\*/.test(s.days), s.log[0] + ' ' + JSON.stringify(s.lit));
    await b.key('Escape');
    await sleep(400);
    check('Escape closes it', (await screen(b)) === null);
    await b.type('legs today and ran 15 minutes at 9');
    for (let i = 0; i < 60 && (await api('/api/health')).entries.filter((e) => e.kind === 'cardio').length < 8; i++) await sleep(200);
    for (let i = 0; i < 60 && !/Logged your legs/.test(await b.q("$('.exchange')?.innerText ?? ''")); i++) await sleep(200);
    check('said to him, a workout and a run are logged in one go, and he says so', seen().count === 2 && /Logged your legs and the run/.test(await b.q("$('.exchange')?.innerText ?? ''")), JSON.stringify(seen()));
    /* A notice follows once the page has seen that the change is not in front of the user: a little under a second. */
    let toast = '';
    for (let i = 0; i < 20 && !/Logged/.test(toast); i++) { await sleep(150); toast = await b.q("$$('.toast').map((t) => t.innerText).join(' / ')"); }
    check('with the screen closed, a notice says what was logged', /Logged/.test(toast), toast);
    await b.press('.toggles .heart');
    await sleep(600);
    s = await screen(b);
    check('on the screen the entries are there, the same day\'s workout grown by the legs', s.log.slice(0, 3).some((l) => /^Today \| Trained abs, obliques, glutes, quads, hamstrings and calves$/.test(l)) && s.log.slice(0, 3).some((l) => /^Today \| 15 minutes of cardio at 9 km\/h$/.test(l)), s.log.slice(0, 3).join(' / '));
    check('the legs light up fully on the body map', ['quads', 'hamstrings', 'glutes', 'calves'].every((m) => s.lit[m] === '1.0'), JSON.stringify(s.lit));
    check('and there is an eighth cardio session on the charts', /8 marks/.test(s.charts[0]) && /latest 15/.test(s.charts[0]), s.charts[0]);
    const before = s.parts.find((p) => p.startsWith('cardio'));
    await api('/api/health/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'cardio', minutes: 5, note: 'treadmill walk' }) });
    await api('/api/health/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'cardio', minutes: 25, note: 'walk to the gym' }) });
    await sleep(700);
    s = await screen(b);
    check('two walks logged the same day add to that day\'s column, lighter, above the run, with a key to say which is which', /9 marks/.test(s.charts[0]) && s.rest === 1 && /latest 45/.test(s.charts[0]) && /latest 9$/.test(s.charts[1]) && s.legend === 'Running Walking and the rest', JSON.stringify({ charts: s.charts, rest: s.rest, legend: s.legend }));
    check('and the cardio score stays where the run left it', s.parts.find((p) => p.startsWith('cardio')) === before, before + ' -> ' + s.parts.find((p) => p.startsWith('cardio')));
    await b.evaluate("document.querySelector('.health .training').scrollIntoView({ block: 'start' })");
    await sleep(200);
    await b.shot('health-desk-3');
    await b.key('Escape');
    await sleep(400);
    for (let i = 0; i < 40 && (await b.view()).caption; i++) await sleep(250);
    await b.type('open my health');
    for (let i = 0; i < 40 && !(await screen(b)); i++) await sleep(150);
    check('"open my health" opens it, in one request', (await screen(b)) !== null && seen().said === 'open my health' && seen().count === 3, JSON.stringify(seen()));
    /* The notice in the corner sits over the close button for a few seconds, so the keyboard closes it here. */
    await b.key('Escape');
    await sleep(600);
    await b.press('.more > button');
    await sleep(400);
    if (!(await b.q("!!$('.menu')"))) console.log('menu did not open: ' + JSON.stringify(await b.q("(() => { const r = $('.more > button').getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { at: top?.className, tag: top?.tagName, health: !!$('.history.health') }; })()")));
    await b.press('.menu button', 'Health');
    await sleep(400);
    check('and it is in the Menu', (await screen(b)) !== null);
  }

  if (PART === 'phone') {
    b = await browser({ port: 9712, width: 390, height: 844, motion: false });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open({ 'companion.voice': 'off' });
    const bar = await b.q("(() => { const t = $('.tabs').getBoundingClientRect(); const h = $('.toggles .heart').getBoundingClientRect(); return { right: Math.round(h.right), top: Math.round(h.top), tabsBottom: Math.round(t.bottom), tabsTop: Math.round(t.top) }; })()");
    check('on a phone the heart sits in the toolbar\'s first row', bar.right <= 390 && bar.top === bar.tabsTop, JSON.stringify(bar));
    await b.shot('health-phone-bar');
    await b.press('.toggles .heart');
    await sleep(600);
    const wide = await b.q("(() => { const body = $('.health .history-body'); return { scrolls: body.scrollWidth - body.clientWidth, sections: $$('.health section').map((s) => Math.round(s.getBoundingClientRect().width)), over: $$('.health section *').filter((e) => e.getBoundingClientRect().right > body.getBoundingClientRect().right + 1).length }; })()");
    check('the screen stacks into one column with nothing running off the side', wide.scrolls <= 0 && wide.over === 0 && new Set(wide.sections).size === 1, JSON.stringify(wide));
    await b.shot('health-phone-1');
    for (const [name, top] of [['2', 560], ['3', 1180], ['4', 1800]]) {
      await b.evaluate("document.querySelector('.health .history-body').scrollTop = " + top);
      await sleep(200);
      await b.shot('health-phone-' + name);
    }
  }
  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
