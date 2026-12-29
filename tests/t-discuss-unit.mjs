/* A discussion that turns out to be about one of the user's ideas: the idea becomes the one in discussion, and what is looked up for it is tied to it. A pretend model. */
import { readFileSync } from 'node:fs';
import { requests, script, text, tool } from './fake.mjs';

const APP = process.env.APP;
const { think } = await import(APP + '/server/mind.ts');
const { runTool, TOOLS } = await import(APP + '/server/tools.ts');
const { thoughts } = await import(APP + '/server/thoughts.ts');
const { topics } = await import(APP + '/server/topics.ts');
const { activity } = await import(APP + '/server/activity.ts');
const { readingOf, describeThought, LIMITS } = await import(APP + '/src/core/consider.ts');
const SYSTEM_PROMPT = (await import(APP + '/server/persona.ts')).instructions();
await Promise.all([thoughts.ready, topics.ready]);

let failed = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failed++;
  console.log((ok ? 'pass' : 'FAIL') + '  ' + label + (detail !== '' ? '  [' + String(detail).replace(/\n/g, ' / ').slice(0, 520) + ']' : ''));
};
const last = () => requests.filter((r) => r.kind === 'chat').at(-1).body;
const textOf = (message) => message.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
const lastTurn = (body = last()) => textOf(body.messages.filter((m) => m.role === 'user' && m.content.some((b) => b.type === 'text')).at(-1));
const resultOf = (body = last()) => {
  const block = body.messages.at(-1).content.find((b) => b.type === 'tool_result');
  return block ? (typeof block.content === 'string' ? block.content : block.content.map((b) => b.text ?? '').join('')) : '';
};
const say = async (words, more = {}) => {
  let reply = '';
  const events = [];
  await think(words, 'assistant', (d) => (reply += d), { screen: true, onEvent: (e) => events.push(e), ...more, page: { voice: true, hears: true, wake: 'off', ...(more.about && { about: more.about }) } });
  return { reply, events };
};
/* A reply that searches the web, gets two pages back, and then calls a tool, as the real model does in one go. */
const sse = (events) => new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 9000, cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 300 } };
const searchThen = (query, pages, name, input) => (body) =>
  sse([
    { type: 'message_start', message: { id: 'msg_fake', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } },
    { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } },
    { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query }) } },
    { type: 'content_block_stop', index: 0 },
    { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: pages.map((page) => ({ type: 'web_search_result', title: page.title, url: page.url, encrypted_content: 'x', page_age: null })) } },
    { type: 'content_block_stop', index: 1 },
    { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2, 10), name, input: {} } },
    { type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'content_block_stop', index: 2 },
    { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, usage: { output_tokens: 50 } },
    { type: 'message_stop' },
  ]);
const PAGES = [{ title: 'What Cairo watches', url: 'https://example.org/cairo' }, { title: 'Short video trends', url: 'https://example.org/trends' }];

console.log('== the conversation that went wrong, as it should go');
script.push(text('What would you like to think through?'));
await say('ok this is because I am discussing', { mode: 'discuss' });
check('a discussion with no idea begins plainly', last().messages.length === 1 && /discussion mode\]/.test(lastTurn()) && !/about the idea/.test(lastTurn()), lastTurn().slice(-120));

script.push(tool('set_idea', { title: 'Short video account', note: 'A separate account for short videos, ten a day.' }), text('It is on your board as a seed. What is it for?'));
let said = await say('something I would like to build: a separate account for short videos, ten a day', { mode: 'discuss' });
const idea = thoughts.list().find((t) => t.title === 'Short video account');
check('the idea said in a discussion is noted as a seed', idea?.stage === 'seed' && idea.notes.length === 1);
check('and the model is told the discussion is now about it', /The talk is now about this idea: its page has appeared beside you/.test(resultOf()) && /keep that page yourself as the two of you talk/.test(resultOf()) && /without being asked/.test(resultOf()), resultOf());
const loadEvents = said.events.filter((e) => e.type === 'control' && e.discussing);
check('the page is told to put that idea beside him, and nothing else', loadEvents.length === 1 && loadEvents[0].discussing === idea.id && !loadEvents[0].open && said.events.filter((e) => e.type === 'control').length === 1, JSON.stringify(said.events));
check('the conversation was not started over for it', last().messages.length === 5, last().messages.length);

