/* The saved topics of the Discuss view, in the browser: a few lines, the rest a press away, grouped by idea, one open at a time. Made-up topics and a pretend model. PART=desk or phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART ?? 'desk';
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 800) + ')' : ''));
};
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const dayKey = (daysAgo) => { const d = new Date(Date.now() - daysAgo * DAY); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const short = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const DATA = V + '/' + COPY + '/data';

const blank = { what: '', why: '', questions: [], decisions: [], notes: [], phases: [], tasks: [], links: [] };
const pages = (n) => Array.from({ length: n }, (_, i) => ({ title: 'Page ' + (i + 1) + ' about it', url: 'https://example.org/page-' + (i + 1) }));
const topic = (n, title, savedAgo, readAgo, count = 2) => ({ id: 't000000' + n, title, note: 'Why ' + title.toLowerCase() + ' matters, in a sentence or two.', results: pages(count), savedAt: iso(savedAgo), ...(readAgo !== undefined && { doneOn: dayKey(readAgo) }) });
mkdirSync(DATA, { recursive: true });
writeFileSync(DATA + '/thoughts.json', JSON.stringify([
  { ...blank, id: 'bbbb0001', title: 'A weekend bread stall', stage: 'exploring', what: 'A stall selling bread at the market.', savedAt: iso(12), touchedAt: iso(2), reading: ['t0000002', 't0000005', 't0000008'] },
  { ...blank, id: 'bbbb0002', title: 'Learn the oud', stage: 'exploring', what: 'An hour a day.', savedAt: iso(12), touchedAt: iso(3), reading: ['t0000004'] },
]));
writeFileSync(DATA + '/topics.json', JSON.stringify([
  topic(6, 'Old phone plans', 6),
  topic(1, 'Flights in spring', 1, undefined, 1),
  topic(2, 'Market stall permits in Cairo and what each of them costs for a season of weekends', 2, undefined, 5),
  topic(3, 'Scholarship deadlines', 3),
  topic(4, 'Oud teachers nearby', 4),
  topic(5, 'Flour suppliers', 5),
  topic(7, 'Visa rules', 9, 2),
  topic(8, 'Oven prices', 9, 1),
  topic(9, 'Read long ago', 20, 9),
]));
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-hands.sh ' + COPY);
await sleep(2500);

const panel = (b) =>
  b.q(`(() => {
    const p = $('.side .findings.saved:not([data-leaving])');
    if (!p) return null;
    const box = p.getBoundingClientRect();
    const row = (d) => {
      const summary = d.querySelector(':scope > summary');
      const name = summary.querySelector('strong');
      const inner = d.querySelector('details.pages');
      return {
        id: d.dataset.id,
        open: d.open,
        done: d.dataset.done,
        spot: d.dataset.spot ?? null,
        title: name.textContent,
        when: summary.querySelector('span').textContent,
        high: Math.round(summary.getBoundingClientRect().height),
        cut: name.scrollWidth > name.clientWidth + 1,
        note: [...d.querySelectorAll(':scope > .note')].filter((n) => n.getClientRects().length > 0).map((n) => n.textContent),
        pages: inner ? { says: inner.querySelector('summary').textContent, open: inner.open, links: [...inner.querySelectorAll('a')].filter((a) => a.checkVisibility()).length } : null,
        buttons: [...d.querySelectorAll(':scope > .actions button')].filter((x) => x.getClientRects().length > 0).map((x) => x.textContent.trim()),
      };
    };
    const all = p.querySelector('button.all');
    return {
      count: p.querySelector('h2 small')?.textContent ?? null,
      rows: [...p.querySelectorAll('details[data-id]:not([data-leaving])')].map(row),
      groups: [...p.querySelectorAll('.group')].map((g) => ({ name: g.querySelector('h3').textContent, ids: [...g.querySelectorAll('details[data-id]:not([data-leaving])')].map((d) => d.dataset.id.slice(-1)).join('') })),
      empty: p.querySelector(':scope > .query')?.textContent ?? null,
      all: all ? { says: all.childNodes[0].textContent, more: all.querySelector('small')?.textContent ?? null, open: all.getAttribute('aria-expanded') } : null,
      box: { left: Math.round(box.left), right: Math.round(box.right), top: Math.round(box.top), bottom: Math.round(box.bottom) },
      over: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  })()`);
const ids = (p) => (p?.rows ?? []).map((row) => row.id.slice(-1)).join('');
const row = (p, n) => p?.rows.find((one) => one.id === 't000000' + n);
const until = async (b, ok, ms = 6000) => { let p; for (let waited = 0; waited < ms; waited += 120) { p = await panel(b); if (p && ok(p)) return p; await sleep(120); } return p; };
const summary = (n) => `.findings.saved details[data-id="t000000${n}"] > summary`;
const discuss = async (b) => { await b.press('.toggles button', 'Discuss'); await sleep(900); };

let b;
try {
  if (PART === 'desk') {
    b = await browser({ port: 9857 });
    await b.open();
    await discuss(b);

    console.log('== the few');
    let p = await until(b, (now) => now.rows.length > 0);
    check('the three newest still to be read are listed, the newest first', ids(p) === '123', ids(p));
    check('with how many are waiting in all', p.count === '6 to read', p.count);
    check('each is one line: its name and the day it was saved', p.rows.every((one) => one.high <= 40 && !one.open) && row(p, 1).when === short(1) && row(p, 3).when === short(3), JSON.stringify(p.rows.map((one) => [one.high, one.when])));
    check('a long name is cut off, not wrapped', row(p, 2).cut && !row(p, 1).cut, JSON.stringify(p.rows.map((one) => one.cut)));
    check('nothing is grouped while they are so few', p.groups.length === 0, p.groups);
    check('one button offers the rest, and says what the rest is', p.all?.says === 'Show all 8' && p.all.more === '3 more to read, 2 read' && p.all.open === 'false', p.all);
    check('a topic read more than a week ago has cleared itself', !(await api('/api/topics')).some((one) => one.id === 't0000009'));
    await b.shot('topics-desk-0-few');

    console.log('\n== opening one');
    await b.press(summary(2));
    p = await until(b, (now) => row(now, 2)?.open);
    check('a press opens it to its note', row(p, 2).open && row(p, 2).note.some((n) => /^Why market stall permits/.test(n)), row(p, 2).note);
    check('and says which idea it was saved for', row(p, 2).note.some((n) => /For your idea “A weekend bread stall”/.test(n)), row(p, 2).note);
    check('the pages that were found are a second step, not laid out', row(p, 2).pages?.says === 'The 5 pages found' && !row(p, 2).pages.open && row(p, 2).pages.links === 0, row(p, 2).pages);
    check('opened, its name is given in full', !row(p, 2).cut && row(p, 2).high > 40, JSON.stringify([row(p, 2).cut, row(p, 2).high]));
    check('with the two things to do with it', row(p, 2).buttons.join() === "I've read this,Remove", row(p, 2).buttons);
    await b.shot('topics-desk-1-open');
    await b.press(`.findings.saved details[data-id="t0000002"] details.pages > summary`);
    p = await until(b, (now) => row(now, 2)?.pages.open);
    check('asked for, the pages are listed', row(p, 2).pages.open && row(p, 2).pages.links === 5, row(p, 2).pages);
    await b.press(summary(1));
    p = await until(b, (now) => row(now, 1)?.open);
    check('opening another shuts the one that was open', row(p, 1).open && !row(p, 2).open && row(p, 1).pages.says === 'The page found', JSON.stringify(p.rows.map((one) => one.open)));
    check('one that belongs to no idea says nothing of one', !row(p, 1).note.some((n) => /For your idea/.test(n)), row(p, 1).note);

    console.log('\n== all of them');
    await b.press('.findings.saved button.all');
    p = await until(b, (now) => now.rows.length === 8);
    check('Show all lists every one, those still to be read before those read', ids(p).length === 8 && p.rows.filter((one) => one.done === 'true').map((one) => one.id.slice(-1)).join('') === '87', ids(p));
    check('under the idea each was saved for, and the rest on their own, last', JSON.stringify(p.groups) === JSON.stringify([{ name: 'A weekend bread stall', ids: '258' }, { name: 'Learn the oud', ids: '4' }, { name: 'On their own', ids: '1367' }]), p.groups);
    check('one already read says when', row(p, 8).when === 'Read ' + short(1) && row(p, 7).when === 'Read ' + short(2), [row(p, 8).when, row(p, 7).when]);
    check('the button now takes them away again', p.all?.says === 'Show fewer' && p.all.open === 'true' && p.all.more === null, p.all);
    check('the panel stays inside the screen', p.box.left >= 0 && p.box.bottom <= 900 && !p.over, p.box);
    await b.shot('topics-desk-2-all');
    await b.press(summary(8));
    p = await until(b, (now) => row(now, 8)?.open);
    check('a read one says when it will clear itself, and where to', row(p, 8).note.some((n) => n.includes(`It clears itself from this list on ${short(-6)}, into the Recycle bin.`)), row(p, 8).note);
    check('under its idea\'s heading, the idea is not said again', !row(p, 8).note.some((n) => /For your idea/.test(n)), row(p, 8).note);
    check('and it can be marked as waiting again', row(p, 8).buttons.join() === 'Mark as waiting,Remove', row(p, 8).buttons);
    await b.shot('topics-desk-3-read');
    await b.press('.findings.saved button.all');
    p = await until(b, (now) => now.rows.length === 3);
    check('Show fewer goes back to the three', ids(p) === '123' && p.groups.length === 0 && p.all.says === 'Show all 8', ids(p));

    console.log('\n== reading one');
    await b.press(summary(1));
    await until(b, (now) => row(now, 1)?.open);
    await b.press(`.findings.saved details[data-id="t0000001"] .actions button`, "I've read this");
    p = await until(b, (now) => ids(now) === '234');
    check('marked as read, it leaves the few and the next one waiting comes in', ids(p) === '234', ids(p));
    check('and the counts follow', p.count === '5 to read' && p.all.says === 'Show all 8' && p.all.more === '2 more to read, 3 read', JSON.stringify([p.count, p.all]));

    console.log('\n== being shown one that is not among the few');
    await b.type('point discuss t0000006');
    p = await until(b, (now) => row(now, 6)?.spot === 'true', 9000);
    check('pointed at, a topic outside the few is found by listing them all', row(p, 6)?.spot === 'true' && row(p, 6).open && p.rows.length === 8 && p.all.says === 'Show fewer', JSON.stringify({ rows: p.rows.length, six: row(p, 6), all: p.all }));

    console.log('\n== with nothing left to read');
    for (const n of [2, 3, 4, 5, 6]) await api('/api/topics/t000000' + n, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ done: true }) });
    await b.open();
    await discuss(b);
    p = await until(b, (now) => now.all !== null);
    check('the panel says so, and lists none', p.rows.length === 0 && p.empty === 'Nothing waiting to be read.' && p.count === null, JSON.stringify({ rows: p.rows.length, empty: p.empty, count: p.count }));
    check('with the read ones a press away', p.all.says === 'Show the 8 read' && p.all.more === null, p.all);
    await b.shot('topics-desk-4-none');
    await b.press('.findings.saved button.all');
    p = await until(b, (now) => now.rows.length === 8);
    check('which lists them, and the line goes', p.rows.length === 8 && p.empty === null && p.rows.every((one) => one.done === 'true'), JSON.stringify({ rows: p.rows.length, empty: p.empty }));

    console.log(b.errors.length ? '\npage messages:\n' + [...new Set(b.errors)].join('\n') : '\nno page errors');
  }

  if (PART === 'phone') {
    b = await browser({ port: 9858, width: 390, height: 844 });
    await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await b.open();
    await discuss(b);
    let p = await until(b, (now) => now.rows.length > 0);
    check('on a phone the three are listed, a line each, inside the screen', ids(p) === '123' && p.rows.every((one) => one.high <= 44) && p.box.left >= 0 && p.box.right <= 390 && !p.over, JSON.stringify({ ids: ids(p), high: p.rows.map((one) => one.high), box: p.box, over: p.over }));
    check('with the long name cut off and its date still in view', row(p, 2).cut && row(p, 2).when === short(2), JSON.stringify(row(p, 2)));
    await b.shot('topics-phone-0-few');
    await b.press('.findings.saved button.all');
    p = await until(b, (now) => now.rows.length === 8);
    check('all of them are listed in their groups, still inside the screen', p.groups.length === 3 && p.box.right <= 390 && !p.over, JSON.stringify({ groups: p.groups.length, box: p.box }));
    await b.shot('topics-phone-1-all');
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
