/* Photos sent to the bot go into the gallery. A pretend Telegram; no model is asked and nothing leaves the machine. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
const APP = process.env.APP;

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 600)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (test) => { for (let i = 0; i < 200 && !(await test()); i++) await wait(30); return test(); };

/* Pictures by their first bytes, each of a size and filling of its own so that one can be told from another. */
const jpeg = (size, fill) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4, fill)]);
const FILES = new Map();
const sizeOf = (id, width, height, bytes, fill) => { FILES.set(id, jpeg(bytes, fill)); return { file_id: id, file_unique_id: `u${id}`, width, height, file_size: bytes }; };

/* The pretend Telegram: what the bot asks of it is kept, and files are handed out by id. Anything else is a request that should not have been made. */
const calls = [];
const strays = [];
const queue = [];
let updateId = 100;
let nextMessage = 5000;
let downloadsFail = false;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const ok = (result) => new Response(JSON.stringify({ ok: true, result }), { headers: { 'Content-Type': 'application/json' } });
  if (url.startsWith('https://api.telegram.org/file/bottest-token/')) {
    const id = url.split('/').at(-1);
    calls.push({ method: 'download', id });
    return downloadsFail || !FILES.has(id) ? new Response('gone', { status: 404 }) : new Response(FILES.get(id));
  }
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
  if (method === 'getFile') return ok({ file_path: `photos/${params.file_id}` });
  calls.push({ method, params });
  return ok(method === 'sendMessage' ? { message_id: (calls.at(-1).id = ++nextMessage) } : true);
};
const sent = () => calls.filter((c) => c.method === 'sendMessage');
const said = () => sent().map((c) => c.params.text);
const fetched = () => calls.filter((c) => c.method === 'download').map((c) => c.id);