script.push(tool('set_idea', { id: idea.id, what: 'A separate account posting short videos for Arabic speakers in Cairo.', why: 'To earn from views while learning what works.', questions: ['Which tool makes the videos?'] }), text('I have written what it is and why. Which tool would you try first?'));
said = await say('the goal is money, and to learn the format', { mode: 'discuss', about: idea.id });
let shown = lastTurn(requests.filter((r) => r.kind === 'chat').at(-2).body);
check('the next message carries on the same conversation', requests.filter((r) => r.kind === 'chat').at(-2).body.messages.length === 7, requests.filter((r) => r.kind === 'chat').at(-2).body.messages.length);
check('with the idea named in the brackets', /discussion mode, about the idea "Short video account"\] the goal is money/.test(shown), shown.slice(-160));
check('and its whole page in the state', /In discussion, loaded from the To consider board\. This is its whole page as it stands; keep it as you talk\./.test(shown) && shown.includes('[' + idea.id + '] Short video account') && /What it is: \(not written yet\)/.test(shown), shown.slice(0, 500));
check('the page gets written as they talk, which moves the seed on', thoughts.get(idea.id).what.startsWith('A separate account') && thoughts.get(idea.id).stage === 'exploring' && thoughts.get(idea.id).questions.length === 1);
check('he is not told a second time that the discussion is about it', !/The talk (is now about|has moved to)/.test(resultOf()) && !said.events.some((e) => e.type === 'control' && e.discussing), resultOf());

script.push(searchThen('what is trending with Arabic speakers in Cairo', PAGES, 'save_to_dig_into', { title: 'What is trending in Cairo', note: 'Comedy and everyday skits lead.' }), text('Comedy leads. I have saved the pages with your idea.'));
said = await say('search what is trending for this audience', { mode: 'discuss', about: idea.id });
const topic = topics.list().find((t) => t.title === 'What is trending in Cairo');
check('what he looks up is saved to dig into', topic?.results.length === 2, JSON.stringify(topic));
check('and tied to the idea in discussion, without being asked', JSON.stringify(thoughts.get(idea.id).reading) === JSON.stringify([topic.id]), JSON.stringify(thoughts.get(idea.id).reading));
check('the result says where it now is', resultOf() === 'Saved as [' + topic.id + '] with 2 pages. It now shows as a panel in the Discuss view. It is tied to the idea "Short video account" and listed on that idea\'s page under Reading.', resultOf());
check('the idea\'s page lists it', new RegExp('Reading tied to it, saved topics the user can open from its page and in the Discuss view:\\n- \\[' + topic.id + '\\] What is trending in Cairo \\(2 pages, not read yet\\)').test(thoughts.page(idea.id)), thoughts.page(idea.id).slice(-260));
check('and the activity log says so', activity.list(undefined, 5).some((e) => /tied the saved topic "What is trending in Cairo" to it/.test(e.text)), activity.list(undefined, 5).map((e) => e.text).join(' | '));
check('it is kept with the idea on disk', JSON.parse(readFileSync(APP + '/data/thoughts.json', 'utf8')).find((t) => t.id === idea.id).reading[0] === topic.id);

script.push(text('Carrying on.'));
await say('carry on without it', { mode: 'discuss' });
check('putting the idea away on the page ends that, and the talk goes on', last().messages.length > 9 && !/about the idea/.test(lastTurn()), lastTurn().slice(-100));
script.push(tool('get_idea', { id: idea.id }), text('Back on it.'));
said = await say('actually, back to the video account', { mode: 'discuss' });
check('picking it up again by reading it loads it again', said.events.some((e) => e.type === 'control' && e.discussing === idea.id) && /The talk is now about this idea/.test(resultOf()) && resultOf().startsWith('[' + idea.id + '] Short video account'), resultOf().slice(0, 200));

