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
      title: s.querySelector('.models h3')?.textContent,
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
/* How the page is dressed: the theme on its root, the values a few names have there, and the look of a title. */
const worn = (b) =>
  b.q(`(() => {
    const root = document.documentElement, at = getComputedStyle(root);
    const name = (n) => at.getPropertyValue(n).trim();
    const s = $('.settings:not([data-leaving])');
    const title = s?.querySelector('h2');
    return {
      theme: root.dataset.theme ?? null,
      kept: localStorage.getItem('companion.theme'),
      bar: document.querySelector('meta[name=theme-color]').content,
      ground: getComputedStyle(document.body).backgroundColor,
      names: Object.fromEntries(['--surface', '--surface-raised', '--paper', '--text-soft', '--text-faint', '--accent', '--on-accent', '--good', '--warn', '--wrong'].map((n) => [n, name(n)])),
      title: title ? { face: getComputedStyle(title).fontFamily, weight: getComputedStyle(title).fontWeight, case: getComputedStyle(title).textTransform } : null,
      choices: s ? [...s.querySelectorAll('.themes button')].map((e) => ({ id: e.dataset.themeChoice, on: e.getAttribute('aria-pressed') === 'true', name: e.querySelector('strong').textContent, hint: e.querySelector('small').textContent.length, right: Math.round(e.getBoundingClientRect().right), high: Math.round(e.getBoundingClientRect().height), swatch: getComputedStyle(e.querySelector('.swatch i')).backgroundColor, face: getComputedStyle(e.querySelector('.swatch b')).fontFamily, dot: [Math.round(e.querySelector('.swatch i').getBoundingClientRect().width), Math.round(e.querySelector('.swatch i').getBoundingClientRect().height)] })) : [],
    };
  })()`);
/* How well one colour reads on another, by the usual measure: 4.5 and up is enough for small words. */
const light = (hex) => {
  const [r, g, b2] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b2;
};
const reads = (a, b2) => (Math.max(light(a), light(b2)) + 0.05) / (Math.min(light(a), light(b2)) + 0.05);
const legible = (n) =>
  ['--paper', '--text-soft', '--text-faint', '--accent', '--good', '--warn', '--wrong'].every((word) => reads(n[word], n['--surface']) >= 4.5) && reads(n['--text-soft'], n['--surface-raised']) >= 4.5 && reads(n['--text-faint'], n['--surface-raised']) >= 4.5 && reads(n['--on-accent'], n['--accent']) >= 4.5;
const wornAs = async (b, theme) => {
  let w = null;
  for (let i = 0; i < 40; i++) {
    w = await worn(b);
    if (w.theme === theme && w.choices.find((c) => c.on)?.id === (theme ?? 'night')) return w;
    await sleep(150);
  }
  return w;
};
/* The settings below the models: every row with what its control shows. */
const rest = (b) =>
  b.q(`(() => {
    const s = $('.settings:not([data-leaving])');
    if (!s) return null;
    const panel = s.querySelector('.history-panel').getBoundingClientRect();
    return {
      titles: [...s.querySelectorAll('h3')].map((h) => h.textContent),
      text: { root: document.documentElement.dataset.text ?? null, px: getComputedStyle(document.documentElement).fontSize, kept: localStorage.getItem('companion.text'), on: s.querySelector('.segments button[aria-pressed=true]')?.dataset.size },
      today: s.querySelector('.spending .hint b')?.textContent,
      problem: s.querySelector('.hint.trouble')?.textContent ?? null,
      rows: Object.fromEntries([...s.querySelectorAll('.row[data-setting]')].map((r) => {
        const sw = r.querySelector('button[role=switch]'), input = r.querySelector('input'), select = r.querySelector('select');
        const box = r.getBoundingClientRect();
        const control = (r.querySelector('.segments button') ?? input ?? select)?.getBoundingClientRect();
        return [r.dataset.setting, { name: r.querySelector('strong').textContent, note: r.querySelector('small').textContent, on: sw ? sw.getAttribute('aria-checked') === 'true' : null, value: input?.value ?? select?.value ?? null, values: [...r.querySelectorAll('input')].map((i) => i.value), off: select?.disabled ?? null, dim: r.dataset.off !== undefined, inside: box.left >= panel.left && box.right <= panel.right + 1, high: control ? Math.round(control.height) : null }];
      })),
    };
  })()`);
