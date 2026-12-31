/* The server's part of named screen parts and tours everywhere, with the pretend model: what show_screen answers for each screen. */
import { requests, script, text, tool } from './fake.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const APP = process.env.APP;
/* Before the server's modules are loaded: three conversations in the transcript and three days of usage. */
mkdirSync(APP + '/data', { recursive: true });
const at = (minutesAgo) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const said = (minutesAgo, heard, answer, channel = 'chat') => ({ at: at(minutesAgo), channel, heard, said: answer, did: [] });
writeFileSync(APP + '/data/transcript.jsonl', [said(600, 'what is the weather', 'Mild and dry.'), said(598, 'and tomorrow', 'Rain by evening.'), said(300, 'remind me to call the bank', 'Added.', 'telegram'), said(20, 'how is my week', 'Three things left.'), said(18, 'thanks', 'Any time.')].map((e) => JSON.stringify(e)).join('\n') + '\n');
const spend = (daysAgo, purpose, cost) => ({ at: new Date(Date.now() - daysAgo * 86_400_000).toISOString(), purpose, model: 'm', fresh: 100, written5m: 0, written1h: 0, read: 900, output: 50, searches: 0, cost });
writeFileSync(APP + '/data/usage.jsonl', [spend(2, 'chat', 0.11), spend(1, 'chat', 0.2), spend(1, 'review', 0.05), spend(0, 'chat', 0.3), spend(0, 'chat', 0.02)].map((e) => JSON.stringify(e)).join('\n') + '\n');

const { think } = await import(APP + '/server/mind.ts');
const { runTool } = await import(APP + '/server/tools.ts');
const { store } = await import(APP + '/server/store.ts');
const { health } = await import(APP + '/server/health.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { RELEASES } = await import(APP + '/src/core/releases.ts');
const { PARTS, releaseId, talkId, usageDayId, intoTalks } = await import(APP + '/src/core/sections.ts');
const { dayKey, TOURED } = await import(APP + '/src/core/items.ts');
await Promise.all([store.ready, health.ready, memory.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).replace(/\n/g, ' / ').slice(0, 420) + ']' : ''));
};
let controls = [];
const turn = { origin: 'assistant', heard: '', pages: [], control: (change) => controls.push(change), page: { voice: true, hears: true, wake: 'off' } };
const run = async (name, input) => {
  controls = [];
  const out = await runTool(name, input, turn);
  return { ...out, control: controls[0] };
};
const markers = (content) => [...content.matchAll(/^\[\[([\w-]+)\]\] /gm)].map((m) => m[1]);
const MARK = /^[\w-]+$/;

console.log('== the names');
const all = [...PARTS.today, ...PARTS.health, ...PARTS.usage].map((p) => p.id);
check('every named part has an id a marker can carry, starting with its screen, and no two are the same', all.every((id) => MARK.test(id)) && new Set(all).size === all.length && PARTS.health.every((p) => p.id.startsWith('health-')) && PARTS.today.every((p) => p.id.startsWith('today-')));
const releaseIds = RELEASES.map(releaseId);
check('every release note has an id of its own that a marker can carry', releaseIds.every((id) => MARK.test(id) && id.startsWith('news-')) && new Set(releaseIds).size === releaseIds.length, releaseIds.slice(0, 2).join(' '));
check('a conversation and a day of costs have ids a marker can carry', MARK.test(talkId('2026-12-13T16:14:13.123Z')) && talkId('2026-12-13T16:14:13.123Z') === 'talk-20261213161413' && usageDayId('2026-12-13') === 'usage-2026-12-13');
check('tours are offered on the five new screens as well', ['today', 'health', 'usage', 'news', 'history'].every((s) => TOURED.includes(s)));

