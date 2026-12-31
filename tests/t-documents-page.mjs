/* The Documents screen in the browser: what the assistant writes opens to be read, and can be corrected, copied and removed; the résumé on file is there to read. A pretend model and made-up texts. PART=desk or phone. */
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
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const SEEN = V + '/seen-' + COPY + '.json';
const seen = () => JSON.parse(readFileSync(SEEN, 'utf8'));
const DATA = V + '/' + COPY + '/data';
const RESUME = 'A. PERSON\nSoftware engineer\n\n' + 'Built a thing and kept it running. '.repeat(20).trim();
const LETTER = 'Dear Sam,\n\nThank you for the book. I read it in two days.\n\nYours,\nA. Person';

mkdirSync(DATA, { recursive: true });
writeFileSync(DATA + '/documents.json', JSON.stringify([{ id: 'resume', name: 'cv.pdf', text: RESUME, savedAt: iso(9), updatedAt: iso(4) }]));
if (PART === 'phone') {
  const para = 'This paragraph is here to make the page long enough to scroll on a small screen. ';
  writeFileSync(DATA + '/documents.json', JSON.stringify([
    { id: 'resume', name: 'cv.pdf', text: RESUME, savedAt: iso(9), updatedAt: iso(4) },
    { id: 'aaa111', name: 'Motivation letter, Example University MSc in Data Science and Applied Statistics', text: Array.from({ length: 8 }, () => para.repeat(4).trim()).join('\n\n'), savedAt: iso(2), updatedAt: iso(1) },
    { id: 'bbb222', name: 'A note to the landlord', text: 'Dear landlord,\n\nThe heating is broken.', savedAt: iso(3), updatedAt: iso(3) },
  ]));
}
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-discuss.sh ' + COPY);
await sleep(2500);

const screen = (b) =>
  b.q(`(() => {
    const s = $('.documents:not([data-leaving])');
    if (!s) return null;
    const shownIn = (e) => Boolean(e) && e.getClientRects().length > 0;
    const a = s.querySelector('article');
    return {
      rows: [...s.querySelectorAll('nav li')].map((li) => ({ id: li.dataset.id, title: li.querySelector('b').textContent, small: li.querySelector('small').textContent, current: li.dataset.current ?? null, lit: li.dataset.fresh ?? li.dataset.spot ?? null })),
      list: shownIn(s.querySelector('nav')),
      page: shownIn(a),
      about: a?.dataset.about ?? null,
      title: a?.querySelector('input.title')?.value ?? a?.querySelector('.title')?.textContent ?? null,
      meta: a?.querySelector('.meta')?.textContent ?? null,
      text: a?.querySelector('div.sheet')?.textContent ?? null,
      editing: Boolean(a?.querySelector('textarea.sheet')),
      buttons: [...(a?.querySelectorAll('.tools button') ?? [])].map((x) => x.textContent.trim()),
      hint: s.querySelector('.hint')?.textContent ?? null,
    };
  })()`);
