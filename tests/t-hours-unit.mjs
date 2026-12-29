/* The clock times are shown on, 24-hour or 12-hour: how a time is written in each, where the choice is kept, and what follows it: the model's instructions, a reminder, the morning briefing. With the pretend model, by looking at what was asked. */
import { requests, script, text } from './fake.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const APP = process.env.APP;
mkdirSync(APP + '/data', { recursive: true });
const { think } = await import(APP + '/server/mind.ts');
const { settings, changeSettings, onHoursChange, shownTime, shownAt, hoursNow } = await import(APP + '/server/settings.ts');
const { HOURS, isHours, inHours, clockText, timeOf, timesIn } = await import(APP + '/src/core/hours.ts');
const { instructions, spoken, manner } = await import(APP + '/server/persona.ts');
const { reminderText } = await import(APP + '/server/remind.ts');
const { briefingText } = await import(APP + '/server/briefing.ts');
const { store } = await import(APP + '/server/store.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { habits } = await import(APP + '/server/habits.ts');
await Promise.all([store.ready, memory.ready, habits.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
const FILE = APP + '/data/settings.json';
const chats = () => requests.filter((r) => r.kind === 'chat');
const say = async (words) => {
  script.push(text('Noted.'));
  await think(words, 'assistant', () => {}, {});
  return chats().at(-1).body;
};

console.log('== how a time is written');
check('two clocks, the 24-hour one first, each with an example', HOURS.map((h) => h.id).join() === '24,12' && HOURS[0].sample === '16:30' && HOURS[1].sample === '4:30 pm');
check('nothing else is one', isHours('12') && isHours('24') && !isHours(12) && !isHours('am') && !isHours(undefined));
check('on the 24-hour clock a time stays as it is kept', inHours('16:30', '24') === '16:30' && inHours('00:05', '24') === '00:05' && clockText(7, 5, '24') === '07:05');
check('on the 12-hour clock: afternoon, morning, noon and midnight', inHours('16:30', '12') === '4:30 pm' && inHours('09:05', '12') === '9:05 am' && inHours('12:00', '12') === '12:00 pm' && inHours('00:05', '12') === '12:05 am' && inHours('23:59', '12') === '11:59 pm' && inHours('11:59', '12') === '11:59 am', [inHours('12:00', '12'), inHours('00:05', '12')]);
check('what is not a time is given back as it came', inHours('', '12') === '' && inHours('25:00', '12') === '25:00' && inHours('08:00 and 22:00', '12') === '08:00 and 22:00' && inHours('soon', '12') === 'soon');
check('a moment is written by the clock of the machine', timeOf(new Date(2026, 11, 29, 16, 30), '24') === '16:30' && timeOf(new Date(2026, 11, 29, 16, 30), '12') === '4:30 pm' && timeOf(new Date(2026, 11, 29, 0, 0), '12') === '12:00 am');
check('times inside a sentence are rewritten, each of them', timesIn('Marked as taken the 08:00 dose of Nasal spray, at 08:00 and 22:00', '12') === 'Marked as taken the 8:00 am dose of Nasal spray, at 8:00 am and 10:00 pm');
check('and left alone on the 24-hour clock', timesIn('Moved the briefing to 07:30', '24') === 'Moved the briefing to 07:30');
check('a date with a time in it, seconds and a score are not mistaken for times of day', timesIn('at 2026-12-29T16:30, took 12:30:45, ratio 3:20, code 116:30', '12') === 'at 2026-12-29T16:30, took 12:30:45, ratio 3:20, code 116:30', timesIn('at 2026-12-29T16:30, took 12:30:45, ratio 3:20, code 116:30', '12'));

console.log('== where it is kept');
check('before anything is picked it is the 24-hour clock', settings().hours === '24' && hoursNow() === '24' && !existsSync(FILE));
let told = 0;
const off = onHoursChange(() => told++);
let out = changeSettings({ hours: '12' });
check('the other can be picked, and is kept in data/settings.json', out.ok && out.settings.hours === '12' && settings().hours === '12' && JSON.parse(readFileSync(FILE, 'utf8')).hours === '12', out);
check('open pages are told, once', told === 1);
changeSettings({ hours: '12' });
changeSettings({ theme: 'genz' });
changeSettings({ theme: 'night' });
check('and not when it is picked again or another setting changes', told === 1 && settings().hours === '12');
out = changeSettings({ hours: 'am' });
check('one there is none of is refused, in words that name the two, and nothing changes', !out.ok && /24, 12/.test(out.problem) && settings().hours === '12' && told === 1, out);
out = changeSettings({ hours: 12 });
check('so is a number where the name is meant', !out.ok && settings().hours === '12');
check('the server writes its own messages by it', shownTime('16:30') === '4:30 pm' && shownAt(new Date(2026, 11, 29, 7, 5)) === '7:05 am' && shownAt('2026-12-29T23:15:00') === '11:15 pm');

console.log('== what the user is sent');
const pill = { id: 'm1', kind: 'medication', text: 'Vitamin D', time: '08:00' };
const call = { id: 'r1', kind: 'reminder', text: 'Call the bank', time: '15:30' };
check('a reminder on Telegram says the time on the clock picked', reminderText(pill, 0) === "It's 8:00 am. Time to take your Vitamin D." && reminderText(call, 0) === "It's 3:30 pm. Reminder: Call the bank.", reminderText(call, 0));
check('a late one too', reminderText(call, 45) === 'This was due at 3:30 pm: Call the bank.' && reminderText(pill, 45) === 'This was due at 8:00 am: take your Vitamin D.');
const now = new Date();
now.setHours(7, 0, 0, 0);
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
store.add({ kind: 'medication', text: 'Vitamin D', time: '10:00' }, 'assistant');
store.add({ kind: 'reminder', text: 'Call the bank', time: '15:30', date: today }, 'assistant');
const sources = { weather: async () => { throw new Error('none'); }, events: async () => [{ id: 'a', title: 'Standup', allDay: false, start: `${today}T09:30:00`, end: `${today}T10:00:00` }, { id: 'b', title: 'Dinner', allDay: false, start: `${today}T19:00:00`, end: `${today}T21:15:00` }] };
let words = await briefingText(now, sources);
check('the morning briefing lists the calendar, medications and reminders on it', words.includes('• 9:30 am to 10:00 am: Standup') && words.includes('• 7:00 pm to 9:15 pm: Dinner') && words.includes('• 10:00 am Vitamin D') && words.includes('• 3:30 pm Call the bank') && !/\b\d\d:\d\d\b(?! [ap]m)/.test(words), words);
changeSettings({ hours: '24' });
check('back on the 24-hour clock everything reads as before', told === 2 && reminderText(call, 0) === "It's 15:30. Reminder: Call the bank." && shownTime('16:30') === '16:30');
words = await briefingText(now, sources);
check('the briefing too', words.includes('• 09:30 to 10:00: Standup') && words.includes('• 19:00 to 21:15: Dinner') && words.includes('• 10:00 Vitamin D') && words.includes('• 15:30 Call the bank') && !/[ap]m\b/.test(words.replace(/Good morning[^\n]*/, '')), words);

console.log('== what the model is told');
const MAIN = instructions();
check('on the 24-hour clock nothing is added, whatever else is picked', spoken('classic', '24') === '' && spoken('genz', '24') === manner('genz'));
const note = spoken('classic', '12');
check('on the 12-hour clock he is told how to word a time, and that tools and what he is shown keep the 24-hour one', /12-hour clock/.test(note) && /"4:30 pm", never "16:30"/.test(note) && /every tool still takes its times as 24-hour HH:MM/.test(note) && /never ask the user to do it/.test(note) && /clock-24 or clock-12/.test(note));
check('with a personality it follows the manner, and both are there', spoken('genz', '12') === `${manner('genz')}\n\n${note}`);
check('none of it is in the main instructions, which are the same bytes on either clock', !/12-hour clock/.test(MAIN) && instructions() === MAIN);
let body = await say('What is left today?');
check('a conversation on the 24-hour clock is sent the main instructions alone', body.system.length === 1 && body.system[0].text === MAIN && body.messages.length === 1);
body = await say('And tomorrow?');
check('and goes on as one conversation', body.messages.length === 3 && body.system.length === 1);
changeSettings({ hours: '12' });
body = await say('What time is the dentist?');
check('picking the other clock starts a new conversation, with the note after the main instructions', body.messages.length === 1 && body.system.length === 2 && body.system[0].text === MAIN && body.system[0].cache_control && body.system[1].text === note, body.system.map((block) => block.text.slice(0, 60)));
check('what he is shown of the day still uses the 24-hour clock, as his tools do', /15:30/.test(JSON.stringify(body.messages)) && !/3:30 pm/.test(JSON.stringify(body.messages)), JSON.stringify(body.messages).slice(0, 300));
body = await say('Thanks.');
check('and that conversation goes on under it', body.messages.length === 3 && body.system[1].text === note);
changeSettings({ hours: '24', personality: 'genz' });
body = await say('Hello again.');
check('the personality and the clock are two settings: back to 24-hour with a manner, only the manner follows', body.messages.length === 1 && body.system.length === 2 && body.system[1].text === manner('genz'));
changeSettings({ personality: 'classic' });
off();

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(0);