const restWhen = async (b, ready, tries = 50) => {
  let r = null;
  for (let i = 0; i < tries; i++) {
    r = await rest(b);
    if (r && ready(r)) return r;
    await sleep(150);
  }
  return r;
};
/* Type into a field of the screen as a person would: put the words in, then leave it. */
const fill = (b, selector, value, leave = true) =>
  b.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); ${leave ? 'e.blur();' : ''} })()`);
const server = (b) => asked(b, `fetch('/api/settings').then((r) => r.json())`);
const scrollTo = async (b, selector) => { await b.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: 'center' })`); await sleep(250); };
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

    let w = await worn(b);
    check('above the models is the look: three themes, and Night is the one worn', w.choices.map((c) => c.name).join(', ') === 'Night, Gen Z, Millennial' && w.choices.map((c) => c.on).join() === 'true,false,false' && w.choices.every((c) => c.hint > 20) && w.theme === null, w.choices);
    check('each shows a piece of itself, in its own colours', new Set(w.choices.map((c) => c.swatch)).size === 3, w.choices.map((c) => c.swatch));
    check('Night reads well', legible(w.names), w.names);
    const night = w;
    await b.press('.settings .themes button[data-theme-choice=genz]');
    w = await wornAs(b, 'genz');
    check('picking Gen Z dresses the whole page at once', w.theme === 'genz' && w.names['--accent'] === '#c8ff4d' && w.ground !== night.ground && w.bar === '#0a0612', [w.theme, w.names['--accent'], w.ground, w.bar]);
    check('with bolder titles in small letters', Number(w.title.weight) >= 800 && w.title.case === 'lowercase' && Number(night.title.weight) < 800, w.title);
    check('it reads well too', legible(w.names), w.names);
    check('the server keeps it, and so does this browser for its next start', (await asked(b, `fetch('/api/settings').then((r) => r.json())`)).theme === 'genz' && w.kept === 'genz', w.kept);
    await b.shot('settings-desk-2-genz');
    await b.press('.settings .themes button[data-theme-choice=millennial]');
    w = await wornAs(b, 'millennial');
    check('Millennial is warm, with titles in a serif', w.theme === 'millennial' && w.names['--accent'] === '#f2b8ad' && /Iowan|Palatino|Georgia|serif/.test(w.title.face) && w.title.case === 'none' && w.bar === '#151214', w.title);
    check('and reads well', legible(w.names), w.names);
    await b.shot('settings-desk-3-millennial');
    await b.key('Escape');
    await sleep(600);
    await b.shot('settings-desk-4-millennial-today');
    v = await openSettings(b);
    await b.press('.settings .themes button[data-theme-choice=genz]');
    await wornAs(b, 'genz');
    await b.key('Escape');
    await sleep(600);
    await b.shot('settings-desk-5-genz-today');
    v = await openSettings(b);
    const wrong = await asked(b, `fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: 'sepia' }) }).then(async (r) => [r.status, (await r.json()).error])`);
    check('the server refuses a theme there is none of', wrong[0] === 400 && /night, genz, millennial/.test(wrong[1]) && (await asked(b, `fetch('/api/settings').then((r) => r.json())`)).theme === 'genz', wrong);
    await b.press('.settings .themes button[data-theme-choice=night]');
    w = await wornAs(b, null);
    check('back on Night, everything is as it was', w.theme === null && w.ground === night.ground && JSON.stringify(w.names) === JSON.stringify(night.names) && w.bar === '#060b16' && w.title.weight === night.title.weight, [w.theme, w.ground]);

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

    let r = await restWhen(b, (now) => 'review' in now.rows);
    check('the screen in full: look, personality, voice, models, spending, quiet hours, background work and your data', r.titles.join(', ') === 'Look, Personality, Voice, Models, Spending, Reminders and quiet hours, Features, Background work, Your data', r.titles);
    check('every row is inside the panel', Object.values(r.rows).every((entry) => entry.inside), Object.entries(r.rows).filter(([, entry]) => !entry.inside).map(([name]) => name));

    await scrollTo(b, '.settings .row[data-setting=text]');
    check('the words are at their normal size to begin with', r.text.root === null && r.text.px === '16px' && r.text.on === 'normal', r.text);
    await b.press('.settings .segments button[data-size=large]');
    r = await restWhen(b, (now) => now.text.root === 'large');
    check('Large makes everything larger, on this device', r.text.px === '18px' && r.text.kept === 'large' && r.text.on === 'large', r.text);
    await b.shot('settings-desk-6-large');
    await b.press('.settings .segments button[data-size=small]');
    r = await restWhen(b, (now) => now.text.root === 'small');
    check('Small makes it smaller', r.text.px === '15px' && r.text.kept === 'small', r.text);
    await b.press('.settings .segments button[data-size=normal]');
    r = await restWhen(b, (now) => now.text.root === null);
    check('and Normal puts it back', r.text.px === '16px' && r.text.on === 'normal', r.text);
    check('the server is not told of it: it is this device\'s own', !('textSize' in (await server(b))));

    await scrollTo(b, '.settings .row[data-setting=limit]');
    check('no daily limit to begin with, and what today has cost is shown', r.rows.limit.value === '' && r.rows.over.off === true && /^\$\d+\.\d\d$/.test(r.today), [r.rows.limit, r.today]);
    await fill(b, '#settings-limit', '2.5');
    r = await restWhen(b, (now) => now.rows.over.off === false);
    check('a limit typed in is kept by the server, and what happens past it can then be picked', (await server(b)).spendLimit === 2.5 && r.rows.limit.value === '2.5' && r.rows.over.value === 'warn', r.rows.limit);
    await b.evaluate(`(() => { const e = document.querySelector('#settings-over'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, 'cheaper'); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    r = await restWhen(b, (now) => now.rows.over.value === 'cheaper');
    check('using the cheaper model past the limit is one of the two', (await server(b)).overLimit === 'cheaper', r.rows.over);
    await fill(b, '#settings-limit', 'plenty');
    r = await restWhen(b, (now) => now.problem !== null);
    check('words in place of an amount are refused, with a line that says what is wanted, and the limit stays', /between \$0\.05 and \$500/.test(r.problem ?? '') && r.rows.limit.value === '2.5' && (await server(b)).spendLimit === 2.5, [r.problem, r.rows.limit.value]);
    await b.shot('settings-desk-7-spending');
    await fill(b, '#settings-limit', '');
    r = await restWhen(b, (now) => now.rows.over.off === true);
    check('emptied, there is no limit again', (await server(b)).spendLimit === null && r.rows.limit.value === '', r.rows.limit);

    await scrollTo(b, '.settings .row[data-setting=quiet]');
    check('quiet hours are off to begin with, and the two times wait dimmed', r.rows.quiet.on === false && r.rows['quiet-times'].dim && r.rows['quiet-times'].values.join() === '23:00,08:00' && /Off/.test(r.rows.quiet.note), r.rows.quiet);
    await b.press('.settings .row[data-setting=quiet] button[role=switch]');
    r = await restWhen(b, (now) => now.rows.quiet.on === true);
    let kept2 = await server(b);
    check('switched on, they run from eleven at night to eight', kept2.quiet?.from === '23:00' && kept2.quiet?.to === '08:00' && !r.rows['quiet-times'].dim && /From 23:00 to 08:00/.test(r.rows.quiet.note), kept2.quiet);
    await fill(b, '.settings .times input[aria-label="Quiet to"]', '06:30', false);
    r = await restWhen(b, (now) => /06:30/.test(now.rows.quiet.note));
    check('a time changed is kept at once', (await server(b)).quiet?.to === '06:30' && r.rows['quiet-times'].values.join() === '23:00,06:30', r.rows['quiet-times']);
    await b.shot('settings-desk-8-quiet');
    await b.press('.settings .row[data-setting=quiet] button[role=switch]');
    r = await restWhen(b, (now) => now.rows.quiet.on === false);
    check('switched off, there are none, and the times are remembered on the screen', (await server(b)).quiet === null && r.rows['quiet-times'].values.join() === '23:00,06:30');

    await scrollTo(b, '.settings .row[data-setting=review]');
    check('the four kinds of background work are all on', ['opener', 'keyPoints', 'jobSearch', 'review'].every((work) => r.rows[work].on === true), r.rows.review);
    check('the job search says none is set up, and the key points that this server has them off', /None is set up yet/.test(r.rows.jobSearch.note) && /Switched off for the whole server/.test(r.rows.keyPoints.note), [r.rows.jobSearch.note, r.rows.keyPoints.note]);
    await b.press('.settings .row[data-setting=review] button[role=switch]');
    r = await restWhen(b, (now) => now.rows.review.on === false);
    kept2 = await server(b);
    check('one switched off is off on the server, and the others stay on', kept2.background.review === false && kept2.background.opener && kept2.background.keyPoints && kept2.background.jobSearch && r.rows.opener.on === true, kept2.background);
    await b.shot('settings-desk-9-background');
    const bad = await asked(b, `fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ background: { dreams: true } }) }).then((r) => r.status)`);
    check('the server refuses a switch there is none of', bad === 400);

    await scrollTo(b, '.settings section.personality');
    const manners = () => b.q(`[...document.querySelectorAll('.settings .manners button')].map((e) => ({ id: e.dataset.personality, on: e.getAttribute('aria-pressed') === 'true', off: e.disabled, name: e.querySelector('strong').textContent, said: e.querySelector('q').textContent.length, right: Math.round(e.getBoundingClientRect().right), high: Math.round(e.getBoundingClientRect().height) }))`);
    let m = await manners();
    check('three personalities to pick from, each with a line said in it, and Classic picked', m.map((e) => e.id).join() === 'classic,genz,millennial' && m.map((e) => e.name).join() === 'Classic,Gen Z,Millennial' && m.every((e) => e.said > 40 && !e.off) && m.filter((e) => e.on).map((e) => e.id).join() === 'classic', m);
    await b.press('.settings .manners button[data-personality=genz]');
    await sleep(500);
    m = await manners();
    let how = await asked(b, `fetch('/api/settings').then((r) => r.json())`);
    check('Gen Z is picked with one press, and the server keeps it', m.filter((e) => e.on).map((e) => e.id).join() === 'genz' && how.personality === 'genz', [m.filter((e) => e.on).map((e) => e.id), how.personality]);
    check('the look is left as it was: a personality is not a theme', how.theme === (await asked(b, `Promise.resolve(document.documentElement.dataset.theme ?? 'night')`)), how.theme);
    await b.shot('settings-desk-12-personality');
    const no = await asked(b, `fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ personality: 'boomer' }) }).then((r) => r.status)`);
    check('the server refuses one there is none of', no === 400);
    await b.press('.settings .manners button[data-personality=classic]');
    await sleep(400);
    how = await asked(b, `fetch('/api/settings').then((r) => r.json())`);
    check('and Classic can be picked back', (await manners()).find((e) => e.on).id === 'classic' && how.personality === 'classic');

    await scrollTo(b, '.settings section.voice');
    const talk = () => b.q(`(() => { const s = $('.settings section.voice'); const radios = [...s.querySelectorAll('input[name=talk]')]; return { legends: [...s.querySelectorAll('legend')].map((l) => l.textContent), picked: radios.findIndex((r) => r.checked), kept: JSON.parse(localStorage.getItem('companion.voiceSettings') ?? '{}').talk ?? null, dialogs: $$('.history:not([data-leaving])').length }; })()`);
    let t = await talk();
    check('the voice settings are a part of this screen now, not a screen of their own', t.legends[0] === 'Talking' && t.legends.length >= 4 && t.dialogs === 1 && t.picked === 0, t);
    await b.evaluate("document.querySelectorAll('.settings section.voice input[name=talk]')[1].click()");
    await sleep(300);
    t = await talk();
    check('and work there as they did: hold to talk is picked and kept by this device', t.picked === 1 && t.kept === 'hold', t);
    await b.evaluate("document.querySelectorAll('.settings section.voice input[name=talk]')[0].click()");
    await b.shot('settings-desk-10-voice');

    await scrollTo(b, '.settings .row[data-setting=export]');
    const link = await b.q(`(() => { const a = $('.settings a.download'); return { href: a.getAttribute('href'), download: a.hasAttribute('download'), words: a.textContent.trim() }; })()`);
    check('your data has a button that downloads the export', link.href === '/api/export' && link.download && link.words === 'Download', link);
    const zipped = await asked(b, `fetch('/api/export').then(async (r) => { const bytes = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), name: r.headers.get('content-disposition'), kept: r.headers.get('cache-control'), start: String.fromCharCode(bytes[0], bytes[1]), size: bytes.length, end: [bytes.at(-22), bytes.at(-21), bytes.at(-20), bytes.at(-19)] }; })`);
    check('which is a zip named for the day, not kept by the browser', zipped.status === 200 && zipped.type === 'application/zip' && /attachment; filename="[a-z]+-data-\d{4}-\d\d-\d\d\.zip"/.test(zipped.name) && zipped.kept === 'no-store' && zipped.start === 'PK' && zipped.size > 300 && zipped.end.join() === '80,75,5,6', zipped);
    await b.shot('settings-desk-11-data');

    await b.key('Escape');
    await sleep(500);
    await b.type('point settings settings-voice');
    v = await until(b, (now) => now.lit.length > 0, 80);
    check('the assistant can open the screen at the voice settings', !!v && v.lit.join() === 'settings-voice', v?.lit);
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
    /* Picked on another device: the server has it, and this browser remembers an older choice. */
    await fetch('http://localhost:5199/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ theme: 'millennial' }) });
    await b.open({ 'companion.voice': 'off', 'companion.theme': 'genz' });
    let w = await worn(b);
    check('a theme picked on another device is worn here, over what this browser remembered', w.theme === 'millennial' && w.kept === 'millennial' && w.bar === '#151214', [w.theme, w.kept]);
    await b.shot('settings-phone-1-millennial-today');
    let v = await openSettings(b);
    w = await wornAs(b, 'millennial');
    check('the three themes fit a phone, one under the other, each tall enough for a thumb', w.choices.length === 3 && w.choices.every((c) => c.right <= 390 && c.high >= 44) && w.choices.find((c) => c.on).id === 'millennial', w.choices.map((c) => [c.right, c.high]));
    check('each piece keeps its own face and round dots, whichever theme is worn', /serif/.test(w.choices[2].face) && !/Iowan|Palatino|Georgia/.test(w.choices[0].face) && !/Iowan|Palatino|Georgia/.test(w.choices[1].face) && w.choices.every((c) => c.dot[0] === c.dot[1]), w.choices.map((c) => [c.face.slice(0, 24), c.dot]));
    await b.shot('settings-phone-2-themes');
    let r = await restWhen(b, (now) => 'review' in now.rows);
    check('the rest of the settings fit a phone too, with controls tall enough for a thumb', Object.values(r.rows).every((entry) => entry.inside) && ['text', 'limit', 'over', 'quiet-times'].every((name) => r.rows[name].high >= 44), Object.entries(r.rows).map(([name, entry]) => [name, entry.inside, entry.high]));
    await scrollTo(b, '.settings section.personality');
    const fits = await b.q(`[...document.querySelectorAll('.settings .manners button')].map((e) => ({ right: Math.round(e.getBoundingClientRect().right), high: Math.round(e.getBoundingClientRect().height), wide: e.scrollWidth <= e.clientWidth + 1 }))`);
    check('the personalities fit a phone, each tall enough for a thumb', fits.length === 3 && fits.every((e) => e.right <= 390 && e.high >= 44 && e.wide), fits);
    await b.shot('settings-phone-4-personality');
    await scrollTo(b, '.settings .row[data-setting=quiet]');
    await b.shot('settings-phone-3-rest');
    await scrollTo(b, '.settings .models li');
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
