/* Reminders sent to Telegram at their time, and the Done button under them. A pretend Telegram stands in; nothing leaves the machine. */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
const APP = process.env.APP;

/* The pretend Telegram: keeps every call, hands out the updates queued for it. */
const calls = [];
const queue = [];
let updateId = 100;
let messageId = 500;
let refuse = false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (!url.startsWith('https://api.telegram.org/bottest-token/')) throw new TypeError(`no network in this test: ${url.slice(0, 60)}`);
  const method = url.split('/').at(-1);
  const params = JSON.parse(init.body ?? '{}');
  const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'Content-Type': 'application/json' } });
  if (method === 'getMe') return ok({ username: 'pretend_bot' });
  if (method === 'getUpdates') {
    for (let i = 0; i < 10 && queue.length === 0; i++) {
      if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      await wait(30);
    }
    return ok(queue.splice(0));
  }
  calls.push({ method, params });
  if (refuse && method === 'sendMessage') return new Response(JSON.stringify({ ok: false, error_code: 500, description: 'pretend outage' }), { headers: { 'Content-Type': 'application/json' } });
  if (method === 'sendMessage') return ok({ message_id: ++messageId, chat: { id: params.chat_id }, text: params.text });
  return ok(true);
};
const sent = () => calls.filter((c) => c.method === 'sendMessage');
const press = (data, message, chat = 42) => queue.push({ update_id: ++updateId, callback_query: { id: `cb${updateId}`, from: { id: chat }, data, message: { message_id: message.message_id, chat: { id: chat }, text: message.text } } });
const until = async (test) => { for (let i = 0; i < 100 && !test(); i++) await wait(30); return test(); };

