/* The gallery in the browser: posting a photo, what is kept of it, the grid by date, one photo large. PART=desk or PART=phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};

/* Two photos from before, so that the gallery has more than one month in it. The picture is the smallest JPEG there is. */
const DOT = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');
const DATA = V + '/' + COPY + '/data';
mkdirSync(DATA + '/photos', { recursive: true });
/*
 * Half past eleven in the morning, UTC, and not another hour: late at night the runner moves a suite's clock by up to
 * eleven hours back or twelve forward so that it sees midday, and only within that hour is the photo's day the same
 * under every such move. At 09:00 it fell on the day before whenever the suites ran between 22:00 and midnight UTC.
 */
const old = [
  { id: 'aaaa0002', caption: 'Last summer by the sea', postedAt: '2025-08-17T15:30:00.000Z', editedAt: '2025-08-17T15:30:00.000Z', width: 1, height: 1, bytes: 600, kind: 'jpeg' },
  { id: 'aaaa0001', caption: 'A walk in November\n\nCold, and the light was low all afternoon. I took the long way round by the river and did not see anyone for an hour.', postedAt: '2026-11-03T11:30:00.000Z', editedAt: '2026-11-03T11:30:00.000Z', width: 1, height: 1, bytes: 600, kind: 'jpeg' },
];
writeFileSync(DATA + '/photos.json', JSON.stringify(old));
for (const photo of old) for (const name of [photo.id + '.jpg', photo.id + '.thumb.jpg']) writeFileSync(DATA + '/photos/' + name, DOT);

