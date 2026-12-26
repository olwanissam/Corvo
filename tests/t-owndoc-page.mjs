/* Documents the user writes themselves, in the browser: New document on the screen, and handing one to the assistant to read. A pretend model and made-up texts. PART=desk or phone. COPY names a fresh copy of the app. */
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
const api = (path, init) => fetch('http://localhost:5199' + path, init).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const SEEN = V + '/seen-' + COPY + '.json';
const seen = () => { for (let i = 0; i < 5; i++) { try { return JSON.parse(readFileSync(SEEN, 'utf8')); } catch { /* being written: again */ } } return {}; };
const DATA = V + '/' + COPY + '/data';
const log = () => readFileSync(DATA + '/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const DRAFT = 'Dear committee,\n\nI am writing to ask for a place on the course.\n\nYours,\nA. Person';

mkdirSync(DATA, { recursive: true });
if (PART === 'phone') writeFileSync(DATA + '/documents.json', JSON.stringify([{ id: 'aaa111', name: 'A note to the landlord', text: 'Dear landlord,\n\nThe heating is broken.', savedAt: new Date(Date.now() - 86_400_000).toISOString(), updatedAt: new Date(Date.now() - 86_400_000).toISOString() }]));
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-discuss.sh ' + COPY);
await sleep(2500);

const screen = (b) =>
  b.q(`(() => {
    const s = $('.documents:not([data-leaving])');
    if (!s) return null;
    const shownIn = (e) => Boolean(e) && e.getClientRects().length > 0;
    const a = s.querySelector('article');
    const fresh = s.querySelector('header button.new');
    return {
      rows: [...s.querySelectorAll('nav li')].map((li) => ({ id: li.dataset.id, title: li.querySelector('b').textContent, current: li.dataset.current ?? null })),
      list: shownIn(s.querySelector('nav')),
      page: shownIn(a),
      about: a?.dataset.about ?? null,
      title: a?.querySelector('input.title')?.value ?? a?.querySelector('.title')?.textContent ?? null,
      titleHint: a?.querySelector('input.title')?.placeholder ?? null,
      text: a?.querySelector('div.sheet')?.textContent ?? a?.querySelector('textarea.sheet')?.value ?? null,
      textHint: a?.querySelector('textarea.sheet')?.placeholder ?? null,
      editing: Boolean(a?.querySelector('textarea.sheet')),
      focus: document.activeElement?.className ?? null,
      buttons: [...(a?.querySelectorAll('.tools button') ?? [])].map((x) => x.textContent.trim() + (x.disabled ? ' (off)' : '')),
      problem: a?.querySelector('.tools .problem')?.textContent ?? null,
      fresh: fresh ? { text: fresh.textContent.trim(), off: fresh.disabled, wide: Math.round(fresh.getBoundingClientRect().width), right: Math.round(fresh.getBoundingClientRect().right) } : null,
      hint: s.querySelector('.hint')?.textContent ?? null,
      wide: Math.round(s.getBoundingClientRect().width),
      over: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  })()`);
const until = async (test, ms = 8000) => { for (let waited = 0; waited < ms; waited += 120) { const got = await test(); if (got) return got; await sleep(120); } return null; };
const menu = async (b, name) => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', name); await sleep(800); };
const fill = (b, selector, words) => b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); const proto = i instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);

