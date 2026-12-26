/* The owner's tracker: requests that move on with the clock, the door's counts by link, and what visitors say of the page. A pretend Telegram; nothing leaves the machine. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
    for (let i = 0; i < 10; i++) {
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      await wait(30);
    }
    return ok([]);
  }
  calls.push({ method, params: JSON.parse(init.body ?? '{}') });
  return ok(method === 'sendMessage' ? { message_id: 5000 + calls.length } : true);
};
const told = () => calls.filter((call) => call.method === 'sendMessage').map((call) => call.params.text);

/* The machine's clock is made to show this hour, whatever the time is: the reminder keeps to the day. */
const hourNow = (hour) => {
  const ahead = (hour - new Date().getUTCHours() + 24) % 24;
  process.env.TZ = ahead === 0 ? 'UTC' : ahead <= 12 ? `Etc/GMT-${ahead}` : `Etc/GMT+${24 - ahead}`;
  return new Date().getHours();
};

const DOOR = `${APP}/data/hello/`;
const INBOX = `${DOOR}inbox/`;
mkdirSync(INBOX, { recursive: true });
const state = () => JSON.parse(readFileSync(`${DOOR}state.json`, 'utf8'));
const kept = () => JSON.parse(readFileSync(`${APP}/data/visitors.json`, 'utf8'));
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();
const dayAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const today = dayAgo(0);
let n = 0;
const drop = (body, id = (++n).toString(16).padStart(12, '0')) => { writeFileSync(`${INBOX}${id}.json`, JSON.stringify({ id, at: new Date().toISOString(), language: 'en', ...body })); return id; };

/* What was there before the app started: a message left a day ago, a meeting request whose only time has gone, and counts from long ago. */
const request = (id, more) => ({ id, at: ago(1), kind: 'message', name: 'Someone', contact: `${id}@example.org`, words: 'Would like to get in touch about a project.', language: 'en', link: 'Friends', status: 'new', ...more });
writeFileSync(`${APP}/data/visitors.json`, JSON.stringify({
  owner: 'Sam Example',
  links: [{ id: 'aaaaaaaa', label: 'Friends', secret: 'friendsfriendsfriendsfriends', madeAt: ago(200) }],
  requests: [
    request('00000000a001', { at: ago(25), name: 'Old Message' }),
    request('00000000a002', { at: ago(72), kind: 'meeting', name: 'Stale Meeting', contact: 'stale@example.org', times: [ago(1)], zone: 'Europe/Berlin' }),
    request('00000000a003', { name: 'New Message' }),
    request('00000000a004', { at: ago(30), kind: 'meeting', name: 'Open Meeting', contact: 'open@example.org', times: [ago(2), new Date(Date.now() + 86_400_000).toISOString()], zone: 'Europe/Berlin' }),
  ],
  days: {
    [dayAgo(500)]: { links: { aaaaaaaa: { visits: 50, requests: 50 } }, good: 50, bad: 50 },
    [dayAgo(40)]: { links: { aaaaaaaa: { visits: 9, requests: 9 } }, good: 5, bad: 5 },
    [dayAgo(3)]: { links: { aaaaaaaa: { visits: 2, requests: 1 } }, good: 1, bad: 2 },
  },
}));

process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
process.env.HELLO_URL = 'https://hello.example.com/';
check('(the clock is made to show three at night)', hourNow(3) === 3, new Date().getHours());
const telegram = await import(`${APP}/server/telegram.ts`);
const { visitors, startVisitors } = await import(`${APP}/server/visitors.ts`);
const { visitorStage } = await import(`${APP}/src/core/items.ts`);
const { contactKey } = await import(`${APP}/hello/contact.ts`);
const { TOOLS } = await import(`${APP}/server/tools.ts`);
const stopBot = telegram.startTelegram();
const stop = startVisitors();
await wait(300);
const find = (id) => kept().requests.find((entry) => entry.id === id);