const { store } = await import(`${APP}/server/store.ts`);
const { remindCheck, reminderText } = await import(`${APP}/server/remind.ts`);
const { minutesLate, dayKey, clockKey } = await import(`${APP}/src/core/items.ts`);
const telegram = await import(`${APP}/server/telegram.ts`);
const { activity } = await import(`${APP}/server/activity.ts`);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  [${detail}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const reminded = () => (existsSync(`${APP}/data/reminded.json`) ? JSON.parse(readFileSync(`${APP}/data/reminded.json`, 'utf8')) : {});

await store.ready;
/* A fixed moment in the middle of today, so that "an hour ago" and "in an hour" are both today. */
const NOW = new Date();
NOW.setHours(14, 30, 20, 0);
const at = (minutesAgo) => clockKey(new Date(NOW.getTime() - minutesAgo * 60_000));
const today = dayKey(NOW);
const tomorrow = dayKey(new Date(NOW.getTime() + 86_400_000));
const told = [];
const tell = async (text, extra) => (told.push({ text, extra }), true);

section('what counts as due');
const pill = store.add({ kind: 'medication', text: 'Vitamin D', time: at(0) }, 'screen');
const call = store.add({ kind: 'reminder', text: 'Call the bank', time: at(0) }, 'screen');
const later = store.add({ kind: 'reminder', text: 'Water the plants', time: at(-45) }, 'screen');
const untimed = store.add({ kind: 'reminder', text: 'Buy stamps' }, 'screen');
const task = store.add({ kind: 'task', text: 'File the papers' }, 'screen');
const other = store.add({ kind: 'reminder', text: 'Dentist', time: at(0), date: tomorrow }, 'screen');
const weekly = store.add({ kind: 'reminder', text: 'Bins out', time: at(0), repeat: 'weekly', weekday: (NOW.getDay() + 3) % 7 }, 'screen');
const ticked = store.add({ kind: 'reminder', text: 'Post the letter', time: at(2) }, 'screen');
store.update(ticked.id, { doneOn: today }, 'screen');
const old = store.add({ kind: 'reminder', text: 'Morning stretch', time: at(90) }, 'screen');
const lateOne = store.add({ kind: 'reminder', text: 'Ring the plumber', time: at(30) }, 'screen');
check('minutes late: on time 0, half an hour 30, still to come null', minutesLate(pill, NOW) === 0 && minutesLate(lateOne, NOW) === 30 && minutesLate(later, NOW) === null);
check('no time, a task, another day, another weekday, ticked off: null', [untimed, task, other, weekly, store.list().find((i) => i.id === ticked.id)].every((i) => minutesLate(i, NOW) === null));

section('nothing to send to');
check('with no bot, nothing is sent and nothing is marked', (await remindCheck(undefined, NOW)).length === 0 && Object.keys(reminded()).length === 0);

section('sending at the time');
let out = await remindCheck(tell, NOW);
check('the two due now and the one half an hour late are sent, and nothing else', out.map((i) => i.text).sort().join() === 'Call the bank,Ring the plumber,Vitamin D' && told.length === 3, told.map((t) => t.text).join(' | '));
const said = (words) => told.find((t) => t.text.includes(words));
check('a medication is worded as on the screen', said('Vitamin D').text === `It's ${at(0)}. Time to take your Vitamin D.`, said('Vitamin D').text);
check('a reminder is worded as on the screen', said('Call the bank').text === `It's ${at(0)}. Reminder: Call the bank.`);
check('a late one says when it was due', said('Ring the plumber').text === `This was due at ${at(30)}: Ring the plumber.` && reminderText(pill, 20) === `This was due at ${at(0)}: take your Vitamin D.`);
check('each carries the item and the day for its Done button', told.every((t) => /^[0-9a-f]{8}:\d{4}-\d{2}-\d{2}$/.test(t.extra.done)) && said('Vitamin D').extra.done === `${pill.id}:${today}`);
check('one more than an hour late is left alone', !said('Morning stretch'));
check('what was sent is kept in data/reminded.json', reminded()[pill.id] === `${today} ${at(0)}` && Object.keys(reminded()).length === 3);
out = await remindCheck(tell, new Date(NOW.getTime() + 20_000));
check('the next check sends nothing again', out.length === 0 && told.length === 3);
out = await remindCheck(tell, new Date(NOW.getTime() + 45 * 60_000));
check('the one for later is sent when its time comes', out.length === 1 && out[0].id === later.id && told.at(-1).text === `It's ${at(-45)}. Reminder: Water the plants.`);
store.update(call.id, { time: at(-50) }, 'screen');
out = await remindCheck(tell, new Date(NOW.getTime() + 50 * 60_000));
check('a reminder moved to later the same day is sent again at the new time', out.length === 1 && out[0].id === call.id, out.map((i) => i.text).join());
store.update(pill.id, { doneOn: today }, 'screen');
store.update(pill.id, { time: at(-55) }, 'screen');
check('one ticked off is not sent, whatever its time', (await remindCheck(tell, new Date(NOW.getTime() + 56 * 60_000))).length === 0);

section('when sending fails');
const flaky = store.add({ kind: 'reminder', text: 'Check the oven', time: at(-58) }, 'screen');
const when = new Date(NOW.getTime() + 58 * 60_000);
check('a send that throws marks nothing', (await remindCheck(async () => { throw new Error('pretend outage'); }, when)).length === 0 && !reminded()[flaky.id]);
check('nor does one with no chat to send to', (await remindCheck(async () => false, when)).length === 0 && !reminded()[flaky.id]);
let slow;
const first = remindCheck(() => new Promise((resolve) => (slow = resolve)), when);
await wait(20);
check('a check that overlaps one still sending does not send it too', (await remindCheck(tell, when)).length === 0);
slow(true);
check('and the slow one is marked when it lands', (await first).length === 1 && reminded()[flaky.id] === `${today} ${at(-58)}`);
mkdirSync(`${APP}/data`, { recursive: true });
writeFileSync(`${APP}/data/reminded.json`, JSON.stringify({ ...reminded(), aaaa1111: '2020-01-01 09:00' }));
const again = store.add({ kind: 'reminder', text: 'Lock up', time: at(-58) }, 'screen');
await remindCheck(tell, when);
check('marks from earlier days are dropped', reminded()[again.id] !== undefined && reminded().aaaa1111 === undefined);

section('through the bot: the message and its Done button');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
const stopBot = telegram.startTelegram();
await wait(100);
const real = new Date();
/* This part runs by the real clock. Between 13:00 and 14:00 the reminder made for 13:00 above would be within its hour and be sent as well, so it is ticked off first. */
store.update(old.id, { doneOn: dayKey(real) }, 'screen');
const due = store.add({ kind: 'medication', text: 'Iron tablet', time: clockKey(real) }, 'screen');
const nudge = store.add({ kind: 'reminder', text: 'Send the form', time: clockKey(real) }, 'screen');
calls.length = 0;
out = await remindCheck();
const messages = sent();
check('a due reminder goes to the linked chat as a message', out.length === 2 && messages.length === 2 && messages.every((m) => m.params.chat_id === 42), JSON.stringify(messages.map((m) => m.params.text)));
const ironMessage = messages.find((m) => m.params.text.includes('Iron tablet'));
const formMessage = messages.find((m) => m.params.text.includes('Send the form'));
const button = ironMessage?.params.reply_markup?.inline_keyboard?.[0]?.[0];
check('with a Done button that names the item and the day', button?.text === 'Done' && button.callback_data === `done:${due.id}:${dayKey()}`, JSON.stringify(button));
check('the job search message and the like still go without a button', (await telegram.tellOnTelegram('Three jobs this morning.')) === true && sent().at(-1).params.text === 'Three jobs this morning.' && !sent().at(-1).params.reply_markup);
calls.length = 0;
press(button.callback_data, { message_id: 501, text: ironMessage.params.text });
await until(() => calls.some((c) => c.method === 'editMessageText'));
check('pressing Done marks the medication as taken today', store.list().find((i) => i.id === due.id).doneOn === dayKey());
const answer = calls.find((c) => c.method === 'answerCallbackQuery');
const edit = calls.find((c) => c.method === 'editMessageText');
check('the press is answered and the message says so, without the button', answer?.params.text === 'Marked as taken.' && edit?.params.message_id === 501 && edit.params.text === `${ironMessage.params.text}\nMarked as taken.` && !edit.params.reply_markup, JSON.stringify([answer?.params, edit?.params]));
check('the tick is in the activity log as made from Telegram', activity.list().some((e) => e.by === 'telegram' && /Iron tablet/.test(e.text)), activity.list().slice(0, 2).map((e) => e.by + ': ' + e.text).join(' | '));
calls.length = 0;
press(button.callback_data, { message_id: 501, text: ironMessage.params.text });
await until(() => calls.some((c) => c.method === 'answerCallbackQuery'));
check('pressing it again says it is already done', calls.find((c) => c.method === 'answerCallbackQuery').params.text === 'Already marked as taken.');
calls.length = 0;
press(`done:${nudge.id}:2020-01-01`, { message_id: 502, text: formMessage.params.text });
await until(() => calls.some((c) => c.method === 'answerCallbackQuery'));
check('a button from another day ticks nothing', calls.find((c) => c.method === 'answerCallbackQuery').params.text === 'That reminder was for another day.' && !store.list().find((i) => i.id === nudge.id).doneOn);
calls.length = 0;
press(`done:${nudge.id}:${dayKey()}`, { message_id: 502, text: formMessage.params.text }, 77);
await until(() => calls.some((c) => c.method === 'answerCallbackQuery'));
check('a press from another chat ticks nothing', !store.list().find((i) => i.id === nudge.id).doneOn && !calls.some((c) => c.method === 'editMessageText'));
calls.length = 0;
press(`done:${nudge.id}:${dayKey()}`, { message_id: 502, text: formMessage.params.text });
await until(() => calls.some((c) => c.method === 'editMessageText'));
check('a reminder is ticked off by its button', store.list().find((i) => i.id === nudge.id).doneOn === dayKey() && calls.find((c) => c.method === 'answerCallbackQuery').params.text === 'Ticked off.');
calls.length = 0;
press('done:deadbeef:' + dayKey(), { message_id: 503, text: 'gone' });
await until(() => calls.some((c) => c.method === 'answerCallbackQuery'));
check('a button for something since removed says so', calls.find((c) => c.method === 'answerCallbackQuery').params.text === 'That one is no longer on your list.');
refuse = true;
const outage = store.add({ kind: 'reminder', text: 'Take the bread out', time: clockKey(new Date()) }, 'screen');
check('when Telegram refuses the message, it is not marked as sent', (await remindCheck()).length === 0 && !reminded()[outage.id]);
refuse = false;
check('and goes out on the next check', (await remindCheck()).map((i) => i.id).join() === outage.id);
stopBot();

console.log(`\n${failed === 0 ? 'ALL PASS' : `${failed} FAILED`}`);
process.exit(failed === 0 ? 0 : 1);
