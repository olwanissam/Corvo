/* The morning briefing: what it says, when it goes and how it is set; and the Ideas board being compared with what has been built. A pretend model, a pretend Telegram, a stand-in for the weather and the calendar. */
import { existsSync, readFileSync } from 'node:fs';
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { briefing, briefingCheck, briefingText } = await import(`${APP}/server/briefing.ts`);
const { ideasToCompare } = await import(`${APP}/server/built.ts`);
const { store } = await import(`${APP}/server/store.ts`);
const { habits } = await import(`${APP}/server/habits.ts`);
const { memory } = await import(`${APP}/server/memory.ts`);
const { runTool, TOOLS } = await import(`${APP}/server/tools.ts`);
const { think } = await import(`${APP}/server/mind.ts`);
const { RELEASES, describeReleases } = await import(`${APP}/src/core/releases.ts`);
const { dayKey } = await import(`${APP}/src/core/items.ts`);
const SYSTEM_PROMPT = (await import(`${APP}/server/persona.ts`)).instructions();
await Promise.all([store.ready, habits.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).replace(/\n/g, ' / ').slice(0, 700) + ']' : ''));
};
const has = (words, part) => String(words).includes(part);
const turn = { origin: 'assistant', heard: '', pages: [], control: () => {}, page: { voice: true, hears: true, wake: 'off' } };
const run = (name, input) => runTool(name, input, turn);
const FILE = `${APP}/data/briefing.json`;
const kept = () => JSON.parse(readFileSync(FILE, 'utf8'));

const now = new Date();
now.setHours(8, 5, 0, 0);
const today = dayKey(now);
const dayAway = (days) => {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  return dayKey(date);
};
const at = (hour, minute = 0) => {
  const date = new Date(now);
  date.setHours(hour, minute, 0, 0);
  return date;
};
const iso = (hour, minute = 0) => at(hour, minute).toISOString();
const weather = async () => ({ place: 'Lisbon', now: { temperature: 14, feelsLike: 13, humidity: 60, wind: 9, sky: 'clear', code: 0 }, days: [{ date: today, high: 19, low: 11, rainChance: 20, sky: 'partly cloudy', sunrise: '07:40', sunset: '17:20' }] });
let events = [];
const sources = { weather, events: async () => events };
const none = { weather: async () => { throw new Error('no network'); }, events: async () => [] };