execSync('bash ' + V + '/start-habits.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init);
const until = async (probe, ok, tries = 100, gap = 150) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
const now = new Date();
const thisMonth = now.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const today = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9801 }) : await browser({ port: 9802, width: 500, height: 800 });
  await b.open({ 'companion.voice': JSON.stringify({ standby: false, fill: false }) });
  /* A picture drawn in the page and handed to the file picker as a file, as if chosen from the device. Returns what the file weighs. */
  const pick = (name, w, h, type = 'image/png') =>
    b.evaluate(`(async () => {
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
      const g = c.getContext('2d'); const fade = g.createLinearGradient(0, 0, c.width, c.height); fade.addColorStop(0, '#1d6fa5'); fade.addColorStop(1, '#f2b56b'); g.fillStyle = fade; g.fillRect(0, 0, c.width, c.height);
      for (let i = 0; i < 500; i++) { g.fillStyle = 'hsl(' + ((i * 37) % 360) + ' 70% ' + (35 + (i % 40)) + '%)'; g.beginPath(); g.arc((i * 997) % c.width, (i * 613) % c.height, 10 + (i % 60), 0, 7); g.fill(); }
      const blob = ${JSON.stringify(type)} === 'text/plain' ? new Blob(['these are words, not a picture']) : await new Promise((r) => c.toBlob(r, ${JSON.stringify(type)}));
      const file = new File([blob], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} });
      const basket = new DataTransfer(); basket.items.add(file);
      const input = document.querySelector('.gallery input[type=file]'); input.files = basket.files; input.dispatchEvent(new Event('change', { bubbles: true }));
      return blob.size;
    })()`);
  const write = (selector, words) => b.evaluate(`(() => { const i = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const tap = async (selector, text) => {
    await b.evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))?.scrollIntoView({ block: 'nearest' })`);
    await sleep(150);
    await b.press(selector, text);
  };
  const arrow = async (key) => { for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: key === 'ArrowRight' ? 39 : 37 }); };
  const grid = () => b.q(`({ open: !!$('.gallery'), months: $$('.gallery section').map((s) => [s.querySelector('h3').textContent, [...s.querySelectorAll('li')].map((li) => li.dataset.id)]), tiles: $$('.gallery .tiles li').map((li) => ({ id: li.dataset.id, when: li.querySelector('time').textContent, words: li.querySelector('span')?.textContent ?? '', label: li.querySelector('button').getAttribute('aria-label'), w: Math.round(li.getBoundingClientRect().width), x: Math.round(li.getBoundingClientRect().left), y: Math.round(li.getBoundingClientRect().top), img: [li.querySelector('img').getAttribute('src'), Math.round(li.querySelector('img').getBoundingClientRect().width), Math.round(li.querySelector('img').getBoundingClientRect().height)], lines: li.querySelector('span') ? Math.round(li.querySelector('span').getBoundingClientRect().height / parseFloat(getComputedStyle(li.querySelector('span')).lineHeight)) : 0 })), count: $('.gallery header small')?.textContent ?? null, hint: $('.gallery .hint')?.textContent ?? null, compose: !!$('.gallery .compose'), photo: $('.gallery .photo')?.dataset.id ?? null, problem: $('.gallery .problem')?.textContent ?? null, wide: document.documentElement.scrollWidth - innerWidth, panel: (() => { const r = $('.gallery .history-panel').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.width), innerWidth]; })() })`);
  const ids = (view) => view.tiles.map((t) => t.id);

  await b.press('[data-control=menu]');
  await sleep(400);
  const entry = await b.q("(() => { const item = $$('.menu [role=menuitem]').find((e) => e.firstChild.textContent.trim() === 'Gallery'); return item ? item.closest('[role=group]').getAttribute('aria-label') : null; })()");
  check('the Menu has a Gallery entry, among the things of your own life', entry === 'Life and practice', entry);
  await b.press('.menu button', 'Gallery');
  let view = await until(grid, (v) => v?.open && v.tiles.length === 2);
  check('the gallery opens with the photos already kept, the newest first, each under its month', JSON.stringify(view.months) === JSON.stringify([['November 2026', ['aaaa0001']], ['August 2025', ['aaaa0002']]]) && view.count === '2 photos', view.months);
  check('a tile says the day it was posted and what was written', view.tiles[0].when === '3 Nov' && view.tiles[0].words.startsWith('A walk in November') && /^Photo posted 3 Nov: A walk in November$/.test(view.tiles[0].label), view.tiles[0]);
  check('a long entry is cut to two lines on its tile', view.tiles[0].lines === 2 && view.tiles[1].lines <= 2, view.tiles.map((t) => t.lines));

  console.log('\n== posting');
  const weight = await pick('IMG_2041.png', 4000, 3000);
  view = await until(grid, (v) => v.compose);
  const draft = await b.q("({ preview: $('.gallery .compose img').getAttribute('src').slice(0, 5), focus: document.activeElement === $('.gallery .compose textarea'), note: $('.gallery .compose small').textContent })");
  check('picking a photo shows it with a place to write, before anything is sent', view.compose && draft.preview === 'blob:' && draft.focus && ids(view).length === 2 && (await (await api('/api/photos')).json()).length === 2, draft);
  await write('.gallery .compose textarea', 'The harbour this morning\n\nUp before six to see the boats go out.');
  await b.shot('gallery-1-compose-' + PART);
  await b.press('.gallery .compose button[type=submit]');
  view = await until(grid, (v) => v.tiles.length === 3 && !v.compose, 200);
  const list = await (await api('/api/photos')).json();
  const posted = list[0];
  check('posted, it is first in the gallery under this month, dated today', view.months[0][0] === thisMonth && view.months[0][1].join() === posted.id && view.tiles[0].when === today && view.tiles[0].words.startsWith('The harbour this morning') && view.count === '3 photos', [view.months[0], view.tiles[0].when]);
  check('the caption and the moment of posting are what the server keeps', posted.caption === 'The harbour this morning\n\nUp before six to see the boats go out.' && Math.abs(Date.parse(posted.postedAt) - Date.now()) < 60_000, posted);
  const kept = readdirSync(DATA + '/photos').filter((f) => f.startsWith(posted.id)).map((f) => [f, statSync(DATA + '/photos/' + f).size]);
  const size = await b.evaluate(`(async () => { const load = (src) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = src; }); return JSON.stringify([await load('/api/photos/${posted.id}/image'), await load('/api/photos/${posted.id}/thumb')]); })()`).then(JSON.parse);
  check('what is kept is a copy 1600 pixels on its longer side and a thumbnail of 480, not the 4000-pixel original', JSON.stringify(size) === '[[1600,1200],[480,360]]' && posted.width === 1600 && posted.height === 1200, size);
  const total = kept.reduce((sum, file) => sum + file[1], 0);
  check('two small files, WebP, a fraction of what the original weighed', kept.length === 2 && kept.every((file) => file[0].endsWith('.webp')) && total < weight / 4 && total < 1_500_000, [weight, kept]);
  check('the tile shows the thumbnail as a square', view.tiles[0].img[0] === '/api/photos/' + posted.id + '/thumb' && Math.abs(view.tiles[0].img[1] - view.tiles[0].img[2]) <= 1, view.tiles[0].img);

  await pick('portrait.jpg', 1200, 2400, 'image/jpeg');
  await until(grid, (v) => v.compose);
  await b.press('.gallery .compose button[type=submit]');
  view = await until(grid, (v) => v.tiles.length === 4 && !v.compose, 200);
  await pick('small.png', 300, 200);
  await until(grid, (v) => v.compose);
  await write('.gallery .compose textarea', 'A small one');
  await b.press('.gallery .compose button[type=submit]');
  view = await until(grid, (v) => v.tiles.length === 5 && !v.compose, 200);
  const all = await (await api('/api/photos')).json();
  check('a tall photo keeps its shape, and one posted with nothing written is kept as it is', all[1].width === 800 && all[1].height === 1600 && all[1].caption === '' && view.tiles[1].words === '', all[1]);
  check('a photo already small is not made larger', all[0].width === 300 && all[0].height === 200, all[0]);
  check('the three posted today are in the order they were posted, the latest first, ahead of the older months', ids(view).join() === [all[0].id, all[1].id, posted.id, 'aaaa0001', 'aaaa0002'].join() && view.months.map((m) => m[0]).join() === [thisMonth, 'November 2026', 'August 2025'].join(), view.months);
  const cols = new Set(view.tiles.map((t) => t.x)).size;
  check(PART === 'desk' ? 'on a wide screen the tiles stand several to a row' : 'on a narrow screen there are still at least two to a row, and nothing runs off the side', (PART === 'desk' ? cols >= 3 && new Set(view.tiles.slice(0, 3).map((t) => t.y)).size === 1 : cols >= 2) && view.wide <= 0 && view.tiles.every((t) => t.x >= view.panel[0] && t.x + t.w <= view.panel[0] + view.panel[1] + 1), [cols, view.wide, view.panel]);
  if (PART === 'phone') check('and the gallery fills the screen', view.panel[0] === 0 && view.panel[1] === view.panel[2], view.panel);
  await b.shot('gallery-2-grid-' + PART);

  await pick('notes.txt', 10, 10, 'text/plain');
  await until(grid, (v) => v.compose);
  await b.press('.gallery .compose button[type=submit]');
  view = await until(grid, (v) => v.problem);
  check('a file that is not a picture is refused in words, and nothing is posted', /could not be read as a photo/.test(view.problem ?? '') && view.compose && (await (await api('/api/photos')).json()).length === 5, view.problem);
  await b.press('.gallery .compose button', 'Cancel');
  view = await until(grid, (v) => !v.compose);
  check('Cancel puts it away', !view.compose && view.problem === null && view.tiles.length === 5);

  console.log('\n== one photo');
  await b.press('.gallery .tiles li[data-id=aaaa0001] button');
  const one = () => b.q("(() => { const p = $('.gallery .photo'); if (!p) return null; const img = p.querySelector('img'); const r = img.getBoundingClientRect(); const body = $('.gallery .history-body').getBoundingClientRect(); return { id: p.dataset.id, src: img.getAttribute('src'), when: p.querySelector('time').textContent, words: p.querySelector('.words')?.textContent ?? null, breaks: p.querySelector('.words') ? getComputedStyle(p.querySelector('.words')).whiteSpace : null, inset: Math.round((p.querySelector('.words')?.getBoundingClientRect().left ?? 0) - p.querySelector('time').getBoundingClientRect().left), newer: p.querySelector('[aria-label=\"Newer photo\"]').disabled, older: p.querySelector('[aria-label=\"Older photo\"]').disabled, editing: !!p.querySelector('textarea'), sure: !!p.querySelector('.danger'), fits: r.left >= body.left - 1 && r.right <= body.right + 1, tiles: $$('.gallery .tiles li').length }; })()");
  let photo = await until(one, (v) => v?.id === 'aaaa0001');
  check('pressing a tile opens the photo large, with the whole of what was written and the day and time it was posted', photo.src === '/api/photos/aaaa0001/image' && /^Tuesday,? 3 November 2026 at \d\d:\d\d$/.test(photo.when) && photo.words.includes('I took the long way round by the river') && photo.breaks === 'pre-wrap' && photo.inset === 0 && photo.tiles === 0, photo);
  await arrow('ArrowRight');
  photo = await until(one, (v) => v?.id === 'aaaa0002');
  check('the right arrow goes to the older one, which is the last', photo.id === 'aaaa0002' && photo.older && !photo.newer, photo);
  await arrow('ArrowLeft');
  await arrow('ArrowLeft');
  photo = await until(one, (v) => v?.id === posted.id);
  check('and the left arrow back towards the newer ones', photo.id === posted.id && photo.fits, photo);
  const reach = await b.q("(() => { const body = $('.gallery .history-body').getBoundingClientRect(); const row = [...$$('.gallery .photo .tools')].at(-1).getBoundingClientRect(); return [Math.round(row.bottom), Math.round(body.bottom)]; })()");
  if (PART === 'desk') check('on a wide screen the photo, its words and the buttons under them are all in view without scrolling', reach[0] <= reach[1], reach);
  await b.shot('gallery-3-photo-' + PART);
  await tap('.gallery .photo .tools button', 'Edit the words');
  await until(one, (v) => v.editing);
  await write('.gallery .photo textarea', 'The harbour, early');
  await arrow('ArrowRight');
  photo = await one();
  check('while the words are being changed, the arrows do not turn the page', photo.id === posted.id && photo.editing, photo);
  await tap('.gallery .photo .tools button', 'Save');
  photo = await until(one, (v) => !v.editing);
  const after = (await (await api('/api/photos')).json()).find((p) => p.id === posted.id);
  check('a changed caption is kept, and the photo keeps the date it was posted', photo.words === 'The harbour, early' && after.caption === 'The harbour, early' && after.postedAt === posted.postedAt && after.editedAt > posted.editedAt, [photo.words, after]);
  await tap('.gallery .photo .tools button', 'Delete');
  photo = await until(one, (v) => v.sure);
  check('Delete asks first', photo.sure && (await (await api('/api/photos')).json()).length === 5);
  await tap('.gallery .photo .tools button', 'Keep it');
  photo = await until(one, (v) => !v.sure);
  check('and "Keep it" keeps it', !photo.sure && photo.id === posted.id);
  await tap('.gallery .photo .tools button', 'Delete');
  await until(one, (v) => v.sure);
  await tap('.gallery .photo .tools button', 'Yes, delete it');
  photo = await until(one, (v) => v?.id === 'aaaa0001');
  const left = await until(async () => (await (await api('/api/photos')).json()).map((p) => p.id), (v) => v.length === 4);
  check('deleted, it is gone from the gallery and the next photo is shown', photo.id === 'aaaa0001' && !left.includes(posted.id), left);
  check('and its files are gone', !readdirSync(DATA + '/photos').some((f) => f.startsWith(posted.id)) && (await api('/api/photos/' + posted.id + '/image')).status === 404);
  await b.key('Escape');
  view = await until(grid, (v) => v.photo === null && v.tiles.length === 4);
  check('Escape goes back to all the photos', view.open && view.photo === null && ids(view).join() === [all[0].id, all[1].id, 'aaaa0001', 'aaaa0002'].join(), ids(view));
  await b.key('Escape');
  await sleep(600);
  check('and again closes the gallery', (await b.q("!$('.gallery') || $('.gallery').dataset.leaving === 'true'")) === true);
  const log = readFileSync(DATA + '/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line)).filter((e) => e.area === 'photo').map((e) => e.text);
  check('what was done is in the activity log', log.length === 5 && /^Posted the photo "The harbour this morning" to the gallery$/.test(log[0]) && /^Removed the photo "The harbour, early" from the gallery$/.test(log.at(-1)), log);

  /* The assistant opens the gallery at a photo it was asked for. */
  await b.type('show photo aaaa0002');
  photo = await until(one, (v) => v?.id === 'aaaa0002', 60);
  check('asked for a photo, he opens the gallery at it, large', photo?.id === 'aaaa0002' && photo.words === 'Last summer by the sea' && (await b.q("!!$('.gallery') && !$('.gallery .tiles')")) === true, photo);
  check('with nothing drawn round it: it has the screen to itself', (await b.q("$$('.gallery [data-spot], .gallery [data-only]').length")) === 0);
  await b.shot('gallery-asked-' + PART);
  await b.key('Escape');
  view = await until(grid, (v) => v.photo === null && v.tiles.length === 4);
  check('and from there the rest of the gallery is a step back', view.open && view.tiles.length === 4, ids(view));
  await b.key('Escape');
  await sleep(600);

  /* A picture attached to a message, such as a photo of a receipt: made small here, and looked at by the model. */
  const picked = await b.evaluate(`(async () => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 400; i++) { g.fillStyle = 'hsl(' + ((i * 53) % 360) + ' 60% ' + (30 + (i % 40)) + '%)'; g.fillRect((i * 811) % c.width, (i * 577) % c.height, 40 + (i % 90), 12 + (i % 30)); }
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    const basket = new DataTransfer(); basket.items.add(new File([blob], 'till receipt.PNG', { type: 'image/png' }));
    const input = document.querySelector('.composer input[type=file]'); input.files = basket.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    return blob.size;
  })()`);
  const attached = await until(() => b.q("$('.composer .attached span')?.textContent ?? null"), (v) => v !== null, 60);
  check('a picture can be attached to a message, and is named as the smaller copy it now is', /^till receipt\.(webp|jpg)$/.test(attached ?? ''), attached);
  check('the paperclip says so', /a picture such as a receipt/.test(await b.q("$('.composer .attach').title")) && /image\/\*/.test(await b.q("$('.composer input[type=file]').accept")));
  await b.type('record this receipt');
  const seenFile = V + '/seen-' + COPY + '.json';
  const seen = await until(() => { try { return JSON.parse(readFileSync(seenFile, 'utf8')); } catch { return null; } }, (v) => /^\[picture: /.test(v?.said ?? ''), 80);
  check('the model is shown the picture, with what was asked of it', /^\[picture: till receipt\.(webp|jpg)\] record this receipt$/.test(seen?.said ?? '') && /^image\/(webp|jpeg)$/.test(seen?.picture?.type ?? ''), seen);
  check('what was sent is the small copy, a fraction of the file that was picked', seen?.picture?.bytes > 2000 && seen.picture.bytes < picked / 2 && seen.picture.bytes < 1_500_000, [seen?.picture?.bytes, picked]);
  const answer = await until(() => b.q("$('.bubble')?.textContent ?? $('.exchange .said p')?.innerText ?? null"), (v) => /I see a picture/.test(v ?? ''), 60);
  check('and he answers about it', /I see a picture/.test(answer ?? ''), answer);
  check('the attachment is gone from the box once sent', (await b.q("$('.composer .attached')")) === null);
  check('it was not put in the gallery', (await (await api('/api/photos')).json()).length === 4);

  console.log(b.errors.length ? 'page messages:\n' + [...new Set(b.errors)].join('\n') : 'no page errors');
  failed += b.errors.length;
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
