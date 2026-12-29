/* The owner's side of the demo page's waiting list: taking addresses in from the demo's inbox, telling on Telegram, the Visitors screen's view, taking one off. A pretend Telegram; nothing leaves the machine. */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const APP = process.env.APP;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 700)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (test) => { for (let i = 0; i < 300 && !(await test()); i++) await wait(30); return test(); };

const calls = [];
const strays = [];
const queue = [];
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('http://127.0.0.1:5181/healthz')) return new Response('ok');
  if (!url.startsWith('https://api.telegram.org/bottest-token/')) {
    strays.push(url);
    return new Response('{}', { status: 500 });
  }
  const method = url.split('/').at(-1);
  if (method === 'getMe') return ok({ username: 'pretend_bot' });
  if (method === 'getUpdates') {
    for (let i = 0; i < 10 && queue.length === 0; i++) {
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      await wait(30);
    }
    return ok(queue.splice(0));
  }
  calls.push({ method, params: JSON.parse(init.body ?? '{}') });
  return ok(method === 'sendMessage' ? { message_id: 5000 + calls.length } : true);
};
const sent = () => calls.filter((c) => c.method === 'sendMessage').map((c) => c.params.text);

const DEMO = `${APP}/data/demo/`;
const INBOX = `${DEMO}inbox/`;
mkdirSync(INBOX, { recursive: true });
let n = 0;
const drop = (entry, raw) => {
  const id = (++n).toString(16).padStart(12, '0');
  writeFileSync(`${INBOX}${id}.json`, raw ?? JSON.stringify({ id, at: new Date(Date.now() - (100 - n) * 60_000).toISOString(), ...entry }));
  return id;
};
const kept = () => (existsSync(`${APP}/data/waitlist.json`) ? JSON.parse(readFileSync(`${APP}/data/waitlist.json`, 'utf8')) : null);

process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
process.env.DEMO_URL = 'https://demo.example.com/';
process.env.DEMO_DAILY_DOLLARS = '2';
const telegram = await import(`${APP}/server/telegram.ts`);
const { waitlist, startWaitlist } = await import(`${APP}/server/waitlist.ts`);
const { visitors } = await import(`${APP}/server/visitors.ts`);
const { TOOLS } = await import(`${APP}/server/tools.ts`);
const stopBot = telegram.startTelegram();
await wait(200);

section('before anybody has joined');
let view = waitlist.view();
check('the list is empty, with where the demo is and what it may spend', view.entries.length === 0 && view.address === 'https://demo.example.com' && view.cap === 2 && view.today.answers === 0 && view.today.spent === 0 && view.today.joins === 0, view);
check('the Visitors screen is given it with the rest', (await visitors.view()).waitlist.entries.length === 0 && (await visitors.view()).waitlist.address === 'https://demo.example.com');
check('nothing is written until somebody joins', kept() === null);

section('somebody joins');
let changes = 0;
const off = waitlist.onChange(() => changes++);
const ada = drop({ email: 'ada@example.org', note: 'Keeping my medication straight' });
waitlist.collect();
view = waitlist.view();
check('their address is taken in from the demo\'s inbox, which is left empty', view.entries.length === 1 && view.entries[0].id === ada && view.entries[0].email === 'ada@example.org' && view.entries[0].note === 'Keeping my medication straight' && readdirSync(INBOX).length === 0, view.entries);
check('and kept in a file of the app\'s own', kept()?.length === 1 && kept()[0].email === 'ada@example.org');
check('the screen is told to look again', changes === 1);
await until(() => sent().length === 1);
check('the owner is told on Telegram, with what they wrote and how many that makes', sent()[0] === 'Someone joined Corvo\'s waiting list on the demo page: ada@example.org, who wrote: "Keeping my medication straight". That makes 1 on the list. They are on the Visitors screen.', sent()[0]);