console.log('\n== when an idea becomes the one in discussion');
const adopted = [];
const turnOf = (discussion) => ({ origin: 'assistant', heard: '', pages: [], control: (change) => adopted.push(change), page: { voice: true, hears: true, wake: 'off' }, ...(discussion && { discussion }) });
const talk = (about = null, mode = true) => ({ about, mode, adopt: (id) => adopted.push({ adopt: id }) });
let out = await runTool('set_idea', { title: 'A trip to the coast' }, turnOf());
const trip = thoughts.list().find((t) => t.title === 'A trip to the coast');
check('with no talk for it to belong to, an idea is only noted', !out.is_error && !/The talk (is now about|has moved to)/.test(out.content) && adopted.length === 0, out.content);
let t = talk(idea.id);
out = await runTool('set_idea', { id: trip.id, note: 'In spring.' }, turnOf(t));
check('work on another idea moves the talk to it', /The talk has moved to this idea: its page has taken the place of the other one/.test(out.content) && t.about === trip.id && adopted.at(-1)?.adopt === trip.id, out.content.slice(-330));
t = talk(idea.id);
adopted.length = 0;
out = await runTool('get_idea', { id: trip.id }, turnOf(t));
check('reading another idea to compare leaves the talk where it is', !out.is_error && !/The talk (is now about|has moved to)/.test(out.content) && t.about === idea.id && adopted.length === 0);
out = await runTool('set_idea', { title: 'Noted in passing' }, turnOf(t));
check('and so does noting a new one in passing', !out.is_error && !/The talk (is now about|has moved to)/.test(out.content) && t.about === idea.id && adopted.length === 0);
out = await runTool('set_idea', { id: idea.id, note: 'More on the one in talk.' }, turnOf(t));
check('work on the one in talk says nothing new', !/The talk (is now about|has moved to)/.test(out.content) && adopted.length === 0);
adopted.length = 0;
t = talk();
out = await runTool('get_idea', {}, turnOf(t));
check('reading the whole board loads nothing', !/The talk (is now about|has moved to)/.test(out.content) && t.about === null);
out = await runTool('set_idea', { id: 'nope0000', note: 'x' }, turnOf(t));
check('nor does a call that failed', out.is_error && t.about === null && adopted.length === 0);
out = await runTool('get_idea', { id: trip.id }, turnOf(t));
check('reading one idea does', /The talk is now about this idea/.test(out.content) && t.about === trip.id && adopted.at(-1)?.adopt === trip.id, out.content.slice(-200));
out = await runTool('set_idea', { id: idea.id, note: 'Another thought.' }, turnOf(t));
check('and work on a different one after that moves it again', /The talk has moved to this idea/.test(out.content) && t.about === idea.id);
adopted.length = 0;
t = talk();
out = await runTool('set_idea', { id: trip.id, note: 'By train.' }, turnOf(t));
check('adding to one already on the board does', /The talk (is now about|has moved to)/.test(out.content) && t.about === trip.id);
thoughts.change(trip.id, { dropped: 'Too dear this year.' });
t = talk();
out = await runTool('get_idea', { id: trip.id }, turnOf(t));
check('a dropped idea is read without being loaded', !out.is_error && !/The talk (is now about|has moved to)/.test(out.content) && t.about === null);
out = await runTool('set_idea', { id: trip.id, remove: true }, turnOf(t));
check('and removing one loads nothing', !out.is_error && t.about === null);
t = { about: null };
out = await runTool('set_idea', { title: 'Learn the oud' }, turnOf(t));
const oud = thoughts.list().find((x) => x.title === 'Learn the oud');
check('with no page to show it on, it is noted and no more', !out.is_error && !/The talk (is now about|has moved to)/.test(out.content) && t.about === null);
adopted.length = 0;
t = talk();
out = await runTool('show_screen', { screen: 'discuss', id: oud.id, asked: true }, turnOf(t));
check('loading one by name in the middle of a discussion carries the talk on', !out.is_error && /^The idea "Learn the oud" is loaded\./.test(out.content) && /The talk is now about this idea/.test(out.content) && adopted.some((c) => c.open === 'discuss' && c.id === oud.id) && adopted.some((c) => c.adopt === oud.id), out.content.slice(0, 160));
adopted.length = 0;
out = await runTool('show_screen', { screen: 'discuss', id: oud.id, asked: true }, turnOf(talk(null, false)));
check('from everyday talk it switches to discussion mode, which starts the conversation afresh', /Discussion mode is on with the idea "Learn the oud" loaded/.test(out.content) && /which starts the discussion/.test(out.content) && !adopted.some((c) => c.adopt));
out = await runTool('show_screen', { screen: 'discuss', id: oud.id, asked: true }, turnOf());
check('outside a discussion it starts one, as before', /Discussion mode is on with the idea "Learn the oud" loaded/.test(out.content) && /which starts the discussion/.test(out.content));