section('what the clock decides');
check('a meeting request nobody answered lapses once none of its times is left', find('00000000a002').status === 'lapsed' && Boolean(find('00000000a002').decidedAt), find('00000000a002'));
check('the owner is told, and that nothing was sent', told().filter((text) => /^A meeting request has lapsed: it was not answered, and none of the times Stale Meeting asked for is left\. Nothing was sent to them, and they may ask again\.$/.test(text)).length === 1, told());
check('one with a time still ahead is left waiting', find('00000000a004').status === 'new');
check('the door is told that contact may ask again, and that the other may not yet', !state().blocked.some((entry) => entry.key === contactKey('stale@example.org')) && state().blocked.some((entry) => entry.key === contactKey('open@example.org')), state().blocked);
check('a lapsed request cannot be accepted, and says why', JSON.stringify(await visitors.accept('00000000a002', 0)) === '{"ok":false,"note":"It has lapsed: none of its times is left."}' && visitors.decline('00000000a002').note === 'It has lapsed: none of its times is left.');
check('at night nothing is brought up, however long it has waited', !told().some((text) => /Still waiting/.test(text)) && !find('00000000a001').nudged);
check('(the clock is made to show noon)', hourNow(12) === 12, new Date().getHours());
visitors.track();
await wait(100);
const nudges = () => told().filter((text) => /^Still waiting for you: /.test(text));
check('by day, what has waited a day is brought up: the message and the meeting request, each once', nudges().length === 2 && nudges().some((text) => /^Still waiting for you: a message from Old Message, left .+\. It is on the Visitors screen\.$/.test(text)) && nudges().some((text) => /a meeting request from Open Meeting/.test(text)) && find('00000000a001').nudged === true, nudges());
check('what came today is not', !find('00000000a003').nudged);
visitors.track();
await wait(100);
check('and nothing is brought up twice', nudges().length === 2);
check('waiting still means only what is new', visitors.waiting() === 3, visitors.waiting());

section('where a request has got to');
const at = Date.parse('2026-06-01T12:00:00Z');
const meeting = (status, when) => ({ kind: 'meeting', status, ...(when && { when: new Date(at + when * 60_000).toISOString() }) });
check('it follows from what was done and from the clock', JSON.stringify([visitorStage({ kind: 'message', status: 'new' }, at), visitorStage({ kind: 'message', status: 'seen' }, at), visitorStage(meeting('new'), at), visitorStage(meeting('accepted', 60), at), visitorStage(meeting('accepted', -10), at), visitorStage(meeting('accepted', -30), at), visitorStage(meeting('declined'), at), visitorStage(meeting('lapsed'), at)]) === '["waiting","read","waiting","upcoming","now","held","declined","lapsed"]');

section('the door\'s counts, by link');
let view = await visitors.view();
check('days kept longer than the limit are dropped, and the rest stay', !kept().days[dayAgo(500)] && Boolean(kept().days[dayAgo(40)]) && Boolean(kept().days[dayAgo(3)]), Object.keys(kept().days));
check('the tally looks thirty days back and no further', view.tally.days === 30 && JSON.stringify(view.tally.links) === '[{"label":"Friends","visits":2,"requests":1,"accepted":0}]' && view.tally.good === 1 && view.tally.bad === 2, view.tally);
const spend = (links) => writeFileSync(`${DOOR}spend.json`, JSON.stringify({ day: today, spent: 0.01, answers: 3, visits: 5, requests: 1, feedback: 0, by: {}, links }));
spend({ aaaaaaaa: { visits: 3, requests: 1 }, bbbbbbbb: { visits: 2, requests: 0 }, 'not an id': { visits: 99, requests: 99 }, cccccccc: { visits: -4, requests: 'many' } });
await until(() => kept().days[today]?.links?.aaaaaaaa);
view = await visitors.view();
const friends = () => view.tally.links.find((entry) => entry.label === 'Friends');
const gone = () => view.tally.links.find((entry) => entry.label === 'Links since taken back');
check('today\'s counts at the door are folded in under each link\'s label', friends().visits === 5 && friends().requests === 2, view.tally.links);
check('a link that is no longer there keeps its numbers under one heading, and what is not a count is not taken', gone()?.visits === 2 && gone()?.requests === 0 && view.tally.links.length === 2, view.tally.links);
await wait(5400);
view = await visitors.view();
check('read again, the same day adds nothing', friends().visits === 5 && friends().requests === 2, view.tally.links);
spend({ aaaaaaaa: { visits: 4, requests: 2 } });
await until(() => kept().days[today]?.links?.aaaaaaaa?.visits === 4);
view = await visitors.view();
check('and a later count of the day takes the earlier one\'s place', friends().visits === 6 && friends().requests === 3 && !gone(), view.tally.links);
check('today on the screen is still read from the door', view.today.visits === 5 && view.today.requests === 1, view.today);
await visitors.accept('00000000a004', 1);
view = await visitors.view();
check('a meeting accepted is counted for its link', friends().accepted === 1, view.tally.links);

