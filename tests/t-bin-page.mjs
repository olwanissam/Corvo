/* The recycle bin, in the browser. PART=desk or PART=phone. COPY names a fresh copy of the app. */
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { browser, sleep } from './lib.mjs';

const V = process.env.TEST_WORK;
const COPY = process.env.COPY;
const PART = process.env.PART;
let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + name + (detail !== '' ? '  (' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) + ')' : ''));
};
const DAY = 86_400_000;
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
mkdirSync(V + '/' + COPY + '/data', { recursive: true });
writeFileSync(
  V + '/' + COPY + '/data/knowledge.json',
  JSON.stringify([
    { id: 'aa000001', kind: 'task', text: 'Call the bank' },
    { id: 'aa000002', kind: 'task', text: 'Buy milk' },
    { id: 'aa000003', kind: 'reminder', text: 'Water the plants' },
    { id: 'aa000004', kind: 'medication', text: 'Vitamin D', time: '08:00' },
  ]),
);
/* Removals from before today: one long past its week, one in its last hour, one with days to go, and a great many words in one. */
const was = (id, text, kind = 'task') => ({ id, kind, text });
const LONG = 'Write to the landlord about the heating, the hallway light and the letterbox, and ask when somebody can come to look at all three of them';
writeFileSync(
  V + '/' + COPY + '/data/activity.jsonl',
  [
    { id: 'old0000001', at: ago(9), by: 'screen', area: 'item', text: 'Removed the task "Nine days gone"', undo: { how: 'item-removed', item: was('bb000001', 'Nine days gone') } },
    { id: 'old0000002', at: ago(6.98), by: 'telegram', area: 'item', text: 'Removed the reminder "In its last hour"', undo: { how: 'item-removed', item: was('bb000002', 'In its last hour', 'reminder') } },
    { id: 'old0000003', at: ago(4.5), by: 'assistant', area: 'item', text: 'Removed the task "' + LONG + '"', undo: { how: 'item-removed', item: was('bb000003', LONG) } },
    { id: 'old0000004', at: ago(1.2), by: 'review', area: 'memory', text: 'Forgot "Likes short answers."', undo: { how: 'memory-removed', entry: { id: 'cc000001', kind: 'preference', text: 'Likes short answers.', savedAt: ago(30), updatedAt: ago(30) } } },
  ].map((entry) => JSON.stringify(entry) + '\n').join(''),
);
writeFileSync(V + '/seen-' + COPY + '.json', '{}');
execSync('bash ' + V + '/start-bin.sh ' + COPY);
await sleep(2500);
const api = (path, init) => fetch('http://localhost:5199' + path, init).then((r) => r.json());
const until = async (probe, ok, tries = 80, gap = 100) => { let value; for (let i = 0; i < tries; i++) { value = await probe(); if (ok(value)) return value; await sleep(gap); } return value; };
/* The file may be read while it is being written; such a read is simply tried again. */
const seen = () => { for (let i = 0; i < 5; i++) { try { return JSON.parse(readFileSync(V + '/seen-' + COPY + '.json', 'utf8')); } catch { /* again */ } } return {}; };