console.log('\n== health');
await run('log_health', { workout: { muscles: ['chest', 'triceps'] }, cardio: { minutes: 10, speed_kmh: 8.5 }, weight_kg: 80 });
let out = await run('show_screen', { screen: 'health', tour: 'all', asked: true });
check('a tour of the Health screen is of its seven named parts, in the order the screen shows them', !out.is_error && markers(out.content).join() === PARTS.health.map((p) => p.id).join() && out.control.open === 'health' && out.control.tour.join() === PARTS.health.map((p) => p.id).join(), out.content);
check('and each comes with what it shows, to speak from', /\[\[health-vitality\]\] Vitality: \d+ of 100/.test(out.content) && /\[\[health-cardio\]\] Cardio, each day added up.*10 minutes of running at 8\.5 km\/h/.test(out.content) && /\[\[health-muscles\]\] Muscles lit on the body map.*chest \(today\)/.test(out.content) && /\[\[health-training\]\] Training this week \(from Saturday\): 1 of 4 days, on \w+day\./.test(out.content), out.content.slice(out.content.indexOf('[[')));
out = await run('show_screen', { screen: 'health', id: 'health-cardio', asked: true });
check('"show me the cardio charts" goes to that part and lights it', !out.is_error && out.control.open === 'health' && out.control.id === 'health-cardio' && /The Health screen is open, with the part called Cardio highlighted\./.test(out.content), out.content);
out = await run('show_screen', { screen: 'health', id: 'cardio', asked: true });
check('a name that is not one of them is refused, with the names that are', out.is_error && !out.control && /health-vitality \(the part called Vitality\)/.test(out.content) && /health-entries/.test(out.content), out.content);
out = await run('show_screen', { screen: 'health', tour: ['health-medications', 'health-vitality'], asked: true });
check('a tour of chosen parts keeps the order asked for', !out.is_error && out.control.tour.join() === 'health-medications,health-vitality');

