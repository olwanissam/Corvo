/* The Documents screen: a document's text scrolls by itself, apart from the list, and moves up on its own when Auto-scroll is on. PART=desk or PART=phone. COPY names a fresh copy of the app. */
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
const long = (opening) => opening + '\n\n' + Array.from({ length: 40 }, (_, index) => `${index + 1}. ${para.repeat(3).trim()}`).join('\n\n');

mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/documents.json',
  JSON.stringify([
    { id: 'aaa111', name: 'A long letter', text: long('Dear reader,'), savedAt: iso(2), updatedAt: iso(1) },
    { id: 'bbb222', name: 'Another long one', text: long('To whom it may concern,'), savedAt: iso(3), updatedAt: iso(2) },
    { id: 'ccc333', name: 'A short note', text: 'Dear landlord,\n\nThe heating is broken.', savedAt: iso(4), updatedAt: iso(3) },
    ...Array.from({ length: 24 }, (_, index) => ({ id: 'ddd' + String(index).padStart(3, '0'), name: 'Filler document ' + (index + 1), text: 'Nothing much.', savedAt: iso(10 + index), updatedAt: iso(10 + index) })),
  ]),
);
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);
const until = async (probe, ok, tries = 60, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9815 }) : await browser({ port: 9816, width: 500, height: 800 });
  const openDocuments = async (store = {}) => {
    await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }), ...store });
    await sleep(900);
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
  const view = () =>
    b.q(`(() => {
      const s = $('.documents:not([data-leaving])');
      const sheet = s?.querySelector('div.sheet');
      if (!sheet) return null;
      const nav = s.querySelector('nav');
      const article = s.querySelector('article');
      const sw = s.querySelector('[data-control=document-scroll]');
      return {
        about: article.dataset.about,
        top: Math.round(sheet.scrollTop),
        room: sheet.scrollHeight - sheet.clientHeight,
        nav: Math.round(nav.scrollTop),
        navRoom: nav.scrollHeight - nav.clientHeight,
        page: Math.round(article.scrollTop),
        pageRoom: article.scrollHeight - article.clientHeight,
        title: Math.round(article.querySelector('.title').getBoundingClientRect().top),
        tools: Math.round(article.querySelector('.tools').getBoundingClientRect().top),
        on: sw?.getAttribute('aria-checked') ?? null,
        moving: sw?.dataset.moving !== undefined,
        kept: localStorage.getItem('companion.documents.glide'),
        wide: document.documentElement.scrollWidth - window.innerWidth,
      };
    })()`);

  console.log('== a page of its own to scroll');
  await openDocuments();
  await pick('aaa111');
  let v = await view();
  check('the text of a long document has more than fits, in its own box', v.room > 500 && v.top === 0, v);
  check('the page around it does not scroll: title and buttons stay where they are', v.pageRoom <= 2, v);
  await b.evaluate("document.querySelector('.documents div.sheet').scrollTop = 600");
  await sleep(250);
  let after = await view();
  check('scrolling the text moves neither the title, the buttons nor the list', after.top === 600 && after.title === v.title && after.tools === v.tools && after.nav === v.nav && after.page === 0, [v, after]);
  if (PART === 'desk') {
    check('the list has its own scrolling too', v.navRoom > 100, v.navRoom);
    await b.evaluate("document.querySelector('.documents nav').scrollTop = 200");
    await sleep(250);
    after = await view();
    check('and moving the list leaves the text where it was', after.nav === 200 && after.top === 600, after);
  }
  check('nothing moves by itself while Auto-scroll is off, which is how it comes', v.on === 'false' && v.kept === null && (await (async () => { await sleep(2200); return (await view()).top; })()) === 600);
  check('the screen fits the width', after.wide <= 0, after.wide);
  await b.shot('docscroll-1-read-' + PART);

  console.log('\n== moving by itself');
  await b.evaluate("document.querySelector('.documents [data-control=document-scroll]').scrollIntoView({ block: 'center' })");
  await sleep(250);
  await b.press('.documents [data-control=document-scroll]');
  v = await until(view, (now) => now?.on === 'true');
  check('the switch is on, and this device remembers it', v.on === 'true' && v.kept === 'on', v);
  await pick('bbb222');
  v = await view();
  check('another document opens at its top', v.about === 'bbb222' && v.top <= 2, v);
  v = await until(view, (now) => now.top >= 8, 60, 150);
  check('and a moment later its text is moving up by itself', v.top >= 8 && v.moving === true, v);
  const first = v.top;
  await sleep(2000);
  v = await view();
  /* About a line every few seconds: slow enough to read along with. */
  check('slowly: a few lines in two seconds at most', v.top > first && v.top - first < 90, [first, v.top]);
  check('with the title, the buttons and the list still', v.page === 0 && v.pageRoom <= 2);
  await b.shot('docscroll-2-moving-' + PART);
  await b.evaluate("document.querySelector('.documents div.sheet').dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))");
  await sleep(300);
  const held = (await view()).top;
  await sleep(1500);
  v = await view();
  check('taking over with the wheel or a finger stops it', v.top === held && v.moving === false, [held, v]);
  await pick('ccc333');
  await sleep(1800);
  v = await view();
  check('a document that fits its page does not move', v.top === 0 && v.room <= 4 && v.moving === false, v);
  await pick('aaa111');
  v = await until(view, (now) => now.top >= 8, 60, 150);
  check('going back to a long one starts it again from the top', v.about === 'aaa111' && v.top >= 8 && v.top < 200, v);
  await b.evaluate("(() => { const s = document.querySelector('.documents div.sheet'); s.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 })); s.scrollTop = s.scrollHeight; })()");

  console.log('\n== kept, and switched off');
  check('the choice is kept on this device', (await b.q("localStorage.getItem('companion.documents.glide')")) === 'on');
  /* A page opened afresh by the test starts with what it is given, so it is given the choice as it was kept. */
  await openDocuments({ 'companion.documents.glide': 'on' });
  if (PART === 'phone') {
    await sleep(1800);
    check('on a narrow screen the list comes first, and nothing moves behind it', (await b.q("$('.documents article').getClientRects().length")) === 0);
    await pick('aaa111');
  }
  v = await until(view, (now) => now?.top >= 8, 60, 150);
  check('opened afresh, the screen still has it on and the text moves', v?.on === 'true' && v.top >= 8, v);
  await b.evaluate("document.querySelector('.documents [data-control=document-scroll]').scrollIntoView({ block: 'center' })");
  await sleep(250);
  await b.press('.documents [data-control=document-scroll]');
  v = await until(view, (now) => now?.on === 'false');
  const stopped = v.top;
  await sleep(1500);
  v = await view();
  check('switched off, it stops where it is and stays off', v.on === 'false' && v.kept === 'off' && v.top === stopped && v.moving === false, [stopped, v]);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
