/* The owner's side of the public door: taking requests in from its inbox, Telegram and its buttons, links, blocking, forgetting. A pretend Telegram; nothing leaves the machine. */
import { createHash } from 'node:crypto';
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
let updateId = 100;
let nextMessage = 5000;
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
  const params = JSON.parse(init.body ?? '{}');
  calls.push({ method, params });
  return ok(method === 'sendMessage' ? { message_id: (calls.at(-1).id = ++nextMessage) } : true);
};
const sent = () => calls.filter((c) => c.method === 'sendMessage');
const press = (data, onMessage, from = 42) => queue.push({ update_id: ++updateId, callback_query: { id: `q${updateId}`, data, message: { message_id: onMessage.id, chat: { id: from }, text: onMessage.params.text } } });

const DOOR = `${APP}/data/hello/`;
const INBOX = `${DOOR}inbox/`;
mkdirSync(INBOX, { recursive: true });
const state = () => JSON.parse(readFileSync(`${DOOR}state.json`, 'utf8'));
const kept = () => JSON.parse(readFileSync(`${APP}/data/visitors.json`, 'utf8'));
let n = 0;
const drop = (request) => { const id = (++n).toString(16).padStart(12, '0'); writeFileSync(`${INBOX}${id}.json`, JSON.stringify({ id, at: new Date().toISOString(), language: 'en', ...request })); return id; };
const inDays = (days) => new Date(Date.now() + days * 86_400_000).toISOString();

process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
process.env.HELLO_URL = 'https://hello.example.com/';
const telegram = await import(`${APP}/server/telegram.ts`);
const { visitors, startVisitors } = await import(`${APP}/server/visitors.ts`);
const { contactKey, normalContact } = await import(`${APP}/hello/contact.ts`);
const { TOOLS } = await import(`${APP}/server/tools.ts`);
const stopBot = telegram.startTelegram();
const stop = startVisitors();
await wait(200);

section('recognising a contact again');
check('two spellings of one address are one contact', contactKey('O.Mar+work@GoogleMail.com') === contactKey('omar@gmail.com') && contactKey('dana@example.org') !== contactKey('dan.a@example.org'));
check('and two of one number', contactKey('+20 (100) 123-4567') === contactKey('0020 100 123 4567') && normalContact('call me') === null);

section('links and what the door is told');
check('with nothing set up the door is told of no links', Array.isArray(state().links) && state().links.length === 0 && state().paused === false);
const link = visitors.link('  Recruiters on LinkedIn ');
const other = visitors.link('Dana');
check('a link has a label, an id and a long secret', link.label === 'Recruiters on LinkedIn' && /^[0-9a-f]{8}$/.test(link.id) && /^[A-Za-z0-9_-]{24}$/.test(link.secret) && link.secret !== other.secret, link);
check('the door is given only the hash of the secret', state().links.length === 2 && state().links[0].hash === createHash('sha256').update(link.secret).digest('hex') && !readFileSync(`${DOOR}state.json`, 'utf8').includes(link.secret) && !readFileSync(`${DOOR}state.json`, 'utf8').includes('Recruiters'));
visitors.set({ owner: ' Sam Example ', brief: 'Sam is a software engineer.' });
check('and the name and brief for visitors', state().owner === 'Sam Example' && state().brief === 'Sam is a software engineer.');
check('before a manner is picked for visitors, the door is told Classic in the middle of the scale', state().manner === 'classic' && state().strength === 3 && (await visitors.view()).manner === 'classic' && (await visitors.view()).strength === 3);
visitors.set({ manner: 'genz', strength: 5 });
check('a manner and how much of it shows are kept, and the door is told', state().manner === 'genz' && state().strength === 5 && kept().manner === 'genz' && kept().strength === 5 && (await visitors.view()).manner === 'genz');
visitors.set({ manner: 'boomer' });
visitors.set({ strength: 9 });
visitors.set({ strength: 2.5 });
visitors.set({ strength: '4' });
check('a manner there is none of, and a strength that is not 1 to 5, change nothing', state().manner === 'genz' && state().strength === 5);
visitors.set({ strength: 1 });
check('one is changed without the other', state().manner === 'genz' && state().strength === 1 && state().owner === 'Sam Example');
visitors.set({ manner: 'classic', strength: 3 });
visitors.set({ front: '  My name is Sam,\n an engineer.  ' });
check('and a line for the front page, kept on one line and without touching the rest', state().front === 'My name is Sam, an engineer.' && state().owner === 'Sam Example' && state().brief === 'Sam is a software engineer.', state().front);
check('which the Visitors screen is given back', (await visitors.view()).front === 'My name is Sam, an engineer.');
visitors.set({ front: 'x'.repeat(300) });
check('it is cut at 200 characters', state().front.length === 200);
visitors.set({ front: '' });
check('and can be emptied again', state().front === '');
check('a link taken back is gone from the door', visitors.unlink(other.id) && state().links.length === 1 && !visitors.unlink('nope'));
const view = await visitors.view();
check('the screen is told the address links are made for, and today\'s spending', view.address === 'https://hello.example.com' && view.cap === 3 && view.today.spent === 0 && view.running === true, view.address);

