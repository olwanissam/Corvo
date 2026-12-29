/* What the assistant can do in the gallery: find a photo by its day or its words, look at the small pictures, write a caption, and put photos in front of the user. With the pretend model; nothing leaves the machine. */
import { requests, script, text, tool } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail !== '' ? `  [${(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 600)}]` : ''}`);
};
const section = (title) => console.log(`\n== ${title}`);

/* Five photos from before, on four days. The picture is the smallest JPEG there is; one photo has lost its thumbnail. */
const DOT = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');
const at = (day, time) => new Date(`${day}T${time}:00`).toISOString();
const old = [
  ['aaaa0001', 'The Nile at sunset, from the bridge', at('2026-12-20', '17:40')],
  ['aaaa0002', '', at('2026-12-24', '09:05')],
  ['aaaa0003', 'Koshary near the square\n\nThe queue went round the corner.', at('2026-12-24', '13:30')],
  ['aaaa0004', '', at('2026-12-26', '08:00')],
  ['aaaa0005', 'Sunset again, and the Nile was orange', at('2026-12-27', '17:10')],
].map(([id, caption, postedAt]) => ({ id, caption, postedAt, editedAt: postedAt, width: 1, height: 1, bytes: 600, kind: 'jpeg' }));
mkdirSync(`${APP}/data/photos`, { recursive: true });
writeFileSync(`${APP}/data/photos.json`, JSON.stringify(old));
for (const photo of old) {
  writeFileSync(`${APP}/data/photos/${photo.id}.jpg`, DOT);
  if (photo.id !== 'aaaa0004') writeFileSync(`${APP}/data/photos/${photo.id}.thumb.jpg`, DOT);
}

const { photos, photoLine } = await import(`${APP}/server/photos.ts`);
const { TOOLS, runTool } = await import(`${APP}/server/tools.ts`);
const { think } = await import(`${APP}/server/mind.ts`);
const SYSTEM_PROMPT = (await import(`${APP}/server/persona.ts`)).instructions();
await photos.ready;
const ids = (list) => list.map((photo) => photo.id).join();
const activityLog = () => (existsSync(`${APP}/data/activity.jsonl`) ? readFileSync(`${APP}/data/activity.jsonl`, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
const chats = () => requests.filter((r) => r.kind === 'chat');
const lastWords = (body) => body.messages.at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');

section('finding a photo');
check('by words in what is written, all of them, in any order and case', ids(photos.find({ text: 'nile SUNSET' })) === 'aaaa0005,aaaa0001', ids(photos.find({ text: 'nile SUNSET' })));
check('by the day it was posted, on the clock of this machine', ids(photos.find({ from: '2026-12-24', to: '2026-12-24' })) === 'aaaa0003,aaaa0002');
check('by a stretch of days, either end left open', ids(photos.find({ from: '2026-12-24', to: '2026-12-26' })) === 'aaaa0004,aaaa0003,aaaa0002' && ids(photos.find({ from: '2026-12-26' })) === 'aaaa0005,aaaa0004' && ids(photos.find({ to: '2026-12-20' })) === 'aaaa0001');
check('by both together', ids(photos.find({ text: 'koshary', from: '2026-12-24', to: '2026-12-24' })) === 'aaaa0003' && photos.find({ text: 'koshary', from: '2026-12-25' }).length === 0);
check('with nothing asked, all of them, newest first', ids(photos.find({})) === 'aaaa0005,aaaa0004,aaaa0003,aaaa0002,aaaa0001');
check('one is had by its id, and a wrong id has none', photos.get('aaaa0003')?.caption.startsWith('Koshary') && photos.get('nope') === null);
const line = photoLine(photos.get('aaaa0001'));
check('a photo is put to him as its id, the day and time it was posted, and its words', /^\[aaaa0001\] posted Sunday 20 December 2026 at 17:40: "The Nile at sunset, from the bridge"$/.test(line), line);
check('or that nothing is written about it', /^\[aaaa0002\] posted Thursday 24 December 2026 at 09:05: nothing written about it$/.test(photoLine(photos.get('aaaa0002'))), photoLine(photos.get('aaaa0002')));

section('what he is told of the gallery');
let told = photos.describe();
check('how many there are and the newest three, with where the rest are', /^Gallery: 5 photos, each dated when it was posted\. The newest three, newest first:\n- \[aaaa0005\][^\n]*\n- \[aaaa0004\][^\n]*\n- \[aaaa0003\][^\n]*\nfind_photos reaches the others\.$/.test(told), told);
for (const name of ['find_photos', 'caption_photo', 'show_photos', 'remove_photo']) check(`he has the tool ${name}`, TOOLS.some((entry) => entry.name === name && entry.input_schema.additionalProperties === false));
check('his instructions say what the gallery is, how a photo is found and captioned, and what he cannot do there', /gallery of photos/.test(SYSTEM_PROMPT) && /caption_photo/.test(SYSTEM_PROMPT) && /show_photos/.test(SYSTEM_PROMPT) && /You cannot post a new photo for them: /.test(SYSTEM_PROMPT) && !/or remove one/.test(SYSTEM_PROMPT));
check('and that removing one is for good, asked for, and takes their yes to the photo named', /remove_photo, which removes it for good with no way back/.test(SYSTEM_PROMPT) && /wait for their yes/.test(SYSTEM_PROMPT) && /Never remove one they did not ask about/.test(SYSTEM_PROMPT) && /gone for good/.test(TOOLS.find((entry) => entry.name === 'remove_photo').description) && /not kept in the recycle bin/.test(TOOLS.find((entry) => entry.name === 'remove_photo').description));

section('find_photos');
const plain = { origin: 'telegram', heard: '', pages: [] };
let out = await runTool('find_photos', {}, plain);
check('with nothing asked it lists them all, newest first', !out.is_error && /^5 photos, newest first:\n- \[aaaa0005\]/.test(out.content) && out.content.split('\n').length === 6 && !out.pictures, out.content);
out = await runTool('find_photos', { text: 'Nile' }, plain);
check('by words', /^2 photos \(the words "Nile"\), newest first:\n- \[aaaa0005\][^\n]*\n- \[aaaa0001\]/.test(out.content), out.content);
out = await runTool('find_photos', { on: '2026-12-24' }, plain);
check('by one day', /^2 photos \(posted on 2026-12-24\), newest first:\n- \[aaaa0003\][^\n]*\n- \[aaaa0002\] posted Thursday 24 December 2026 at 09:05: nothing written about it$/.test(out.content), out.content);
out = await runTool('find_photos', { from: '2026-12-21', to: '2026-12-26', text: 'square' }, plain);
check('by a stretch of days and words together', /^1 photo \(the words "square", posted from 2026-12-21 to 2026-12-26\)/.test(out.content) && /aaaa0003/.test(out.content), out.content);
out = await runTool('find_photos', { text: 'pyramids' }, plain);
check('when none matches he is told so, and how to widen the search', !out.is_error && /^No photo matches \(the words "pyramids"\)\. The gallery has 5\./.test(out.content) && /found by its day/.test(out.content), out.content);
out = await runTool('find_photos', { on: '24 December' }, plain);
check('a day that is not a day is refused', out.is_error && /is not a day\. Give on as YYYY-MM-DD/.test(out.content), out.content);
out = await runTool('find_photos', { from: '2026-12-26', to: '2026-12-24' }, plain);
check('and so is a stretch that ends before it begins', out.is_error && /ends before it begins/.test(out.content), out.content);
out = await runTool('find_photos', { on: '2026-12-24', look: true }, plain);
check('asked to look, he is shown their small pictures, in the order the words name them', !out.is_error && out.pictures?.length === 2 && out.pictures.every((p) => p.type === 'image/jpeg' && p.data === DOT.toString('base64')) && /The small pictures that follow are of aaaa0003, aaaa0002, in that order\.$/.test(out.content), out.content);
out = await runTool('find_photos', { look: true }, plain);
check('a photo whose picture cannot be had is left out of what he is shown, and the words say which he sees', out.pictures?.length === 4 && /are of aaaa0005, aaaa0003, aaaa0002, aaaa0001, in that order/.test(out.content), out.content);
out = await runTool('find_photos', { on: '2026-12-26', look: true }, plain);
check('and with none to show he is told that they cannot be told apart by eye', !out.pictures && /could not be fetched just now/.test(out.content), out.content);

section('caption_photo');
const before = photos.get('aaaa0002');
out = await runTool('caption_photo', { id: 'aaaa0002', caption: '  Cairo from the roof  ' }, plain);
let after = photos.get('aaaa0002');
check('the words are written on the photo that was meant', !out.is_error && after.caption === 'Cairo from the roof' && /^Written\. \[aaaa0002\] posted Thursday 24 December 2026 at 09:05: "Cairo from the roof"\. Nothing was written about it before\.$/.test(out.content), out.content);
check('its day stays the day it was posted', after.postedAt === before.postedAt && after.editedAt > before.editedAt);
let entry = activityLog().at(-1);
check('the change is in the activity log, with the photo to show', entry.area === 'photo' && /^Rewrote what is said about the photo "Cairo from the roof"$/.test(entry.text) && entry.where?.screen === 'gallery' && entry.where?.id === 'aaaa0002', entry);
out = await runTool('caption_photo', { id: 'aaaa0002', caption: 'Cairo from the roof, in the morning haze' }, plain);
check('new words take the place of the old, and he is told what it said before', photos.get('aaaa0002').caption === 'Cairo from the roof, in the morning haze' && /It said "Cairo from the roof" before\.$/.test(out.content), out.content);
out = await runTool('caption_photo', { id: 'aaaa0002', caption: 'Cairo from the roof, in the morning haze' }, plain);
check('the same words again change nothing', !out.is_error && /^Nothing to change/.test(out.content) && activityLog().filter((e) => e.area === 'photo').length === 2, out.content);
out = await runTool('caption_photo', { id: 'aaaa0002', caption: '' }, plain);
check('empty words leave it with nothing written', photos.get('aaaa0002').caption === '' && /^Cleared\./.test(out.content), out.content);
out = await runTool('caption_photo', { id: 'zzzz9999', caption: 'x' }, plain);
check('a photo there is none of is refused', out.is_error && /No photo has the id "zzzz9999"\. Find the one that is meant with find_photos\. Nothing was changed\./.test(out.content), out.content);
out = await runTool('caption_photo', { id: 'aaaa0001', caption: 'x'.repeat(4001) }, plain);
check('and so are words too long to keep, with the old ones left as they were', out.is_error && /4,001 characters/.test(out.content) && photos.get('aaaa0001').caption === 'The Nile at sunset, from the bridge', out.content);
out = await runTool('caption_photo', { id: 'aaaa0001' }, plain);
check('and a call with no words at all', out.is_error && photos.get('aaaa0001').caption === 'The Nile at sunset, from the bridge', out.content);

section('show_photos');
const controls = [];
const sentIds = [];
const onScreen = { ...plain, origin: 'assistant', control: (change) => controls.push(change), page: { voice: true, hears: true, wake: 'off' } };
const onTelegram = { ...plain, sent: (list) => sentIds.push(list) };
out = await runTool('show_photos', { ids: ['aaaa0001', 'aaaa0005'] }, onScreen);
check('on the screen the Gallery opens at the first of them, as something the user asked for', !out.is_error && controls.length === 1 && controls[0].open === 'gallery' && controls[0].id === 'aaaa0001' && controls[0].asked === true, controls);
check('and he is told the others are an arrow away, and not to describe what he has not seen', /The Gallery is open on their screen at \[aaaa0001\]/.test(out.content) && /aaaa0005/.test(out.content) && /Do not describe the picture as if you had seen it/.test(out.content), out.content);
out = await runTool('show_photos', { ids: ['aaaa0003', 'aaaa0003', 'nope1234'] }, onTelegram);
check('on Telegram they are handed to the channel to send, each once, and a wrong id is named', !out.is_error && sentIds.length === 1 && sentIds[0].join() === 'aaaa0003' && /being sent to them on Telegram after your reply/.test(out.content) && /No photo has the id "nope1234"/.test(out.content), [sentIds, out.content]);
out = await runTool('show_photos', { ids: ['nope1234'] }, onTelegram);
check('with no photo that exists nothing is sent', out.is_error && sentIds.length === 1 && /Find the one that is meant with find_photos/.test(out.content), out.content);
out = await runTool('show_photos', { ids: [] }, onTelegram);
check('nor with none named', out.is_error && /Say which photos/.test(out.content), out.content);
out = await runTool('show_photos', { ids: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'aaaa0001'] }, onTelegram);
check('six at a time: what comes after the sixth is not looked at', out.is_error && sentIds.length === 1, out.content);
out = await runTool('show_photos', { ids: ['aaaa0001'] }, plain);
check('from somewhere with neither a screen nor a channel he is told there is nowhere to show it', out.is_error && /nowhere to show a photo/.test(out.content), out.content);

section('in a conversation');
script.push(tool('find_photos', { on: '2026-12-24', look: true }), text('It is the second one.'));
let reply = '';
await think('which photo from the 24th has the roof in it?', 'assistant', (d) => (reply += d), {});
const [asked, answered] = chats().slice(-2).map((r) => r.body);
check('his state names the gallery and its newest photos', /Gallery: 5 photos/.test(lastWords(asked)) && /\[aaaa0005\] posted Sunday 27 December 2026 at 17:10/.test(lastWords(asked)), lastWords(asked).slice(-700));
const result = answered.messages.at(-1).content.find((b) => b.type === 'tool_result');
check('what find_photos found reaches the model as words and then the pictures', Array.isArray(result?.content) && result.content[0].type === 'text' && /2 photos \(posted on 2026-12-24\)/.test(result.content[0].text) && result.content.slice(1).length === 2 && result.content.slice(1).every((b) => b.type === 'image' && b.source.type === 'base64' && b.source.media_type === 'image/jpeg' && b.source.data === DOT.toString('base64')), result?.content?.map?.((b) => b.type));
check('and he answers', reply === 'It is the second one.', reply);

script.push(tool('caption_photo', { id: 'aaaa0004', caption: 'The cat on the stairs' }), text('Done, it says that now.'), text('Yes.'));
reply = '';
await think('the caption for yesterday morning\'s photo is: The cat on the stairs', 'assistant', (d) => (reply += d), {});
check('words given in the chat land on the photo', photos.get('aaaa0004').caption === 'The cat on the stairs' && reply === 'Done, it says that now.', photos.get('aaaa0004'));
await think('thanks', 'assistant', () => {}, {});
const next = lastWords(chats().at(-1).body);
check('and with the next message his state has the gallery as it now is, and only that', /Only the parts that have changed/.test(next) && /\[aaaa0004\] posted Saturday 26 December 2026 at 08:00: "The cat on the stairs"/.test(next) && !/Tasks|Reminders/.test(next.split('<current_state>')[1]?.split('</current_state>')[0] ?? 'Tasks'), next.slice(0, 600));

const events = [];
script.push(tool('show_photos', { ids: ['aaaa0001'] }), text('Sending it over.'));
await think('send me the Nile photo', 'telegram', () => {}, { onEvent: (event) => events.push(event) });
check('asked on Telegram to send a photo, the channel is told which', events.some((e) => e.type === 'photos' && e.ids.join() === 'aaaa0001'), events);
events.length = 0;
script.push(tool('show_photos', { ids: ['aaaa0005'] }), text('Here it is.'));
await think('show me the orange sunset', 'assistant', () => {}, { screen: true, onEvent: (event) => events.push(event), page: { voice: true, hears: true, wake: 'off' } });
check('asked on the screen, the page is told to open the Gallery at it, and nothing is sent anywhere', events.some((e) => e.type === 'control' && e.open === 'gallery' && e.id === 'aaaa0005') && !events.some((e) => e.type === 'photos'), events);

section('remove_photo');
const had = photos.list().length;
const kept = (id) => existsSync(`${APP}/data/photos/${id}.jpg`);
out = await runTool('remove_photo', { id: 'nope', posted: '2026-12-24' }, plain);
check('an id there is no photo for removes nothing', out.is_error && /No photo has the id "nope"/.test(out.content) && /Nothing was removed/.test(out.content) && photos.list().length === had, out.content);
out = await runTool('remove_photo', { id: 'aaaa0002' }, plain);
check('without the day it was posted, nothing is removed', out.is_error && /Give the day the photo was posted/.test(out.content) && photos.get('aaaa0002') !== null, out.content);
out = await runTool('remove_photo', { id: 'aaaa0002', posted: 'Thursday' }, plain);
check('nor with a day that is not one', out.is_error && /YYYY-MM-DD/.test(out.content) && photos.get('aaaa0002') !== null, out.content);
out = await runTool('remove_photo', { id: 'aaaa0002', posted: '2026-12-27' }, plain);
check('an id and a day that do not belong together remove nothing, and he is told which photo that id is', out.is_error && /do not belong together: it is \[aaaa0002\] posted Thursday 24 December 2026/.test(out.content) && /Nothing was removed/.test(out.content) && photos.get('aaaa0002') !== null && kept('aaaa0002') && photos.list().length === had, out.content);
const notedSoFar = activityLog().length;
out = await runTool('remove_photo', { id: 'aaaa0002', posted: '2026-12-24' }, plain);
check('with both right, that photo is removed for good: its entry and its files', !out.is_error && /^Removed for good: \[aaaa0002\] posted Thursday 24 December 2026/.test(out.content) && /cannot be put back/.test(out.content) && photos.get('aaaa0002') === null && !kept('aaaa0002') && !existsSync(`${APP}/data/photos/aaaa0002.thumb.jpg`), out.content);
check('and he is told how many are left, with every other photo untouched', new RegExp(`The gallery has ${had - 1} photos left`).test(out.content) && photos.list().length === had - 1 && ['aaaa0001', 'aaaa0003', 'aaaa0004', 'aaaa0005'].every((id) => photos.get(id) !== null && kept(id)), out.content);
check('it is written in the activity log as his doing on Telegram', activityLog().slice(notedSoFar).some((entry) => entry.area === 'photo' && /^Removed .* from the gallery$/.test(entry.text)), activityLog().slice(notedSoFar));
out = await runTool('remove_photo', { id: 'aaaa0002', posted: '2026-12-24' }, plain);
check('asked again, there is no such photo any more', out.is_error && /No photo has the id "aaaa0002"/.test(out.content) && photos.list().length === had - 1, out.content);
check('nothing of it is in the recycle bin', !existsSync(`${APP}/data/bin.json`) || !readFileSync(`${APP}/data/bin.json`, 'utf8').includes('aaaa0002'));
script.push(tool('remove_photo', { id: 'aaaa0004', posted: '2026-12-26' }), text('Gone.'));
await think('yes, remove that one', 'telegram', () => {});
const removal = chats().at(-1).body.messages.at(-1).content.find((block) => block.type === 'tool_result');
check('in a conversation the photo he names is removed and he is told so', photos.get('aaaa0004') === null && /Removed for good: \[aaaa0004\]/.test(JSON.stringify(removal)), removal);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