console.log('\n== without the page');
script.push(text('Thinking.'));
let reply = '';
const quiet = [];
await think('fresh start', 'assistant', (d) => (reply += d), { mode: 'assist' });
script.push(tool('set_idea', { title: 'A balcony garden' }), text('Noted.'));
await think('I might grow herbs', 'assistant', (d) => (reply += d), { mode: 'discuss', onEvent: (e) => quiet.push(e) });
check('a discussion with no screen behind it notes the idea and tells the page nothing', thoughts.list().some((x) => x.title === 'A balcony garden') && !quiet.some((e) => e.type === 'control') && !/The talk (is now about|has moved to)/.test(resultOf()), resultOf());

console.log('\n== tying what was found to an idea');
const pagesTurn = (discussion, pages = PAGES) => ({ ...turnOf(discussion), pages });
out = await runTool('save_to_dig_into', { title: 'Oud teachers nearby', note: 'Two schools.', idea: oud.id }, pagesTurn());
const teachers = topics.list().find((x) => x.title === 'Oud teachers nearby');
check('outside a discussion, naming the idea ties it', !out.is_error && /It is tied to the idea "Learn the oud"/.test(out.content) && thoughts.get(oud.id).reading?.[0] === teachers.id, out.content);
out = await runTool('save_to_dig_into', { title: 'Something else', note: 'n' }, pagesTurn());
const other = topics.list().find((x) => x.title === 'Something else');
check('with no idea in sight it is saved as it always was', out.content === 'Saved as [' + other.id + '] with 2 pages. It now shows as a panel in the Discuss view.' && !thoughts.list().some((x) => x.reading?.includes(other.id)), out.content);
out = await runTool('save_to_dig_into', { title: 'For nobody', note: 'n', idea: 'nope0000' }, pagesTurn());
check('an idea that is not there does not lose the save, and is owned up to', !out.is_error && /^Saved as \[/.test(out.content) && /It was not tied to an idea: No idea on the To consider board has the id "nope0000"/.test(out.content), out.content);
out = await runTool('save_to_dig_into', { title: 'Named wins', note: 'n', idea: oud.id }, pagesTurn(talk(idea.id)));
check('the idea named comes before the one in discussion', thoughts.get(oud.id).reading.length === 2 && thoughts.get(idea.id).reading.length === 1);
out = await runTool('save_to_dig_into', { title: 'No pages', note: 'n' }, pagesTurn(talk(idea.id), []));
check('nothing found is still nothing saved', out.is_error && /There are no pages to save yet/.test(out.content));

out = await runTool('set_idea', { id: idea.id, reading: [other.id] }, turnOf());
check('a topic saved earlier is tied by its id', !out.is_error && thoughts.get(idea.id).reading.join() === [topic.id, other.id].join() && /2 saved topics tied to it/.test(out.content), out.content);
out = await runTool('set_idea', { id: idea.id, reading: [other.id] }, turnOf());
check('twice is once', thoughts.get(idea.id).reading.length === 2);
out = await runTool('set_idea', { id: idea.id, reading: ['nope'] }, turnOf());
check('a topic that is not there is refused, with the ones that are', out.is_error && /No saved topic has the id "nope"\. Nothing was changed\. The saved topics: /.test(out.content) && out.content.includes(topic.id) && thoughts.get(idea.id).reading.length === 2, out.content);
out = await runTool('set_idea', { id: idea.id, not_reading: [other.id] }, turnOf());
check('and untied', !out.is_error && thoughts.get(idea.id).reading.join() === topic.id && activity.list(undefined, 3).some((e) => /untied the saved topic "Something else" from it/.test(e.text)));
topics.remove(topic.id);
check('a topic removed is no longer listed with the idea', readingOf(thoughts.get(idea.id), topics.list()).length === 0 && !/Reading tied to it/.test(thoughts.page(idea.id)) && !/saved topic/.test((await runTool('set_idea', { id: idea.id, note: 'One more.' }, turnOf())).content));
thoughts.change(idea.id, { reading: [other.id] });
check('and is let go of the next time the reading changes', thoughts.get(idea.id).reading.join() === other.id);
topics.setDone(other.id, true);
check('one that was read says so on the page', /\(2 pages, read\)/.test(describeThought(thoughts.get(idea.id), thoughts.list(), topics.list())));
for (let i = 0; i < LIMITS.reading; i++) topics.add({ title: 'Filler ' + i, note: '', results: PAGES });
const fillers = topics.list().filter((x) => x.title.startsWith('Filler ')).map((x) => x.id);
const full = (() => { try { thoughts.change(idea.id, { reading: fillers }); return null; } catch (error) { return error.message; } })();
check('an idea holds twelve, and one too many changes nothing', LIMITS.reading === 12 && /can have 12 saved topics tied to it/.test(full ?? '') && thoughts.get(idea.id).reading.length === 1, full);
const olds = { ...thoughts.get(idea.id) };
delete olds.reading;
check('an idea from before this has no reading and reads as none', readingOf(olds, topics.list()).length === 0 && !/Reading tied/.test(describeThought(olds, thoughts.list(), topics.list())) && !/Reading tied/.test(describeThought(thoughts.get(idea.id), thoughts.list())));

console.log('\n== what he is told');
const tools = Object.fromEntries(TOOLS.map((x) => [x.name, x]));
check('the tools say it', /reading ties saved topics to it/.test(tools.set_idea.description) && tools.set_idea.input_schema.properties.reading && tools.set_idea.input_schema.properties.not_reading && tools.save_to_dig_into.input_schema.properties.idea && /tied to that idea and listed on its page/.test(tools.save_to_dig_into.description) && /reading one makes it that idea/.test(tools.get_idea.description));
check('the instructions say an idea talked through is the idea in discussion', /the tool result tells you the talk is now about it/.test(SYSTEM_PROMPT) && /note it at once with set_idea/.test(SYSTEM_PROMPT) && /without waiting to be asked/.test(SYSTEM_PROMPT) && /In discussion/.test(SYSTEM_PROMPT));
check('and that findings saved in it belong to it', /it is tied to the idea by itself and listed on its page under Reading/.test(SYSTEM_PROMPT) && /in that same turn, without asking whether to/.test(SYSTEM_PROMPT));
check('and never to say something was saved when no call saved it', /only when a tool call in this same turn did it and its result says so; words alone change nothing/.test(SYSTEM_PROMPT) && /never tell them something is kept when it is not/.test(SYSTEM_PROMPT));

console.log('\n== everyday talk works the same, with no mode to switch');
script.push(text('Morning.'));
await say('good morning');
script.push(tool('set_idea', { title: 'A jobs newsletter', note: 'A paid list of remote jobs.' }), text('Noted. Who would pay for it?'));
said = await say('I have been thinking about a paid newsletter of remote jobs');
const letter = thoughts.list().find((x) => x.title === 'A jobs newsletter');
check('an idea said in everyday talk is noted', letter?.stage === 'seed');
check('its page is put beside him, and the mode is left alone', said.events.some((e) => e.type === 'control' && e.discussing === letter.id) && !said.events.some((e) => e.type === 'control' && e.open), JSON.stringify(said.events));
check('and he is told the talk is about it', /The talk is now about this idea: its page has appeared beside you/.test(resultOf()) && /so save that without asking/.test(resultOf()), resultOf().slice(-260));
script.push(tool('set_idea', { id: letter.id, why: 'Filtering jobs by hand wastes hours.', questions: ['Would people pay?'] }), text('Written down.'));
said = await say('the reason is that filtering takes me hours', { about: letter.id });
check('the next message names the idea, outside discussion mode', /, about the idea "A jobs newsletter"\] the reason/.test(lastTurn()) && !/discussion mode/.test(lastTurn().slice(lastTurn().lastIndexOf('['))), lastTurn().slice(-120));
check('and carries its page', /In discussion, loaded from the To consider board/.test(lastTurn()) && /A paid list of remote jobs/.test(lastTurn()));
check('the conversation was not started over', textOf(last().messages[0]).includes('good morning') && last().messages.length >= 6, last().messages.length);
check('and it thinks no harder than everyday talk does', last().output_config.effort === 'low');
check('he is not told twice', !/The talk (is now about|has moved to)/.test(resultOf()) && !said.events.some((e) => e.type === 'control' && e.discussing));
script.push(searchThen('what job newsletters charge', [{ title: 'Newsletter prices', url: 'https://example.org/prices' }], 'save_to_dig_into', { title: 'What job newsletters charge' }), text('About five to fifteen dollars a month. Saved with your idea.'));
said = await say('look up what similar newsletters charge', { about: letter.id });
const prices = topics.list().find((x) => x.title === 'What job newsletters charge');
check('what he looks up in everyday talk is tied to the idea', Boolean(prices) && thoughts.get(letter.id).reading?.includes(prices.id) && /It is tied to the idea "A jobs newsletter"/.test(resultOf()), resultOf());