let b;
try {
  b = PART === 'desk' ? await browser({ port: 9841, motion: false }) : await browser({ port: 9842, width: 390, height: 844, motion: false });
  if (PART === 'phone') await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await b.open({ 'companion.voice': 'off' });
  /** Type a message and wait for its reply to be over. */
  const tell = async (words) => {
    await b.evaluate(`(() => { const i = document.querySelector('.composer textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(i, ${JSON.stringify(words)}); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(80);
    await b.evaluate("document.querySelector('.composer button[type=submit]').click()");
    await until(async () => seen(), (s) => s.said === words, 80, 100);
    await sleep(900);
  };
  /* The bin as it reads. */
  const bin = () =>
    b.q(`(() => {
      const screen = document.querySelector('.bin:not([data-leaving])');
      if (!screen) return null;
      return {
        title: screen.querySelector('h2').textContent,
        hint: screen.querySelector('.hint')?.textContent ?? '',
        rows: [...screen.querySelectorAll('.change')].map((row) => ({ id: row.dataset.id, line: row.querySelector('small').innerText.replace(/\\s+/g, ' ').trim(), text: row.querySelector('p').textContent, soon: row.dataset.soon, button: row.querySelector('button')?.textContent ?? '', trouble: row.querySelector('.trouble')?.textContent ?? '' })),
      };
    })()`);
  const openBin = async () => {
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.press('.menu button', 'Recycle bin');
    return until(bin, (v) => v && v.rows.length > 0 && !/Loading/.test(v.hint));
  };
  const items = async () => (await api('/api/items')).map((item) => item.text).sort().join();
  const click = (selector) => b.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);

  if (PART === 'desk') {
    console.log('== the bin in the Menu');
    await b.press('[data-control=menu]');
    await sleep(500);
    const entry = await b.q("(() => { const group = $$('.menu [role=group]').find((g) => g.getAttribute('aria-label') === 'Corvo'); const names = [...group.querySelectorAll('button')].map((e) => e.childNodes[0].textContent); const mine = [...group.querySelectorAll('button')].find((e) => /Recycle bin/.test(e.textContent)); return { names, hint: mine?.title ?? '' }; })()");
    check('it is listed with Corvo\'s own screens, after Activity', entry.names.findIndex((n) => /Recycle bin/.test(n)) === entry.names.findIndex((n) => /Activity/.test(n)) + 1 && /What was removed in the last 7 days, to put back/.test(entry.hint), entry);
    await b.press('.menu button', 'Recycle bin');
    let v = await until(bin, (s) => s && s.rows.length > 0);
    check('it opens and says what it is', v?.title === 'Recycle bin' && /Removed in the last 7 days\. Restore puts a thing back as it was; after 7 days it is cleared for good\./.test(v.hint), v?.hint);
    check('what was removed inside the week is listed, newest first, and what is older is not', v.rows.map((row) => row.id).join() === 'old0000004,old0000003,old0000002', v.rows.map((row) => row.id).join());
    check('a row says what the thing is, when and by whom it was removed, and how long it has', /^Memory · removed \w+ \d+ \w+ at \d\d:\d\d by Nightly review · 6 days left$/i.test(v.rows[0].line) && v.rows[0].text === 'Likes short answers.' && /^Task · removed .* by Corvo · 3 days left$/i.test(v.rows[1].line), [v.rows[0].line, v.rows[1].line]);
    check('one in its last day is marked, and says the hours it has', v.rows[2].soon === 'true' && /by Telegram · under an hour left$/.test(v.rows[2].line) && v.rows[0].soon === 'false', v.rows[2]);
    check('each has a Restore button', v.rows.every((row) => row.button === 'Restore'));
    await b.shot('bin-desk');
    await b.key('Escape');
    await sleep(500);
    check('Escape closes it', (await bin()) === null);

    console.log('\n== removing on a card');
    await b.press('.toggles button', 'Today');
    await until(() => b.q("!!$('.card[data-kind=task] li')"), Boolean);
    await click('button[aria-label="Remove Call the bank"]');
    await until(items, (list) => !/Call the bank/.test(list));
    await click('button[aria-label="Remove Water the plants"]');
    await until(items, (list) => !/Water the plants/.test(list));
    check('two things removed on their cards are off the board', (await items()) === 'Buy milk,Vitamin D', await items());
    v = await openBin();
    check('and in the bin, the latest first, removed today by you with the whole week to go', v.rows.length === 5 && v.rows[0].text === 'Water the plants' && /^Reminder · removed today at \d\d:\d\d by you · 7 days left$/i.test(v.rows[0].line) && v.rows[1].text === 'Call the bank' && /^Task · removed today/i.test(v.rows[1].line), v.rows.slice(0, 2));

    console.log('\n== putting back');
    await click('.bin [data-id="' + v.rows[1].id + '"] button');
    v = await until(bin, (s) => s && s.rows.length === 4);
    check('Restore puts the task back on the board as it was', /Call the bank/.test(await items()) && (await api('/api/items')).find((item) => item.text === 'Call the bank').id === 'aa000001', await items());
    check('and the row leaves the bin, the others staying', v.rows.length === 4 && !v.rows.some((row) => row.text === 'Call the bank') && v.rows[0].text === 'Water the plants', v.rows.map((row) => row.text));
    await click('.bin [data-id="old0000004"] button');
    v = await until(bin, (s) => s && s.rows.length === 3);
    check('a memory forgotten by the nightly review goes back into memory', (await api('/api/memories')).some((entry) => entry.id === 'cc000001' && entry.text === 'Likes short answers.') && v.rows.length === 3, v.rows.map((row) => row.text));
    await fetch('http://localhost:5199/api/items/aa000002', { method: 'DELETE' });
    v = await until(bin, (s) => s && s.rows.length === 4);
    check('with the bin open, something removed elsewhere shows in it at once', v.rows[0].text === 'Buy milk' && v.rows.length === 4, v.rows.map((row) => row.text));
    await b.key('Escape');
    await sleep(500);
    /* The day's cards were open behind the bin all along. */
    const card = await b.q("$$('.card[data-kind=task] li label span').map((e) => e.childNodes[0].textContent).join()");
    check('the Tasks card shows the task that was put back, and not the one removed since', /Call the bank/.test(card) && !/Buy milk/.test(card), card);

    console.log('\n== the Undo on the card');
    await click('button[aria-label="Remove Vitamin D"]');
    await until(items, (list) => !/Vitamin D/.test(list));
    const strip = await until(() => b.q("(() => { const u = $$('.card button').find((e) => e.textContent.trim() === 'Undo'); return Boolean(u); })()"), Boolean, 30);
    check('a card still offers Undo just after a removal', strip === true);
    await b.evaluate("[...document.querySelectorAll('.card button')].find((e) => e.textContent.trim() === 'Undo').click()");
    await until(items, (list) => /Vitamin D/.test(list));
    const after = await api('/api/bin');
    check('and what comes back that way is not left lying in the bin', /Vitamin D/.test(await items()) && !after.some((entry) => entry.text === 'Vitamin D') && after.length === 4, after.map((entry) => entry.text));

    console.log('\n== ' + 'Corvo and the bin');
    await tell('bin');
    let given = seen().given;
    check('asked what was removed, he is given the bin with ids', /In the recycle bin, newest first:/.test(given) && /task "Buy milk", removed \d{4}-\d\d-\d\d \d\d:\d\d UTC by the user on the screen/.test(given) && /reminder "In its last hour", removed .* by the user from Telegram/.test(given) && /by you, cleared for good/.test(given), given);
    const milk = (await api('/api/bin')).find((entry) => entry.text === 'Buy milk').id;
    await tell('restore ' + milk + ' old0000002');
    given = seen().given;
    check('he puts two things back at once', /Put back the (task "Buy milk", the reminder "In its last hour"|reminder "In its last hour", the task "Buy milk")\./.test(given) && /Buy milk/.test(await items()) && /In its last hour/.test(await items()), given + ' ' + (await items()));
    const toast = await until(() => b.q("$$('.toast').map((e) => e.innerText.replace(/\\s+/g, ' ')).join(' | ')"), (t) => /Undid/.test(t), 30);
    check('and the page says so, as it does for any change of his out of sight', /Undid 2 changes/.test(toast), toast);
    await tell('remove aa000002');
    given = seen().given;
    check('when he removes something he is told it is in the bin', /Removed "Buy milk"\. It is in the recycle bin for 7 days/.test(given), given);
    await tell('restore nope');
    given = seen().given;
    check('a wrong id puts nothing back and shows him what is there', /Nothing in the recycle bin has the id "nope"\. Nothing was put back\./.test(given) && /Buy milk/.test(given), given);
    await tell('show bin');
    v = await until(bin, (s) => s && s.rows.length > 0);
    check('he can open the bin for the user', v?.title === 'Recycle bin' && v.rows.map((row) => row.text).join(' | ') === 'Buy milk | Water the plants | ' + LONG, v?.rows.map((row) => row.text));
    await tell('restore ' + v.rows.map((row) => row.id).join(' '));
    v = await until(bin, (s) => s && s.rows.length === 0);
    check('with everything put back while it is open, the bin says it is empty', v?.rows.length === 0 && /The bin is empty\. Anything you or I remove is kept here for 7 days/.test(v.hint), v);
    await b.shot('bin-desk-empty');
    await b.key('Escape');
    await sleep(500);

    console.log('\n== after the week');
    /* One fresh removal, so that the log has something that can still be undone. */
    await fetch('http://localhost:5199/api/items/aa000001', { method: 'DELETE' });
    await b.press('[data-control=menu]');
    await sleep(500);
    await b.press('.menu button', 'Activity');
    const old = await until(() => b.q("(() => { const row = document.querySelector('.activity:not(.bin) .change[data-id=old0000001]'); return row ? { text: row.querySelector('p').textContent, undo: Boolean(row.querySelector('button')), others: [...document.querySelectorAll('.activity:not(.bin) .change')].filter((e) => e.querySelector('button')).length } : null; })()"), Boolean);
    check('on the Activity screen a removal older than a week has no Undo any more, while newer changes keep theirs', old && /Nine days gone/.test(old.text) && old.undo === false && old.others > 0, old);
    const tried = await api('/api/activity/undo', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ['old0000001'] }) });
    check('asked for all the same, the server says it is gone for good', tried.undone.length === 0 && /removed more than 7 days ago and is gone for good/.test(tried.failed[0].why) && !/Nine days gone/.test(await items()), tried);
    const file = readFileSync(V + '/' + COPY + '/data/activity.jsonl', 'utf8').trim().split('\n').map((line) => JSON.parse(line)).find((entry) => entry.id === 'old0000001');
    check('and the removed task itself is no longer kept anywhere', file.undo === undefined && file.cleared === true, file);
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }

  if (PART === 'phone') {
    const v = await openBin();
    const fit = await b.q("(() => { const screen = document.querySelector('.bin'); const body = screen.querySelector('.history-body'); const edge = innerWidth; const rows = [...screen.querySelectorAll('.change')]; return { page: document.documentElement.scrollWidth - innerWidth, body: body.scrollWidth - body.clientWidth, over: [...screen.querySelectorAll('.change *')].filter((e) => e.getBoundingClientRect().right > edge + 1).length, buttons: rows.map((row) => { const r = row.querySelector('button').getBoundingClientRect(); return Math.round(r.right) <= edge && Math.round(r.width) >= 60 && Math.round(r.height) >= 28; }), wraps: rows.map((row) => Math.round(row.querySelector('p').getBoundingClientRect().height)) }; })()");
    check('phone: the bin lists the three things, each with its Restore button', v.rows.length === 3 && v.rows.every((row) => row.button === 'Restore'), v.rows.map((row) => row.text));
    check('phone: nothing is wider than the screen, and every button is on it and big enough to press', fit.page <= 0 && fit.body <= 0 && fit.over === 0 && fit.buttons.every(Boolean), fit);
    check('phone: a long thing wraps onto more lines instead of pushing its button away', fit.wraps[1] > fit.wraps[0] * 1.8, fit.wraps);
    await b.shot('bin-phone');
    await b.press('.bin [data-id="old0000003"] button', 'Restore');
    const now = await until(bin, (s) => s && s.rows.length === 2);
    check('phone: pressing Restore with a finger puts the thing back', now?.rows.length === 2 && (await items()).includes('Write to the landlord'), now?.rows.map((row) => row.text));
    check('nothing went wrong on the page', b.errors.length === 0, b.errors.join(' | ').slice(0, 500));
  }
} finally {
  await b?.close();
  process.kill(Number(readFileSync(V + '/server-' + COPY + '.pid', 'utf8').trim()));
}
console.log(failed ? failed + ' FAILED' : 'ALL PASS');
process.exit(0);