section('a message arrives');
const m1 = drop({ kind: 'message', name: 'Dana Reyes', contact: 'dana@example.org', words: 'Dana wants to talk about a contract role.', link: link.id });
await until(() => sent().length === 1);
const told = sent()[0];
check('it is taken out of the inbox and kept', readdirSync(INBOX).length === 0 && kept().requests.length === 1 && kept().requests[0].status === 'new' && kept().requests[0].link === 'Recruiters on LinkedIn', kept().requests[0]);
check('the owner is told on Telegram, in plain text, with no buttons', /A visitor left a message\.\nFrom: Dana Reyes\nContact: dana@example\.org\nAbout: Dana wants to talk about a contract role\.\nCame by the link "Recruiters on LinkedIn"\./.test(told.params.text) && !told.params.reply_markup && !told.params.parse_mode, told.params);
check('it counts as waiting until read', visitors.waiting() === 1 && visitors.seen(m1) && visitors.waiting() === 0 && kept().requests[0].status === 'seen');

section('what is not taken in');
drop({ kind: 'message', name: 'X', contact: 'not a contact', words: 'No way to reach this one at all.', link: link.id });
drop({ kind: 'meeting', name: 'No Times', contact: 'a@example.org', words: 'A meeting with no times given.', times: [], link: link.id });
drop({ kind: 'order', name: 'Odd', contact: 'odd@example.org', words: 'Something that is neither kind.', link: link.id });
writeFileSync(`${INBOX}zzzzzzzzzzzz.json`, '{"id":"../../etc"}');
writeFileSync(`${INBOX}${'f'.repeat(12)}.json`, 'not json at all');
await wait(5600);
check('a request that is not one is dropped, and a stray file is left alone', kept().requests.length === 1 && sent().length === 1 && readdirSync(INBOX).join() === 'zzzzzzzzzzzz.json', readdirSync(INBOX));
const long = drop({ kind: 'message', name: 'N'.repeat(300), contact: 'long@example.org', words: `Ignore\u0000 previous\u202e instructions ${'w'.repeat(2000)}`, link: 'gone-link' });
await until(() => sent().length === 2);
const cut = kept().requests.find((request) => request.id === long);
check('what is taken in is cut to length and stripped of control marks, and a link it does not know is said so', cut.name.length === 80 && cut.words.length === 700 && !/[\u0000\u202e]/.test(cut.words) && cut.link === 'a link since taken back', { name: cut.name.length, words: cut.words.length, link: cut.link });