const second = thoughts.add({ title: 'A stall at the market' });
script.push(tool('set_idea', { id: second.id, decided: ['Try one Saturday first.'] }), text('Noted on the stall.'));
said = await say('on the market stall: try one Saturday first', { about: letter.id });
check('work on another idea moves the talk to it', said.events.some((e) => e.type === 'control' && e.discussing === second.id) && /The talk has moved to this idea: its page has taken the place of the other one/.test(resultOf()), resultOf().slice(-330));
script.push(text('Yes.'));
await say('good', { about: second.id });
check('and the same conversation carries on about that one', /, about the idea "A stall at the market"\] good/.test(lastTurn()) && textOf(last().messages[0]).includes('good morning'), lastTurn().slice(-100));
script.push(tool('get_idea', { id: letter.id }), text('One question is open on it.'));
said = await say('what was open on the newsletter?', { about: second.id });
check('reading another idea to compare leaves the page where it is', !said.events.some((e) => e.type === 'control' && e.discussing));
script.push(tool('set_idea', { title: 'A podcast' }), text('Noted.'));
said = await say('oh, and note a podcast as an idea', { about: second.id });
const podcast = thoughts.list().find((x) => x.title === 'A podcast');
check('and so does noting a new one in passing', Boolean(podcast) && !said.events.some((e) => e.type === 'control' && e.discussing));
script.push(text('Hello.'));
await think('hello from the phone', 'telegram', () => {}, {});
check('a message from Telegram, which has no page, names no idea', !/about the idea/.test(lastTurn().slice(lastTurn().lastIndexOf('['))), lastTurn().slice(-100));

