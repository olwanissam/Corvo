/* The server's part of tours and scrolling, with the pretend model: what the tools answer, and how many requests a reply takes. */
import { requests, script, text, tool } from './fake.mjs';
import { readFileSync } from 'node:fs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { memory } = await import(APP + '/server/memory.ts');
const { store } = await import(APP + '/server/store.ts');
const { topics } = await import(APP + '/server/topics.ts');
const { applications } = await import(APP + '/server/applications.ts');
await Promise.all([memory.ready, store.ready, topics.ready, applications.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail ? '  [' + detail + ']' : ''));
};
const sse = (events) => new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const both = (words, name, input) => (body) =>
  sse([
    { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: 1 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 50 } },
    { type: 'message_stop' },
  ]);
const chats = () => requests.filter((r) => r.kind === 'chat');
const ask = async (words, options = {}) => {
  const events = [];
  let reply = '';
  const before = chats().length;
  await think(words, options.origin ?? 'assistant', (d) => (reply += d), { screen: true, page: { voice: true, hears: true, wake: 'off' }, onEvent: (e) => events.push(e), ...options });
  return { reply, events, requests: chats().length - before, control: events.find((e) => e.type === 'control') };
};
/** What the tool answered, as the model was shown it in the request that followed. */
const result = () => {
  const blocks = chats().at(-1).body.messages.at(-1).content.filter((b) => b.type === 'tool_result');
  const content = blocks.at(-1)?.content;
  return typeof content === 'string' ? content : JSON.stringify(content);
};

const ideas = ['A pomodoro timer', 'A guitar tuner', 'A reading list'].map((words) => memory.add('feature', words));
const facts = [memory.add('about', 'Has a cat called Biscuit.'), memory.add('preference', 'Likes short answers.')];
store.add({ kind: 'task', text: 'Buy stamps' });

console.log('== a tour of everything');
script.push(tool('show_screen', { screen: 'ideas', tour: 'all', asked: true }), text('[[' + ideas[2].id + ']] A list of things to read. [[' + ideas[1].id + ']] A tuner. [[' + ideas[0].id + ']] A timer. That is all of them.'));
let r = await ask('walk me through my ideas');
check('the page is told to open Ideas and tour all three, newest first as the screen lists them', r.control?.open === 'ideas' && JSON.stringify(r.control.tour) === JSON.stringify([ideas[2].id, ideas[1].id, ideas[0].id]) && r.control.asked === true && r.control.pace === undefined, JSON.stringify(r.control));
let told = result();
check('the model is given each with its marker and told how to speak of them', told.includes('a tour of 3 things has begun') && ideas.every((idea) => told.includes('[[' + idea.id + ']] ' + idea.text)) && /write its marker exactly as given/.test(told), told.slice(0, 120));
check('and the telling is a second request', r.requests === 2);
check('the markers reach the page with the words', r.reply.includes('[[' + ideas[1].id + ']] A tuner.'));
const record = readFileSync(APP + '/data/transcript.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
check('but are not in the record of what was said', record.said === 'A list of things to read. A tuner. A timer. That is all of them.', record.said);

console.log('\n== words before a tour call do not end the reply');
script.push(both('Let us go through them.', 'show_screen', { screen: 'memory', tour: 'all', pace: 'slow', asked: true }), text('[[' + facts[0].id + ']] You have a cat.'));
r = await ask('take me through what you remember, slowly');
check('the telling still follows', r.requests === 2 && r.reply.includes('You have a cat.'), String(r.requests));
check('the pace asked for is passed on, and ideas are not among the memories', r.control?.pace === 'slow' && JSON.stringify(r.control.tour) === JSON.stringify(facts.map((f) => f.id)), JSON.stringify(r.control));

console.log('\n== chosen items, and mistakes');
script.push(tool('show_screen', { screen: 'ideas', tour: [ideas[0].id, ideas[2].id], asked: true }), text('Done.'));
r = await ask('show me the timer and the reading list');
check('the order given is kept', JSON.stringify(r.control?.tour) === JSON.stringify([ideas[0].id, ideas[2].id]));
script.push(tool('show_screen', { screen: 'ideas', tour: ['nope'], asked: true }), text('I could not find that.'));
r = await ask('show me that idea');
check('an id that is not there is refused, with the ones that are', !r.control && /Not on ideas: nope\. The ids there are: /.test(result()), result().slice(0, 90));
script.push(tool('show_screen', { screen: 'voice', tour: 'all', asked: true }), text('I can only point at one thing there.'));
r = await ask('walk me through today');
check('a screen that cannot be toured is refused', !r.control && /A tour works on: consider, ideas, memory, jobs, documents, activity, discuss, today, health, habits, guitar, language, balances, usage, settings, news, history\. voice has nothing to go through/.test(result()), result().slice(0, 80));
script.push(tool('show_screen', { screen: 'jobs', tour: 'all', asked: true }), text('There are none yet.'));
r = await ask('go through my applications');
check('an empty list is said to be empty', !r.control && /nothing on jobs to go through yet/.test(result()), result());
script.push(tool('show_screen', { screen: 'ideas', id: ideas[0].id, tour: 'all', asked: true }), text('One or the other.'));
r = await ask('both');
check('id and tour together are refused', !r.control && /either id.*or tour/.test(result()), result());
script.push(tool('show_screen', { screen: 'activity', tour: 'all', asked: true }), text('Those were the changes.'));
r = await ask('walk me through the activity log');
check('the activity log can be toured, newest first, with who and when', r.control?.open === 'activity' && r.control.tour.length >= 5 && /^\[\[[\w-]+\]\] \d{4}-\d\d-\d\d \d\d:\d\d UTC, by screen: Added the task "Buy stamps"/m.test(result()), result().split('\n').slice(1, 3).join(' | ').slice(0, 200));
script.push(tool('show_screen', { screen: 'ideas', tour: 'all', asked: true }), text('I can only do that on the screen.'));
r = await ask('walk me through my ideas', { origin: 'telegram', screen: false });
check('on Telegram there is no screen to tour', !r.control && /came from Telegram/.test(result()), result().slice(0, 80));

console.log('\n== more than a tour takes in');
for (let i = 0; i < 24; i++) memory.add('feature', 'Idea number ' + i);
script.push(tool('show_screen', { screen: 'ideas', tour: 'all', asked: true }), text('And so on.'));
r = await ask('all my ideas');
check('twenty are toured and the model is told how many were left out', r.control?.tour.length === 20 && /7 more were left out/.test(result()), result().slice(0, 150));

console.log('\n== scrolling');
script.push(both('Scrolling down.', 'scroll_screen', { direction: 'down' }));
r = await ask('scroll down');
check('one request, and the page is told to scroll', r.requests === 1 && r.control?.scroll === 'down' && r.reply === 'Scrolling down.', JSON.stringify(r.control));
script.push(tool('scroll_screen', { direction: 'sideways' }), text('I can only go up or down.'));
r = await ask('scroll sideways');
check('a direction that does not exist is refused', !r.control && /direction must be one of: up, down, top, bottom/.test(result()));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(0);