section('what visitors say of the page');
const before = told().length;
const first = drop({ kind: 'feedback', rating: 'good', words: '', link: 'aaaaaaaa', after: 'message', name: 'Mallory', contact: 'mallory@example.org' });
await until(() => kept().feedback?.length === 1);
let note = kept().feedback[0];
check('a rating is taken in with the link it came by and what it followed, and nothing else', JSON.stringify(Object.keys(note).sort()) === '["after","at","id","language","link","rating","words"]' && note.rating === 'good' && note.link === 'Friends' && note.after === 'message' && note.words === '' && !/Mallory/.test(JSON.stringify(kept().feedback)), note);
check('the owner is told', told().length === before + 1 && told().at(-1) === 'A visitor found the page easy to use. Came by the link "Friends".', told().at(-1));
drop({ kind: 'feedback', rating: 'good', words: `  The   Arabic was clear.\u202e ${'x'.repeat(400)}`, link: 'aaaaaaaa', after: 'message' }, first);
await until(() => kept().feedback[0].words !== '');
note = kept().feedback[0];
check('what they add arrives on the same note, tidied and cut to length', kept().feedback.length === 1 && note.words.startsWith('The Arabic was clear. xxx') && note.words.length === 300, note.words);
check('and the owner is told that too', told().length === before + 2 && /^The visitor added: "The Arabic was clear\./.test(told().at(-1)), told().at(-1));
drop({ kind: 'feedback', rating: 'good', words: 'A third thing.', link: 'aaaaaaaa', after: 'message' }, first);
drop({ kind: 'feedback', rating: 'meh', words: 'Not a rating.', link: 'aaaaaaaa' });
const second = drop({ kind: 'feedback', rating: 'bad', words: 'Could not find how to switch language.', link: 'zzzzzzzz', after: 'sideways', language: 'ar' });
await until(() => kept().feedback.length === 2);
await wait(300);
check('a note is added to once, and what is not a rating is not taken', kept().feedback.length === 2 && kept().feedback[0].words.startsWith('The Arabic was clear.'), kept().feedback.map((entry) => entry.words.slice(0, 30)));
note = kept().feedback.find((entry) => entry.id === second);
check('one that says the page was not easy is kept as that, with its words', note.rating === 'bad' && note.words === 'Could not find how to switch language.' && note.link === 'a link since taken back' && note.after === 'nothing' && note.language === 'ar' && told().at(-1) === 'A visitor found the page not easy to use, and wrote: "Could not find how to switch language.". Came by the link "a link since taken back".', [note, told().at(-1)]);
view = await visitors.view();
check('the screen is given them newest first, and how the page was rated over the thirty days', view.feedback.length === 2 && view.feedback[0].id === second && view.tally.good === 2 && view.tally.bad === 3, [view.feedback.map((entry) => entry.id), view.tally.good, view.tally.bad]);
check('none of it is a request', kept().requests.length === 4 && visitors.waiting() === 2, visitors.waiting());
check('the assistant has no tool that reads any of this', !TOOLS.some((tool) => /visitor|feedback/i.test(tool.name)));
check('nothing was asked of any address but Telegram and the door', strays.length === 0, strays);

stop();
stopBot();
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