const { photos, MAX_IMAGE_BYTES, MAX_THUMB_BYTES } = await import(`${APP}/server/photos.ts`);
const telegram = await import(`${APP}/server/telegram.ts`);
const { TOOLS } = await import(`${APP}/server/tools.ts`);
await photos.ready;
const dir = `${APP}/data/photos`;
const files = () => (existsSync(dir) ? readdirSync(dir).filter((f) => f !== 'unsent.json').sort() : []);
const activityLog = () => (existsSync(`${APP}/data/activity.jsonl`) ? readFileSync(`${APP}/data/activity.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
const transcript = () => (existsSync(`${APP}/data/transcript.jsonl`) ? readFileSync(`${APP}/data/transcript.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);

section('which of Telegram\'s sizes are kept');
const four = [sizeOf('s90', 90, 68, 1500, 1), sizeOf('m320', 320, 240, 21_000, 2), sizeOf('x800', 800, 600, 95_000, 3), sizeOf('y1280', 1280, 960, 210_000, 4)];
let pick = telegram.sizesToKeep(four);
check('the largest for the photo, and the 320-pixel one for the grid', pick.image.file_id === 'y1280' && pick.thumb.file_id === 'm320', pick);
pick = telegram.sizesToKeep([...four].reverse());
check('whatever order they come in', pick.image.file_id === 'y1280' && pick.thumb.file_id === 'm320');
pick = telegram.sizesToKeep([...four, { file_id: 'w2560', width: 2560, height: 1920, file_size: MAX_IMAGE_BYTES + 1 }]);
check('a size too heavy to keep is passed over for the next one down', pick.image.file_id === 'y1280');
pick = telegram.sizesToKeep([sizeOf('only', 200, 150, 9000, 5)]);
check('a small photo that came in one size is its own thumbnail', pick.image.file_id === 'only' && pick.thumb.file_id === 'only');
pick = telegram.sizesToKeep([sizeOf('s90b', 90, 60, 1200, 6), { file_id: 'fat', width: 1000, height: 700, file_size: MAX_THUMB_BYTES + 5 }]);
check('with nothing between, the tiny one serves for the grid', pick.image.file_id === 'fat' && pick.thumb.file_id === 's90b', pick);
check('and with no size it could keep, or none at all, there is nothing to keep', telegram.sizesToKeep([{ file_id: 'huge', width: 2560, height: 1920, file_size: MAX_IMAGE_BYTES + 1 }]) === null && telegram.sizesToKeep([]) === null);

process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '42';
const stopBot = telegram.startTelegram();
const message = (more, from = 42) => { const id = ++updateId; queue.push({ update_id: id, message: { message_id: id, chat: { id: from, type: 'private' }, from: { id: from }, ...more } }); return id; };
const press = (data, onMessage, from = 42) => queue.push({ update_id: ++updateId, callback_query: { id: `q${updateId}`, data, message: { message_id: onMessage.id, chat: { id: from }, text: onMessage.params.text } } });

section('a photo with a caption');
const before = Date.now();
const firstMessage = message({ photo: four, caption: 'The sea at Dahab\n\nWe got there before sunrise.' });
await until(() => sent().length === 1);
let list = photos.list();
const one = list[0];
check('it is in the gallery, with what was written under it', list.length === 1 && one.caption === 'The sea at Dahab\n\nWe got there before sunrise.', list);
check('dated the moment it arrived', Math.abs(Date.parse(one.postedAt) - before) < 5000, one?.postedAt);
check('the largest size was kept as the photo and the 320-pixel one as its thumbnail, and no other was fetched', fetched().join() === 'y1280,m320' && readFileSync(`${dir}/${one.id}.jpg`).equals(FILES.get('y1280')) && readFileSync(`${dir}/${one.id}.thumb.jpg`).equals(FILES.get('m320')) && one.width === 1280 && one.height === 960, [fetched(), files()]);
check('he says so, quoting its first line, and how to change the words', /^Added to your gallery, dated today, with “The sea at Dahab” and the rest of what you wrote\. Reply to this message to change the words\.$/.test(said()[0]), said()[0]);
check('with a button to take it out again', sent()[0].params.reply_markup?.inline_keyboard?.[0]?.[0]?.text === 'Remove it' && sent()[0].params.reply_markup.inline_keyboard[0][0].callback_data === `unpost:${one.id}`, sent()[0].params.reply_markup);
let entry = activityLog().at(-1);
check('it is in the activity log as done from Telegram', entry.area === 'photo' && entry.by === 'telegram' && entry.text === 'Posted the photo "The sea at Dahab" to the gallery' && entry.where?.screen === 'gallery', entry);
let line = transcript().at(-1);
check('and in the conversation\'s record, so he knows of it later', line.channel === 'telegram' && line.heard === '[photo] The sea at Dahab\n\nWe got there before sunrise.' && line.said === said()[0], line);
check('no model was asked, and nothing else left the machine', strays.length === 0, strays);

section('a photo with nothing written');
await wait(20);
const secondMessage = message({ photo: [sizeOf('m2', 320, 427, 18_000, 7), sizeOf('y2', 960, 1280, 180_000, 8)] });
await until(() => sent().length === 2);
list = photos.list();
const two = list[0];
check('it is added all the same, as the newest, with no caption', list.length === 2 && two.id !== one.id && two.caption === '' && two.width === 960 && two.height === 1280, list.map((p) => [p.id, p.caption]));
check('and he asks for one by reply', /^Added to your gallery, dated today, with nothing written about it\. Reply to this message with a caption/.test(said()[1]), said()[1]);
message({ text: 'Cairo from the roof', reply_to_message: { message_id: sent()[1].id } });
await until(() => sent().length === 3);
check('words sent in reply to his message become its caption', photos.list().find((p) => p.id === two.id).caption === 'Cairo from the roof' && /^That is what the photo says now: “Cairo from the roof”\.$/.test(said()[2]), said()[2]);
check('the photo keeps the date it was posted', photos.list().find((p) => p.id === two.id).postedAt === two.postedAt && photos.list()[0].id === two.id);
message({ text: 'The sea at Dahab, at dawn', reply_to_message: { message_id: firstMessage } });
await until(() => sent().length === 4);
check('a reply to the photo itself does the same, for the photo it was', photos.list().find((p) => p.id === one.id).caption === 'The sea at Dahab, at dawn' && photos.list().find((p) => p.id === two.id).caption === 'Cairo from the roof', photos.list().map((p) => p.caption));
entry = activityLog().at(-1);
check('the change of words is logged as done from Telegram', entry.by === 'telegram' && entry.area === 'photo' && /^Rewrote what is said about the photo "The sea at Dahab, at dawn"$/.test(entry.text), entry);
const kept = JSON.parse(readFileSync(`${APP}/data/telegram.json`, 'utf8'));
check('which message goes with which photo is kept in a file, so a restart does not lose it', kept.posted?.length === 2 && kept.posted[0].photo === one.id && kept.posted[0].messages.join() === [firstMessage, sent()[0].id].join() && kept.posted[1].messages.includes(secondMessage), kept.posted);
check('still no model asked: a reply about a photo is not a question for him', strays.length === 0, strays);

section('taking one out again');
const marks = () => calls.filter((c) => c.method === 'editMessageReplyMarkup');
const toasts = () => calls.filter((c) => c.method === 'answerCallbackQuery');
press(`unpost:${two.id}`, sent()[1]);
await until(() => marks().length === 1);
let asking = marks().at(-1).params;
check('the button removes nothing by itself: it asks, with a yes and a no under the same message', photos.list().length === 2 && files().some((f) => f.startsWith(two.id)) && asking.message_id === sent()[1].id && asking.reply_markup.inline_keyboard[0].map((b) => b.text).join('|') === 'Yes, remove it for good|No, keep it' && asking.reply_markup.inline_keyboard[0].map((b) => b.callback_data).join() === `unpostyes:${two.id},unpostno:${two.id}` && toasts().at(-1).params.text === 'Remove it for good?' && !calls.some((c) => c.method === 'editMessageText'), asking);
press(`unpostno:${two.id}`, sent()[1]);
await until(() => marks().length === 2);
check('no keeps the photo and puts the first button back', photos.list().length === 2 && files().some((f) => f.startsWith(two.id)) && marks().at(-1).params.reply_markup.inline_keyboard[0][0].text === 'Remove it' && marks().at(-1).params.reply_markup.inline_keyboard[0][0].callback_data === `unpost:${two.id}` && toasts().at(-1).params.text === 'Kept in the gallery.' && !calls.some((c) => c.method === 'editMessageText') && JSON.parse(readFileSync(`${APP}/data/telegram.json`, 'utf8')).posted.some((entry) => entry.photo === two.id), marks().at(-1).params);
press(`unpost:${two.id}`, sent()[1]);
await until(() => marks().length === 3);
check('asked again, it asks again', photos.list().length === 2 && marks().at(-1).params.reply_markup.inline_keyboard[0][0].callback_data === `unpostyes:${two.id}`);
calls.splice(0, calls.length, ...calls.filter((c) => c.method !== 'answerCallbackQuery'));
press(`unpostyes:${two.id}`, sent()[1]);
await until(() => calls.some((c) => c.method === 'editMessageText'));
check('yes removes the photo and its files', photos.list().length === 1 && photos.list()[0].id === one.id && !files().some((f) => f.startsWith(two.id)), files());
const edit = calls.find((c) => c.method === 'editMessageText');
check('the message says so, without the button and without the offer to reply', edit.params.message_id === sent()[1].id && edit.params.text === 'Added to your gallery, dated today, with nothing written about it.\nRemoved from the gallery.' && !edit.params.reply_markup && calls.some((c) => c.method === 'answerCallbackQuery' && c.params.text === 'Removed from the gallery.'), edit.params);
check('and it is logged', activityLog().at(-1).by === 'telegram' && /^Removed the photo "Cairo from the roof" from the gallery$/.test(activityLog().at(-1).text), activityLog().at(-1));
press(`unpostyes:${two.id}`, sent()[1]);
await until(() => calls.filter((c) => c.method === 'answerCallbackQuery').length === 2);
check('pressing yes twice says it was already gone, and removes nothing else', calls.filter((c) => c.method === 'answerCallbackQuery').at(-1).params.text === 'It was already gone from the gallery.' && photos.list().length === 1);
press(`unpost:${two.id}`, sent()[1]);
await until(() => calls.filter((c) => c.method === 'answerCallbackQuery').length === 3);
check('and the first button of a photo already gone says so, without asking', calls.filter((c) => c.method === 'answerCallbackQuery').at(-1).params.text === 'It was already gone from the gallery.' && marks().length === 3 && photos.list().length === 1);
press(`unpostno:${two.id}`, sent()[1]);
await until(() => calls.filter((c) => c.method === 'answerCallbackQuery').length === 4);
check('as does its no', calls.filter((c) => c.method === 'answerCallbackQuery').at(-1).params.text === 'It was already gone from the gallery.' && marks().length === 3);
check('and the removed photo is forgotten, so a later reply to its message is an ordinary message again', !JSON.parse(readFileSync(`${APP}/data/telegram.json`, 'utf8')).posted.some((entry) => entry.photo === two.id));
/* A photo removed in the app, whose message is then replied to. */
let had = sent().length;
message({ photo: [sizeOf('m5', 320, 240, 20_000, 13), sizeOf('y5', 1280, 960, 200_000, 14)], caption: 'Soon gone' });
await until(() => sent().length > had);
const three = photos.list()[0];
photos.remove(three.id);
had = sent().length;
message({ text: 'Too late', reply_to_message: { message_id: sent().at(-1).id } });
await until(() => sent().length > had);
check('a reply about a photo since removed in the app says it is gone, and changes nothing', said().at(-1) === 'That photo is no longer in the gallery.' && photos.list().length === 1 && photos.list()[0].caption === 'The sea at Dahab, at dawn', said().at(-1));

section('what is not added');
const count = () => photos.list().length;
had = sent().length;
message({ photo: [{ file_id: 'huge', width: 2560, height: 1920, file_size: MAX_IMAGE_BYTES + 1 }] });
await until(() => sent().length > had);
check('a photo with no size small enough is refused in words', count() === 1 && /too large for the gallery/.test(said().at(-1)) && !sent().at(-1).params.reply_markup, said().at(-1));
had = sent().length;
downloadsFail = true;
message({ photo: [sizeOf('m3', 320, 240, 20_000, 9), sizeOf('y3', 1280, 960, 200_000, 10)], caption: 'Lost on the way' });
await until(() => sent().length > had);
downloadsFail = false;
check('one that cannot be fetched is not added, and he says so', count() === 1 && /couldn't fetch that photo from Telegram, so it isn't in the gallery/.test(said().at(-1)), said().at(-1));
check('and the failure is in the record', transcript().at(-1).heard === '[photo] Lost on the way' && typeof transcript().at(-1).problem === 'string', transcript().at(-1));
had = sent().length;
FILES.set('notjpeg', Buffer.from('this is not a picture at all, whatever Telegram called it'));
message({ photo: [{ file_id: 'notjpeg', width: 400, height: 300, file_size: 57 }] });
await until(() => sent().length > had);
check('something that is not a picture is refused by the gallery itself', count() === 1 && /not a photo this can keep.*It wasn't added to the gallery\.$/.test(said().at(-1)), said().at(-1));
had = sent().length;
message({ document: { file_id: 'doc1', file_name: 'IMG_2041.HEIC', mime_type: 'image/heic', file_size: 3_400_000 }, caption: 'As a file' });
await until(() => sent().length > had);
check('a picture sent as a file in a kind he cannot look at is not fetched; he asks for it as a photo', count() === 1 && /^That is a kind of picture I cannot look at as a file\. Send it as a photo instead/.test(said().at(-1)) && !fetched().includes('doc1'), said().at(-1));
had = sent().length;
message({ photo: [sizeOf('m4', 320, 240, 20_000, 11), sizeOf('y4', 1280, 960, 200_000, 12)], caption: 'From a stranger' }, 77);
await until(() => sent().length > had);
check('a photo from anyone else is turned away', count() === 1 && said().at(-1) === 'This is a private assistant.' && sent().at(-1).params.chat_id === 77 && !fetched().includes('y4'), said().at(-1));
press(`unpost:${one.id}`, sent()[0], 77);
press(`unpostyes:${one.id}`, sent()[0], 77);
await wait(500);
check('and so is their press of a button, the yes included', count() === 1);
check('no file was left behind by any of these', files().join() === `${one.id}.jpg,${one.id}.thumb.jpg`, files());

section('the rest of the chat is as it was');
had = sent().length;
message({ text: '/start' });
await until(() => sent().length > had);
check('a plain message is still answered as before', /^I'm here\./.test(said().at(-1)), said().at(-1));
const show = TOOLS.find((tool) => tool.name === 'show_screen');
check('he is told that a photo sent on Telegram goes in without him, and that he cannot add one', /by sending one to you on Telegram, which puts it in without you; you cannot add one, but find_photos, caption_photo, show_photos and remove_photo/.test(JSON.stringify(show)));
check('nothing but Telegram was ever asked', strays.length === 0, strays);

stopBot();
await wait(100);
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