let b;
try {
  if (PART === 'desk') {
    console.log('== the server keeps a document written on the screen');
    let made = await api('/api/documents', json({ title: '  ', text: 'Some text.' }));
    check('one with no title is refused', made.status === 400 && /title/.test(made.body?.error ?? ''), made);
    made = await api('/api/documents', json({ title: 'A title', text: '  \n ' }));
    check('one with no text is refused', made.status === 400 && /text/.test(made.body?.error ?? ''), made);
    made = await api('/api/documents', json({ title: 'A title', text: 'x'.repeat(40_001) }));
    check('one that is too long is refused', made.status === 400 && /40,000/.test(made.body?.error ?? ''), made);
    check('nothing was kept of those', (await api('/api/documents')).body.length === 0);

    b = await browser({ port: 9855 });
    await b.open();

    console.log('\n== with nothing written yet');
    await menu(b, 'Documents');
    let s = await screen(b);
    check('the empty screen says a document can be written here too', /press New document and write one yourself/.test(s?.hint ?? ''), s?.hint);
    check('and has the button for it', s.fresh?.text === 'New document' && !s.fresh.off, s.fresh);
    await b.shot('owndoc-desk-0-empty');

    console.log('\n== writing one');
    await b.press('.documents header button.new');
    s = await until(async () => { const now = await screen(b); return now?.editing ? now : null; });
    check('New document opens an empty page to write on', s?.about === 'new' && s.title === '' && s.text === '' && s.page, JSON.stringify(s));
    check('which says what goes where', /Title/.test(s.titleHint ?? '') && /Corvo can read it when you ask him/.test(s.textHint ?? ''), [s.titleHint, s.textHint]);
    check('with the cursor in the title', /title/.test(s.focus ?? ''), s.focus);
    check('and Save off until there is a title and some text', s.buttons.includes('Save (off)') && s.buttons.includes('Cancel') && s.fresh.off, s.buttons);
    check('a first document has the page to itself', !s.list, JSON.stringify({ list: s.list }));
    await b.shot('owndoc-desk-1-new');
    await fill(b, '.documents input.title', 'Letter to the committee');
    s = await screen(b);
    check('a title alone is not enough', s.buttons.includes('Save (off)'), s.buttons);
    await fill(b, '.documents textarea.sheet', DRAFT);
    s = await screen(b);
    check('with both, it can be saved', s.buttons.includes('Save'), s.buttons);
    await b.press('.documents .tools button', 'Save');
    s = await until(async () => { const now = await screen(b); return now && !now.editing && now.rows.length === 1 ? now : null; });
    const kept = (await api('/api/documents')).body;
    check('Save keeps it', kept.length === 1 && kept[0].title === 'Letter to the committee' && kept[0].text === DRAFT, JSON.stringify(kept).slice(0, 300));
    check('and it is on the page to read, picked in the list', s?.about === kept[0].id && s.title === 'Letter to the committee' && s.text === DRAFT && s.rows[0].current === 'true' && s.list, JSON.stringify(s));
    check('with everything a document has: copy, download, edit, ask, remove', ['Copy text', 'Download', 'Edit', 'Ask Corvo', 'Remove'].every((name) => s.buttons.includes(name)), s.buttons);
    check('the Activity screen has it as written from the screen, to undo', log().at(-1).by === 'screen' && /Wrote the document/.test(log().at(-1).text) && log().at(-1).undo?.how === 'document-written', JSON.stringify(log().at(-1)));
    await b.shot('owndoc-desk-2-kept');

    console.log('\n== a second one, and changing your mind');
    await b.press('.documents header button.new');
    s = await until(async () => { const now = await screen(b); return now?.editing ? now : null; });
    check('with documents there already, the list stays beside the new page, none of them picked', s?.about === 'new' && s.list && s.rows.every((row) => row.current === null), JSON.stringify(s?.rows));
    await fill(b, '.documents input.title', 'Thrown away');
    await fill(b, '.documents textarea.sheet', 'Not this one.');
    await b.press('.documents .tools button', 'Cancel');
    s = await until(async () => { const now = await screen(b); return now && !now.editing ? now : null; });
    check('Cancel leaves it unwritten, back on the document that was there', s?.about === kept[0].id && (await api('/api/documents')).body.length === 1, JSON.stringify(s?.rows));
    await b.press('.documents header button.new');
    await until(async () => ((await screen(b))?.editing ? true : null));
    await b.key('Escape');
    s = await until(async () => { const now = await screen(b); return now && !now.editing ? now : null; });
    check('so does Escape, and the screen stays open', s !== null && s.about === kept[0].id, JSON.stringify(s?.about));

    console.log('\n== correcting your own');
    await b.press('.documents .tools button', 'Edit');
    await until(async () => ((await screen(b))?.editing ? true : null));
    await fill(b, '.documents textarea.sheet', DRAFT.replace('a place', 'a funded place'));
    await b.press('.documents .tools button', 'Save');
    s = await until(async () => { const now = await screen(b); return now && !now.editing && /funded/.test(now.text) ? now : null; });
    check('it is corrected as any document is', s !== null && (await api('/api/documents')).body[0].text.includes('a funded place'), s?.text);

    console.log('\n== handing it to him');
    await b.press('.documents .tools button', 'Ask Corvo');
    const asked = await until(async () => (/Have a look at my document/.test(seen().said ?? '') ? seen() : null));
    check('Ask Corvo asks him to look at that document, by its title', asked?.said === 'Have a look at my document "Letter to the committee" and tell me what you think of it.', asked?.said);
    check('he is shown that it exists, with its id, among documents that may be the user\'s own', asked?.shown.includes(`[${kept[0].id}] "Letter to the committee"`) && /and ones they wrote there themselves/.test(asked.shown) && /rewrite it only when they ask/.test(asked.shown), asked?.shown.slice(asked.shown.indexOf('Documents you have written'), asked.shown.indexOf('Documents you have written') + 420));
    s = await until(async () => ((await screen(b)) === null ? true : null));
    check('and the screen steps aside for his answer', s === true);
    const view = await until(async () => { const now = await b.view(); return now.heard ? now : null; });
    check('the question is on the screen as said', /Have a look at my document/.test(view?.heard ?? ''), view?.heard);

    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9856, width: 390, height: 844 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open();
    await menu(b, 'Documents');
    let s = await screen(b);
    check('on a phone the list comes first, with New document in the heading and inside the screen', s?.list && !s.page && s.fresh?.text === 'New document' && s.fresh.right <= 390 && !s.over, JSON.stringify({ list: s?.list, page: s?.page, fresh: s?.fresh, over: s?.over }));
    await b.shot('owndoc-phone-0-list');
    await b.press('.documents header button.new');
    s = await until(async () => { const now = await screen(b); return now?.editing ? now : null; });
    check('New document shows the page to write on in place of the list', s?.page && !s.list && s.about === 'new' && !s.over, JSON.stringify({ list: s?.list, page: s?.page, over: s?.over }));
    await b.shot('owndoc-phone-1-new');
    await fill(b, '.documents input.title', 'Shopping');
    await fill(b, '.documents textarea.sheet', 'Bread, milk.');
    await b.press('.documents .tools button', 'Save');
    s = await until(async () => { const now = await screen(b); return now && !now.editing && now.title === 'Shopping' ? now : null; });
    check('saved, it is the one on the page', s?.page && s.title === 'Shopping' && s.buttons.includes('Ask Corvo') && !s.over, JSON.stringify({ title: s?.title, buttons: s?.buttons, over: s?.over }));
    await b.shot('owndoc-phone-2-kept');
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