const toasts = (b) => b.q("$$('.toasts .toast:not([data-leaving])').map((t) => ({ text: t.querySelector('.toast-body').innerText.replace(/\\s+/g, ' '), buttons: [...t.querySelectorAll('.toast-actions button')].map((x) => x.textContent.trim()) }))");
const until = async (test, ms = 8000) => { for (let waited = 0; waited < ms; waited += 120) { const got = await test(); if (got) return got; await sleep(120); } return null; };
const menu = async (b, name) => { await b.press('.more > button'); await sleep(350); await b.press('.menu button', name); await sleep(800); };
const fill = (b, selector, words) => b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); const proto = i instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const post = async (words) => {
  const response = await fetch('http://localhost:5199/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: words, mode: 'assist', page: { voice: true, hears: true, wake: 'off' } }) });
  await response.text();
};
const log = () => readFileSync(DATA + '/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line));

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9749 });
    await b.open();

    console.log('== with only the résumé on file');
    await menu(b, 'Documents');
    let s = await screen(b);
    check('the Menu opens the Documents screen, listing the résumé', s?.rows.length === 1 && s.rows[0].id === 'resume' && s.rows[0].title === 'Résumé' && /On file for job applications/.test(s.rows[0].small), JSON.stringify(s?.rows));
    check('which is on the page to read, as it is on file', s.title === 'Résumé' && s.text === RESUME && /Your résumé on file, from cv\.pdf/.test(s.meta) && s.meta.includes(`${RESUME.length.toLocaleString('en-GB')} characters`), s.meta);
    check('it can be copied and downloaded, but is changed elsewhere', s.buttons.join() === 'Copy text,Download,Ask Corvo,Auto-scroll', s.buttons.join());
    await b.key('Escape');
    await sleep(500);
    check('Escape closes the screen', (await screen(b)) === null);

    console.log('\n== asked for a letter');
    await b.type('write a letter to Sam');
    s = await until(async () => { const now = await screen(b); return now?.rows.length === 2 ? now : null; });
    const made = (await api('/api/documents')).find((d) => d.title === 'Letter to Sam');
    check('the letter is kept', made?.text === LETTER, JSON.stringify(made ?? null).slice(0, 200));
    check('and the Documents screen opens on it by itself', s?.about === made.id && s.title === 'Letter to Sam' && s.text === LETTER, JSON.stringify({ about: s?.about, title: s?.title }));
    check('listed first, above the résumé, and marked as the one being read', s.rows[0].id === made.id && s.rows[0].current === 'true' && s.rows[1].id === 'resume' && s.rows[1].current === null, JSON.stringify(s.rows));
    const lit = await until(async () => (await screen(b))?.rows[0].lit, 3000);
    check('its row is lit, as the thing that just changed', lit === 'true', lit);
    check('with its real length under the title', s.meta.includes(`${LETTER.length} characters · ${LETTER.split(/\s+/).length} words`), s.meta);
    check('one of his own can also be corrected and removed', s.buttons.join() === 'Copy text,Download,Edit,Ask Corvo,Auto-scroll,Remove', s.buttons.join());
    await until(async () => seen().said === 'write a letter to Sam' && /^Written/.test(seen().given));
    check('he was told its length and that it is in front of them', seen().given.includes(`[${made.id}] "Letter to Sam", ${LETTER.length} characters with spaces`) && /It has opened on their screen/.test(seen().given), seen().given);
    await sleep(1200);
    check('no notice is needed for what is already in front of them', (await toasts(b)).length === 0, JSON.stringify(await toasts(b)));
    const lines = await b.q("(() => { const e = $('.documents div.sheet'); const c = getComputedStyle(e); return { space: c.whiteSpace, family: c.fontFamily.split(',')[0], height: e.getBoundingClientRect().height, line: parseFloat(c.lineHeight) }; })()");
    check('the text keeps its paragraphs', /pre-wrap/.test(lines.space) && lines.height > lines.line * 5, JSON.stringify(lines));
    await b.shot('documents-1-letter');

    console.log('\n== copying');
    await b.press('.documents .tools button', 'Copy text');
    const label = await until(() => b.q("$$('.documents .tools button').map((x) => x.textContent.trim()).find((t) => t === 'Copied' || t === \"Couldn't copy\") ?? null"), 2000);
    check('the button says whether the text is on the clipboard', label === 'Copied' || label === "Couldn't copy", label);
    if (label !== 'Copied') console.log('note  this browser would not copy, so only the message was checked');

    console.log('\n== correcting it on the screen');
    await b.press('.documents .tools button', 'Edit');
    await sleep(300);
    s = await screen(b);
    check('Edit puts the title and the text into boxes', s.editing === true && s.title === 'Letter to Sam' && s.buttons.join() === 'Cancel,Save', JSON.stringify({ editing: s.editing, buttons: s.buttons }));
    await fill(b, '.documents textarea.sheet', LETTER.replace('two days', 'one sitting'));
    await b.key('Escape');
    await sleep(300);
    s = await screen(b);
    check('Escape leaves the correction, not the screen, and keeps nothing', s !== null && s.editing === false && s.text === LETTER, JSON.stringify({ editing: s?.editing }));
    await b.press('.documents .tools button', 'Edit');
    await sleep(300);
    await fill(b, '.documents textarea.sheet', LETTER.replace('two days', 'one sitting'));
    await fill(b, '.documents input.title', 'Thank-you letter to Sam');
    const counted = await b.q("$('.documents .tools small').textContent");
    check('the count follows the typing', counted.includes(`${LETTER.replace('two days', 'one sitting').length} characters`), counted);
    await b.press('.documents .tools button', 'Save');
    s = await until(async () => { const now = await screen(b); return now && !now.editing && now.title === 'Thank-you letter to Sam' ? now : null; });
    check('Save keeps it: the page and the list show the corrected one', s?.text.includes('one sitting') && s.rows[0].title === 'Thank-you letter to Sam', JSON.stringify(s?.rows[0]));
    check('on record as the user\'s own change', log().at(-1).by === 'screen' && /Rewrote the document "Thank-you letter to Sam"/.test(log().at(-1).text), JSON.stringify(log().at(-1)).slice(0, 200));
    await b.key('Escape');
    await sleep(500);

    console.log('\n== a new version while the user is elsewhere');
    await menu(b, 'Memory');
    await post('shorten ' + made.id);
    const notice = await until(async () => (await toasts(b)).find((t) => /Rewrote the document/.test(t.text)));
    check('a notice says what he rewrote, with Show and Undo', notice?.buttons.includes('Show') && notice.buttons.includes('Undo'), JSON.stringify(notice ?? (await toasts(b))));
    check('he was shown, before rewriting, that the user had corrected it', /Thank-you letter to Sam/.test(seen().shown) && /Documents you have written for the user/.test(seen().shown), seen().shown.slice(0, 300));
    await b.press('.toast-actions button', 'Show');
    s = await until(async () => { const now = await screen(b); return now?.about === made.id ? now : null; });
    check('Show opens the Documents screen on that document, with the new text', s?.text === 'Thank you for the book.' && s.title === 'Thank-you letter to Sam', JSON.stringify({ text: s?.text }));

    console.log('\n== removing');
    await b.press('.documents .tools button', 'Remove');
    s = await until(async () => { const now = await screen(b); return now?.rows.length === 1 ? now : null; });
    check('Remove takes it off the list, leaving the résumé on the page', s?.rows[0].id === 'resume' && s.title === 'Résumé', JSON.stringify(s?.rows));
    check('and it can be brought back from the Activity screen', log().at(-1).by === 'screen' && log().at(-1).undo?.how === 'document-removed' && (await api('/api/documents')).length === 1);
    await api('/api/activity/undo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [log().at(-1).id] }) });
    s = await until(async () => { const now = await screen(b); return now?.rows.length === 2 ? now : null; });
    check('brought back, it is on the open screen again without a reload', s?.rows[0].title === 'Thank-you letter to Sam', JSON.stringify(s?.rows));
  }

  if (PART === 'phone') {
    b = await browser({ port: 9750, width: 390, height: 844, motion: false });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open();
    console.log('== on a phone');
    await menu(b, 'Documents');
    let s = await screen(b);
    check('the list comes first, by itself', s?.list === true && s.page === false && s.rows.map((r) => r.id).join() === 'aaa111,bbb222,resume', JSON.stringify({ list: s?.list, page: s?.page, rows: s?.rows.map((r) => r.id) }));
    const over = () => b.q("(() => { const w = innerWidth; return $$('.documents *').filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > w + 1 || r.left < -1); }).map((e) => e.tagName + '.' + e.className).slice(0, 5); })()");
    check('and fits the width, long titles included', (await over()).length === 0, (await over()).join(' '));
    await b.shot('documents-phone-list');
    await b.press('.documents nav button', 'Motivation letter');
    await sleep(400);
    s = await screen(b);
    check('picking one shows its page in place of the list', s.list === false && s.page === true && s.about === 'aaa111' && /^Motivation letter/.test(s.title), JSON.stringify({ list: s.list, page: s.page, about: s.about }));
    check('which fits the width too', (await over()).length === 0, (await over()).join(' '));
    const scrolls = await b.q("(() => { const a = $('.documents article'); const t = $('.documents div.sheet'); return { text: t.scrollHeight > t.clientHeight + 20, page: a.scrollHeight > a.clientHeight + 20 }; })()");
    check('whose text scrolls when it is longer than the screen, under a title and buttons that stay', scrolls.text === true && scrolls.page === false, scrolls);
    await b.shot('documents-phone-page');
    await b.press('.documents article .back');
    await sleep(400);
    s = await screen(b);
    check('Back returns to the list', s.list === true && s.page === false);
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