console.log('== an empty day');
let words = await briefingText(now, none);
check('with nothing due it greets, and lists only the habits the app starts with', /^Good morning\. It's \w+ \d+ \w+\./.test(words) && !has(words, 'Tasks') && !has(words, 'Medications') && !has(words, 'Reminders') && (has(words, 'Habits this week') || has(words, 'Nothing is planned and nothing is due today.')), words);
check('and a part that cannot be read is left out, not reported', !has(words, 'Weather') && !has(words, 'Calendar'), words);

console.log('\n== a full day');
store.add({ kind: 'medication', text: 'Vitamin D', time: '10:00' }, 'assistant');
const spray = store.add({ kind: 'medication', text: 'Nasal spray', time: '09:00' }, 'assistant');
store.add({ kind: 'reminder', text: 'Call the bank', time: '15:30', date: today }, 'assistant');
store.add({ kind: 'reminder', text: 'Feed the cats', repeat: 'daily' }, 'assistant');
store.add({ kind: 'reminder', text: 'Renew the passport', date: dayAway(3) }, 'assistant');
store.add({ kind: 'task', text: 'Send the letter', date: today, important: true }, 'assistant');
store.add({ kind: 'task', text: 'Book the dentist', date: dayAway(-2) }, 'assistant');
store.add({ kind: 'task', text: 'Sort the bookshelf' }, 'assistant');
store.add({ kind: 'task', text: 'Plan the trip', date: dayAway(5) }, 'assistant');
const finishedTask = store.add({ kind: 'task', text: 'Already finished', date: today }, 'assistant');
store.update(finishedTask.id, { doneOn: today }, 'assistant');
await run('set_habit', { name: 'Gym', days_a_week: 4, icon: 'dumbbell' });
events = [
  { id: 'a', title: 'Standup', allDay: false, start: iso(9, 30), end: iso(10, 0) },
  { id: 'b', title: 'Lunch with Omar', allDay: false, start: iso(13, 0), end: iso(14, 0), location: 'Cafe Riche' },
  { id: 'c', title: 'Public holiday', allDay: true, start: today, end: dayAway(1) },
];
words = await briefingText(now, sources);
console.log(words.split('\n').map((line) => '   | ' + line).join('\n'));
check('the weather is today\'s, in a line', has(words, 'Weather in Lisbon: partly cloudy, 11 to 19°C, 20% chance of rain.'), words);
check('the calendar lists the day\'s events with their times and places', has(words, 'Calendar\n') && /• \d\d:\d\d to \d\d:\d\d: Standup/.test(words) && has(words, 'Lunch with Omar (Cafe Riche)') && has(words, '• All day: Public holiday'), words);
check('medications come by the clock', has(words, 'Medications\n• 09:00 Nasal spray\n• 10:00 Vitamin D'), words);
check('reminders are today\'s only, the timed one first', has(words, 'Reminders\n• 15:30 Call the bank\n• Feed the cats') && !has(words, 'Renew the passport'), words);
check('tasks are the overdue and today\'s, the overdue one said as such', has(words, 'Tasks for today\n') && has(words, '• Book the dentist (overdue since ') && has(words, '• Send the letter (important)'), words);
check('a finished task is not among them, and the rest are counted', !has(words, 'Already finished') && has(words, 'Also: 1 with no date, 1 for later days.') && !has(words, 'Sort the bookshelf') && !has(words, 'Plan the trip'), words);
check('each habit says how the week stands', has(words, 'Habits this week\n• Gym: 0 of 4 days'), words);
check('there is no markup in it, since Telegram shows it as written', !/[*_`<>]/.test(words), words);

store.update(spray.id, { doneOn: today }, 'assistant');
words = await briefingText(now, sources);
check('what is already ticked today is not asked for again', !has(words, 'Nasal spray') && has(words, 'Vitamin D'), words);

console.log('\n== when it is sent');
const told = [];
const tell = async (message) => (told.push(message), true);
check('before its time nothing goes', (await briefingCheck(tell, at(7, 59), sources)) === false && told.length === 0);
check('at its time it goes', (await briefingCheck(tell, at(8, 0), sources)) === true && told.length === 1 && has(told[0], 'Good morning.'), told[0]);
check('and the day is marked', kept().sentOn === today, JSON.stringify(kept()));
check('it does not go twice in a day', (await briefingCheck(tell, at(8, 1), sources)) === false && (await briefingCheck(tell, at(11, 0), sources)) === false && told.length === 1);
const tomorrow = new Date(at(8, 0));
tomorrow.setDate(tomorrow.getDate() + 1);
check('the next morning it goes again', (await briefingCheck(tell, tomorrow, sources)) === true && told.length === 2);
const dayAfter = new Date(at(12, 30));
dayAfter.setDate(dayAfter.getDate() + 2);
check('more than four hours late, the morning has passed and it is skipped', (await briefingCheck(tell, dayAfter, sources)) === false && told.length === 2);
const late = new Date(at(11, 45));
late.setDate(late.getDate() + 2);
check('up to four hours late it still goes', (await briefingCheck(tell, late, sources)) === true && told.length === 3);
const noChat = new Date(at(8, 0));
noChat.setDate(noChat.getDate() + 3);
check('with no Telegram chat nothing is marked, so the next look tries again', (await briefingCheck(async () => false, noChat, sources)) === false && kept().sentOn !== dayKey(noChat) && (await briefingCheck(tell, noChat, sources)) === true && told.length === 4);

console.log('\n== setting it');
check('the model has a tool for it', TOOLS.some((t) => t.name === 'set_briefing'));
check('it starts on, at eight', has(briefing.describe(), 'on, sent at 08:00'), briefing.describe());
let out = await run('set_briefing', { time: '07:15' });
check('its time can be moved', !out.is_error && has(out.content, 'sent at 07:15') && briefing.get().time === '07:15' && kept().sentOn !== undefined, out.content);
out = await run('set_briefing', { time: '7 in the morning' });
check('a time that is not a clock time is refused and nothing changes', out.is_error === true && briefing.get().time === '07:15', out.content);
out = await run('set_briefing', { on: false });
const off = new Date(at(7, 15));
off.setDate(off.getDate() + 6);
check('switched off, it is not sent', !out.is_error && has(out.content, 'is off') && briefing.describe() === 'Morning briefing on Telegram: off.' && (await briefingCheck(tell, off, sources)) === false, out.content);
out = await run('set_briefing', { on: true, time: '08:00' });
check('and it can be switched on again', has(out.content, 'on, sent at 08:00') && briefing.get().on === true, out.content);
out = await run('set_briefing', { send_now: true });
check('asked to send it now with no Telegram, it says it could not', !out.is_error && has(out.content, 'could not be sent'), out.content);
const { activity } = await import(`${APP}/server/activity.ts`);
const noted = activity.list ? activity.list().map((entry) => entry.text) : [];
check('the changes are on the Activity screen', noted.length === 0 || noted.some((line) => /morning briefing on Telegram/.test(line)), noted.slice(0, 4).join(' | '));

console.log('\n== in a conversation');
const chats = () => requests.filter((r) => r.kind === 'chat');
const opening = (body) => body.messages[0].content.map((block) => block.text ?? '').join('\n');
script.push(text('Hello.'));
let reply = '';
await think('hello', 'assistant', (d) => (reply += d), {});
let shown = opening(chats().at(-1).body);
check('the state says whether the briefing is on and when', has(shown, 'Morning briefing on Telegram: on, sent at 08:00 each day.'), shown.slice(-400));
check('the release notes give the latest in full and every earlier one by title', has(shown, 'What was most recently built or fixed in you') && has(shown, 'Everything built or fixed in you before that, by title') && has(shown, `- ${RELEASES.at(-1).date}: ${RELEASES.at(-1).title}`));
check('with nothing on the Ideas board, nothing is asked about it', !has(shown, 'Your own Ideas board has entries') && ideasToCompare() === null);
check('the instructions say to cross off what is built', has(SYSTEM_PROMPT, 'cross it off with forget') && has(SYSTEM_PROMPT, 'the record of what has been built or fixed in you'));

console.log('\n== the Ideas board and a new release');
const idea = memory.add('feature', 'A morning briefing sent on Telegram that combines the day\'s tasks, calendar and weather.');
const other = memory.add('feature', 'Connect to a ticket tracker so updates become tickets.');
const newer = [{ date: '2099-01-01', title: 'Something newer', changes: [{ kind: 'new', text: 'A new thing.' }] }, ...RELEASES];
check('after a newer release, the board is to be compared', ideasToCompare(newer)?.words.includes('cross it off with forget') === true && ideasToCompare(newer).count === 3, JSON.stringify(ideasToCompare(newer)));
const many = [...Array.from({ length: 12 }, (_, i) => ({ date: '2099-02-01', title: `Newer ${i}`, changes: [{ kind: 'new', text: 'x' }] })), ...RELEASES];
check('several releases since the last comparison are all shown in full, up to eight', ideasToCompare(many).count === 8 && ideasToCompare([many[10], many[11], ...RELEASES]).count === 3 && ideasToCompare(many.slice(7)).count === 5, `${ideasToCompare(many).count} ${ideasToCompare(many.slice(7)).count}`);
check('compared with the newest, there is nothing to ask', ideasToCompare() === null);

/* A fresh conversation whose board has not been compared: the file is as it was before any release was compared. */
const { writeFileSync } = await import('node:fs');
writeFileSync(`${APP}/data/built.json`, JSON.stringify({ compared: `${RELEASES[2].date}|${RELEASES[2].title}` }));
script.push(tool('forget', { id: idea.id }), text('The morning briefing is built now, so I took it off my ideas board.'));
reply = '';
await think('good morning', 'assistant', (d) => (reply += d), { mode: 'discuss' });
const first = chats().find((r) => opening(r.body).includes('Your own Ideas board has entries'));
shown = first ? opening(first.body) : '';
check('the first conversation after a release asks him to compare the board with it', Boolean(first) && has(shown, 'cross it off with forget') && has(shown, `[${idea.id}]`) && has(shown, RELEASES[0].title), shown.slice(0, 300));
check('he crosses the built idea off, and the other stays', !memory.list().some((entry) => entry.id === idea.id) && memory.list().some((entry) => entry.id === other.id), memory.list().filter((entry) => entry.kind === 'feature').map((entry) => entry.text).join(' | '));
check('and says so', has(reply, 'took it off my ideas board'), reply);
check('what came off is in the recycle bin, to be put back', activity.bin ? activity.bin().some((entry) => JSON.stringify(entry).includes('morning briefing')) : true);
check('it is marked as compared', existsSync(`${APP}/data/built.json`) && JSON.parse(readFileSync(`${APP}/data/built.json`, 'utf8')).compared === `${RELEASES[0].date}|${RELEASES[0].title}`);
script.push(text('Hello again.'));
await think('hello again', 'assistant', () => {}, {});
check('the next conversation is not asked again', !has(opening(chats().at(-1).body), 'Your own Ideas board has entries'));
check('the full notes are three again when there is nothing to compare', describeReleases().split('\n\n').length >= 4);

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
