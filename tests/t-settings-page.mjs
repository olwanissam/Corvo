/* The Settings screen in the browser: a model for each kind of work, picked from a list and kept by the server. PART=desk or phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 800) + ')' : ''));
};
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

const view = (b) =>
  b.q(`(() => {
    const s = $('.settings:not([data-leaving])');
    if (!s) return null;
    const panel = s.querySelector('.history-panel').getBoundingClientRect();
    const body = s.querySelector('.history-body');
    return {
      box: { left: Math.round(panel.left), right: Math.round(panel.right) },
      over: body.scrollWidth > body.clientWidth + 1,
      title: s.querySelector('h3')?.textContent,
      hints: [...s.querySelectorAll('.hint')].map((h) => h.textContent.replace(/\\s+/g, ' ').trim()),
      lit: [...s.querySelectorAll('[data-spot=true]')].map((e) => e.dataset.id),
      rows: [...s.querySelectorAll('li[data-feature]')].map((li) => {
        const select = li.querySelector('select');
        const r = li.getBoundingClientRect();
        const sr = select.getBoundingClientRect();
        return { id: li.dataset.feature, name: li.querySelector('label strong').textContent, hint: li.querySelector('label small').textContent.length, value: select.value, shown: select.selectedOptions[0]?.textContent, first: select.options[0].textContent, options: select.options.length, own: li.dataset.own !== undefined, rate: li.querySelector('.pick small').textContent, off: select.disabled, right: Math.round(r.right), high: Math.round(sr.height), below: sr.top >= li.querySelector('label').getBoundingClientRect().bottom - 1 };
      }),
    };
  })()`);
const until = async (b, ready, tries = 60) => {
  let v = null;
  for (let i = 0; i < tries; i++) {
    v = await view(b);
    if (v && ready(v)) return v;
    await sleep(150);
  }
  return v;
};
const openSettings = async (b) => {
  await b.press('[data-control=menu]');
  await sleep(500);
  /* On a phone the Menu scrolls, and Settings is near its end. */
  await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Settings')).scrollIntoView({ block: 'center' })");
  await sleep(300);
  await b.press('.menu button', 'Settings');
  return until(b, (v) => v.rows.length === 8);
};
const choose = (b, feature, value) =>
  b.evaluate(`(() => { const s = document.querySelector('.settings li[data-feature="${feature}"] select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)}); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const row = (v, id) => v.rows.find((r) => r.id === id);
/* What a request made from the page comes back with. */
const asked = async (b, expression) => JSON.parse(await b.evaluate(`${expression}.then((value) => JSON.stringify(value))`));
const kept = (b) => asked(b, `fetch('/api/models').then((r) => r.json()).then((m) => Object.fromEntries(m.features.map((f) => [f.id, f.chosen])))`);

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9865 });
    await b.open({ 'companion.voice': 'off' });
    await b.press('[data-control=menu]');
    await sleep(500);
    const entry = await b.q(`(() => { const e = $$('.menu button').find((x) => x.textContent.trim().startsWith('Settings')); return e ? e.closest('[role=group]')?.getAttribute('aria-label') : null; })()`);
    check('the Menu has Settings, among the screens about the app itself', entry === 'The app', entry);
    await b.press('.menu button', 'Settings');
    let v = await until(b, (now) => now.rows.length === 8);
    check('it lists every kind of work, each with a line about it and a list to pick from', v.title === 'Models' && v.rows.map((r) => r.name).join(', ') === 'Everyday chat, Discussion mode, Web searches, Morning job search, Job applications, Nightly review, Speaking first, Key points in History' && v.rows.every((r) => r.hint > 20 && r.options > 3), v.rows.map((r) => r.name));
    check('left alone, each shows the rule it follows and the model that comes to', row(v, 'chat').value === '' && row(v, 'chat').shown === 'Follow the switch (Claude Opus 5.5)' && row(v, 'opener').shown === 'The cheaper model (Claude Haiku 5.5)' && row(v, 'search').shown === 'The model of the conversation' && v.rows.every((r) => !r.own), v.rows.map((r) => r.shown));
    check('with what that model is charged', row(v, 'chat').rate === '$4 in, $20 out per million tokens' && row(v, 'opener').rate === '$0.10 in, $0.50 out per million tokens' && row(v, 'search').rate === 'No request of its own', v.rows.map((r) => r.rate));
    check('it says when only the models it knows by heart are offered', v.hints.some((h) => /could not be fetched just now/.test(h)), v.hints);
    check('everything is inside the panel', !v.over && v.rows.every((r) => r.right <= v.box.right), v.box);
    await b.shot('settings-desk-0-rules');

    await choose(b, 'review', 'claude-sonnet-5-5');
    v = await until(b, (now) => row(now, 'review').own && !row(now, 'review').off);
    check('picking a model for one kind of work shows on its row, with its price', row(v, 'review').value === 'claude-sonnet-5-5' && row(v, 'review').shown === 'Claude Sonnet 5.5' && row(v, 'review').rate === '$2 in, $10 out per million tokens' && v.rows.filter((r) => r.own).length === 1, row(v, 'review'));
    check('and is kept by the server', (await kept(b)).review === 'claude-sonnet-5-5', await kept(b));
    await choose(b, 'search', 'claude-opus-5-5');
    v = await until(b, (now) => row(now, 'search').own && !row(now, 'search').off);
    check('web searches can be given a model of their own', row(v, 'search').shown === 'Claude Opus 5.5' && row(v, 'search').rate === '$4 in, $20 out per million tokens', row(v, 'search'));
    await b.shot('settings-desk-1-picked');

    await b.key('Escape');
    await sleep(500);
    check('Escape closes it', (await view(b)) === null);
    v = await openSettings(b);
    check('opened again, the choices are still there', row(v, 'review').value === 'claude-sonnet-5-5' && row(v, 'search').value === 'claude-opus-5-5' && row(v, 'chat').value === '', v.rows.map((r) => r.value));
    await choose(b, 'review', '');
    v = await until(b, (now) => !row(now, 'review').own && !row(now, 'review').off);
    check('the first choice in a list gives it back to its rule', row(v, 'review').shown === 'Follow the switch (Claude Opus 5.5)' && (await kept(b)).review === null, row(v, 'review'));
    const refused = await asked(b, `fetch('/api/models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feature: 'chat', model: 'not a model' }) }).then(async (r) => [r.status, (await r.json()).error])`);
    const unknown = await asked(b, `fetch('/api/models', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ feature: 'everything', model: null }) }).then((r) => r.status)`);
    check('the server refuses what is not a model, or not a kind of work', refused[0] === 400 && /cannot be picked|not one that can be picked/.test(refused[1]) && unknown === 400 && (await kept(b)).chat === null, [refused, unknown]);

    await b.key('Escape');
    await sleep(500);
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.press('.menu button', 'Usage');
    await sleep(900);
    await b.press('.usage .hint button.link');
    v = await until(b, (now) => now.rows.length === 8);
    check('the Usage screen, where the switch is, leads here', !!v && (await b.q("$('.usage:not([data-leaving])') === null")), v?.title);
    await b.key('Escape');
    await sleep(500);
    await b.type('point settings settings-models');
    v = await until(b, (now) => now.lit.length > 0, 80);
    check('asked which model does what, the assistant opens the screen and points at the models', !!v && v.lit.join() === 'settings-models', v?.lit);
    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9866, width: 390, height: 844 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open({ 'companion.voice': 'off' });
    let v = await openSettings(b);
    check('on a phone each list sits under its name, inside the screen', !!v && !v.over && v.rows.every((r) => r.right <= 390 && r.below), v?.rows.map((r) => [r.right, r.below]));
    check('each is tall enough to press with a thumb', v.rows.every((r) => r.high >= 44), v.rows.map((r) => r.high));
    await b.shot('settings-phone-0-rules');
    await choose(b, 'chat', 'claude-haiku-5-5');
    v = await until(b, (now) => row(now, 'chat').own && !row(now, 'chat').off);
    check('a model can be picked there too', row(v, 'chat').shown === 'Claude Haiku 5.5' && (await kept(b)).chat === 'claude-haiku-5-5', row(v, 'chat'));
    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }
} catch (error) {
  failed++;
  console.log('FAIL  the run itself  (' + (error?.stack ?? error) + ')');
} finally {
  await b?.close();
  try { process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim())); } catch { /* gone */ }
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