section('what is not taken');
drop({ email: 'ADA@example.org', note: 'again' });
waitlist.collect();
check('the same address again is neither added nor announced', waitlist.view().entries.length === 1 && waitlist.view().entries[0].note === 'Keeping my medication straight' && readdirSync(INBOX).length === 0 && changes === 1);
drop({ email: 'not an address' });
drop({ email: 'a@b' });
drop({}, '{ not json');
drop({}, JSON.stringify(['ada@example.org']));
drop({}, JSON.stringify({ id: 'zzzzzzzzzzzz', email: 'bad-id@example.org' }));
writeFileSync(`${INBOX}notes.txt`, 'grace@example.org');
waitlist.collect();
check('nor is anything that is not an address written the way the demo writes one', waitlist.view().entries.length === 1 && readdirSync(INBOX).join() === 'notes.txt' && changes === 1, readdirSync(INBOX));
await wait(150);
check('and none of it reached Telegram', sent().length === 1);
const odd = drop({ email: ' Grace@Example.Org ', note: 'a\u202enote\nwith   odd\u0007 characters ' + 'x'.repeat(400), at: 'yesterday-ish' });
waitlist.collect();
const grace = waitlist.view().entries.find((entry) => entry.id === odd);
check('a stranger\'s text is tidied and cut to length, and a date that is not one becomes now', grace?.email === 'grace@example.org' && grace.note.startsWith('a note with odd characters x') && grace.note.length === 300 && Math.abs(Date.parse(grace.at) - Date.now()) < 5000, grace);
check('the newest is listed first', waitlist.view().entries[0].id === odd);

section('several at once');
calls.length = 0;
for (let index = 0; index < 7; index++) drop({ email: `person${index}@example.org`, ...(index === 0 && { note: 'for my studio' }) });
waitlist.collect();
await until(() => sent().length === 1);
await wait(150);
check('what arrives together is one message, naming five and counting the rest', sent().length === 1 && /^7 people joined Corvo's waiting list on the demo page:\n- person0@example\.org, who wrote: "for my studio"\n- person1@example\.org\n/.test(sent()[0]) && /\n…and 2 more\.\nThat makes 9 on the list\./.test(sent()[0]) && (sent()[0].match(/^- /gm) ?? []).length === 5, sent()[0]);
check('and all of them are on the list', waitlist.view().entries.length === 9 && kept().length === 9);

section('the day\'s numbers, and taking one off');
writeFileSync(`${DEMO}spend.json`, JSON.stringify({ day: new Date().toISOString().slice(0, 10), spent: 0.0125, answers: 41, joins: 9, by: { abcdef: { questions: 3, joins: 1 } } }));
view = waitlist.view();
check('today\'s answers, cost and sign-ups are read from the demo\'s own count', view.today.answers === 41 && view.today.spent === 0.0125 && view.today.joins === 9 && !JSON.stringify(view).includes('abcdef'), view.today);
writeFileSync(`${DEMO}spend.json`, JSON.stringify({ day: '2020-01-01', spent: 5, answers: 900, joins: 3 }));
check('a count from another day is not today\'s', waitlist.view().today.answers === 0 && waitlist.view().today.spent === 0);
check('an address is taken off the list for good', waitlist.remove(ada) === true && !waitlist.view().entries.some((entry) => entry.id === ada) && kept().length === 8 && !JSON.stringify(kept()).includes('ada@example.org'));
check('one that is not on it is not', waitlist.remove(ada) === false && waitlist.remove('nope') === false && waitlist.view().entries.length === 8);

section('by itself, and out of the assistant\'s reach');
const stop = startWaitlist();
const late = drop({ email: 'late@example.org' });
await until(() => waitlist.view().entries.some((entry) => entry.id === late));
check('the inbox is looked in every few seconds without being asked', waitlist.view().entries.some((entry) => entry.id === late));
check('the assistant has no tool that reads the list', !TOOLS.some((tool) => /waitlist|waiting.list/i.test(JSON.stringify(tool))));
check('nothing but Telegram was ever asked', strays.length === 0, strays);
off();
stop();
stopBot();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