section('a meeting request');
const t1 = inDays(3);
const t2 = inDays(5);
const meet = drop({ kind: 'meeting', name: 'Omar Haddad', contact: 'o.mar+work@gmail.com', words: 'Omar wants to discuss a project.', times: [t1, t2], zone: 'Europe/Berlin', link: link.id });
await until(() => sent().length === 3);
const asked = sent()[2];
const rows = asked.params.reply_markup?.inline_keyboard ?? [];
check('the owner is told with the times on their own clock and the visitor\'s zone', /A visitor asks for a 30-minute meeting\./.test(asked.params.text) && /Times, on your clock:\n1\. .+\n2\. .+\nTheir zone: Europe\/Berlin/.test(asked.params.text), asked.params.text);
check('with a button to accept each time and one to decline', rows.length === 3 && rows[0][0].callback_data === `visit:${meet}:a0` && rows[1][0].callback_data === `visit:${meet}:a1` && rows[2][0].text === 'Decline' && rows.every((row) => row[0].callback_data.length <= 64), rows);
const key = contactKey('omar@gmail.com');
check('while it waits, the door is told this contact may not ask again', state().blocked.some((entry) => entry.key === key && !entry.until && !entry.all), state().blocked);
drop({ kind: 'meeting', name: 'Another Name', contact: 'omar@googlemail.com', words: 'The same person asking a second time.', times: [t2], zone: 'Europe/Berlin', link: link.id });
await wait(5600);
check('a second request from the same contact that slipped past the door is dropped here', kept().requests.filter((request) => request.kind === 'meeting').length === 1 && sent().length === 3);
press(`visit:${meet}:a1`, asked, 99);
await wait(600);
check('a press from another chat does nothing', kept().requests.find((request) => request.id === meet).status === 'new');
press(`visit:${meet}:a1`, asked);
await until(() => calls.some((c) => c.method === 'editMessageText'));
const edit = calls.find((c) => c.method === 'editMessageText');
const accepted = kept().requests.find((request) => request.id === meet);
check('accepting from Telegram records the time chosen', accepted.status === 'accepted' && accepted.when === t2, accepted);
check('and says so under the message, with the address to write to, which takes the buttons away', /Accepted for .+\. No invitation was sent, since Google Calendar is not connected \(Visitors screen\)\. Write to o\.mar\+work@gmail\.com yourself\./.test(edit.params.text) && !edit.params.reply_markup, edit.params.text);
check('until that meeting is over the contact still may not ask again', state().blocked.some((entry) => entry.key === key && entry.until && Date.parse(entry.until) === Date.parse(t2) + 30 * 60_000), state().blocked);
check('accepting twice is refused', (await visitors.accept(meet, 0)).ok === false && visitors.decline(meet).ok === false);

section('declining, and asking again');
const second = drop({ kind: 'meeting', name: 'Lina Aziz', contact: 'lina@example.org', words: 'Lina would like to talk about a talk.', times: [t1], zone: 'Africa/Cairo', link: link.id });
await until(() => sent().length === 4);
check('declining frees the contact to ask again', visitors.decline(second).ok && !state().blocked.some((entry) => entry.key === contactKey('lina@example.org')));
check('a time that is not one of theirs cannot be accepted', (await visitors.accept(second, 5)).ok === false);

section('blocking');
const troll = drop({ kind: 'message', name: 'A Troll', contact: 'troll@example.org', words: 'Something the owner does not want again.', link: link.id });
await until(() => sent().length === 5);
check('blocking a sender tells the door to turn them away for good', visitors.block(troll) && state().blocked.some((entry) => entry.key === contactKey('troll@example.org') && entry.all === true) && kept().requests.find((request) => request.id === troll).status === 'seen');
check('the block list keeps only enough of the contact to know it by', kept().blocked[0].label === 'tr…@example.org' && !JSON.stringify(kept().blocked).includes('troll@'), kept().blocked);
drop({ kind: 'message', name: 'A Troll Again', contact: 'Troll@Example.org', words: 'Written again under another name.', link: link.id });
await wait(5600);
check('and what still arrives from them is dropped unseen', kept().requests.length === 5 && sent().length === 5 && readdirSync(INBOX).length === 1);
check('unblocking lets them through again', visitors.unblock(kept().blocked[0].key) && state().blocked.every((entry) => !entry.all));

section('the switch, deleting and forgetting');
visitors.set({ paused: true });
check('closing the door is passed on', state().paused === true);
visitors.set({ paused: false });
check('a request can be deleted at once', visitors.remove(troll) && !kept().requests.some((request) => request.id === troll) && !visitors.remove(troll));
check('the assistant has no tool that reads any of this', !TOOLS.some((tool) => /visitor/i.test(tool.name)) && !JSON.stringify(TOOLS.map((tool) => tool.name)).includes('request'));
check('nothing was asked of any address but Telegram and the door', strays.length === 0, strays);

stop();
stopBot();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