console.log('\n== every change says where it landed');
const log = activity.list(undefined, 400);
const where = (pattern) => log.find((e) => pattern.test(e.text))?.where;
check('an idea noted: the board, and the idea', where(/^Put the idea "A podcast"/)?.screen === 'consider' && where(/^Put the idea "A podcast"/)?.id === podcast.id, JSON.stringify(where(/A podcast/)));
check('an idea changed: the same', where(/A jobs newsletter.*why it matters/)?.id === letter.id, JSON.stringify(log.filter((e) => /newsletter/.test(e.text)).map((e) => e.text)).slice(0, 300));
check('a topic saved: the Discuss view, and the topic', where(/^Saved "What job newsletters charge"/)?.screen === 'discuss' && where(/^Saved "What job newsletters charge"/)?.id === prices.id);
out = await runTool('add_item', { kind: 'task', text: 'Water the basil' }, turnOf());
const task = (await import(APP + '/server/store.ts')).store.list().find((x) => x.text === 'Water the basil');
check('a task added: its card, and the task', Boolean(task) && activity.list()[0].where?.screen === 'today' && activity.list()[0].where?.id === task.id, out.content);
out = await runTool('remove_item', { id: task.id }, turnOf());
check('a task removed: the card it was on', activity.list()[0].where?.screen === 'today' && activity.list()[0].where?.id === 'today-task', JSON.stringify(activity.list()[0]));
out = await runTool('remember', { kind: 'preference', text: 'Likes to see where a change landed.' }, turnOf());
const kept = /id (\w+)/.exec(out.content)?.[1];
check('a memory: the Memory screen, and the memory', activity.list()[0].where?.screen === 'memory' && activity.list()[0].where?.id === kept, out.content);
out = await runTool('remember', { kind: 'feature', text: 'A way to read email.' }, turnOf());
check('an idea of his own: his ideas screen', activity.list()[0].where?.screen === 'ideas');
check('the instructions say the page shows changes by itself', /The page shows every change you make by itself/.test(SYSTEM_PROMPT) && /a notice with a Show button that takes them to it/.test(SYSTEM_PROMPT));
check('and to show the very thing when asked where it is', /show them that very thing with show_screen and its id/.test(SYSTEM_PROMPT) && /ask in one short question instead of showing them your best guess a second time/.test(SYSTEM_PROMPT));
check('and that an idea is taken up in everyday talk as well', /This is the same in everyday talk as in discussion mode/.test(SYSTEM_PROMPT));

console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASS');
process.exit(0);
