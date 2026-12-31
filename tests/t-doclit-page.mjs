/* The Documents screen: what was changed in a document from elsewhere (by the assistant above all) is lit for a few seconds, and a place where something was taken out is marked. PART=desk or PART=phone. COPY names a fresh copy of the app. */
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
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const para = 'This paragraph is here to make the page long enough to scroll on any screen, large or small. ';
const numbered = Array.from({ length: 40 }, (_, index) => `${index + 1}. ${para.repeat(3).trim()}`);
const LONG = ['Dear reader,', ...numbered].join('\n\n');
const NOTE = 'Dear landlord,\n\nThe heating is broken.\n\nIt has been cold for a week.\n\nYours,\nA. Tenant';
const SEEN = V + '/seen-' + COPY + '.json';

mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/documents.json',
  JSON.stringify([
    { id: 'aaa111', name: 'A long letter', text: LONG, savedAt: iso(2), updatedAt: iso(1) },
    { id: 'ccc333', name: 'A short note', text: NOTE, savedAt: iso(4), updatedAt: iso(3) },
    { id: 'eee555', name: 'Another note', text: 'One.\n\nTwo.\n\nThree.', savedAt: iso(5), updatedAt: iso(5) },
  ]),
);
writeFileSync(SEEN, '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
/** Change a document as something other than this page would: the assistant, or another device. */
const change = async (id, patch) => {
  const response = await fetch('http://localhost:5199/api/documents/' + id, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
  if (!response.ok) throw new Error('could not change ' + id + ': ' + response.status + ' ' + (await response.text()));
};

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9817 }) : await browser({ port: 9818, width: 500, height: 800 });
  const openMenu = async () => {
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.evaluate("[...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim().startsWith('Documents')).scrollIntoView({ block: 'center' })");
    await sleep(300);
    await b.press('.menu button', 'Documents');
    await until(() => b.q("Boolean($('.documents:not([data-leaving]) nav li'))"), Boolean);
    await sleep(400);
  };
  const pick = async (id) => {
    /* On a narrow screen the list is behind the document being read. */
    if (await b.q("$('.documents nav').getClientRects().length === 0")) {
      await b.evaluate("document.querySelector('.documents article .back').scrollIntoView({ block: 'center' })");
      await sleep(200);
      await b.press('.documents article .back');
      await until(() => b.q("$('.documents nav').getClientRects().length > 0"), Boolean);
    }
    await b.evaluate(`document.querySelector('.documents nav li[data-id=${id}] button').scrollIntoView({ block: 'center' })`);
    await sleep(250);
    await b.press(`.documents nav li[data-id=${id}] button`);
    await until(() => b.q(`$('.documents article')?.dataset.about === '${id}' && $('.documents article').getClientRects().length > 0`), Boolean);
    await sleep(200);
  };
  /* What is lit in the text on the page, and where the text stands. */
  const view = () =>
    b.q(`(() => {
      const sheet = $('.documents:not([data-leaving]) div.sheet');
      if (!sheet) return null;
      const box = sheet.getBoundingClientRect();
      const within = (e) => { const r = e.getBoundingClientRect(); return r.bottom > box.top + 2 && r.top < box.bottom - 2; };
      const lit = [...sheet.querySelectorAll('[data-changed]')];
      const gone = [...sheet.querySelectorAll('.gone')];
      return {
        about: $('.documents article').dataset.about,
        text: sheet.textContent,
        lit: lit.map((e) => e.textContent),
        ground: lit[0] ? getComputedStyle(lit[0]).backgroundColor : null,
        inView: lit.length ? lit.some(within) : gone.some((e) => { const r = e.getBoundingClientRect(); return r.top > box.top - 40 && r.top < box.bottom + 40; }),
        gone: gone.map((e) => ({ before: e.nextElementSibling?.textContent ?? null, last: e.hasAttribute('data-last'), high: Math.round(e.getBoundingClientRect().height), label: getComputedStyle(e, '::after').content })),
        fading: sheet.hasAttribute('data-fading'),
        top: Math.round(sheet.scrollTop),
        high: sheet.scrollHeight,
        wide: document.documentElement.scrollWidth <= innerWidth + 1,
      };
    })()`);
  const plain = (v) => v && v.lit.length === 0 && v.gone.length === 0 && !v.fading;
  const clear = (colour) => !colour || colour === 'transparent' || /, 0\)$/.test(colour);

  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }), 'companion.documents.glide': 'on' });
  await sleep(900);
  await openMenu();
  await pick('ccc333');
  let v = await view();
  check('a document that nobody changed has nothing lit, and reads as it was written', plain(v) && v.text === NOTE, v);

  console.log('\n== a paragraph changed and one added');
  const SECOND = 'Dear landlord,\n\nThe heating is broken again.\n\nIt has been cold for a week.\n\nPlease send someone on Monday.\n\nYours,\nA. Tenant';
  await change('ccc333', { title: 'A short note', text: SECOND });
  v = await until(view, (s) => s?.lit.length === 2);
  check('changed from elsewhere while it is open, the paragraph that was changed and the one that was added are lit', v?.lit.join(' | ') === 'The heating is broken again. | Please send someone on Monday.' && !clear(v.ground), v);
  check('and nothing else: the text on the page is the new version to the letter, with no place marked as a removal', v.text === SECOND && v.gone.length === 0, v);
  const litHigh = v.high;
  await b.shot('doclit-' + PART + '-changed');
  v = await until(view, (s) => s?.fading === true, 40, 100);
  check('after a couple of seconds the light begins to fade', v?.fading === true && v.lit.length === 2, v);
  v = await until(view, plain, 40, 100);
  check('and then it is gone, leaving the text as it stands', plain(v) && v.text === SECOND, v);
  check('lit or not, the text takes up the same room', litHigh === v.high, litHigh + ' then ' + v.high);

  console.log('\n== a paragraph taken out');
  const THIRD = 'Dear landlord,\n\nThe heating is broken again.\n\nPlease send someone on Monday.\n\nYours,\nA. Tenant';
  await change('ccc333', { title: 'A short note', text: THIRD });
  v = await until(view, (s) => s?.gone.length === 1);
  check('where a paragraph was taken out and nothing put in its place, the gap is marked, and no paragraph is lit', v?.gone.length === 1 && v.gone[0].before === 'Please send someone on Monday.' && !v.gone[0].last && v.lit.length === 0 && /Removed/.test(v.gone[0].label), v);
  check('the mark takes up no room, and the text is the new version to the letter', v.gone[0].high === 0 && v.text === THIRD, v);
  await b.shot('doclit-' + PART + '-removed');
  v = await until(view, plain, 60, 100);
  check('the mark goes after a few seconds too', plain(v), v);
  await change('ccc333', { title: 'A short note', text: 'Dear landlord,\n\nThe heating is broken again.\n\nPlease send someone on Monday.' });
  v = await until(view, (s) => s?.gone.length === 1);
  check('the last paragraph taken out is marked under the text', v?.gone.length === 1 && v.gone[0].last && v.lit.length === 0, v);
  await until(view, plain, 60, 100);

  if (PART === 'desk') {
    console.log('\n== what is not pointed out');
    await change('ccc333', { title: 'A short note to the landlord', text: 'Dear landlord,\n\nThe heating is broken again.\n\nPlease send someone on Monday.' });
    await until(() => b.q("$('.documents article .title')?.textContent"), (title) => title === 'A short note to the landlord');
    await sleep(500);
    check('a new title alone lights nothing in the text', plain(await view()), await view());
    await b.press('.documents article .tools button', 'Edit');
    await until(() => b.q("Boolean($('.documents textarea.sheet'))"), Boolean);
    await b.evaluate("(() => { const i = document.querySelector('.documents textarea.sheet'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, 'Dear landlord,\\n\\nI wrote this paragraph myself.\\n\\nPlease send someone on Monday.'); i.dispatchEvent(new Event('input', { bubbles: true })); })()");
    await sleep(150);
    await b.press('.documents article .tools button.main');
    v = await until(view, (s) => s?.text.includes('I wrote this paragraph myself.'));
    await sleep(900);
    v = await view();
    check('a correction typed on this page is the reader\'s own: it is saved and nothing is lit', v?.text.includes('I wrote this paragraph myself.') && plain(v), v);

    console.log('\n== changed while the screen was closed');
    await b.key('Escape');
    await until(() => b.q("!$('.documents')"), Boolean);
    await change('eee555', { title: 'Another note', text: 'One.\n\nTwo, said differently.\n\nThree.' });
    await sleep(1500);
    await openMenu();
    await pick('eee555');
    v = await until(view, (s) => s?.lit.length === 1, 30, 100);
    check('a document changed while the screen was closed is lit when it is next opened', v?.about === 'eee555' && v.lit.join() === 'Two, said differently.', v);
    v = await until(view, plain, 60, 100);
    await pick('ccc333');
    await pick('eee555');
    await sleep(600);
    check('and once shown, it is not lit a second time', plain(await view()), await view());

    console.log('\n== a long document');
    await pick('aaa111');
    await sleep(400);
    const edited = [...numbered];
    edited[29] = '30. This one was rewritten from the first word to the last.';
    await change('aaa111', { title: 'A long letter', text: ['Dear reader,', ...edited].join('\n\n') });
    v = await until(view, (s) => s?.lit.length === 1 && s.inView && s.top > 200, 60, 150);
    check('a change far down a long document is brought into view, lit', v?.lit.join() === edited[29] && v.inView && v.top > 200, { lit: v?.lit, inView: v?.inView, top: v?.top });
    await b.shot('doclit-desk-long');
    v = await until(view, plain, 60, 100);
    const rested = v.top;
    await sleep(3000);
    v = await view();
    check('with Auto-scroll on, the text is left where the change is and not moved along', Math.abs(v.top - rested) <= 2, rested + ' then ' + v.top);

    console.log('\n== the assistant');
    await change('ccc333', { title: 'A short note', text: NOTE });
    await pick('ccc333');
    await until(view, plain, 80, 100);
    await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, 'rewrite ccc333'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(80);
    await b.evaluate("document.querySelector('.composer button[type=submit]').click()");
    v = await until(view, (s) => s?.lit.length === 2, 80, 150);
    check('asked to change a document that is open, he puts the new version in its place and what he changed is lit', v?.about === 'ccc333' && v.lit.join(' | ') === 'The heating has now been broken for nine days. | Please send someone before Friday.' && v.gone.length === 0, v);
    await b.shot('doclit-desk-assistant');
    const told = await until(() => { try { return JSON.parse(readFileSync(SEEN, 'utf8')); } catch { return {}; } }, (seen) => /Replaced with the new version/.test(seen.given ?? ''), 60, 100);
    check('and he is told that it is lit, so that he says what he changed and not where to look', /The paragraphs you changed or added are lit on the page for a few seconds/.test(told.given ?? ''), told.given);
    v = await until(view, plain, 80, 100);
    check('which goes out by itself as before', plain(v), v);
  }

  if (PART === 'phone') {
    await change('ccc333', { title: 'A short note', text: 'Dear landlord,\n\nThe heating is broken again.\n\nThis line is new, and long enough that it has to wrap on a narrow screen before it comes to its end.' });
    v = await until(view, (s) => s?.lit.length === 1);
    check('phone: the new paragraph is lit, wrapped over its lines, and nothing spills off the side', v?.lit.length === 1 && v.wide, v);
    await b.shot('doclit-phone-wrapped');
    v = await until(view, plain, 60, 100);
    check('phone: and it goes out', plain(v), v);
  }

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