console.log('\n== today');
const pill = store.add({ kind: 'medication', text: 'Vitamin D' });
const chore = store.add({ kind: 'task', text: 'Renew the passport' });
out = await run('show_screen', { screen: 'today', tour: 'all', asked: true });
check('a tour of today is of its cards, without the calendar while none is connected, and not of every item', !out.is_error && out.control.tour.join() === 'today-date,today-medication,today-task,today-reminder' && /\[\[today-task\]\] Tasks card\. Their tasks: 1 task, 0 done today\./.test(out.content) && /\[\[today-reminder\]\] Reminders card\. Their reminders: no reminders yet\./.test(out.content), out.content.slice(out.content.indexOf('[[')));
out = await run('show_screen', { screen: 'today', id: 'today-medication', asked: true });
check('a card can be pointed at by name', !out.is_error && out.control.id === 'today-medication' && /with the Medication card highlighted/.test(out.content), out.content);
check('and he is told that it is then shown by itself, and how the rest comes back', /That part is shown by itself, with the rest of the screen put away; a Show everything button brings it back, and so does showing the screen again without an id\./.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', id: chore.id, asked: true });
check('and an item on a card still by its id', !out.is_error && out.control.id === chore.id && /with the task "Renew the passport" highlighted/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', tour: [chore.id, pill.id], asked: true });
check('items can be toured when they are named', !out.is_error && out.control.tour.join() === chore.id + ',' + pill.id && /\[\[\w+\]\] task: Renew the passport/.test(out.content), out.content.slice(out.content.indexOf('[[')));
out = await run('show_screen', { screen: 'today', id: 'nope', asked: true });
check('an unknown id on today is refused as before', out.is_error && /The ids in use are/.test(out.content), out.content);

console.log('\n== what\'s new');
out = await run('show_screen', { screen: 'news', tour: 'all', asked: true });
check('a tour of the release notes is of the latest six, newest first, and says how many were left', !out.is_error && out.control.tour.join() === releaseIds.slice(0, 6).join() && new RegExp('\\b' + (RELEASES.length - 6) + ' more were left out').test(out.content) && out.content.includes('[[' + releaseIds[0] + ']] ' + RELEASES[0].date + ', ' + RELEASES[0].title + ': '), out.content.slice(0, 200));
out = await run('show_screen', { screen: 'news', id: releaseIds[2], asked: true });
check('one release note can be pointed at', !out.is_error && out.control.id === releaseIds[2] && out.content.includes('with the release note ' + JSON.stringify(RELEASES[2].title) + ' highlighted'), out.content);
out = await run('show_screen', { screen: 'news', tour: [releaseIds[7], releaseIds[1]], asked: true });
check('older ones can be asked for by id', !out.is_error && out.control.tour.join() === releaseIds[7] + ',' + releaseIds[1]);

console.log('\n== usage');
out = await run('show_screen', { screen: 'usage', tour: 'all', asked: true });
const days = [0, 1, 2].map((n) => dayKey(new Date(Date.now() - n * 86_400_000)));
check('a tour of usage is of the totals and then each day, newest first, with its figures', !out.is_error && out.control.tour.join() === ['usage-totals', ...days.map(usageDayId)].join() && /\[\[usage-totals\]\] Totals\. \$0\.32 on .*; \$0\.68 over the last 30 days, on 3 of them\./.test(out.content) && new RegExp('\\[\\[usage-' + days[1] + '\\]\\] ' + days[1] + ': \\$0\\.25 in all\\. chat: 1 request, \\$0\\.20, 90% of what was sent read from the cache; review: 1 request, \\$0\\.05').test(out.content), out.content.slice(out.content.indexOf('[[')));
out = await run('show_screen', { screen: 'usage', id: usageDayId(days[1]), asked: true });
check('one day of costs can be pointed at', !out.is_error && out.control.id === usageDayId(days[1]) && out.content.includes('with the costs of ' + days[1] + ' highlighted'), out.content);
check('where a screen is not made of several parts, nothing is said of putting the rest away', !/shown by itself/.test(out.content), out.content);
out = await run('show_screen', { screen: 'health', id: 'health-cardio', asked: true });
check('a part of Health is shown by itself too', !out.is_error && out.control.id === 'health-cardio' && /highlighted\. That part is shown by itself/.test(out.content), out.content);
out = await run('show_screen', { screen: 'health', asked: true });
check('the whole screen is opened with no word of parts', !out.is_error && out.control.id === undefined && !/shown by itself/.test(out.content), out.content);

console.log('\n== several parts shown together');
out = await run('show_screen', { screen: 'today', parts: ['today-task', 'today-medication'], asked: true });
check('"just my medications and my tasks" leaves those two cards, in the order the screen has them', !out.is_error && out.control.open === 'today' && out.control.parts.join() === 'today-medication,today-task' && out.control.id === undefined && out.control.asked === true, JSON.stringify(out.control));
check('and he is told which are shown, that the rest is put away, and how it comes back', /The day's cards are open, with the Medication card and the Tasks card shown by themselves and the rest of the screen put away\. A Show everything button brings the rest back, and so does showing the screen again with neither id nor parts\./.test(out.content), out.content);
out = await run('show_screen', { screen: 'health', parts: ['health-cardio', 'health-vitality', 'health-training', 'health-cardio'], asked: true });
check('three parts of Health, one of them named twice, are shown as three', !out.is_error && out.control.parts.join() === 'health-vitality,health-training,health-cardio' && /Vitality, the part called Training this week and the part called Cardio shown by themselves/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', parts: ['today-task'], asked: true });
check('one part given as parts is the same as pointing at it', !out.is_error && out.control.id === 'today-task' && out.control.parts === undefined && /with the Tasks card highlighted\. That part is shown by itself/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', parts: ['today-date', 'today-medication', 'today-task', 'today-reminder'], asked: true });
check('every part there is means nothing is put away: the screen is opened whole and he is told so', !out.is_error && out.control.open === 'today' && out.control.parts === undefined && out.control.id === undefined && /with all of it shown: those are every part it has/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', parts: ['today-task', 'today-calendar'], asked: true });
check('a card that is not there (the calendar, with none connected) is refused, with the parts that are', out.is_error && !out.control && /today has no part with the id "today-calendar"\. Its parts: today-date \(the Today card\), today-medication \(the Medication card\)/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', parts: ['today-task', chore.id], asked: true });
check('a single task is not a part: parts takes the cards', out.is_error && !out.control && out.content.includes('has no part with the id ' + JSON.stringify(chore.id)), out.content);
out = await run('show_screen', { screen: 'today', parts: [], asked: true });
check('an empty list is refused', out.is_error && /parts must list the ids/.test(out.content), out.content);
out = await run('show_screen', { screen: 'memory', parts: ['a', 'b'], asked: true });
check('a screen that is one plain list has no parts to choose among', out.is_error && !out.control && /Several parts can be shown together on: today, health, guitar, language, habits\./.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', id: 'today-task', parts: ['today-task', 'today-reminder'], asked: true });
check('id and parts together are refused', out.is_error && !out.control && /either id, to show one thing, or parts/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', tour: 'all', parts: ['today-task', 'today-reminder'], asked: true });
check('and so are a tour and parts together', out.is_error && !out.control && /either parts, to show several parts together, or tour/.test(out.content), out.content);
out = await run('show_screen', { screen: 'today', parts: ['today-task', 'today-reminder'], asked: false });
check('shown as his own idea, he is told the user may have been offered it instead', !out.is_error && out.control.asked === false && /they were shown a notice with a Show button/.test(out.content), out.content);
const away = await runTool('show_screen', { screen: 'today', parts: ['today-task', 'today-reminder'], asked: true }, { origin: 'telegram', heard: '', pages: [] });
check('from Telegram there is no screen to show parts on', away.is_error && /Telegram/.test(away.content));

out = await run('scroll_screen', { direction: 'down' });
check('scrolling is said to move the screen in front', !out.is_error && out.control.scroll === 'down' && /^Scrolled the screen in front down by a page/.test(out.content), out.content);
out = await run('scroll_screen', { direction: 'top' });
check('and to its top', !out.is_error && /^Scrolled the screen in front to the top\./.test(out.content), out.content);

console.log('\n== history');
out = await run('show_screen', { screen: 'history', tour: 'all', asked: true });
const talks = markers(out.content);
check('a tour of the history is of its conversations, newest first, each with how it opened', !out.is_error && talks.length === 3 && talks.every((id) => /^talk-\d{14}$/.test(id)) && out.control.tour.join() === talks.join() && /2 exchanges\. It opened with them saying: "how is my week"; your last answer in it: "Any time\."/.test(out.content) && /1 exchange, on Telegram\. It opened with them saying: "remind me to call the bank"/.test(out.content), out.content.slice(out.content.indexOf('[[')));
out = await run('show_screen', { screen: 'history', id: talks[1], asked: true });
check('one conversation can be pointed at', !out.is_error && out.control.id === talks[1] && /with the conversation that began at \d{4}-\d\d-\d\d \d\d:\d\d UTC highlighted/.test(out.content), out.content);
check('the page groups the same exchanges into the same conversations', intoTalks([said(18, 'c', ''), said(20, 'b', ''), said(300, 'a', '')]).map((t) => t.exchanges.length).join() === '2,1');

console.log('\n== the screens that had tours');
memory.add('feature', 'An idea worth building');
const idea = memory.list().find((m) => m.kind === 'feature');
out = await run('show_screen', { screen: 'ideas', tour: 'all', asked: true });
check('ideas are toured as before', !out.is_error && out.control.tour.join() === idea.id && out.content.includes('[[' + idea.id + ']] An idea worth building'), out.content.slice(-120));
const entry = activity.list(undefined, 5)[0];
out = await run('show_screen', { screen: 'activity', id: entry.id, asked: true });
check('and an entry of the activity log can now be pointed at', !out.is_error && out.control.id === entry.id && /with the entry "/.test(out.content), out.content);
out = await run('show_screen', { screen: 'voice', tour: 'all', asked: true });
check('a screen with nothing to go through says so', out.is_error && /voice has nothing to go through/.test(out.content), out.content);

const off = await runTool('show_screen', { screen: 'health', tour: 'all', asked: true }, { origin: 'telegram', heard: '', pages: [] });
check('from Telegram there is no screen to tour', off.is_error && /Telegram/.test(off.content));

console.log('\n== a reply with no words');
const chats = () => requests.filter((r) => r.kind === 'chat');
const ask = async (words) => {
  const events = [];
  let reply = '';
  const before = chats().length;
  await think(words, 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => events.push(e) });
  return { reply, events, requests: chats().length - before };
};
script.length = 0;
script.push(tool('scroll_screen', { direction: 'down' }), text(''));
let answer = await ask('scroll through it and point things out');
check('having done something and found no words, he says "Done." and not that he has nothing to say', answer.reply === 'Done.' && answer.requests === 2 && answer.events.some((e) => e.type === 'control' && e.scroll === 'down'), JSON.stringify(answer.reply));
script.push(text(''));
answer = await ask('hm');
check('with nothing done and nothing said, he still says so', answer.reply === "I don't have anything to say to that.", JSON.stringify(answer.reply));
script.push(tool('show_screen', { screen: 'health', tour: 'all', asked: true }), text('Here is your health. [[health-vitality]] Your score is strong. [[health-cardio]] One run so far. That is the lot.'));
answer = await ask('take me through my health');
const begun = answer.events.find((e) => e.type === 'control');
check('a tour of health takes two requests: the call, then the telling with its markers', answer.requests === 2 && begun?.open === 'health' && begun.tour.length === 7 && /\[\[health-vitality\]\]/.test(answer.reply), JSON.stringify({ requests: answer.requests, reply: answer.reply.slice(0, 80) }));
const toolsSent = chats().at(-1).body.tools.find((t) => t.name === 'show_screen');
const stampOf = (request) => request.body.messages.filter((m) => m.role === 'user').at(-1).content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
script.push(text('Yes.'));
await think('and the reminders too', 'assistant', () => {}, { screen: true, page: { voice: true, hears: true, wake: 'off', alone: ['today-medication', 'today-task'] } });
check('with parts shown by themselves, the message says which, by name and id', /on their screen only Medication \(today-medication\) and Tasks \(today-task\) are shown, the rest of that screen put away/.test(stampOf(chats().at(-1))), stampOf(chats().at(-1)).slice(0, 300));
script.push(text('Yes.'));
await think('what is on it', 'assistant', () => {}, { screen: true, page: { voice: true, hears: true, wake: 'off', alone: ['health-cardio'] } });
check('one part alone is said as one', /on their screen only Cardio \(health-cardio\) is shown, the rest of that screen put away/.test(stampOf(chats().at(-1))), stampOf(chats().at(-1)).slice(0, 300));
script.push(text('Yes.'));
await think('thanks', 'assistant', () => {}, { screen: true, page: { voice: true, hears: true, wake: 'off' } });
check('and with everything shown nothing is said of it', !/put away/.test(stampOf(chats().at(-1))), stampOf(chats().at(-1)).slice(0, 300));
check('the tool takes several parts at once, says that hiding some means naming the others, and how everything comes back', /"hide the tasks and the calendar"/.test(toolsSent.input_schema.properties.parts.description) && /give every other part/.test(toolsSent.input_schema.properties.parts.description) && /with neither id nor parts/.test(toolsSent.input_schema.properties.parts.description) && toolsSent.input_schema.properties.parts.maxItems === 12);
check('and that a card may be called a tab', /which the user may call tabs or panels/.test(toolsSent.input_schema.properties.screen.description) && /"show me my medications" while the day's cards are up is today with the id today-medication/.test(toolsSent.input_schema.properties.id.description));
check('and that a part pointed at is shown by itself', /A part is then shown by itself/.test(toolsSent.input_schema.properties.id.description));
check('the model is told the names of the parts once, in the tool itself', PARTS.health.every((p) => toolsSent.input_schema.properties.id.description.includes(p.id)) && PARTS.today.every((p) => toolsSent.input_schema.properties.id.description.includes(p.id)) && /today, health, habits, guitar, usage, news and history/.test(toolsSent.input_schema.properties.tour.description));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(0);
